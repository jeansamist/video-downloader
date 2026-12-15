use laravel::prelude::*;

use crate::services::downloads::{self, ProbeResult};
use crate::support::visitor;

#[laravel::input]
#[validate(anyone)]
pub struct NewProbe {
    #[validate(required, url, max_length(4096))]
    pub url: String,
}

pub async fn store(session: Session, Valid(input): Valid<NewProbe>) -> laravel::Result<Json<ProbeResult>> {
    let probe = downloads::probe(&visitor::token(&session), &input.url).await?;

    Ok(Json(probe))
}
