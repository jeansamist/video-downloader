use laravel::http::File;
use laravel::prelude::*;

use crate::models::Download;
use crate::services::downloads;
use crate::support::visitor;

pub async fn show(session: Session, download: Download) -> laravel::Result<File> {
    laravel::abort_unless(download.is_owned_by(&visitor::token(&session)), 404)?;

    downloads::preview(download).await
}
