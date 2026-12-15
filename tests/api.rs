mod support;

use app::models::{Download, DownloadStatus};
use laravel::model::create;
use laravel::testing::prelude::*;
use laravel::{process, queue};

use support::probe_output;

const TOKEN: &str = "test-api-token";

fn app_without_token() -> Application {
    app::testing::configure().with_env("DOWNLOADER_API_TOKEN", "").create()
}

#[laravel::test]
async fn requests_need_the_bearer_token(app: Application) {
    app.get("/api/v1/downloads/1")
        .await
        .assert_status(401)
        .assert_json(json!({ "message": "Unauthenticated." }));
    app.get("/api/v1/downloads/1")
        .token("wrong-token")
        .await
        .assert_status(401);
}

#[laravel::test(app = app_without_token)]
async fn the_api_does_not_exist_without_a_token(app: Application) {
    app.get("/api/v1/downloads/1").token("").await.assert_not_found();
    app.post("/api/v1/probes")
        .token(TOKEN)
        .json(json!({ "url": "https://videos.example.com/watch/1" }))
        .await
        .assert_not_found();
}

#[laravel::test]
async fn probing_and_queueing_a_download(app: Application) {
    let queue = queue::fake();
    let _processes = process::fake().with("*extract.py probe *", probe_output());

    let probe = app
        .post("/api/v1/probes")
        .token(TOKEN)
        .json(json!({ "url": "https://videos.example.com/watch/1" }))
        .await;
    probe
        .assert_ok()
        .assert_json(
            json!({ "title": "Sample clip", "tags": ["music", "live"], "formats": [{ "id": "ytdlp:137+140/137" }] }),
        )
        .assert_json_missing_path("formats.0.streams");
    let probe_id = probe.json()["id"].as_str().unwrap().to_owned();

    app.post("/api/v1/downloads")
        .token(TOKEN)
        .json(json!({ "probe_id": probe_id, "format_id": "ytdlp:140" }))
        .await
        .assert_status(201)
        .assert_json(json!({ "id": 1, "status": "queued", "format_label": "Audio 128kbps" }))
        .assert_json_missing_path("tags")
        .assert_json_missing_path("owner")
        .assert_json_missing_path("file_path");

    app.assert_database_has("downloads", json!({ "id": 1, "owner": "api" }))
        .await;
    queue.assert_pushed::<app::jobs::ProcessDownload>();
}

#[laravel::test]
async fn validation_errors_are_json(app: Application) {
    let _processes = process::fake().with(
        "*extract.py probe *",
        process::result().output(r#"{"error": "Unsupported URL"}"#).exit_code(1),
    );

    app.post("/api/v1/probes")
        .token(TOKEN)
        .json(json!({ "url": "https://videos.example.com/nothing" }))
        .await
        .assert_status(422)
        .assert_json(json!({ "errors": { "url": ["Unsupported URL"] } }));
    app.post("/api/v1/downloads")
        .token(TOKEN)
        .json(json!({ "probe_id": "expired", "format_id": "x" }))
        .await
        .assert_status(422)
        .assert_json_path(
            "errors.probe_id.0",
            "This link expired. Paste it again to fetch fresh formats.",
        );
}

#[laravel::test]
async fn downloads_are_shown_served_and_deleted(app: Application) -> laravel::Result<()> {
    let directory = std::env::temp_dir().join(format!("vd-api-{}", laravel::str::uuid()));
    std::fs::create_dir_all(&directory)?;
    let path = directory.join("clip.mp4");
    std::fs::write(&path, b"abc")?;
    let download = create!(Download::factory().completed(&path.to_string_lossy(), "Clip.mp4") { owner: "api" }).await?;
    let browser = create!(Download::factory() { owner: "visitor-a" }).await?;

    app.get(format!("/api/v1/downloads/{}", download.id))
        .token(TOKEN)
        .await
        .assert_ok()
        .assert_json(json!({ "id": download.id, "status": "completed", "file_name": "Clip.mp4" }));
    app.get(format!("/api/v1/downloads/{}", browser.id))
        .token(TOKEN)
        .await
        .assert_not_found();
    app.get(format!("/api/v1/downloads/{}/file", download.id))
        .token(TOKEN)
        .await
        .assert_ok()
        .assert_download("Clip.mp4");

    app.delete(format!("/api/v1/downloads/{}", download.id))
        .token(TOKEN)
        .await
        .assert_status(204);
    app.assert_database_missing("downloads", json!({ "id": download.id }))
        .await;
    assert!(!app::jobs::process_download::directory_for(&download).exists());

    std::fs::remove_dir_all(directory)?;
    Ok(())
}

#[laravel::test]
async fn unfinished_downloads_have_no_file(app: Application) -> laravel::Result<()> {
    let download = create!(Download::factory() { owner: "api", status: DownloadStatus::Downloading }).await?;

    app.get(format!("/api/v1/downloads/{}/file", download.id))
        .token(TOKEN)
        .await
        .assert_not_found();

    Ok(())
}
