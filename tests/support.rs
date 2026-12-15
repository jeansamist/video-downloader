#![allow(dead_code)]

use laravel::testing::prelude::*;

pub const OWNER: &str = "visitor-a";

/// A session that identifies the test visitor, as `support::visitor::token` stores it.
pub fn visitor(owner: &str) -> serde_json::Value {
    json!({ "downloads": { "owner": owner } })
}

pub fn probe_output() -> String {
    json!({
        "strategy": "yt-dlp",
        "title": "Sample clip",
        "thumbnail": "https://img.example.com/clip.jpg",
        "duration": 12.5,
        "uploader": "Example",
        "extractor": "Generic",
        "webpage_url": "https://videos.example.com/watch/1",
        "tags": ["music", "live"],
        "formats": [
            {
                "id": "ytdlp:137+140/137",
                "source": "ytdlp",
                "kind": "muxed",
                "label": "1080p",
                "height": 1080,
                "width": 1920,
                "fps": 30,
                "ext": "mp4",
                "vcodec": "avc1",
                "acodec": "mp4a",
                "filesize": 1000,
                "filesize_estimated": false,
                "protocol": "https",
                "ytdlp_selector": "137+140/137",
                "streams": [
                    { "url": "https://media.example.com/v.mp4", "headers": {}, "role": "video", "filesize": 900, "ext": "mp4" },
                    { "url": "https://media.example.com/a.m4a", "headers": {}, "role": "audio", "filesize": 100, "ext": "m4a" }
                ]
            },
            {
                "id": "ytdlp:140",
                "source": "ytdlp",
                "kind": "audio",
                "label": "Audio 128kbps",
                "height": null,
                "width": null,
                "fps": null,
                "ext": "m4a",
                "vcodec": null,
                "acodec": "mp4a",
                "filesize": 100,
                "filesize_estimated": true,
                "protocol": "m3u8",
                "ytdlp_selector": "140",
                "streams": []
            }
        ]
    })
    .to_string()
}
