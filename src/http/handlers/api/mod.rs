//! The token-protected JSON API that companion apps (such as the media vault) use.

pub mod download_files;
pub mod downloads;
pub mod probes;

/// Every API client shares one owner, separate from browser visitors.
pub const OWNER: &str = "api";
