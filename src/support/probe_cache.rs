use laravel::cache;
use laravel::prelude::*;
use serde::{Deserialize, Serialize};

use crate::services::extractor::Probe;

/// A probe result kept on the server, so the browser only ever sends back IDs, never stream URLs.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CachedProbe {
    pub owner: String,
    pub url: String,
    pub probe: Probe,
}

pub async fn remember(owner: &str, url: &str, probe: &Probe) -> laravel::Result<String> {
    let id = laravel::str::uuid7().to_string();
    let entry = CachedProbe {
        owner: owner.to_owned(),
        url: url.to_owned(),
        probe: probe.clone(),
    };

    cache::put(&key(&id), entry, 2.hours()).await?;

    Ok(id)
}

pub async fn recall(id: &str, owner: &str) -> laravel::Result<Option<CachedProbe>> {
    let entry: Option<CachedProbe> = cache::get(&key(id)).await?;

    Ok(entry.filter(|entry| entry.owner == owner))
}

fn key(id: &str) -> String {
    format!("probes:{id}")
}
