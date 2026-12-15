use laravel::http::middleware::Timeout;
use laravel::prelude::*;

use crate::http::handlers::{
    api_access, download_files, download_posters, download_previews, download_retries, downloads, probe_progress,
    probes,
};

pub fn routes(route: &mut Router) {
    route.get("/", downloads::create);
    route.get("/library", downloads::index);
    route.get("/api-access", api_access::show);

    // Some sites take a while to resolve (YouTube solves a JavaScript challenge first)...
    route
        .post("/probes", probes::store)
        .middleware(Timeout::after(3.minutes()));
    route.get("/probe-progress/{token}", probe_progress::show);
    route.post("/downloads", downloads::store);
    route.delete("/downloads/{download}", downloads::destroy);
    route.get("/downloads/{download}/file", download_files::show);
    route.get("/downloads/{download}/poster", download_posters::show);
    route.get("/downloads/{download}/preview", download_previews::show);
    route.post("/downloads/{download}/retries", download_retries::store);

    route.fallback(async || laravel::abort(404));
}
