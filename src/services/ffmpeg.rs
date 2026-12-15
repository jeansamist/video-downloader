use std::path::Path;

use laravel::prelude::*;
use laravel::process::Process;

use crate::config::downloader::Downloader;

/// Muxes separate video and audio tracks into one file without re-encoding.
pub async fn merge(video: &Path, audio: &Path, output: &Path) -> laravel::Result<()> {
    let ffmpeg = laravel::config().section::<Downloader>().ffmpeg.clone();
    let mut args = vec![
        ffmpeg,
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-y".into(),
    ];

    for input in [video, audio] {
        args.extend(["-i".into(), input.to_string_lossy().into_owned()]);
    }
    args.extend(["-map", "0:v:0", "-map", "1:a:0", "-c", "copy"].map(String::from));

    if output.extension().is_some_and(|ext| ext == "mp4") {
        args.extend(["-movflags".into(), "+faststart".into()]);
    }
    args.push(output.to_string_lossy().into_owned());

    Process::new(args)
        .timeout(30.minutes())
        .run()
        .await?
        .ensure_successful()?;

    Ok(())
}

/// One still frame, a little way in so it isn't a black intro card.
pub async fn poster(input: &Path, output: &Path, at: f64) -> laravel::Result<()> {
    let mut args = base_args();
    args.extend(["-ss".into(), format!("{at:.2}"), "-i".into(), path(input)]);
    args.extend(["-frames:v", "1", "-vf", SCALE, "-q:v", "3"].map(String::from));
    args.push(path(output));
    run(args, 1.minutes()).await
}

/// A silent, small overview: short clips spread across the video, joined end to end.
pub async fn preview(input: &Path, output: &Path, duration: Option<f64>) -> laravel::Result<()> {
    let mut args = base_args();
    let clips = clip_starts(duration);
    for start in &clips {
        args.extend([
            "-ss".into(),
            format!("{start:.2}"),
            "-t".into(),
            format!("{CLIP_SECONDS}"),
        ]);
        args.extend(["-i".into(), path(input)]);
    }

    let mut graph: Vec<String> = (0..clips.len())
        .map(|index| format!("[{index}:v:0]{SCALE},fps=24,setsar=1,format=yuv420p[v{index}]"))
        .collect();
    let inputs: String = (0..clips.len()).map(|index| format!("[v{index}]")).collect();
    graph.push(format!("{inputs}concat=n={}:v=1:a=0[out]", clips.len()));

    args.extend(["-filter_complex".into(), graph.join(";")]);
    args.extend(
        [
            "-map",
            "[out]",
            "-an",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "30",
            "-threads",
            "2",
            "-movflags",
            "+faststart",
        ]
        .map(String::from),
    );
    args.extend(["-f".into(), "mp4".into(), path(output)]);
    run(args, 10.minutes()).await
}

const SCALE: &str = "scale=w='trunc(min(480,iw)/2)*2':h=-2";
const CLIP_SECONDS: f64 = 1.6;
const CLIPS: usize = 6;

/// Where each clip starts. Short or unknown-length videos get a single clip from the start.
pub fn clip_starts(duration: Option<f64>) -> Vec<f64> {
    match duration {
        Some(length) if length > CLIP_SECONDS * CLIPS as f64 * 2.0 => (0..CLIPS)
            .map(|index| length * (0.05 + 0.85 * index as f64 / (CLIPS - 1) as f64))
            .collect(),
        _ => vec![0.0],
    }
}

fn base_args() -> Vec<String> {
    let ffmpeg = laravel::config().section::<Downloader>().ffmpeg.clone();
    vec![
        ffmpeg,
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-y".into(),
    ]
}

fn path(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

async fn run(args: Vec<String>, timeout: laravel::time::Span) -> laravel::Result<()> {
    Process::new(args).timeout(timeout).run().await?.ensure_successful()?;
    Ok(())
}
