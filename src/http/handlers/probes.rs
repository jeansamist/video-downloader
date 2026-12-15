use laravel::prelude::*;

use crate::services::downloads::{self, ProbeResult};
use crate::support::visitor;

#[laravel::input]
#[validate(anyone)]
pub struct NewProbe {
    #[validate(required, url, max_length(4096))]
    pub url: String,
    /// A token the browser picked, so it can follow this probe's progress while it waits.
    #[validate(uuid)]
    pub progress: Option<String>,
}

pub async fn store(session: Session, Valid(input): Valid<NewProbe>) -> laravel::Result<Json<ProbeResult>> {
    let probe = downloads::probe(&visitor::token(&session), &input.url, input.progress.as_deref()).await?;

    Ok(Json(probe))
}
