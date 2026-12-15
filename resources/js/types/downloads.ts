export type DownloadStatus = 'queued' | 'downloading' | 'merging' | 'completed' | 'failed';

export interface Download {
    id: number;
    source_url: string;
    title: string;
    thumbnail: string | null;
    extractor: string | null;
    duration: number | null;
    format_label: string;
    format_ext: string;
    status: DownloadStatus;
    downloaded_bytes: number;
    total_bytes: number | null;
    speed: number | null;
    engine: string | null;
    file_name: string | null;
    file_size: number | null;
    error: string | null;
    completed_at: string | null;
    created_at: string;
}

export type FormatKind = 'muxed' | 'video' | 'audio';
export type Engine = 'rust-segmented' | 'yt-dlp';

export interface FormatOption {
    id: string;
    kind: FormatKind;
    label: string;
    height: number | null;
    fps: number | null;
    ext: string;
    vcodec: string | null;
    acodec: string | null;
    filesize: number | null;
    filesize_estimated: boolean;
    protocol: string;
    engine: Engine;
}

export interface ProbeResult {
    id: string;
    url: string;
    strategy: string;
    title: string;
    thumbnail: string | null;
    duration: number | null;
    uploader: string | null;
    extractor: string | null;
    formats: FormatOption[];
}
