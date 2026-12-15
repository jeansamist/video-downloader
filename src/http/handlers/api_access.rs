use laravel::inertia::{self, Page, props};

use crate::config::downloader::Downloader;

/// Explains how companion apps connect. The token itself never leaves the server.
pub async fn show() -> laravel::Result<Page> {
    let config = laravel::config();
    let token = config.section::<Downloader>().api_token();
    let hint = token.map(|token| {
        let tail: String = token
            .chars()
            .rev()
            .take(4)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        format!("••••••••{tail}")
    });

    Ok(inertia::render(
        "ApiAccess/Show",
        props! {
            enabled => token.is_some(),
            token_hint => hint,
            base_url => format!("{}/api/v1", config.app.url.trim_end_matches('/')),
        },
    ))
}
