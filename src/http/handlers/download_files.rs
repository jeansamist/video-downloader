use laravel::http::File;
use laravel::prelude::*;

use crate::models::Download;
use crate::services::downloads;
use crate::support::visitor;

/// The second hop: the browser saves the file the server already downloaded.
pub async fn show(session: Session, download: Download) -> laravel::Result<File> {
    laravel::abort_unless(download.is_owned_by(&visitor::token(&session)), 404)?;

    downloads::file(download)
}
