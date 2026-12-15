use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use app::jobs::process_download::file_stem;
use app::services::transfer::{self, Progress, SEGMENT_SIZES};
use laravel::http::client::{self, Request};
use laravel::testing::prelude::*;

#[test]
fn files_are_split_into_inclusive_ranges() {
    assert_eq!(transfer::segments(10, 4), vec![(0, 3), (4, 7), (8, 9)]);
    assert_eq!(transfer::segments(8, 4), vec![(0, 3), (4, 7)]);
    assert_eq!(transfer::segments(0, 4), vec![]);
}

#[test]
fn segments_grow_with_the_file() {
    const MIB: u64 = 1024 * 1024;
    assert_eq!(transfer::preferred_segment_size(10 * MIB, 16), 4 * MIB);
    assert_eq!(transfer::preferred_segment_size(1024 * MIB, 16), 16 * MIB);
    assert_eq!(transfer::preferred_segment_size(10 * 1024 * MIB, 16), 32 * MIB);
}

#[test]
fn content_range_totals_are_parsed() {
    assert_eq!(transfer::range_total("bytes 0-0/1234"), Some(1234));
    assert_eq!(transfer::range_total("bytes 0-0/*"), None);
}

#[test]
fn titles_become_safe_file_names() {
    assert_eq!(file_stem("Big Buck Bunny: 60fps / 4K!"), "Big Buck Bunny 60fps 4K");
    assert_eq!(file_stem("../../etc/passwd"), "etc passwd");
    assert_eq!(file_stem("???"), "video");
}

#[laravel::test]
async fn large_files_download_over_parallel_ranges(app: Application) -> laravel::Result<()> {
    let body: Arc<String> = Arc::new(
        (0..(SEGMENT_SIZES[0] * 2 + 1234))
            .map(|i| char::from(b'a' + (i % 26) as u8))
            .collect(),
    );
    let served = body.clone();
    let http = client::fake().with("media.example.com/*", move |request: &Request| ranged(&served, request));

    let destination = std::env::temp_dir().join(format!("vd-transfer-{}.bin", laravel::str::uuid()));
    let progress = Progress::default();

    let size = transfer::fetch(
        "https://media.example.com/big.mp4",
        &HashMap::new(),
        &destination,
        4,
        &progress,
    )
    .await?;

    assert_eq!(size, body.len() as u64);
    assert_eq!(std::fs::read(&destination)?, body.as_bytes());
    assert_eq!(progress.downloaded.load(Ordering::Relaxed), body.len() as u64);
    // The 0-0 check, the accepted 4 MiB size check, then three segments...
    http.assert_sent_count(5);

    std::fs::remove_file(destination)?;
    let _ = app;
    Ok(())
}

#[laravel::test]
async fn servers_without_range_support_stream_in_one_request(app: Application) -> laravel::Result<()> {
    let http = client::fake().with("media.example.com/*", "whole file");
    let destination = std::env::temp_dir().join(format!("vd-transfer-{}.bin", laravel::str::uuid()));

    let size = transfer::fetch(
        "https://media.example.com/small.mp4",
        &HashMap::new(),
        &destination,
        4,
        &Progress::default(),
    )
    .await?;

    assert_eq!(size, 10);
    assert_eq!(std::fs::read_to_string(&destination)?, "whole file");
    http.assert_sent_count(1);

    std::fs::remove_file(destination)?;
    let _ = app;
    Ok(())
}

#[laravel::test]
async fn hosts_that_cap_request_sizes_get_smaller_segments(app: Application) -> laravel::Result<()> {
    let cap = SEGMENT_SIZES[1] as usize;
    let body: Arc<String> = Arc::new((0..cap * 3).map(|i| char::from(b'a' + (i % 26) as u8)).collect());
    let served = body.clone();
    let http = client::fake().with("media.example.com/*", move |request: &Request| {
        let (start, end) = requested(request, served.len());
        if end - start + 1 > cap {
            client::response().status(403)
        } else {
            ranged(&served, request)
        }
    });
    let destination = std::env::temp_dir().join(format!("vd-transfer-{}.bin", laravel::str::uuid()));

    let size = transfer::fetch(
        "https://media.example.com/capped.mp4",
        &HashMap::new(),
        &destination,
        4,
        &Progress::default(),
    )
    .await?;

    assert_eq!(size, body.len() as u64);
    assert_eq!(std::fs::read(&destination)?, body.as_bytes());
    // The 0-0 check, a refused 4 MiB try, an accepted 1 MiB try, then three 1 MiB segments...
    http.assert_sent_count(6);

    std::fs::remove_file(destination)?;
    let _ = app;
    Ok(())
}

fn ranged(body: &str, request: &Request) -> client::FakeResponse {
    let (start, end) = requested(request, body.len());

    client::response()
        .status(206)
        .header("content-range", &format!("bytes {start}-{end}/{}", body.len()))
        .body(body[start..=end].to_owned())
}

fn requested(request: &Request, len: usize) -> (usize, usize) {
    let range = request.header("range").unwrap_or("bytes=0-");
    let (start, end) = range.trim_start_matches("bytes=").split_once('-').unwrap();

    (
        start.parse().unwrap(),
        end.parse().map_or(len - 1, |end: usize| end.min(len - 1)),
    )
}
