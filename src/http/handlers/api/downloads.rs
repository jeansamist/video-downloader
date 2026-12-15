use laravel::http::{Created, NoContent};
use laravel::prelude::*;

use super::OWNER;
use crate::http::handlers::downloads::NewDownload;
use crate::models::Download;
use crate::services::downloads;

pub async fn store(Valid(input): Valid<NewDownload>) -> laravel::Result<Created<Download>> {
    Ok(Created(
        downloads::start(OWNER, &input.probe_id, &input.format_id).await?,
    ))
}

pub async fn show(download: Download) -> laravel::Result<Json<Download>> {
    laravel::abort_unless(download.is_owned_by(OWNER), 404)?;

    Ok(Json(download))
}

pub async fn destroy(download: Download) -> laravel::Result<NoContent> {
    laravel::abort_unless(download.is_owned_by(OWNER), 404)?;

    downloads::remove(download).await?;

    Ok(NoContent)
}
