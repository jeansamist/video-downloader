//! The Rust download engine: parallel HTTP range requests into a preallocated file.

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use laravel::http::client::{self, PendingRequest};
use laravel::prelude::*;
use laravel::stream::TryStreamExt;
use laravel::task;
use tokio::fs::{File, OpenOptions};
use tokio::io::{AsyncSeekExt, AsyncWriteExt, SeekFrom};

/// Segment sizes to try, largest first: some hosts cap a single request (YouTube's media
/// servers refuse ranges above about 1 MiB for some streams), so the engine settles on the
/// largest size the server accepts...
pub const SEGMENT_SIZES: [u64; 3] = [4 * 1024 * 1024, 1024 * 1024, 256 * 1024];
/// Big files get bigger segments, so each connection makes a few long requests rather than
/// hundreds of short ones...
const MAX_SEGMENT_SIZE: u64 = 32 * 1024 * 1024;
const SEGMENT_ATTEMPTS: u32 = 5;
const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/// Counters shared between a running download and whatever reports its progress.
#[derive(Debug, Default)]
pub struct Progress {
    pub downloaded: AtomicU64,
    pub total: AtomicU64,
    pub merging: AtomicBool,
}

impl Progress {
    pub fn add_total(&self, bytes: u64) {
        self.total.fetch_add(bytes, Ordering::Relaxed);
    }

    fn add_downloaded(&self, bytes: u64) {
        self.downloaded.fetch_add(bytes, Ordering::Relaxed);
    }
}

/// Downloads `url` into `destination`, splitting it into ranges fetched over `connections`
/// parallel connections when the server supports them, and returns the file's size.
pub async fn fetch(
    url: &str,
    headers: &HashMap<String, String>,
    destination: &Path,
    connections: usize,
    progress: &Progress,
) -> laravel::Result<u64> {
    let response = request(url, headers).header("range", "bytes=0-0").stream().await?;
    let status = response.status().as_u16();

    if status == 206
        && let Some(total) = response.header("content-range").and_then(range_total)
    {
        drop(response);
        progress.add_total(total);
        fetch_segments(url, headers, destination, total, connections, progress).await?;

        return Ok(total);
    }

    if status != 200 {
        return Err(laravel::Error::msg(format!(
            "The media server answered with HTTP {status}."
        )));
    }

    // The server ignored the range header, so this response already carries the whole file...
    let total = response.header("content-length").and_then(|value| value.parse().ok());
    progress.add_total(total.unwrap_or(0));

    let mut file = File::create(destination).await?;
    let mut chunks = response.chunks();
    let mut written = 0;

    while let Some(chunk) = chunks.try_next().await? {
        file.write_all(&chunk).await?;
        written += chunk.len() as u64;
        progress.add_downloaded(chunk.len() as u64);
    }
    file.flush().await?;

    Ok(written)
}

/// Splits `0..total` into inclusive byte ranges of at most `size` bytes.
pub fn segments(total: u64, size: u64) -> Vec<(u64, u64)> {
    (0..total)
        .step_by(size as usize)
        .map(|start| (start, (start + size).min(total) - 1))
        .collect()
}

/// Reads the complete length from a `Content-Range: bytes 0-0/1234` header.
pub fn range_total(value: &str) -> Option<u64> {
    value.rsplit_once('/')?.1.trim().parse().ok()
}

async fn fetch_segments(
    url: &str,
    headers: &HashMap<String, String>,
    destination: &Path,
    total: u64,
    connections: usize,
    progress: &Progress,
) -> laravel::Result<()> {
    let size = segment_size(url, headers, total, connections).await?;
    File::create(destination).await?.set_len(total).await?;

    task::map(segments(total, size), connections.max(1), async |(start, end)| {
        fetch_segment(url, headers, destination, start, end, progress).await
    })
    .await?;

    Ok(())
}

/// The segment size worth aiming for: about four segments per connection, within 4–32 MiB.
pub fn preferred_segment_size(total: u64, connections: usize) -> u64 {
    let per_connection = total / (connections.max(1) as u64 * 4);
    per_connection.clamp(SEGMENT_SIZES[0], MAX_SEGMENT_SIZE)
}

/// The largest segment size, up to the preferred one, that the server serves in one request.
async fn segment_size(
    url: &str,
    headers: &HashMap<String, String>,
    total: u64,
    connections: usize,
) -> laravel::Result<u64> {
    let preferred = preferred_segment_size(total, connections);
    let larger = (preferred > SEGMENT_SIZES[0]).then_some(preferred);

    for size in larger.into_iter().chain(SEGMENT_SIZES) {
        let end = size.min(total) - 1;
        let response = request(url, headers)
            .header("range", format!("bytes=0-{end}"))
            .stream()
            .await?;
        if response.status().as_u16() == 206 {
            return Ok(size);
        }
    }

    Err(laravel::Error::msg("The media server refused every range size."))
}

async fn fetch_segment(
    url: &str,
    headers: &HashMap<String, String>,
    destination: &Path,
    start: u64,
    end: u64,
    progress: &Progress,
) -> laravel::Result<()> {
    let mut offset = start;
    let mut attempt = 1;

    loop {
        match write_range(url, headers, destination, &mut offset, end, progress).await {
            Ok(()) => return Ok(()),
            Err(error) if attempt >= SEGMENT_ATTEMPTS => return Err(error),
            Err(error) => {
                tracing::debug!(%error, attempt, offset, "retrying segment");
                task::sleep((500 * 2_i64.pow(attempt)).milliseconds()).await;
                attempt += 1;
            }
        }
    }
}

/// Streams bytes `offset..=end` into place, advancing `offset` so a retry resumes mid-segment.
async fn write_range(
    url: &str,
    headers: &HashMap<String, String>,
    destination: &Path,
    offset: &mut u64,
    end: u64,
    progress: &Progress,
) -> laravel::Result<()> {
    let response = request(url, headers)
        .header("range", format!("bytes={offset}-{end}"))
        .stream()
        .await?;

    if response.status().as_u16() != 206 {
        return Err(laravel::Error::msg(format!(
            "Expected a partial response for bytes {offset}-{end}, got HTTP {}.",
            response.status().as_u16()
        )));
    }

    let mut file = OpenOptions::new().write(true).open(destination).await?;
    file.seek(SeekFrom::Start(*offset)).await?;

    let mut chunks = response.chunks();
    while let Some(chunk) = chunks.try_next().await? {
        let remaining = (end + 1 - *offset) as usize;
        let chunk = &chunk[..chunk.len().min(remaining)];

        file.write_all(chunk).await?;
        *offset += chunk.len() as u64;
        progress.add_downloaded(chunk.len() as u64);

        if *offset > end {
            break;
        }
    }
    file.flush().await?;

    if *offset <= end {
        return Err(laravel::Error::msg(
            "The connection closed before the segment finished.",
        ));
    }

    Ok(())
}

fn request(url: &str, headers: &HashMap<String, String>) -> PendingRequest {
    let mut request = client::get(url)
        .user_agent(USER_AGENT)
        .timeout(30.seconds())
        .header("accept", "*/*")
        .header("accept-encoding", "identity");

    for (name, value) in headers {
        if !name.eq_ignore_ascii_case("range") && !name.eq_ignore_ascii_case("accept-encoding") {
            request = request.header(name, value);
        }
    }

    request
}
