use app::jobs::{ProcessDownload, process_download};
use app::models::{Download, DownloadStatus};
use laravel::http::client;
use laravel::model::create;
use laravel::process;
use laravel::testing::prelude::*;

// Both cases share one test because each fresh database numbers its first download 1,
// and every download's files live in a folder named after its ID...
#[laravel::test]
async fn the_job_downloads_direct_files_and_records_failures(app: Application) -> laravel::Result<()> {
    let _http = client::fake().with(
        "media.example.com/*",
        client::response()
            .status(206)
            .header("content-range", "bytes 0-9/10")
            .body("0123456789"),
    );
    let direct = json!({
        "id": "direct:1", "source": "sniffer", "kind": "muxed", "label": "720p", "ext": "mp4", "protocol": "https",
        "filesize": 10, "streams": [{ "url": "https://media.example.com/clip.mp4", "role": "muxed", "ext": "mp4" }],
    });
    let download = create!(Download::factory() { title: "My clip: part 1", format: direct }).await?;

    app.job(ProcessDownload {
        download: download.clone(),
    })
    .await
    .assert_succeeded();

    let finished = Download::find_or_fail(download.id).await?;
    assert_eq!(finished.status, DownloadStatus::Completed);
    assert_eq!(finished.engine.as_deref(), Some("rust-segmented"));
    assert_eq!(finished.file_name.as_deref(), Some("My clip part 1.mp4"));
    assert_eq!(finished.file_size, Some(10));
    assert_eq!(
        std::fs::read_to_string(finished.file_path.as_deref().unwrap())?,
        "0123456789"
    );
    std::fs::remove_dir_all(process_download::directory_for(&finished))?;

    let _processes = process::fake().with(
        "*extract.py download *",
        process::result()
            .output("{\"event\": \"error\", \"message\": \"HTTP Error 403: Forbidden\"}\n")
            .exit_code(1),
    );
    let hls = json!({ "id": "m3u8:720", "source": "sniffer", "kind": "muxed", "label": "720p", "ext": "mp4", "protocol": "m3u8", "manifest_url": "https://media.example.com/master.m3u8" });
    let download = create!(Download::factory() { format: hls }).await?;

    app.job(ProcessDownload {
        download: download.clone(),
    })
    .await
    .assert_succeeded();

    let failed = Download::find_or_fail(download.id).await?;
    assert_eq!(failed.status, DownloadStatus::Failed);
    assert_eq!(failed.error.as_deref(), Some("HTTP Error 403: Forbidden"));
    assert!(!process_download::directory_for(&failed).exists());

    Ok(())
}
