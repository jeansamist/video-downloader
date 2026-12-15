use laravel::http::File;

use super::OWNER;
use crate::models::Download;
use crate::services::downloads;

pub async fn show(download: Download) -> laravel::Result<File> {
    laravel::abort_unless(download.is_owned_by(OWNER), 404)?;

    downloads::file(download)
}
