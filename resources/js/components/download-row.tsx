import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { formatBytes, formatEta, percentOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Download, DownloadStatus } from '@/types/downloads';
import { router } from '@inertiajs/react';
import { CircleAlertIcon, CircleCheckIcon, HardDriveDownloadIcon, RotateCcwIcon } from 'lucide-react';
import type { ComponentProps } from 'react';

const STATUS: Record<DownloadStatus, { label: string; className: string }> = {
    queued: { label: 'Waiting', className: 'border-border bg-muted text-muted-foreground' },
    downloading: { label: 'Downloading', className: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400' },
    merging: { label: 'Finishing', className: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400' },
    completed: {
        label: 'Ready',
        className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    },
    failed: { label: 'Failed', className: 'border-destructive/30 bg-destructive/10 text-destructive' },
};

const ACTIVE: DownloadStatus[] = ['queued', 'downloading', 'merging'];

const isActive = (download: Download) => ACTIVE.includes(download.status);

const StatusBadge = ({ status }: { status: DownloadStatus }) => (
    <Badge variant="outline" className={STATUS[status].className}>
        {ACTIVE.includes(status) ? <Spinner data-icon="inline-start" /> : null}
        {status === 'completed' ? <CircleCheckIcon data-icon="inline-start" /> : null}
        {status === 'failed' ? <CircleAlertIcon data-icon="inline-start" /> : null}
        {STATUS[status].label}
    </Badge>
);

/** Saves the finished file from the server to this device. */
const SaveButton = ({ download, children, ...props }: ComponentProps<typeof Button> & { download: Download }) => (
    <Button {...props} render={<a href={`/downloads/${download.id}/file`} download />} nativeButton={false}>
        <HardDriveDownloadIcon data-icon="inline-start" />
        {children ?? 'Save to device'}
    </Button>
);

const retry = (download: Download) => router.post(`/downloads/${download.id}/retries`, {}, { preserveScroll: true });

const remove = (download: Download) => router.delete(`/downloads/${download.id}`, { preserveScroll: true });

const RetryButton = ({ download, ...props }: ComponentProps<typeof Button> & { download: Download }) => (
    <Button variant="outline" {...props} onClick={() => retry(download)}>
        <RotateCcwIcon data-icon="inline-start" /> Try again
    </Button>
);

/** Byte count, percentage, speed and time left — whichever the server knows yet. */
const progressOf = (download: Download) => {
    const percent = percentOf(download.downloaded_bytes, download.total_bytes);
    const transferring = download.status === 'downloading';

    return {
        percent: transferring ? percent : null,
        speed: transferring && download.speed ? `${formatBytes(download.speed)}/s` : null,
        eta: transferring ? formatEta((download.total_bytes ?? 0) - download.downloaded_bytes, download.speed) : null,
        summary: {
            queued: 'Waiting for a free worker…',
            merging: 'Joining video and audio…',
            downloading: download.total_bytes
                ? `${formatBytes(download.downloaded_bytes)} of ${formatBytes(download.total_bytes)}`
                : `${formatBytes(download.downloaded_bytes)} so far`,
            completed: formatBytes(download.file_size),
            failed: download.error ?? 'The download failed.',
        }[download.status],
    };
};

/** A slim progress bar with its summary underneath, for tables and lists. */
const DownloadProgress = ({ download, className }: { download: Download; className?: string }) => {
    const { percent, speed, summary } = progressOf(download);

    return (
        <div className={cn('flex flex-col gap-1.5', className)}>
            <Progress
                value={percent}
                aria-label={`Progress of ${download.title}`}
                className="[&_[data-slot=progress-track]]:h-1.5"
            />
            <div className="flex justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                <span className="truncate">{summary}</span>
                {percent !== null ? <span>{percent.toFixed(0)}%</span> : speed ? <span>{speed}</span> : null}
            </div>
        </div>
    );
};

const engineName = (engine: string | null) =>
    engine ? (engine === 'rust-segmented' ? 'Parallel' : engine === 'yt-dlp' ? 'yt-dlp' : engine) : null;

const describe = (download: Download) =>
    [`${download.format_label} · ${download.format_ext.toUpperCase()}`, download.extractor].filter(Boolean).join(' · ');

export {
    DownloadProgress,
    RetryButton,
    SaveButton,
    StatusBadge,
    describe,
    engineName,
    isActive,
    progressOf,
    remove,
    retry,
};
