mod support;

use app::support::probe_progress;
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

#[laravel::test]
async fn stages_reported_before_the_result_are_followed_then_cleared(app: Application) {
    let token = "0193f3a4-5b6c-7d8e-9f00-112233445566";
    let output = format!(
        "{}\n{}\n{}\n",
        r#"{"event": "stage", "stage": "site"}"#,
        r#"{"event": "stage", "stage": "streams"}"#,
        probe_output()
    );
    let _processes = process::fake()
        .with("*extract.py probe *", output)
        .prevent_stray_processes();

    app.post("/probes")
        .with_session(visitor(OWNER))
        .json(json!({ "url": "https://videos.example.com/watch/1", "progress": token }))
        .await
        .assert_ok()
        .assert_json(json!({ "title": "Sample clip" }));

    app.get(format!("/probe-progress/{token}"))
        .with_session(visitor(OWNER))
        .await
        .assert_ok()
        .assert_exact_json(json!({ "stage": null }));
}

#[laravel::test]
async fn a_running_probe_shows_its_stage_to_its_owner_only(app: Application) -> laravel::Result<()> {
    let token = "0193f3a4-5b6c-7d8e-9f00-665544332211";
    probe_progress::record(token, OWNER, "browser").await?;

    app.get(format!("/probe-progress/{token}"))
        .with_session(visitor(OWNER))
        .await
        .assert_ok()
        .assert_exact_json(json!({ "stage": "browser" }));
    app.get(format!("/probe-progress/{token}"))
        .with_session(visitor("someone-else"))
        .await
        .assert_exact_json(json!({ "stage": null }));
    Ok(())
}
