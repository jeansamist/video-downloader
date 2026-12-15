use laravel::prelude::*;
use serde::Serialize;

use crate::support::{probe_progress, visitor};

#[derive(Serialize)]
pub struct ProbeProgress {
    stage: Option<String>,
}

/// What a probe still running for this visitor is doing right now, polled by the link form.
pub async fn show(session: Session, Params(token): Params<String>) -> laravel::Result<Json<ProbeProgress>> {
    let stage = probe_progress::stage(&token, &visitor::token(&session)).await?;

    Ok(Json(ProbeProgress { stage }))
}
