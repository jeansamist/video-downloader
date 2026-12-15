mod support;

use app::jobs::ProcessDownload;
use app::models::{Download, DownloadStatus};
use laravel::model::create;
use laravel::testing::prelude::*;
use laravel::{process, queue};

use support::{OWNER, probe_output, visitor};

#[laravel::test]
async fn visitors_only_see_their_own_downloads(app: Application) -> laravel::Result<()> {
    create!(Download::factory() { owner: OWNER, title: "Mine" }).await?;
    create!(Download::factory() { owner: "someone-else", title: "Theirs" }).await?;

    app.get("/library")
        .with_session(visitor(OWNER))
        .await
        .assert_ok()
        .assert_inertia()
        .component("Downloads/Index")
        .has_count("downloads", 1)
        .equals("downloads.0.title", "Mine")
        .missing("downloads.0.owner")
        .missing("downloads.0.file_path");

    Ok(())
}

#[laravel::test]
async fn choosing_a_format_queues_the_server_download(app: Application) {
    let queue = queue::fake();
    let _processes = process::fake().with("*extract.py probe *", probe_output());

    let probe = app
        .post("/probes")
        .with_session(visitor(OWNER))
        .json(json!({ "url": "https://videos.example.com/watch/1" }))
        .await;
    let probe_id = probe.json()["id"].as_str().unwrap().to_owned();

    app.post("/downloads")
        .with_session(visitor(OWNER))
        .form([("probe_id", probe_id.as_str()), ("format_id", "ytdlp:137+140/137")])
        .await
        .assert_redirect_to("/?download=1");

    app.assert_database_has(
        "downloads",
        json!({ "owner": OWNER, "title": "Sample clip", "format_label": "1080p", "status": "queued", "total_bytes": 1000 }),
    )
    .await;
    queue.assert_pushed_where::<ProcessDownload>(|job| job.download.format_ext == "mp4");
}

#[laravel::test]
async fn the_start_page_follows_the_download_it_just_queued(app: Application) -> laravel::Result<()> {
    let mine = create!(Download::factory() { owner: OWNER, title: "Mine" }).await?;
    let theirs = create!(Download::factory() { owner: "someone-else" }).await?;

    app.get(format!("/?download={}", mine.id))
        .with_session(visitor(OWNER))
        .await
        .assert_inertia()
        .component("Downloads/Create")
        .equals("current.title", "Mine")
        .has_count("recent", 1);

    app.get(format!("/?download={}", theirs.id))
        .with_session(visitor(OWNER))
        .await
        .assert_inertia()
        .equals("current", json!(null));

    Ok(())
}

#[laravel::test]
async fn the_api_page_never_shows_the_whole_token(app: Application) {
    app.get("/api-access")
        .await
        .assert_inertia()
        .component("ApiAccess/Show")
        .equals("enabled", true)
        .equals("token_hint", "••••••••oken");
}

#[laravel::test]
async fn another_visitor_cannot_use_a_probe(app: Application) {
    let queue = queue::fake();
    let _processes = process::fake().with("*extract.py probe *", probe_output());

    let probe = app
        .post("/probes")
        .with_session(visitor(OWNER))
        .json(json!({ "url": "https://videos.example.com/watch/1" }))
        .await;
    let probe_id = probe.json()["id"].as_str().unwrap().to_owned();

    app.post("/downloads")
        .with_session(visitor("someone-else"))
        .form([("probe_id", probe_id.as_str()), ("format_id", "ytdlp:140")])
        .await
        .assert_invalid(&["probe_id"]);

    queue.assert_nothing_pushed();
}

#[laravel::test]
async fn finished_files_are_served_only_to_their_owner(app: Application) -> laravel::Result<()> {
    let directory = std::env::temp_dir().join(format!("vd-test-{}", laravel::str::uuid()));
    std::fs::create_dir_all(&directory)?;
    let path = directory.join("clip.mp4");
    std::fs::write(&path, b"abc")?;

    let download =
        create!(Download::factory().completed(&path.to_string_lossy(), "Sample clip.mp4") { owner: OWNER }).await?;
    let url = format!("/downloads/{}/file", download.id);

    app.get(&url)
        .with_session(visitor("someone-else"))
        .await
        .assert_not_found();
    app.get(&url)
        .with_session(visitor(OWNER))
        .await
        .assert_ok()
        .assert_download("Sample clip.mp4");

    std::fs::remove_dir_all(directory)?;
    Ok(())
}

#[laravel::test]
async fn unfinished_downloads_have_no_file(app: Application) -> laravel::Result<()> {
    let download = create!(Download::factory() { owner: OWNER }).await?;

    app.get(format!("/downloads/{}/file", download.id))
        .with_session(visitor(OWNER))
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn failed_downloads_can_be_retried(app: Application) -> laravel::Result<()> {
    let queue = queue::fake();
    let download =
        create!(Download::factory() { owner: OWNER, status: DownloadStatus::Failed, error: "HTTP 403" }).await?;

    app.post(format!("/downloads/{}/retries", download.id))
        .with_session(visitor(OWNER))
        .await
        .assert_redirect_to("/");

    app.assert_database_has(
        "downloads",
        json!({ "id": download.id, "status": "queued", "error": null }),
    )
    .await;
    queue.assert_pushed::<ProcessDownload>();

    Ok(())
}

#[laravel::test]
async fn downloads_can_be_removed_by_their_owner(app: Application) -> laravel::Result<()> {
    let download = create!(Download::factory() { owner: OWNER }).await?;
    let url = format!("/downloads/{}", download.id);

    app.delete(&url)
        .with_session(visitor("someone-else"))
        .await
        .assert_not_found();
    app.delete(&url)
        .with_session(visitor(OWNER))
        .await
        .assert_redirect_to("/");

    app.assert_database_missing("downloads", json!({ "id": download.id }))
        .await;

    Ok(())
}
