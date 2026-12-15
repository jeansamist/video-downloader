# Video Downloader

Paste a link from almost any site, pick a resolution and file size, and the server downloads it
first; the browser then saves the finished file. Built with Laravel for Rust, Inertia + React and
a Python extractor (yt-dlp, a page sniffer, and a headless browser for pages whose player is
built by JavaScript).

## Requirements

Rust, Node.js, Python 3, `ffmpeg` and `yt-dlp` (macOS: `brew install ffmpeg yt-dlp`).

## Setup and run

```bash
npm run setup   # .env, app key, packages, database, headless browser
npm run dev     # http://localhost:8000 (server, queue, scheduler, Vite)
```

## How it works

- **Probe** – the extractor tries yt-dlp's site extractors when one claims the link; otherwise it
  reads the page's own markup, yt-dlp's generic extractor and a headless browser that clicks play
  and captures the real stream URLs (HLS, DASH or files) side by side. The form shows the stage it's at.
- **Download** – plain files use a parallel range engine in Rust; streams go through yt-dlp.
  Separate video and audio tracks are joined with ffmpeg, never re-encoded.
- **Library** – each finished video gets a poster frame (shown before the site's thumbnail) and a
  short silent preview that plays on hover, both made by a job on the `previews` queue.
- **Storage** – asking again for the same link and quality reuses the file. Finished and failed
  downloads are cleared after `DOWNLOADER_KEEP_DAYS` days (7 by default; 0 keeps them).

## API (for the media vault)

Set `DOWNLOADER_API_TOKEN` to turn on the bearer-token API under `/api/v1` (see the API page in
the app). Files fetched through the API wait in a private folder (`DOWNLOADER_TRANSFERS`), never
appear in the library, and are deleted as soon as the client collects them, or after an hour.

## Development

`cargo test`, `cargo clippy --all-targets`, `npm run types:check`, `npm run check`.
