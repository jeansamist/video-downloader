use laravel::http::{Next, StatusCode, middleware};
use laravel::prelude::*;
use serde_json::json;
use subtle::ConstantTimeEq;

use crate::config::downloader::Downloader;

/// Lets a request through only with `Authorization: Bearer <DOWNLOADER_API_TOKEN>`.
/// Without a configured token the API doesn't exist, so every route is a 404.
#[middleware]
pub async fn require_api_token(request: Request, next: Next) -> laravel::Result<Response> {
    let config = laravel::config().section::<Downloader>().clone();
    let expected = config.api_token().or_abort(404)?;
    let given = request.bearer_token().unwrap_or_default();

    if !bool::from(given.as_bytes().ct_eq(expected.as_bytes())) {
        return Ok((StatusCode::UNAUTHORIZED, Json(json!({ "message": "Unauthenticated." }))).into_response());
    }

    Ok(next.run(request).await)
}
