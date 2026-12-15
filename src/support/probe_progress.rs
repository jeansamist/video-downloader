use laravel::cache;
use laravel::prelude::*;
use serde::{Deserialize, Serialize};

/// The stage a running probe last reported, keyed by a token the browser picked when it asked.
#[derive(Debug, Serialize, Deserialize)]
struct ProbeProgress {
    owner: String,
    stage: String,
}

pub async fn record(token: &str, owner: &str, stage: &str) -> laravel::Result<()> {
    let progress = ProbeProgress {
        owner: owner.to_owned(),
        stage: stage.to_owned(),
    };

    cache::put(&key(token), progress, 5.minutes()).await
}

pub async fn stage(token: &str, owner: &str) -> laravel::Result<Option<String>> {
    let progress: Option<ProbeProgress> = cache::get(&key(token)).await?;

    Ok(progress
        .filter(|progress| progress.owner == owner)
        .map(|progress| progress.stage))
}

pub async fn forget(token: &str) -> laravel::Result<()> {
    cache::forget(&key(token)).await?;
    Ok(())
}

fn key(token: &str) -> String {
    format!("probe-progress:{token}")
}
