use std::collections::HashMap;
use std::sync::atomic::Ordering;

use laravel::prelude::*;
use laravel::process::{OutputKind, Process};
use laravel::stream::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::config::downloader::Downloader;
use crate::services::transfer::Progress;

/// What the extractor found behind a page URL.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Probe {
    pub strategy: String,
    pub title: String,
    pub thumbnail: Option<String>,
    pub duration: Option<f64>,
    pub uploader: Option<String>,
    pub extractor: Option<String>,
    pub webpage_url: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub formats: Vec<MediaFormat>,
}

/// One downloadable rendition: a resolution, an audio track, or an adaptive manifest.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MediaFormat {
    pub id: String,
    pub source: String,
    pub kind: String,
    pub label: String,
    pub height: Option<u32>,
    pub width: Option<u32>,
    pub fps: Option<f64>,
    pub ext: String,
    pub vcodec: Option<String>,
    pub acodec: Option<String>,
    pub filesize: Option<u64>,
    #[serde(default)]
    pub filesize_estimated: bool,
    pub protocol: String,
    pub ytdlp_selector: Option<String>,
    pub manifest_url: Option<String>,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub streams: Vec<MediaStream>,
    /// yt-dlp's saved answer from the probe, so the download doesn't extract the page again.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub info_json: Option<String>,
}

/// A plain HTTP(S) file that the Rust engine can fetch with parallel range requests.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MediaStream {
    pub url: String,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    pub role: String,
    pub filesize: Option<u64>,
    pub ext: Option<String>,
}

impl MediaFormat {
    /// Whether every stream is a plain file, so no fragments or manifests need assembling.
    pub fn is_direct(&self) -> bool {
        self.protocol == "https" && !self.streams.is_empty()
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "event", rename_all = "snake_case")]
enum Event {
    Progress { downloaded: u64, total: Option<u64> },
    Stage { stage: String },
    Done { path: String, size: u64 },
    Error { message: String },
}

/// The extractor's own explanation of why a page couldn't be read, safe to show users.
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct ExtractorFailed(pub String);

/// Reads a page, calling `on_stage` with each stage the extractor reports as it works.
pub async fn probe<F, Stage>(url: &str, mut on_stage: F) -> laravel::Result<Probe>
where
    F: FnMut(String) -> Stage,
    Stage: Future<Output = ()>,
{
    let config = laravel::config().section::<Downloader>().clone();

    let mut process = command(&config, ["probe", url]).timeout(3.minutes()).start()?;
    let mut chunks = process.chunks();
    let mut buffer = String::new();
    let mut answer = String::new();

    while let Some(output) = chunks.next().await {
        if output.kind() != OutputKind::Stdout {
            continue;
        }
        buffer.push_str(&output.text());

        while let Some(newline) = buffer.find('\n') {
            let line: String = buffer.drain(..=newline).collect();
            match serde_json::from_str::<Event>(line.trim()) {
                Ok(Event::Stage { stage }) => on_stage(stage).await,
                _ if !line.trim().is_empty() => answer = line,
                _ => {}
            }
        }
    }
    if !buffer.trim().is_empty() {
        answer = buffer;
    }

    let result = process.wait().await?;
    let output: serde_json::Value = serde_json::from_str(answer.trim())
        .map_err(|_| ExtractorFailed(fallback_message(result.error_output().as_ref())))?;

    if let Some(message) = output.get("error").and_then(|error| error.as_str()) {
        return Err(ExtractorFailed(message.to_owned()).into());
    }

    Ok(serde_json::from_value(output)?)
}

/// Downloads a format through yt-dlp, which assembles HLS/DASH fragments and merges tracks.
pub async fn download(
    url: &str,
    format: &MediaFormat,
    directory: &str,
    basename: &str,
    progress: &Progress,
) -> laravel::Result<(String, u64)> {
    let config = laravel::config().section::<Downloader>().clone();
    let spec = json!({ "url": url, "format": format, "out_dir": directory, "basename": basename }).to_string();

    let mut process = command(&config, ["download", spec.as_str()])
        .env("VD_CONNECTIONS", config.connections.to_string())
        .forever()
        .idle_timeout(5.minutes())
        .start()?;

    let mut chunks = process.chunks();
    let mut buffer = String::new();
    let mut finished = None;
    let mut failure = None;

    while let Some(output) = chunks.next().await {
        buffer.push_str(&output.text());

        while let Some(newline) = buffer.find('\n') {
            let line: String = buffer.drain(..=newline).collect();
            match serde_json::from_str::<Event>(line.trim()) {
                Ok(Event::Progress { downloaded, total }) => {
                    progress.downloaded.store(downloaded, Ordering::Relaxed);
                    progress.total.store(total.unwrap_or(0), Ordering::Relaxed);
                }
                Ok(Event::Stage { stage }) if stage == "merging" => progress.merging.store(true, Ordering::Relaxed),
                Ok(Event::Done { path, size }) => finished = Some((path, size)),
                Ok(Event::Error { message }) => failure = Some(message),
                _ => {}
            }
        }
    }

    let result = process.wait().await?;

    match (finished, failure) {
        (Some(done), _) => Ok(done),
        (None, Some(message)) => Err(ExtractorFailed(message).into()),
        (None, None) => Err(ExtractorFailed(fallback_message(result.error_output().as_ref())).into()),
    }
}

fn command<'a>(config: &'a Downloader, args: impl IntoIterator<Item = &'a str>) -> Process {
    let mut argv = vec![config.python.as_str(), "-I", config.extractor.as_str()];
    argv.extend(args);

    Process::new(argv).env(
        "VD_ALLOW_PRIVATE_HOSTS",
        if config.allow_private_hosts { "1" } else { "0" },
    )
}

fn fallback_message(stderr: &str) -> String {
    stderr
        .lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .map(|line| line.trim().chars().take(300).collect())
        .unwrap_or_else(|| "The extractor could not read this page.".to_owned())
}
