use laravel::prelude::*;

use super::OWNER;
use crate::http::handlers::probes::NewProbe;
use crate::services::downloads::{self, ProbeResult};

pub async fn store(Valid(input): Valid<NewProbe>) -> laravel::Result<Json<ProbeResult>> {
    Ok(Json(downloads::probe(OWNER, &input.url, None).await?))
}
