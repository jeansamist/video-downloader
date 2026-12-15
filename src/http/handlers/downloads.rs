use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::models::Download;
use crate::services::downloads;
use crate::support::visitor;

#[laravel::input]
#[validate(anyone)]
pub struct NewDownload {
    #[validate(required, max_length(64))]
    pub probe_id: String,
    #[validate(required, max_length(512))]
    pub format_id: String,
}

#[laravel::query]
pub struct Tracking {
    pub download: Option<i64>,
}

/// The library: everything this visitor downloaded, newest first.
pub async fn index(session: Session) -> laravel::Result<Page> {
    let downloads = Download::query()
        .filter(Download::owner.eq(visitor::token(&session)))
        .order_by(Download::id.desc())
        .limit(100)
        .get()
        .await?;

    Ok(inertia::render("Downloads/Index", props! { downloads }))
}

/// The start page. After queueing, it follows that one download until it's ready to save.
pub async fn create(session: Session, Query(tracking): Query<Tracking>) -> laravel::Result<Page> {
    let owner = visitor::token(&session);
    let current = match tracking.download {
        Some(id) => {
            Download::query()
                .filter(Download::id.eq(id) & Download::owner.eq(&owner))
                .first()
                .await?
        }
        None => None,
    };
    let recent = Download::query()
        .filter(Download::owner.eq(&owner))
        .order_by(Download::id.desc())
        .limit(3)
        .get()
        .await?;

    Ok(inertia::render("Downloads/Create", props! { current, recent }))
}

pub async fn store(session: Session, Valid(input): Valid<NewDownload>) -> laravel::Result<Redirect> {
    let download = downloads::start(&visitor::token(&session), &input.probe_id, &input.format_id).await?;

    Ok(Redirect::to(format!("/?download={}", download.id)))
}

pub async fn destroy(session: Session, download: Download) -> laravel::Result<Redirect> {
    laravel::abort_unless(download.is_owned_by(&visitor::token(&session)), 404)?;

    downloads::remove(download).await?;

    Ok(Redirect::back().with("status", "Download removed."))
}
