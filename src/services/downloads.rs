use laravel::http::File;
use laravel::model::create;
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::invalid;
use serde::Serialize;

use crate::config::downloader::Downloader;
use crate::jobs::{MakePreviews, ProcessDownload};
use crate::models::{Download, DownloadStatus};
use crate::services::extractor::{self, ExtractorFailed, MediaFormat};
use crate::services::previews;
use crate::support::{probe_cache, probe_progress};

/// What a client needs to choose a format. Stream URLs and request headers stay on the server.
#[derive(Serialize)]
pub struct ProbeResult {
    id: String,
    url: String,
    strategy: String,
    title: String,
    thumbnail: Option<String>,
    duration: Option<f64>,
    uploader: Option<String>,
    extractor: Option<String>,
    tags: Vec<String>,
    formats: Vec<FormatOption>,
}

#[derive(Serialize)]
pub struct FormatOption {
    id: String,
    kind: String,
    label: String,
    height: Option<u32>,
    fps: Option<f64>,
    ext: String,
    vcodec: Option<String>,
    acodec: Option<String>,
    filesize: Option<u64>,
    filesize_estimated: bool,
    protocol: String,
    engine: &'static str,
}

/// Reads a page and remembers what it found for a couple of hours, so the owner can pick a format.
/// With a progress token, each stage the extractor reports can be polled while the owner waits.
pub async fn probe(owner: &str, url: &str, progress: Option<&str>) -> laravel::Result<ProbeResult> {
    let url = url.trim().to_owned();
    let outcome = extractor::probe(&url, |stage| {
        let (token, owner) = (progress.map(str::to_owned), owner.to_owned());
        async move {
            if let Some(token) = token
                && let Err(error) = probe_progress::record(&token, &owner, &stage).await
            {
                tracing::debug!(%error, "could not record probe progress");
            }
        }
    })
    .await;
    if let Some(token) = progress {
        let _ = probe_progress::forget(token).await;
    }

    let probe = match outcome {
        Ok(probe) => probe,
        Err(error) => match error.downcast_ref::<ExtractorFailed>() {
            Some(failure) => invalid!(url => failure.0.clone()),
            None => return Err(error),
        },
    };

    let id = probe_cache::remember(owner, &url, &probe).await?;

    Ok(ProbeResult {
        id,
        url,
        strategy: probe.strategy,
        title: probe.title,
        thumbnail: probe.thumbnail,
        duration: probe.duration,
        uploader: probe.uploader,
        extractor: probe.extractor,
        tags: probe.tags,
        formats: probe.formats.into_iter().map(FormatOption::from).collect(),
    })
}

/// Queues the chosen format of an earlier probe.
pub async fn start(owner: &str, probe_id: &str, format_id: &str) -> laravel::Result<Download> {
    let Some(entry) = probe_cache::recall(probe_id, owner).await? else {
        invalid!(probe_id => "This link expired. Paste it again to fetch fresh formats.");
    };
    let Some(format) = entry.probe.formats.iter().find(|format| format.id == format_id) else {
        invalid!(format_id => "Choose one of the available formats.");
    };

    // The same link and quality again reuses the file instead of storing a second copy.
    if let Some(existing) = reusable(owner, &entry.url, &format.label, &format.ext).await? {
        return Ok(existing);
    }

    let download = create!(Download {
        owner: owner,
        source_url: &entry.url,
        title: entry.probe.title.chars().take(500).collect::<String>(),
        thumbnail: entry.probe.thumbnail.clone(),
        extractor: entry.probe.extractor.clone(),
        duration: entry.probe.duration,
        format_label: &format.label,
        format_ext: &format.ext,
        format: serde_json::to_value(format)?,
        total_bytes: format.filesize.map(|size| size as i64),
        speed: None::<i64>,
        engine: None::<String>,
        file_path: None::<String>,
        file_name: None::<String>,
        file_size: None::<i64>,
        error: None::<String>,
        completed_at: None::<Timestamp>,
    })
    .await?;

    ProcessDownload {
        download: download.clone(),
    }
    .dispatch()
    .await?;

    Ok(download)
}

async fn reusable(owner: &str, url: &str, label: &str, ext: &str) -> laravel::Result<Option<Download>> {
    let candidates = Download::query()
        .filter(Download::owner.eq(owner))
        .filter(Download::source_url.eq(url))
        .filter(Download::format_label.eq(label))
        .filter(Download::format_ext.eq(ext))
        .filter(Download::status.ne(DownloadStatus::Failed))
        .latest(Download::id)
        .get()
        .await?;

    Ok(candidates.into_iter().find(|download| {
        download.is_active()
            || download
                .file_path
                .as_deref()
                .is_some_and(|path| std::path::Path::new(path).exists())
    }))
}

/// Deletes the record and its files. A running job notices the missing row and cleans up after itself.
pub async fn remove(download: Download) -> laravel::Result<()> {
    download.clone().delete().await?;
    previews::clear_directory(&download).await;
    Ok(())
}

/// Clears finished and failed downloads older than the configured number of days.
pub async fn prune() -> laravel::Result<()> {
    prune_transfers().await?;
    let days = laravel::config().section::<Downloader>().keep_days;
    if days == 0 {
        return Ok(());
    }

    let cutoff = laravel::now() - (i64::from(days) * 24).hours();
    let stale = Download::query()
        .filter(Download::status.is_in([DownloadStatus::Completed, DownloadStatus::Failed]))
        .filter(Download::updated_at.lt(cutoff))
        .get()
        .await?;
    for download in stale {
        remove(download).await?;
    }
    Ok(())
}

/// API clients collect their file within seconds and then delete it. One left for an hour was
/// abandoned (the client crashed or gave up), so it goes.
pub async fn prune_transfers() -> laravel::Result<()> {
    let abandoned = Download::query()
        .filter(Download::owner.eq(crate::http::handlers::api::OWNER))
        .filter(Download::status.is_in([DownloadStatus::Completed, DownloadStatus::Failed]))
        .filter(Download::updated_at.lt(laravel::now() - 1.hours()))
        .get()
        .await?;
    for download in abandoned {
        remove(download).await?;
    }
    Ok(())
}

/// The finished file, named for the "Save as" dialog. Anything unfinished is a 404.
pub fn file(download: Download) -> laravel::Result<File> {
    laravel::abort_unless(download.status == DownloadStatus::Completed, 404)?;

    let path = download.file_path.or_abort(404)?;
    let name = download
        .file_name
        .unwrap_or_else(|| format!("video.{}", download.format_ext));

    Ok(File::download(path).name(name))
}

/// The poster made from the video itself. The previews job makes it, never the request.
pub async fn poster(download: Download) -> laravel::Result<File> {
    let path = previews::poster_path(&download);
    finished_preview(download, path).await
}

/// The short silent overview played on hover.
pub async fn preview(download: Download) -> laravel::Result<File> {
    let path = previews::preview_path(&download);
    finished_preview(download, path).await
}

/// Serves a file the previews job made. Downloads finished before previews existed get the job
/// queued on first request, and a 404 until it's done.
async fn finished_preview(download: Download, path: std::path::PathBuf) -> laravel::Result<File> {
    laravel::abort_unless(download.status == DownloadStatus::Completed, 404)?;

    if !path.exists() {
        let marker = previews::attempted_path(&download);
        if !marker.exists() {
            // The marker goes down now, so the poster and preview requests queue one job between them...
            let _ = tokio::fs::write(&marker, b"").await;
            MakePreviews { download }.dispatch().await?;
        }
        return Err(laravel::abort(404));
    }
    Ok(File::new(path))
}

impl From<MediaFormat> for FormatOption {
    fn from(format: MediaFormat) -> Self {
        Self {
            engine: if format.is_direct() { "rust-segmented" } else { "yt-dlp" },
            id: format.id,
            kind: format.kind,
            label: format.label,
            height: format.height,
            fps: format.fps,
            ext: format.ext,
            vcodec: format.vcodec,
            acodec: format.acodec,
            filesize: format.filesize,
            filesize_estimated: format.filesize_estimated,
            protocol: format.protocol,
        }
    }
}
