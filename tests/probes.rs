mod support;

use laravel::process;
use laravel::testing::prelude::*;

use support::{OWNER, probe_output, visitor};

#[laravel::test]
async fn a_link_resolves_into_formats_with_sizes(app: Application) {
    let processes = process::fake()
        .with("*extract.py probe *", probe_output())
        .prevent_stray_processes();

    app.post("/probes")
        .with_session(visitor(OWNER))
        .json(json!({ "url": "https://videos.example.com/watch/1" }))
        .await
        .assert_ok()
        .assert_json(json!({
            "title": "Sample clip",
            "formats": [
                { "label": "1080p", "filesize": 1000, "engine": "rust-segmented" },
                { "label": "Audio 128kbps", "filesize_estimated": true, "engine": "yt-dlp" },
            ],
        }))
        .assert_json_missing_path("formats.0.streams")
        .assert_json_missing_path("formats.0.ytdlp_selector");

    processes.assert_ran("python3 -I extractor/extract.py probe https://videos.example.com/watch/1");
}

#[laravel::test]
async fn extractor_failures_are_shown_on_the_link_field(app: Application) {
    let _processes = process::fake().with(
        "*extract.py probe *",
        process::result()
            .output(r#"{"error": "This video is DRM protected and can't be downloaded."}"#)
            .exit_code(1),
    );

    app.post("/probes")
        .json(json!({ "url": "https://videos.example.com/protected" }))
        .await
        .assert_invalid_messages(&[("url", "DRM protected")]);
}

#[laravel::test]
async fn links_must_be_web_urls(app: Application) {
    let processes = process::fake();

    app.post("/probes")
        .json(json!({ "url": "file:///etc/passwd" }))
        .await
        .assert_invalid(&["url"]);

    processes.assert_nothing_ran();
}
