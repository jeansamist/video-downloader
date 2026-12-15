use std::path::PathBuf;

use crate::jobs::process_download;
use crate::models::Download;
use crate::services::ffmpeg;

/// Posters and hover previews sit beside the video, so deleting a download removes them too.
pub fn poster_path(download: &Download) -> PathBuf {
    process_download::directory_for(download).join("poster.jpg")
}

pub fn preview_path(download: &Download) -> PathBuf {
    process_download::directory_for(download).join("preview.mp4")
}

/// Marks that previews were attempted, so a video ffmpeg can't read isn't retried on every hover.
pub fn attempted_path(download: &Download) -> PathBuf {
    process_download::directory_for(download).join(".previews")
}

/// Deletes only what the download itself wrote, then the folder if that left it empty, so
/// anything else someone put in the folder survives.
pub async fn clear_directory(download: &Download) {
    let directory = process_download::directory_for(download);
    let mut owned = vec![poster_path(download), preview_path(download), attempted_path(download)];
    owned.push(preview_path(download).with_extension("part"));
    if let Some(file) = &download.file_path {
        owned.push(PathBuf::from(file));
    }
    let stem = process_download::file_stem(&download.title);
    if let Ok(mut entries) = tokio::fs::read_dir(&directory).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.contains(".part") || name.ends_with(".ytdl") || name.starts_with(&stem) {
                owned.push(entry.path());
            }
        }
    }
    for path in owned {
        let _ = tokio::fs::remove_file(path).await;
    }
    let _ = tokio::fs::remove_dir(directory).await;
}

pub async fn make_poster(download: &Download) -> laravel::Result<PathBuf> {
    let source = video_path(download)?;
    let output = poster_path(download);
    let at = download.duration.map_or(1.0, |length| (length * 0.15).min(60.0));

    // Some containers can't seek near the start, so a frame from the very beginning is the fallback.
    if ffmpeg::poster(&source, &output, at).await.is_err() || !output.exists() {
        ffmpeg::poster(&source, &output, 0.0).await?;
    }
    Ok(output)
}

pub async fn make_preview(download: &Download) -> laravel::Result<PathBuf> {
    let source = video_path(download)?;
    let output = preview_path(download);
    let partial = output.with_extension("part");

    ffmpeg::preview(&source, &partial, download.duration).await?;
    tokio::fs::rename(&partial, &output).await?;
    Ok(output)
}

fn video_path(download: &Download) -> laravel::Result<PathBuf> {
    download
        .file_path
        .as_deref()
        .map(PathBuf::from)
        .ok_or_else(|| laravel::Error::msg("The download has no file yet."))
}
