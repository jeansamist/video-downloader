mod support;

use app::jobs::{MakePreviews, process_download};
use app::models::Download;
use app::services::{ffmpeg, previews};
use laravel::model::create;
use laravel::testing::prelude::*;
use laravel::{process, queue};

use support::{OWNER, visitor};

#[laravel::test]
async fn previews_are_cut_from_the_finished_video(app: Application) -> laravel::Result<()> {
    let processes = process::fake();
    let video = std::env::temp_dir().join(format!("vd-preview-{}.mp4", laravel::str::uuid()));
    let download = create!(Download::factory().completed(&video.to_string_lossy(), "clip.mp4") { owner: OWNER, duration: Some(600.0) }).await?;
    let directory = process_download::directory_for(&download);
    std::fs::create_dir_all(&directory)?;

    app.job(MakePreviews {
        download: download.clone(),
    })
    .await
    .assert_succeeded();

    let ran = |needle: &'static str| move |process: &process::Invocation| process.command().contains(needle);
    processes
        .assert_ran_where(ran("-ss 60.00 -i "))
        .assert_ran_where(ran("/poster.jpg"))
        .assert_ran_where(ran("concat=n=6:v=1:a=0"));
    assert!(previews::attempted_path(&download).exists());
    std::fs::remove_dir_all(directory)?;
    Ok(())
}

#[laravel::test]
async fn hovering_an_older_download_queues_its_preview(app: Application) -> laravel::Result<()> {
    let queue = queue::fake();
    let download = create!(Download::factory().completed("/missing/clip.mp4", "clip.mp4") { owner: OWNER }).await?;

    app.get(format!("/downloads/{}/preview", download.id))
        .with_session(visitor(OWNER))
        .await
        .assert_not_found();

    queue.assert_pushed::<MakePreviews>();
    Ok(())
}

#[laravel::test]
async fn posters_are_private_and_only_for_finished_videos(app: Application) -> laravel::Result<()> {
    let running = create!(Download::factory() { owner: OWNER }).await?;
    let finished = create!(Download::factory().completed("/missing/clip.mp4", "clip.mp4") { owner: OWNER }).await?;

    app.get(format!("/downloads/{}/poster", running.id))
        .with_session(visitor(OWNER))
        .await
        .assert_not_found();
    app.get(format!("/downloads/{}/poster", finished.id))
        .with_session(visitor("someone-else"))
        .await
        .assert_not_found();
    Ok(())
}

#[laravel::test]
async fn a_missing_poster_is_queued_instead_of_made_during_the_request(app: Application) -> laravel::Result<()> {
    let queue = queue::fake();
    let processes = process::fake();
    let download = create!(Download::factory().completed("/missing/clip.mp4", "clip.mp4") { owner: OWNER }).await?;
    let directory = process_download::directory_for(&download);
    std::fs::create_dir_all(&directory)?;

    for path in ["poster", "preview"] {
        app.get(format!("/downloads/{}/{path}", download.id))
            .with_session(visitor(OWNER))
            .await
            .assert_not_found();
    }

    processes.assert_nothing_ran();
    queue.assert_pushed_times::<MakePreviews>(1);
    queue.assert_pushed_where::<MakePreviews>(|job| job.queue() == "previews");
    std::fs::remove_dir_all(directory)?;
    Ok(())
}

#[test]
fn previews_sample_the_whole_video() {
    assert_eq!(ffmpeg::clip_starts(None), vec![0.0]);
    assert_eq!(ffmpeg::clip_starts(Some(12.0)), vec![0.0]);

    let starts = ffmpeg::clip_starts(Some(1000.0));
    assert_eq!(starts.len(), 6);
    assert_eq!((starts[0], starts[5]), (50.0, 900.0));
}
