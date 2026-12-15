use laravel::config::Section;

#[derive(Debug, Clone, Section)]
pub struct Downloader {
    /// The Python interpreter that runs the extractor.
    #[env("DOWNLOADER_PYTHON", default = "python3")]
    pub python: String,

    /// The extractor script, relative to the application's base path.
    #[env("DOWNLOADER_EXTRACTOR", default = "extractor/extract.py")]
    pub extractor: String,

    /// Where finished files are kept, relative to the application's base path.
    #[env("DOWNLOADER_STORAGE", default = "storage/app/downloads")]
    pub storage: String,

    /// Where files fetched for API clients (the vault) wait to be collected, apart from the library.
    #[env("DOWNLOADER_TRANSFERS", default = "storage/app/transfers")]
    pub transfers: String,

    /// Parallel connections per file for segmented and fragmented downloads.
    #[env("DOWNLOADER_CONNECTIONS", default = 16)]
    pub connections: usize,

    /// The ffmpeg binary used to merge separate video and audio streams.
    #[env("DOWNLOADER_FFMPEG", default = "ffmpeg")]
    pub ffmpeg: String,

    /// Allows links to private network addresses, for local testing only.
    #[env("DOWNLOADER_ALLOW_PRIVATE_HOSTS", default = false)]
    pub allow_private_hosts: bool,

    /// Finished and failed downloads are cleared after this many days; 0 keeps them forever.
    #[env("DOWNLOADER_KEEP_DAYS", default = 7)]
    pub keep_days: u32,

    /// The bearer token that the companion apps send to `/api/v1`. The API is off without one.
    #[env("DOWNLOADER_API_TOKEN")]
    pub api_token: Option<String>,
}

impl Downloader {
    pub fn api_token(&self) -> Option<&str> {
        self.api_token
            .as_deref()
            .map(str::trim)
            .filter(|token| !token.is_empty())
    }
}
