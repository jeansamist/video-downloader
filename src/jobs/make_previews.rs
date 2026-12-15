use laravel::queue::{Queueable, job};

use crate::models::Download;
use crate::services::previews;

/// Builds the poster and the hover preview of a finished download, after the file is already saveable.
#[derive(Queueable)]
pub struct MakePreviews {
    pub download: Download,
}

#[job(name = "downloads.previews", queue = "previews", timeout = 20.minutes(), tries = 1)]
impl MakePreviews {
    async fn handle(self) -> laravel::Result<()> {
        let download = self.download;
        let marker = previews::attempted_path(&download);
        if marker.parent().is_none_or(|directory| !directory.exists()) {
            return Ok(());
        }
        tokio::fs::write(&marker, b"").await?;

        if !previews::poster_path(&download).exists()
            && let Err(error) = previews::make_poster(&download).await
        {
            tracing::warn!(download = download.id, %error, "no poster");
        }
        if let Err(error) = previews::make_preview(&download).await {
            tracing::warn!(download = download.id, %error, "no preview");
        }
        Ok(())
    }
}
