use laravel::model::update;
use laravel::prelude::*;

use crate::jobs::ProcessDownload;
use crate::models::{Download, DownloadStatus};
use crate::support::visitor;

pub async fn store(session: Session, mut download: Download) -> laravel::Result<Redirect> {
    laravel::abort_unless(download.is_owned_by(&visitor::token(&session)), 404)?;
    laravel::abort_unless(download.status == DownloadStatus::Failed, 404)?;

    update!(download {
        status: DownloadStatus::Queued,
        downloaded_bytes: 0,
        speed: None::<i64>,
        error: None::<String>,
    })
    .await?;

    ProcessDownload { download }.dispatch().await?;

    Ok(Redirect::back().with("status", "Retrying the download."))
}
