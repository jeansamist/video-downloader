use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use laravel::model::update;
use laravel::prelude::*;
use laravel::queue::{Queueable, job};
use laravel::task;

use crate::config::downloader::Downloader;
use crate::http::handlers::api::OWNER as API_OWNER;
use crate::jobs::MakePreviews;
use crate::models::{Download, DownloadStatus};
use crate::services::extractor::{self, ExtractorFailed, MediaFormat, MediaStream};
use crate::services::transfer::{self, Progress};
use crate::services::{ffmpeg, previews};

/// Downloads the chosen format to the server, where the browser can then fetch it.
#[derive(Queueable)]
pub struct ProcessDownload {
    pub download: Download,
}

#[job(name = "downloads.process", timeout = 6.hours())]
impl ProcessDownload {
    async fn handle(self) -> laravel::Result<()> {
        let mut download = self.download;
        if download.status == DownloadStatus::Completed {
            return Ok(());
        }

        let directory = directory_for(&download);
        if let Err(error) = run(&mut download, &directory).await {
            tracing::warn!(download = download.id, %error, "download failed");
            previews::clear_directory(&download).await;

            update!(Download::query().filter(Download::id.eq(download.id)) {
                status: DownloadStatus::Failed,
                error: Some(failure_message(&error)),
                speed: None::<i64>,
            })
            .await?;
        }

        Ok(())
    }
}

/// Every download keeps its files in its own folder, named after its ID. Files fetched for API
/// clients are only passing through, so they wait in a separate area the library never lists.
pub fn directory_for(download: &Download) -> PathBuf {
    let config = laravel::config();
    let section = config.section::<Downloader>();
    let root = if download.owner == API_OWNER {
        &section.transfers
    } else {
        &section.storage
    };
    let storage = config.app.base_path.join(root);

    std::path::absolute(storage)
        .unwrap_or_default()
        .join(download.id.to_string())
}

async fn run(download: &mut Download, directory: &Path) -> laravel::Result<()> {
    let format: MediaFormat = serde_json::from_value(download.format.clone())?;
    let basename = file_stem(&download.title);
    tokio::fs::create_dir_all(directory).await?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tokio::fs::set_permissions(directory, std::fs::Permissions::from_mode(0o700)).await?;
    }

    let progress = Progress::default();
    let engine = if format.is_direct() { "rust-segmented" } else { "yt-dlp" };
    update!(download {
        status: DownloadStatus::Downloading,
        engine: engine,
        error: None::<String>
    })
    .await?;

    let (path, size) = task::select! {
        result = fetch(download, &format, directory, &basename, &progress) => result?,
        Err(error) = report(download.id, &progress) => return Err(error),
    };

    let file_name = path.file_name().map(|name| name.to_string_lossy().into_owned());
    update!(Download::query().filter(Download::id.eq(download.id)) {
        status: DownloadStatus::Completed,
        file_path: Some(path.to_string_lossy().into_owned()),
        file_name: file_name,
        file_size: Some(size as i64),
        downloaded_bytes: size as i64,
        total_bytes: Some(size as i64),
        speed: None::<i64>,
        completed_at: laravel::now(),
    })
    .await?;

    // The user deleted the download while it was running...
    let finished = Download::find(download.id).await?;
    match finished {
        None => previews::clear_directory(download).await,
        // API clients (the vault) take the file and delete it here, so previews would be wasted.
        Some(finished) if finished.owner != API_OWNER => {
            MakePreviews { download: finished }.dispatch().await?;
        }
        Some(_) => {}
    }

    Ok(())
}

/// Plain files go through the Rust range engine; anything it can't handle falls back to yt-dlp.
async fn fetch(
    download: &Download,
    format: &MediaFormat,
    directory: &Path,
    basename: &str,
    progress: &Progress,
) -> laravel::Result<(PathBuf, u64)> {
    if format.is_direct() {
        match fetch_streams(format, directory, basename, progress).await {
            Ok(file) => return Ok(file),
            Err(error) => {
                tracing::info!(download = download.id, %error, "segmented engine failed, falling back to yt-dlp");
                reset(progress);
                previews::clear_directory(download).await;
                tokio::fs::create_dir_all(directory).await?;
                update!(Download::query().filter(Download::id.eq(download.id)) { engine: Some("yt-dlp") }).await?;
            }
        }
    }

    let (path, size) = extractor::download(
        &download.source_url,
        format,
        &directory.to_string_lossy(),
        basename,
        progress,
    )
    .await?;

    Ok((PathBuf::from(path), size))
}

async fn fetch_streams(
    format: &MediaFormat,
    directory: &Path,
    basename: &str,
    progress: &Progress,
) -> laravel::Result<(PathBuf, u64)> {
    let connections = laravel::config().section::<Downloader>().connections;
    let parts: Vec<PathBuf> = format
        .streams
        .iter()
        .map(|stream| directory.join(format!("{}.part.{}", stream.role, stream_ext(stream, format))))
        .collect();

    let fetches = format.streams.iter().zip(&parts).collect::<Vec<_>>();
    task::map(fetches, 2, async |(stream, part)| {
        transfer::fetch(&stream.url, &stream.headers, part, connections, progress).await
    })
    .await?;

    let output = directory.join(format!("{basename}.{}", format.ext));

    match parts.as_slice() {
        [single] => tokio::fs::rename(single, &output).await?,
        [video, audio] => {
            progress.merging.store(true, Ordering::Relaxed);
            ffmpeg::merge(video, audio, &output).await?;
            for part in &parts {
                tokio::fs::remove_file(part).await?;
            }
        }
        _ => return Err(laravel::Error::msg("Unexpected number of streams.")),
    }

    let size = tokio::fs::metadata(&output).await?.len();

    Ok((output, size))
}

/// Writes progress to the database a few times a second until the download finishes.
async fn report(id: i64, progress: &Progress) -> laravel::Result<()> {
    let mut previous = progress.downloaded.load(Ordering::Relaxed);
    let mut speed = 0.0_f64;

    loop {
        task::sleep(750.milliseconds()).await;

        let downloaded = progress.downloaded.load(Ordering::Relaxed);
        let total = progress.total.load(Ordering::Relaxed);
        let instant = downloaded.saturating_sub(previous) as f64 / 0.75;
        speed = if speed == 0.0 {
            instant
        } else {
            speed * 0.7 + instant * 0.3
        };
        previous = downloaded;

        let status = if progress.merging.load(Ordering::Relaxed) {
            DownloadStatus::Merging
        } else {
            DownloadStatus::Downloading
        };

        update!(Download::query().filter(Download::id.eq(id)) {
            status: status,
            downloaded_bytes: downloaded as i64,
            total_bytes: (total > 0).then_some(total.max(downloaded) as i64),
            speed: Some(speed as i64),
        })
        .await?;
    }
}

fn reset(progress: &Progress) {
    progress.downloaded.store(0, Ordering::Relaxed);
    progress.total.store(0, Ordering::Relaxed);
    progress.merging.store(false, Ordering::Relaxed);
}

fn stream_ext<'a>(stream: &'a MediaStream, format: &'a MediaFormat) -> &'a str {
    stream.ext.as_deref().unwrap_or(&format.ext)
}

/// A safe, readable file name for the browser's "Save as" dialog.
pub fn file_stem(title: &str) -> String {
    let cleaned: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || " -_()[]".contains(c) {
                c
            } else {
                ' '
            }
        })
        .collect();
    let stem = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let stem: String = stem.chars().take(120).collect();

    if stem.is_empty() { "video".to_owned() } else { stem }
}

fn failure_message(error: &laravel::Error) -> String {
    match error.downcast_ref::<ExtractorFailed>() {
        Some(failure) => failure.0.clone(),
        None => error.to_string().chars().take(400).collect(),
    }
}
