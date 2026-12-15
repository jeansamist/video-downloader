use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum DownloadStatus {
    Queued,
    Downloading,
    Merging,
    Completed,
    Failed,
}

#[model]
pub struct Download {
    pub id: i64,
    #[serde(skip)]
    pub owner: String,
    pub source_url: String,
    pub title: String,
    pub thumbnail: Option<String>,
    pub extractor: Option<String>,
    pub duration: Option<f64>,
    pub format_label: String,
    pub format_ext: String,
    #[serde(skip)]
    pub format: serde_json::Value,
    #[default]
    pub status: DownloadStatus,
    #[default]
    pub downloaded_bytes: i64,
    pub total_bytes: Option<i64>,
    pub speed: Option<i64>,
    pub engine: Option<String>,
    #[serde(skip)]
    pub file_path: Option<String>,
    pub file_name: Option<String>,
    pub file_size: Option<i64>,
    pub error: Option<String>,
    pub completed_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Download {
    pub fn is_owned_by(&self, owner: &str) -> bool {
        self.owner == owner
    }

    pub fn is_active(&self) -> bool {
        matches!(
            self.status,
            DownloadStatus::Queued | DownloadStatus::Downloading | DownloadStatus::Merging
        )
    }
}

#[factory(Download)]
pub struct DownloadFactory;

impl DownloadFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Download> {
        create!(Download {
            owner: "owner-token",
            source_url: "https://videos.example.com/watch/42",
            title: fake.sentence(),
            thumbnail: None::<String>,
            extractor: "Generic",
            duration: 42.0,
            format_label: "720p",
            format_ext: "mp4",
            format: json!({ "id": "direct:1", "source": "sniffer", "kind": "muxed", "label": "720p", "ext": "mp4", "protocol": "https", "streams": [] }),
            total_bytes: None::<i64>,
            speed: None::<i64>,
            engine: None::<String>,
            file_path: None::<String>,
            file_name: None::<String>,
            file_size: None::<i64>,
            error: None::<String>,
            completed_at: None::<Timestamp>,
        })
    }

    pub fn completed(self, path: &str, name: &str) -> Self {
        let path = path.to_owned();
        let name = name.to_owned();

        self.state(move |download, _| {
            download
                .status(DownloadStatus::Completed)
                .file_path(path.clone())
                .file_name(name.clone())
                .file_size(3_i64)
        })
    }
}
