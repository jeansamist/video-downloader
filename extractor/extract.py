#!/usr/bin/env python3
"""Video Downloader media extractor.

Resolves a page URL into downloadable formats and downloads a chosen format.
Talks to the Rust app over stdout using JSON (``probe``) and JSON lines (``download``).

Strategies:
  1. yt-dlp's site extractors (1800+ sites, HLS/DASH, signature deciphering), when one
     claims the URL.
  2. Otherwise, side by side, first with formats wins: a page sniffer that finds manifests
     (.m3u8/.mpd), <video>/<source> tags, Open Graph / JSON-LD video URLs and embedded
     iframes; yt-dlp's generic extractor; and an optional headless browser (Playwright)
     that plays the page and captures the network requests behind blob:/MediaSource players.

``probe`` prints ``{"event": "stage", ...}`` lines while it works, then the result as the
last line. The whole probe shares one time budget (VD_PROBE_BUDGET seconds).

Only the standard library is required. Python 3.9+.
"""

import functools
import hashlib
import html
import ipaddress
import json
import os
import queue
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zlib
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, Dict, Iterable, List, Optional, Tuple

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
YTDLP = os.environ.get("VD_YTDLP") or shutil.which("yt-dlp") or "yt-dlp"
ARIA2C = shutil.which("aria2c")
CONNECTIONS = int(os.environ.get("VD_CONNECTIONS", "8"))
COOKIES = os.environ.get("VD_COOKIES")
ALLOW_PRIVATE = os.environ.get("VD_ALLOW_PRIVATE_HOSTS") == "1"
# The whole probe has to answer well inside the app's 3-minute request limit.
# Seconds a whole probe may take; 0 (the default) means no limit.
PROBE_BUDGET = float(os.environ.get("VD_PROBE_BUDGET", "0"))
PAGE_TIMEOUT = 15
HTTP_TIMEOUT = 8
CANDIDATE_WORKERS = 8
INFO_DIR = os.path.join(tempfile.gettempdir(), "video-downloader-info")
INFO_MAX_AGE = 3 * 3600

MEDIA_URL = re.compile(
    r"""https?:(?:\\?/){2}[^\s"'<>`]+?\.(?:m3u8|mpd|mp4|m4v|webm|mov|mkv|flv|ts)(?:\?[^\s"'<>`\\]*)?(?=[\s"'<>`\\]|$)""",
    re.IGNORECASE,
)
TAG_SRC = re.compile(r"""<(?:video|source)\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']""", re.IGNORECASE)
META_VIDEO = re.compile(
    r"""<meta[^>]+(?:property|name)\s*=\s*["'](?:og:video(?::secure_url|:url)?|twitter:player:stream)["'][^>]*>""",
    re.IGNORECASE,
)
META_CONTENT = re.compile(r"""content\s*=\s*["']([^"']+)["']""", re.IGNORECASE)
IFRAME_SRC = re.compile(r"""<iframe\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']""", re.IGNORECASE)
TITLE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
OG_IMAGE = re.compile(
    r"""<meta[^>]+property\s*=\s*["']og:image["'][^>]*content\s*=\s*["']([^"']+)["']""", re.IGNORECASE
)
JSON_LD = re.compile(r"""<script[^>]+application/ld\+json[^>]*>(.*?)</script>""", re.IGNORECASE | re.DOTALL)
MEDIA_EXTENSIONS = (".m3u8", ".mpd", ".mp4", ".m4v", ".webm", ".mov", ".mkv")
HEIGHT_HINT = re.compile(r"(?<![0-9])(2160|1440|1080|720|540|480|360|240|144)p?(?![0-9])")


class ExtractionError(Exception):
    pass


class DrmProtected(ExtractionError):
    pass


class UnsupportedUrl(ExtractionError):
    pass


# Set once the probe has its answer, so strategies still running stop early.
CANCELLED = threading.Event()
RUNNING: set = set()
RUNNING_LOCK = threading.Lock()
STAGES = ("site", "page", "browser", "streams")
STAGE_STATE = {"current": None, "held": False}
STAGE_LOCK = threading.Lock()
EMIT_LOCK = threading.Lock()


# ---------------------------------------------------------------------------
# Entry points
# ---------------------------------------------------------------------------


def main(argv: List[str]) -> int:
    if len(argv) < 3 or argv[1] not in ("probe", "download"):
        print("usage: extract.py probe <url> | download <spec-json>", file=sys.stderr)
        return 2

    if argv[1] == "download":
        try:
            download(json.loads(argv[2]))
            return 0
        except ExtractionError as error:
            emit({"event": "error", "message": str(error)})
            return 1

    try:
        answer, code = probe(argv[2]), 0
    except ExtractionError as error:
        answer, code = {"error": str(error)}, 1
    with STAGE_LOCK:
        CANCELLED.set()
    emit(answer)
    finish_probe()
    # Strategies that lost the race may still be winding down in daemon threads...
    os._exit(code)


def probe(url: str) -> dict:
    """Site extractors first when one claims the URL, then the page and the browser together."""
    # "No limit" is a day: waits and joins need a finite timeout.
    deadline = time.monotonic() + (PROBE_BUDGET if PROBE_BUDGET > 0 else 24 * 60 * 60)
    ensure_public(url)
    prune_info_files()
    failures: List[str] = []
    race = Race(url, deadline, failures)

    if has_site_extractor(url) is not False:
        set_stage("site", hold=True)
        # The page fetch overlaps yt-dlp's start-up; its answer is only used if yt-dlp has none...
        race.start(probe_with_sniffer)
        try:
            result = probe_with_ytdlp(url, deadline, site_only=True)
        except UnsupportedUrl:
            result = None
        except DrmProtected:
            raise
        except ExtractionError as error:
            failures.insert(0, str(error))
            result = None
        if has_formats(result):
            return finished(result)
    else:
        set_stage("page")
        race.start(probe_with_sniffer)

    result = race.first(wait=False)
    if not has_formats(result):
        if STAGE_STATE["held"]:
            set_stage("page", release=True)
        race.start(probe_with_generic)
        if not is_media_link(url):
            race.start(probe_with_browser)
        result = race.first()
    if has_formats(result):
        return finished(result)

    if time.monotonic() >= deadline and not failures:
        raise ExtractionError("The site took too long to respond.")
    raise ExtractionError(failures[0] if failures else "No playable video was found on this page.")


class Race:
    """Runs strategies side by side on daemon threads; the first one with formats wins."""

    def __init__(self, url: str, deadline: float, failures: List[str]):
        self.url = url
        self.deadline = deadline
        self.failures = failures
        self.results: "queue.Queue[Optional[dict]]" = queue.Queue()
        self.pending = 0

    def start(self, strategy: Callable[[str, float], Optional[dict]]) -> None:
        self.pending += 1
        threading.Thread(target=self._run, args=(strategy,), daemon=True).start()

    def first(self, wait: bool = True) -> Optional[dict]:
        while self.pending:
            try:
                if wait:
                    result = self.results.get(timeout=max(0.1, self.deadline - time.monotonic()))
                else:
                    result = self.results.get_nowait()
            except queue.Empty:
                return None
            self.pending -= 1
            if has_formats(result):
                return result
        return None

    def _run(self, strategy) -> None:
        result = None
        try:
            result = strategy(self.url, self.deadline)
        except UnsupportedUrl:
            pass
        except ExtractionError as error:
            self.failures.append(str(error))
        except Exception as error:  # A crashing strategy must not hide what the others find...
            print(f"{strategy.__name__} failed: {error!r}", file=sys.stderr)
        self.results.put(result)


def is_media_link(url: str) -> bool:
    return urllib.parse.urlparse(url).path.lower().endswith(MEDIA_EXTENSIONS)


def has_formats(result: Optional[dict]) -> bool:
    return bool(result and result.get("formats"))


def finished(result: dict) -> dict:
    result["formats"] = sort_formats(result["formats"])
    result.setdefault("tags", [])
    return result


def finish_probe() -> None:
    with RUNNING_LOCK:
        for process in list(RUNNING):
            kill_group(process)
    # Give a headless browser a moment to close itself rather than orphaning Chromium...
    give_up = time.monotonic() + 1.5
    for thread in threading.enumerate():
        if thread is not threading.current_thread() and thread.daemon:
            thread.join(timeout=max(0, give_up - time.monotonic()))


def kill_group(process: subprocess.Popen) -> None:
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except OSError:
        process.kill()


def remaining(deadline: float, cap: float) -> float:
    left = deadline - time.monotonic()
    if left <= 1:
        raise ExtractionError("The site took too long to respond.")
    return min(cap, left)


def set_stage(stage: str, hold: bool = False, release: bool = False) -> None:
    """Reports what the probe is doing now; stages from background work wait while one is held."""
    with STAGE_LOCK:
        if CANCELLED.is_set():
            return
        if release:
            STAGE_STATE["held"] = False
        elif STAGE_STATE["held"]:
            return
        if hold:
            STAGE_STATE["held"] = True
        if STAGE_STATE["current"] == stage:
            return
        STAGE_STATE["current"] = stage
        emit({"event": "stage", "stage": stage})


def download(spec: dict) -> None:
    fmt = spec["format"]
    out_dir = spec["out_dir"]
    basename = spec["basename"]
    os.makedirs(out_dir, exist_ok=True)

    target = fmt.get("manifest_url") or spec["url"]
    ensure_public(target)
    info_json = fmt.get("info_json")
    if info_json and os.path.isfile(info_json):
        try:
            download_with_ytdlp(target, fmt, out_dir, basename, info_json=info_json)
            return
        except ExtractionError:
            # The saved stream addresses may have expired; extracting again gets fresh ones...
            pass
    download_with_ytdlp(target, fmt, out_dir, basename)


# ---------------------------------------------------------------------------
# Strategy 1: yt-dlp
# ---------------------------------------------------------------------------


def has_site_extractor(url: str) -> Optional[bool]:
    """Whether a dedicated yt-dlp extractor claims the URL, or None when yt-dlp isn't importable."""
    if is_media_link(url):
        return False
    try:
        from yt_dlp.extractor import gen_extractor_classes  # type: ignore
    except Exception:
        return None
    return any(ie.ie_key() != "Generic" and ie.suitable(url) for ie in gen_extractor_classes())


def probe_with_generic(url: str, deadline: float) -> Optional[dict]:
    return probe_with_ytdlp(url, deadline, generic_only=True)


def probe_with_ytdlp(
    url: str, deadline: float, site_only: bool = False, generic_only: bool = False, cap: float = 60
) -> Optional[dict]:
    args = [YTDLP, "--dump-single-json", "--no-playlist", "--no-warnings", "--no-check-certificate"]
    if site_only:
        args += ["--ies", "default,-generic"]
    elif generic_only:
        args += ["--ies", "generic"]
    if COOKIES:
        args += ["--cookies", COOKIES]

    stdout, stderr, code = run_tracked(args + [url], remaining(deadline, cap))

    if code != 0:
        message = last_error_line(stderr)
        if "unsupported url" in message.lower() or "no suitable extractor" in message.lower():
            raise UnsupportedUrl(message)
        if "drm" in message.lower():
            raise DrmProtected("This video is DRM protected and can't be downloaded.")
        raise ExtractionError(message or "yt-dlp could not read this page.")

    info = json.loads(stdout)
    if info.get("_type") == "playlist":
        entries = [entry for entry in info.get("entries") or [] if entry]
        if not entries:
            return None
        info = entries[0]

    formats = formats_from_ytdlp(info)
    saved = save_info(info) if formats else None
    for fmt in formats:
        if saved:
            fmt["info_json"] = saved

    return {
        "strategy": "yt-dlp",
        "title": info.get("title") or info.get("id") or "video",
        "thumbnail": info.get("thumbnail"),
        "duration": info.get("duration"),
        "uploader": info.get("uploader") or info.get("channel"),
        "extractor": info.get("extractor_key") or info.get("extractor"),
        "webpage_url": info.get("webpage_url") or url,
        "tags": page_tags(info),
        "formats": formats,
    }


def run_tracked(args: List[str], timeout: float) -> Tuple[str, str, int]:
    """Runs a command that the probe can kill as soon as another strategy wins."""
    if CANCELLED.is_set():
        raise ExtractionError("Cancelled.")
    try:
        # Its own process group, so killing it also stops the one-file binary's unpacked child...
        process = subprocess.Popen(
            args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True
        )
    except FileNotFoundError:
        raise ExtractionError("yt-dlp is not installed on the server.")

    with RUNNING_LOCK:
        RUNNING.add(process)
    try:
        stdout, stderr = process.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        kill_group(process)
        process.communicate()
        raise ExtractionError("The site took too long to respond.")
    finally:
        with RUNNING_LOCK:
            RUNNING.discard(process)
    return stdout, stderr, process.returncode


def save_info(info: dict) -> Optional[str]:
    """Keeps yt-dlp's answer so the download can skip extracting the page a second time."""
    try:
        os.makedirs(INFO_DIR, mode=0o700, exist_ok=True)
        name = hashlib.sha1(f"{info.get('webpage_url')}{time.time()}".encode()).hexdigest()
        path = os.path.join(INFO_DIR, name + ".json")
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(info, handle)
        return path
    except (OSError, TypeError, ValueError):
        return None


def prune_info_files() -> None:
    try:
        entries = os.scandir(INFO_DIR)
    except OSError:
        return
    cutoff = time.time() - INFO_MAX_AGE
    with entries:
        for entry in entries:
            try:
                if entry.name.endswith(".json") and entry.stat().st_mtime < cutoff:
                    os.remove(entry.path)
            except OSError:
                continue


def page_tags(info: dict) -> List[str]:
    tags: List[str] = []
    for value in (info.get("tags") or []) + (info.get("categories") or []):
        tag = " ".join(str(value).lower().split())[:48]
        if tag and tag not in tags:
            tags.append(tag)
    return tags[:15]


def formats_from_ytdlp(info: dict) -> List[dict]:
    duration = info.get("duration")
    raw = info.get("formats") or ([info] if info.get("url") else [])
    raw = [f for f in raw if is_real_format(f)]

    if raw and all(f.get("has_drm") for f in raw):
        raise DrmProtected("This video is DRM protected and can't be downloaded.")
    raw = [f for f in raw if not f.get("has_drm")]

    audio = best_audio([f for f in raw if is_audio_only(f)], duration)
    videos: Dict[Tuple[int, int], dict] = {}

    candidates = [f for f in raw if not is_audio_only(f)]
    if any(height_of(f) for f in candidates):
        candidates = [f for f in candidates if height_of(f)]

    for f in candidates:
        height = height_of(f) or 0
        key = (height, high_frame_rate(f))
        if key not in videos or video_rank(f) > video_rank(videos[key]):
            videos[key] = f

    formats = []
    for (height, _), f in videos.items():
        fps = round(f.get("fps") or 0)
        muxed = has_audio(f)
        size, estimated = format_size(f, duration)
        streams = [stream_of(f, "muxed" if muxed else "video", size)]

        if not muxed and audio:
            audio_size, audio_estimated = format_size(audio, duration)
            size = add_sizes(size, audio_size)
            estimated = estimated or audio_estimated
            streams.append(stream_of(audio, "audio", audio_size))
            selector = f"{f['format_id']}+{audio['format_id']}/{f['format_id']}"
        else:
            selector = f["format_id"]

        formats.append(
            {
                "id": f"ytdlp:{selector}",
                "source": "ytdlp",
                "kind": "muxed" if muxed or audio else "video",
                "label": quality_label(height, fps),
                "height": height or None,
                "width": f.get("width"),
                "fps": f.get("fps"),
                "ext": merged_ext(f, audio if not muxed else None),
                "vcodec": short_codec(f.get("vcodec")),
                "acodec": short_codec(f.get("acodec") if muxed else (audio or {}).get("acodec")),
                "filesize": size,
                "filesize_estimated": estimated,
                "protocol": protocol_of(f),
                "ytdlp_selector": selector,
                "streams": streams if all(s for s in streams) else [],
            }
        )

    if audio:
        size, estimated = format_size(audio, duration)
        formats.append(
            {
                "id": f"ytdlp:{audio['format_id']}",
                "source": "ytdlp",
                "kind": "audio",
                "label": f"Audio {round(audio.get('abr') or audio.get('tbr') or 0)}kbps".replace(" 0kbps", ""),
                "height": None,
                "width": None,
                "fps": None,
                "ext": audio.get("ext") or "m4a",
                "vcodec": None,
                "acodec": short_codec(audio.get("acodec")),
                "filesize": size,
                "filesize_estimated": estimated,
                "protocol": protocol_of(audio),
                "ytdlp_selector": audio["format_id"],
                "streams": [s for s in [stream_of(audio, "audio", size)] if s],
            }
        )

    return formats


def is_real_format(f: dict) -> bool:
    if f.get("ext") in ("mhtml",) or "storyboard" in (f.get("format_note") or "").lower():
        return False
    return not (f.get("vcodec") == "none" and f.get("acodec") == "none")


def is_audio_only(f: dict) -> bool:
    return f.get("vcodec") == "none" and f.get("acodec") not in (None, "none")


def has_audio(f: dict) -> bool:
    acodec = f.get("acodec")
    # Generic extractors often leave codecs unknown; those streams are usually muxed...
    return acodec is None or acodec != "none"


def best_audio(candidates: List[dict], duration: Optional[float]) -> Optional[dict]:
    if not candidates:
        return None

    def rank(f: dict):
        return (
            "drc" not in str(f.get("format_id")),
            f.get("ext") == "m4a",
            protocol_of(f) == "https",
            f.get("abr") or f.get("tbr") or 0,
        )

    return max(candidates, key=rank)


def video_rank(f: dict):
    codec = (f.get("vcodec") or "").lower()
    return (
        protocol_of(f) == "https",
        codec.startswith(("avc", "h264")),
        f.get("ext") == "mp4",
        f.get("tbr") or 0,
    )


def height_of(f: dict) -> Optional[int]:
    return f.get("height") or guess_height(f.get("format_note") or f.get("format") or "")


def high_frame_rate(f: dict) -> bool:
    return (f.get("fps") or 0) > 30


def stream_of(f: dict, role: str, size: Optional[int]) -> Optional[dict]:
    if protocol_of(f) != "https" or not f.get("url"):
        return None
    return {"url": f["url"], "headers": f.get("http_headers") or {}, "role": role, "filesize": size, "ext": f.get("ext")}


def protocol_of(f: dict) -> str:
    protocol = (f.get("protocol") or "https").lower()
    if protocol in ("http", "https"):
        return "https"
    if "m3u8" in protocol:
        return "m3u8"
    if "dash" in protocol or protocol == "http_dash_segments":
        return "dash"
    return protocol


def format_size(f: dict, duration: Optional[float]) -> Tuple[Optional[int], bool]:
    if f.get("filesize"):
        return int(f["filesize"]), False
    if f.get("filesize_approx"):
        return int(f["filesize_approx"]), True
    if f.get("tbr") and duration:
        return int(f["tbr"] * 125 * duration), True
    return None, True


def add_sizes(a: Optional[int], b: Optional[int]) -> Optional[int]:
    if a is None or b is None:
        return a if b is None else b
    return a + b


def merged_ext(video: dict, audio: Optional[dict]) -> str:
    if not audio:
        return video.get("ext") or "mp4"
    if video.get("ext") == "mp4" and audio.get("ext") in ("m4a", "mp4"):
        return "mp4"
    return "mkv" if video.get("ext") not in ("mp4", "webm") else "mp4"


def short_codec(codec: Optional[str]) -> Optional[str]:
    if not codec or codec == "none":
        return None
    return codec.split(".")[0]


def quality_label(height: int, fps: int) -> str:
    if not height:
        return "Original"
    return f"{height}p{fps}" if fps and fps > 30 else f"{height}p"


def guess_height(text: str) -> Optional[int]:
    match = HEIGHT_HINT.search(text or "")
    return int(match.group(1)) if match else None


# ---------------------------------------------------------------------------
# Strategy 2: page sniffer
# ---------------------------------------------------------------------------


def probe_with_sniffer(url: str, deadline: float) -> Optional[dict]:
    if is_media_link(url):
        formats = formats_from_candidates([url], referer=url)
        if formats:
            return {
                "strategy": "direct-link",
                "title": url_basename(url),
                "thumbnail": None,
                "duration": next((f.pop("_duration") for f in formats if f.get("_duration")), None),
                "uploader": urllib.parse.urlparse(url).hostname,
                "extractor": "Generic",
                "webpage_url": url,
                "formats": [strip_private(f) for f in formats],
            }

    page, final_url = fetch_text(url, timeout=remaining(deadline, PAGE_TIMEOUT))
    candidates = media_candidates(page, final_url)
    formats = formats_from_candidates(candidates, referer=final_url) if candidates else []

    if not formats:
        embedded = probe_iframes(iframe_sources(page, final_url), deadline)
        if embedded:
            embedded["strategy"] = "iframe"
        return embedded

    return {
        "strategy": "page-sniffer",
        "title": page_title(page) or url_basename(final_url),
        "thumbnail": absolute(first_match(OG_IMAGE, page), final_url),
        "duration": next((f.pop("_duration") for f in formats if f.get("_duration")), None),
        "uploader": urllib.parse.urlparse(final_url).hostname,
        "extractor": "Generic",
        "webpage_url": final_url,
        "formats": [strip_private(f) for f in formats],
    }


def probe_iframes(iframes: List[str], deadline: float) -> Optional[dict]:
    """Embedded players, checked side by side; ads, widgets and captchas never hold a video."""
    players = [src for src in iframes if not is_noise(src)][:3]
    if not players:
        return None

    def attempt(src: str) -> Optional[dict]:
        try:
            return probe_with_ytdlp(src, deadline, cap=25)
        except ExtractionError:
            return None

    pool = ThreadPoolExecutor(max_workers=len(players))
    try:
        for embedded in pool.map(attempt, players):
            if has_formats(embedded):
                return embedded
        return None
    finally:
        pool.shutdown(wait=False)


def is_noise(url: str) -> bool:
    lowered = url.lower()
    return any(host in lowered for host in AD_HOSTS + NON_VIDEO_HOSTS)


def media_candidates(page: str, base: str) -> List[str]:
    found: List[str] = []

    for raw in MEDIA_URL.findall(page):
        found.append(unescape_url(raw))
    for raw in TAG_SRC.findall(page):
        found.append(absolute(unescape_url(raw), base))
    for tag in META_VIDEO.findall(page):
        content = first_match(META_CONTENT, tag)
        if content:
            found.append(absolute(unescape_url(content), base))
    for block in JSON_LD.findall(page):
        found.extend(json_ld_videos(block, base))

    return unique(u for u in found if u and u.startswith("http") and not u.startswith("blob:"))


def formats_from_candidates(candidates: Iterable[str], referer: str) -> List[dict]:
    headers = {"Referer": referer, "User-Agent": USER_AGENT}
    urls = [url for url in candidates if not is_noise(url)][:12]
    if not urls:
        return []
    set_stage("streams")

    def check(url: str) -> List[dict]:
        if CANCELLED.is_set():
            return []
        path = urllib.parse.urlparse(url).path.lower()
        try:
            if path.endswith(".m3u8"):
                return hls_formats(url, headers)
            if path.endswith(".mpd"):
                return dash_formats(url, headers)
            direct = direct_format(url, headers)
            return [direct] if direct else []
        except (ExtractionError, urllib.error.URLError, OSError, ET.ParseError, ValueError):
            return []

    with ThreadPoolExecutor(max_workers=min(CANDIDATE_WORKERS, len(urls))) as pool:
        formats = [fmt for found in pool.map(check, urls) for fmt in found]

    return dedupe_by(formats, lambda f: (f["label"], f["protocol"], f.get("manifest_url") or f["streams"][0]["url"]))


def hls_formats(url: str, headers: Dict[str, str]) -> List[dict]:
    playlist, final_url = fetch_text(url, headers)
    if "#EXTM3U" not in playlist:
        return []

    if "#EXT-X-STREAM-INF" not in playlist:
        duration = hls_duration(playlist)
        return [manifest_format(final_url, "m3u8", None, None, None, duration, headers)]

    variants = []
    lines = playlist.splitlines()
    for index, line in enumerate(lines):
        if not line.startswith("#EXT-X-STREAM-INF"):
            continue
        attrs = parse_m3u8_attrs(line.split(":", 1)[1])
        uri = next((l.strip() for l in lines[index + 1:] if l.strip() and not l.startswith("#")), None)
        if not uri:
            continue
        resolution = attrs.get("RESOLUTION", "")
        height = int(resolution.split("x")[1]) if "x" in resolution else None
        variants.append((height, float(attrs.get("FRAME-RATE", 0) or 0), int(attrs.get("BANDWIDTH", 0) or 0), urllib.parse.urljoin(final_url, uri)))

    duration = None
    if variants:
        try:
            media, _ = fetch_text(variants[0][3], headers)
            duration = hls_duration(media)
        except (urllib.error.URLError, OSError, ExtractionError):
            pass

    return [manifest_format(final_url, "m3u8", height, fps, bandwidth, duration, headers) for height, fps, bandwidth, _ in variants]


def dash_formats(url: str, headers: Dict[str, str]) -> List[dict]:
    manifest, final_url = fetch_text(url, headers)
    root = ET.fromstring(manifest)
    duration = iso_duration(root.get("mediaPresentationDuration"))
    audio_bandwidth = 0
    formats = []

    for rep in root.iter():
        if not rep.tag.endswith("Representation"):
            continue
        mime = (rep.get("mimeType") or "") + (rep.get("codecs") or "")
        if rep.get("height"):
            formats.append(
                manifest_format(final_url, "dash", int(rep.get("height")), float(eval_fps(rep.get("frameRate"))), int(rep.get("bandwidth") or 0), duration, headers)
            )
        elif "audio" in mime or "mp4a" in mime or "opus" in mime:
            audio_bandwidth = max(audio_bandwidth, int(rep.get("bandwidth") or 0))

    for f in formats:
        if f["filesize"] and duration and audio_bandwidth:
            f["filesize"] += int(audio_bandwidth / 8 * duration)
    return formats


def manifest_format(url, protocol, height, fps, bandwidth, duration, headers) -> dict:
    size = int(bandwidth / 8 * duration) if bandwidth and duration else None
    selector = f"bv*[height<={height}]+ba/b[height<={height}]/b" if height else "bv*+ba/b"
    return {
        "id": f"{protocol}:{height or 'auto'}:{zlib.crc32(url.encode())}",
        "source": "sniffer",
        "kind": "muxed",
        "label": quality_label(height or 0, round(fps or 0)) if height else "Adaptive",
        "height": height,
        "width": None,
        "fps": fps or None,
        "ext": "mp4",
        "vcodec": None,
        "acodec": None,
        "filesize": size,
        "filesize_estimated": True,
        "protocol": protocol,
        "manifest_url": url,
        "ytdlp_selector": selector,
        "headers": headers,
        "streams": [],
        "_duration": duration,
    }


def direct_format(url: str, headers: Dict[str, str]) -> Optional[dict]:
    ensure_public(url)
    request = urllib.request.Request(url, headers={**headers, "Range": "bytes=0-0"})
    with urllib.request.urlopen(request, timeout=HTTP_TIMEOUT) as response:
        content_type = response.headers.get("Content-Type", "")
        total = content_range_total(response.headers.get("Content-Range")) or int(response.headers.get("Content-Length") or 0) or None
        final_url = response.geturl()

    if content_type and not content_type.startswith(("video/", "application/octet-stream", "binary/")):
        return None

    height = guess_height(final_url)
    ext = os.path.splitext(urllib.parse.urlparse(final_url).path)[1].lstrip(".") or "mp4"
    return {
        "id": f"direct:{zlib.crc32(final_url.encode())}",
        "source": "sniffer",
        "kind": "muxed",
        "label": quality_label(height or 0, 0),
        "height": height,
        "width": None,
        "fps": None,
        "ext": ext,
        "vcodec": None,
        "acodec": None,
        "filesize": total,
        "filesize_estimated": total is None,
        "protocol": "https",
        "ytdlp_selector": "b",
        "streams": [{"url": final_url, "headers": headers, "role": "muxed", "filesize": total, "ext": ext}],
    }


def iframe_sources(page: str, base: str) -> List[str]:
    return unique(absolute(html.unescape(src), base) for src in IFRAME_SRC.findall(page) if not src.startswith(("about:", "javascript:")))


def json_ld_videos(block: str, base: str) -> List[str]:
    try:
        data = json.loads(block.strip())
    except ValueError:
        return []

    urls: List[str] = []
    stack = [data]
    while stack:
        node = stack.pop()
        if isinstance(node, list):
            stack.extend(node)
        elif isinstance(node, dict):
            for key in ("contentUrl", "embedUrl"):
                if isinstance(node.get(key), str):
                    urls.append(absolute(node[key], base))
            stack.extend(v for v in node.values() if isinstance(v, (dict, list)))
    return urls


# ---------------------------------------------------------------------------
# Strategy 3: headless browser (optional)
# ---------------------------------------------------------------------------


AD_HOSTS = ("doubleclick.net", "googlesyndication.com", "googleadservices.com", "adnxs.com", "exoclick.com",
            "trafficjunky", "juicyads.com", "popads.net", "taboola.com", "outbrain.com", "criteo.")
NON_VIDEO_HOSTS = ("google.com/recaptcha", "recaptcha.net", "hcaptcha.com", "challenges.cloudflare.com",
                   "googletagmanager.com", "facebook.com/plugins", "platform.twitter.com", "disqus.com",
                   "addthis.com", "sharethis.com", "accounts.google.com", "about:blank")


def probe_with_browser(url: str, deadline: float) -> Optional[dict]:
    """Loads the page in headless Chromium and records the streams its own player requests.

    This is the strategy for single-page apps whose video address is built by JavaScript at
    runtime (signed, expiring URLs that no HTML or API response contains). It clicks the usual
    play controls, waits until a stream shows up, and hands the page's cookies along so signed
    URLs keep working for the download.
    """
    try:
        from playwright.sync_api import Error as PlaywrightError  # type: ignore
        from playwright.sync_api import TimeoutError as PlaywrightTimeout  # type: ignore
        from playwright.sync_api import sync_playwright  # type: ignore
    except ImportError:
        raise ExtractionError(
            "No playable video was found on this page. Pages that build their player with JavaScript "
            "need the headless browser: run extractor/setup.sh."
        )

    captured: List[str] = []
    found = threading.Event()
    last_capture = [0.0]
    stream_types = ("mpegurl", "dash+xml", "video/")

    def interesting(request_url: str, content_type: str = "") -> bool:
        path = urllib.parse.urlparse(request_url).path.lower()
        if any(host in request_url for host in AD_HOSTS):
            return False
        return path.endswith((".m3u8", ".mpd", ".mp4", ".webm", ".m4v", ".mov")) or any(
            kind in content_type for kind in stream_types
        )

    def capture(request_url: str) -> None:
        if request_url in captured:
            return
        captured.append(request_url)
        last_capture[0] = time.monotonic()
        if urllib.parse.urlparse(request_url).path.lower().endswith((".m3u8", ".mpd")) or len(captured) >= 3:
            found.set()

    remaining(deadline, 1)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            args=["--autoplay-policy=no-user-gesture-required", "--mute-audio", "--disable-gpu", "--no-first-run"],
        )
        try:
            context = browser.new_context(user_agent=USER_AGENT, viewport={"width": 1280, "height": 800})
            page = context.new_page()
            set_stage("browser")

            def block(route):
                request = route.request
                # Stylesheets stay: without them many players never lay out a clickable play button.
                if request.resource_type in ("image", "font") or any(
                    host in request.url for host in AD_HOSTS
                ):
                    route.abort()
                else:
                    route.continue_()

            def on_request(request):
                if request.resource_type == "media" or interesting(request.url):
                    capture(request.url)

            def on_response(response):
                try:
                    content_type = (response.headers or {}).get("content-type", "").lower()
                except Exception:
                    content_type = ""
                if interesting(response.url, content_type):
                    capture(response.url)

            page.route("**/*", block)
            page.on("request", on_request)
            page.on("response", on_response)
            try:
                page.goto(url, wait_until="domcontentloaded", timeout=remaining(deadline, 20) * 1000)
            except PlaywrightTimeout:
                pass  # Slow pages often have their player ready long before the last script loads...
            except PlaywrightError as error:
                raise ExtractionError(f"Could not open the page: {str(error).splitlines()[0][:200]}")

            play = """() => {
                document.querySelectorAll('video').forEach(v => { v.muted = true; v.play().catch(() => {}); });
                const selectors = ['.vjs-big-play-button', '.jw-icon-display', '.plyr__control--overlaid', 'button[aria-label*="play" i]', '[class*="play" i]', '[aria-label*="play" i]', '[title*="play" i]', 'button[class*="start" i]', 'video'];
                for (const selector of selectors) {
                    for (const element of document.querySelectorAll(selector)) {
                        const box = element.getBoundingClientRect();
                        if (box.width > 20 && box.height > 20) { element.click(); return true; }
                    }
                }
                return false;
            }"""
            give_up = min(deadline - 3, time.monotonic() + 20)
            next_click = 0.0
            while time.monotonic() < give_up and not CANCELLED.is_set():
                if found.is_set():
                    page.wait_for_timeout(300)
                    break
                if captured and time.monotonic() - last_capture[0] > 1.5:
                    break
                if time.monotonic() >= next_click and not captured:
                    try:
                        page.evaluate(play)
                    except Exception:
                        pass
                    next_click = time.monotonic() + 2
                page.wait_for_timeout(250)

            if CANCELLED.is_set() or not captured:
                return None

            title = page.title()
            final_url = page.url
            duration = None
            try:
                duration = page.evaluate("() => { const v = document.querySelector('video'); return v && isFinite(v.duration) ? v.duration : null; }")
            except Exception:
                pass
            cookies = "; ".join(f"{c['name']}={c['value']}" for c in context.cookies())
        finally:
            browser.close()

    # Byte-range requests for the same file show up many times; keep each file once...
    streams = unique(re.sub(r"([?&])(range|bytestart|byteend)=[^&]*&?", r"\1", item).rstrip("?&") for item in captured)
    formats = formats_from_candidates(streams, referer=final_url)
    if not formats:
        return None

    for fmt in formats:
        if cookies:
            fmt.setdefault("headers", {})["Cookie"] = cookies
            for stream in fmt.get("streams") or []:
                stream.setdefault("headers", {})["Cookie"] = cookies

    return {
        "strategy": "headless-browser",
        "title": title or url_basename(final_url),
        "thumbnail": None,
        "duration": duration or next((f.pop("_duration") for f in formats if f.get("_duration")), None),
        "uploader": urllib.parse.urlparse(final_url).hostname,
        "extractor": "Browser",
        "webpage_url": final_url,
        "formats": [strip_private(f) for f in formats],
    }


# ---------------------------------------------------------------------------
# Download through yt-dlp (fragmented protocols, fallback for everything else)
# ---------------------------------------------------------------------------


def download_with_ytdlp(target: str, fmt: dict, out_dir: str, basename: str, info_json: Optional[str] = None) -> None:
    template = os.path.join(out_dir, basename + ".%(ext)s")
    fragmented = fmt.get("protocol") in ("m3u8", "dash")
    args = [
        YTDLP,
        "--no-playlist",
        "--newline",
        "--no-colors",
        "--quiet",
        "--progress",
        "--no-check-certificate",
        "--concurrent-fragments", str(max(CONNECTIONS, 16) if fragmented else CONNECTIONS),
        "--http-chunk-size", "10M",
        "--retries", "10",
        "--fragment-retries", "10",
        "--format", fmt.get("ytdlp_selector") or "bv*+ba/b",
        "--merge-output-format", "mp4/mkv",
        "--progress-template", "download:VD_PROGRESS %(info.format_id)s %(progress)j",
        "--print", "after_move:VD_FILE %(filepath)s",
        "--output", template,
    ]
    if ARIA2C:
        args += ["--downloader", "http,https:aria2c", "--downloader-args", f"aria2c:-x {min(CONNECTIONS, 16)} -s {min(CONNECTIONS, 16)} -k 1M"]
    if COOKIES:
        args += ["--cookies", COOKIES]
    for name, value in (fmt.get("headers") or {}).items():
        if name.lower() in ("referer", "origin", "cookie", "authorization"):
            args += ["--add-header", f"{name}:{value}"]
    args += ["--load-info-json", info_json] if info_json else [target]

    try:
        process = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
    except FileNotFoundError:
        raise ExtractionError("yt-dlp is not installed on the server.")

    parts: Dict[str, Tuple[int, Optional[int]]] = {}
    expected = fmt.get("filesize")
    final_path = None

    assert process.stdout is not None
    for line in process.stdout:
        line = line.strip()
        if line.startswith("VD_FILE "):
            final_path = line[len("VD_FILE "):]
        elif line.startswith("VD_PROGRESS "):
            report_progress(line, parts, expected)
        elif line.startswith("[Merger]") or line.startswith("[FixupM3u8]"):
            emit({"event": "stage", "stage": "merging"})

    stderr = process.stderr.read() if process.stderr else ""
    if process.wait() != 0 or not final_path or not os.path.exists(final_path):
        raise ExtractionError(last_error_line(stderr) or "The download failed.")

    emit({"event": "done", "path": final_path, "size": os.path.getsize(final_path)})


def report_progress(line: str, parts: Dict[str, Tuple[int, Optional[int]]], expected: Optional[int]) -> None:
    _, format_id, payload = line.split(" ", 2)
    try:
        progress = json.loads(payload)
    except ValueError:
        return

    total = progress.get("total_bytes") or progress.get("total_bytes_estimate")
    parts[format_id] = (int(progress.get("downloaded_bytes") or 0), int(total) if total else None)

    downloaded = sum(done for done, _ in parts.values())
    known_total = sum(size or 0 for _, size in parts.values())
    emit(
        {
            "event": "progress",
            "downloaded": downloaded,
            "total": max(known_total, expected or 0) or None,
            "speed": progress.get("speed"),
            "eta": progress.get("eta"),
        }
    )


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def emit(event: dict) -> None:
    with EMIT_LOCK:
        sys.stdout.write(json.dumps(event) + "\n")
        sys.stdout.flush()


def ensure_public(url: str) -> None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ExtractionError("Only http and https links are supported.")
    if ALLOW_PRIVATE:
        return

    for address in resolve(parsed.hostname):
        ip = ipaddress.ip_address(address.split("%")[0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise ExtractionError("Links to private or local network addresses are not allowed.")


@functools.lru_cache(maxsize=256)
def resolve(hostname: str) -> frozenset:
    try:
        return frozenset(info[4][0] for info in socket.getaddrinfo(hostname, None))
    except socket.gaierror:
        raise ExtractionError(f"Could not resolve {hostname}.")


def fetch_text(url: str, headers: Optional[Dict[str, str]] = None, timeout: float = HTTP_TIMEOUT) -> Tuple[str, str]:
    ensure_public(url)
    request = urllib.request.Request(url, headers=headers or {"User-Agent": USER_AGENT, "Accept-Language": "en"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read(8 * 1024 * 1024)
            charset = response.headers.get_content_charset() or "utf-8"
            return body.decode(charset, errors="replace"), response.geturl()
    except urllib.error.HTTPError as error:
        raise ExtractionError(f"The page answered with HTTP {error.code}.")
    except (urllib.error.URLError, OSError) as error:
        raise ExtractionError(f"Could not reach the page: {getattr(error, 'reason', error)}.")


def parse_m3u8_attrs(text: str) -> Dict[str, str]:
    return {key: value.strip('"') for key, value in re.findall(r'([A-Z0-9-]+)=("[^"]*"|[^,]*)', text)}


def hls_duration(playlist: str) -> Optional[float]:
    durations = [float(value) for value in re.findall(r"#EXTINF:([0-9.]+)", playlist)]
    return sum(durations) or None


def iso_duration(value: Optional[str]) -> Optional[float]:
    if not value:
        return None
    match = re.match(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?", value)
    if not match:
        return None
    days, hours, minutes, seconds = (float(group or 0) for group in match.groups())
    return days * 86400 + hours * 3600 + minutes * 60 + seconds or None


def eval_fps(value: Optional[str]) -> float:
    if not value:
        return 0
    if "/" in value:
        numerator, denominator = value.split("/", 1)
        return float(numerator) / float(denominator or 1)
    return float(value)


def content_range_total(value: Optional[str]) -> Optional[int]:
    if value and "/" in value and not value.endswith("*"):
        return int(value.rsplit("/", 1)[1])
    return None


def unescape_url(raw: str) -> str:
    url = raw.replace("\\/", "/").replace("\\u0026", "&").replace("\\u002F", "/")
    return html.unescape(url)


def absolute(url: Optional[str], base: str) -> Optional[str]:
    return urllib.parse.urljoin(base, url) if url else None


def first_match(pattern, text: str) -> Optional[str]:
    match = pattern.search(text)
    return match.group(1) if match else None


def page_title(page: str) -> Optional[str]:
    title = first_match(TITLE, page)
    return html.unescape(re.sub(r"\s+", " ", title)).strip() if title else None


def url_basename(url: str) -> str:
    return os.path.basename(urllib.parse.urlparse(url).path) or urllib.parse.urlparse(url).hostname or "video"


def unique(items: Iterable[Optional[str]]) -> List[str]:
    seen, result = set(), []
    for item in items:
        if item and item not in seen:
            seen.add(item)
            result.append(item)
    return result


def dedupe_by(items: List[dict], key) -> List[dict]:
    seen, result = set(), []
    for item in items:
        k = key(item)
        if k not in seen:
            seen.add(k)
            result.append(item)
    return result


def strip_private(f: dict) -> dict:
    return {k: v for k, v in f.items() if not k.startswith("_")}


def sort_formats(formats: List[dict]) -> List[dict]:
    kinds = {"muxed": 0, "video": 0, "audio": 1}
    return sorted(formats, key=lambda f: (kinds.get(f["kind"], 2), -(f.get("height") or 0), -(f.get("fps") or 0)))


def last_error_line(stderr: str) -> str:
    lines = [l.strip() for l in (stderr or "").splitlines() if l.strip()]
    errors = [l for l in lines if l.startswith("ERROR:")]
    line = (errors or lines or [""])[-1]
    return re.sub(r"^ERROR:\s*(\[[^\]]+\]\s*)?", "", line)[:400]


if __name__ == "__main__":
    sys.exit(main(sys.argv))
