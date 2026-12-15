import { DownloadProgress, SaveButton, StatusBadge, isActive, remove, retry } from '@/components/download-row';
import { Thumbnail } from '@/components/thumbnail';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatBytes } from '@/lib/format';
import type { Download } from '@/types/downloads';
import { CopyIcon, ExternalLinkIcon, MoreHorizontalIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react';

/** Every download as a row: video, site, format, size, status (with progress), and what you can do with it. */
const DownloadsTable = ({ downloads }: { downloads: Download[] }) => (
    <Table>
        <TableHeader>
            <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Video</TableHead>
                <TableHead className="hidden md:table-cell">Site</TableHead>
                <TableHead className="hidden lg:table-cell">Format</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Size</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-5 text-right">
                    <span className="sr-only">Actions</span>
                </TableHead>
            </TableRow>
        </TableHeader>
        <TableBody>
            {downloads.map((download) => (
                <Row key={download.id} download={download} />
            ))}
        </TableBody>
    </Table>
);

const Row = ({ download }: { download: Download }) => {
    const active = isActive(download);
    const size = download.file_size ?? download.total_bytes;

    return (
        <TableRow>
            <TableCell className="max-w-0 min-w-56 pl-5 sm:min-w-72">
                <div className="flex items-center gap-3">
                    <Thumbnail
                        src={download.thumbnail}
                        duration={download.duration}
                        download={download}
                        className="aspect-video w-20 shrink-0 rounded-lg"
                    />
                    <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate font-medium" title={download.title}>
                            {download.title}
                        </span>
                        <span className="truncate text-xs text-muted-foreground md:hidden">
                            {[download.extractor, download.format_label].filter(Boolean).join(' · ')}
                        </span>
                        {download.status === 'failed' && download.error ? (
                            <span className="truncate text-xs text-destructive" title={download.error}>
                                {download.error}
                            </span>
                        ) : null}
                    </div>
                </div>
            </TableCell>
            <TableCell className="hidden text-muted-foreground md:table-cell">{download.extractor ?? '—'}</TableCell>
            <TableCell className="hidden lg:table-cell">
                <span className="text-muted-foreground">
                    {download.format_label} · {download.format_ext.toUpperCase()}
                </span>
            </TableCell>
            <TableCell className="hidden text-right tabular-nums sm:table-cell">
                {size ? formatBytes(size) : '—'}
            </TableCell>
            <TableCell className="w-44">
                {active ? (
                    <div className="flex w-40 flex-col gap-2">
                        <StatusBadge status={download.status} />
                        <DownloadProgress download={download} />
                    </div>
                ) : (
                    <StatusBadge status={download.status} />
                )}
            </TableCell>
            <TableCell className="pr-5">
                <div className="flex items-center justify-end gap-1">
                    {download.status === 'completed' ? (
                        <SaveButton download={download} size="sm" variant="outline">
                            Save
                        </SaveButton>
                    ) : null}
                    {download.status === 'failed' ? (
                        <Button size="sm" variant="outline" onClick={() => retry(download)}>
                            <RotateCcwIcon data-icon="inline-start" /> Retry
                        </Button>
                    ) : null}
                    <RowMenu download={download} />
                </div>
            </TableCell>
        </TableRow>
    );
};

const RowMenu = ({ download }: { download: Download }) => (
    <DropdownMenu>
        <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon-sm" aria-label={`More for ${download.title}`} />}
        >
            <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem render={<a href={download.source_url} target="_blank" rel="noreferrer noopener" />}>
                <ExternalLinkIcon /> Open original page
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void navigator.clipboard.writeText(download.source_url).catch(() => {})}>
                <CopyIcon /> Copy link
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => remove(download)}>
                <Trash2Icon /> {isActive(download) ? 'Cancel download' : 'Remove'}
            </DropdownMenuItem>
        </DropdownMenuContent>
    </DropdownMenu>
);

export { DownloadsTable };
