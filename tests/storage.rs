mod support;

use app::jobs::process_download;
use app::models::{Download, DownloadStatus};
use app::services::downloads;
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use laravel::{process, queue};

use support::{OWNER, probe_output, visitor};

#[laravel::test]
async fn the_same_link_and_quality_reuses_the_download(app: Application) -> laravel::Result<()> {
    let _queue = queue::fake();
    let _processes = process::fake().with("*extract.py probe *", probe_output());

    for _ in 0..2 {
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
    }

    assert_eq!(Download::query().count().await?, 1);
    Ok(())
}

#[laravel::test]
async fn removing_a_download_leaves_other_files_in_its_folder(app: Application) -> laravel::Result<()> {
    let download = create!(Download::factory() { owner: OWNER }).await?;
    let directory = process_download::directory_for(&download);
    std::fs::create_dir_all(&directory)?;
    let video = directory.join("clip.mp4");
    std::fs::write(&video, b"video")?;
    std::fs::write(directory.join("poster.jpg"), b"jpeg")?;
    let someone_elses = directory.join("My own video.mp4");
    std::fs::write(&someone_elses, b"keep me")?;
    update!(Download::query().filter(Download::id.eq(download.id)) {
        status: DownloadStatus::Completed,
        file_path: Some(video.to_string_lossy().into_owned()),
    })
    .await?;

    app.delete(format!("/downloads/{}", download.id))
        .with_session(visitor(OWNER))
        .await
        .assert_redirect();

    assert!(!video.exists() && !directory.join("poster.jpg").exists());
    assert!(someone_elses.exists());
    std::fs::remove_dir_all(directory)?;
    Ok(())
}

#[laravel::test]
async fn old_finished_downloads_are_cleared(app: Application) -> laravel::Result<()> {
    let _ = &app;
    let old = create!(Download::factory() { status: DownloadStatus::Completed }).await?;
    let recent = create!(Download::factory() { status: DownloadStatus::Completed }).await?;
    let running = create!(Download::factory() { status: DownloadStatus::Downloading }).await?;
    let long_ago = laravel::now() - (30 * 24).hours();
    for id in [old.id, running.id] {
        update!(Download::query().filter(Download::id.eq(id)) { updated_at: long_ago.clone() }).await?;
    }

    downloads::prune().await?;

    assert!(Download::find(old.id).await?.is_none());
    assert!(Download::find(recent.id).await?.is_some());
    assert!(
        Download::find(running.id).await?.is_some(),
        "running downloads are never cleared"
    );
    Ok(())
}
