use laravel::http::middleware::Timeout;
use laravel::prelude::*;

use crate::http::handlers::api::{download_files, downloads, probes};
use crate::http::middleware::require_api_token;

/// Served under `/api/v1` (see `src/app.rs`).
pub fn routes(route: &mut Router) {
    route.middleware(require_api_token).group(|route| {
        route
            .post("/probes", probes::store)
            .middleware(Timeout::after(3.minutes()));
        route.post("/downloads", downloads::store);
        route.get("/downloads/{download}", downloads::show);
        route.delete("/downloads/{download}", downloads::destroy);
        route.get("/downloads/{download}/file", download_files::show);
    });
}
