import { Card } from '@/components/ui/card';
import { coverOf, useHoverPreview, VideoCover } from '@/components/video-cover';
import { formatBytes, formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Download } from '@/types/downloads';
import { HardDriveDownloadIcon } from 'lucide-react';

/**
 * Bento of the latest finished downloads: one large card on the left, a wide one
 * and two small ones on the right. Fewer items simply fill fewer slots.
 */
const RecentGallery = ({ downloads }: { downloads: Download[] }) => {
    const [first, second, third, fourth] = downloads;
    if (!first) return null;

    return (
        <div className={cn('grid gap-4', second && 'md:grid-cols-2')}>
            <GalleryCard download={first} className="aspect-video md:aspect-auto md:min-h-80" large />
            {second ? (
                <div className="grid gap-4">
                    <GalleryCard download={second} className="aspect-video md:aspect-[2/1]" />
                    {third ? (
                        <div className="grid grid-cols-2 gap-4">
                            <GalleryCard
                                download={third}
                                className={cn('aspect-video', !fourth && 'col-span-2 aspect-[2/1]')}
                            />
                            {fourth ? <GalleryCard download={fourth} className="aspect-video" /> : null}
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
};

const GalleryCard = ({ download, className, large }: { download: Download; className?: string; large?: boolean }) => {
    const { posterUrl, previewUrl } = coverOf(download);
    const { active, bind } = useHoverPreview(Boolean(previewUrl));
    const length = formatDuration(download.duration);

    return (
        <Card
            className={cn(
                'group relative gap-0 overflow-hidden rounded-2xl border-none bg-muted p-0 ring-0',
                'after:pointer-events-none after:absolute after:inset-0 after:bg-linear-to-b after:from-transparent after:from-40% after:to-gray-950',
                className,
            )}
            {...bind}
        >
            <a
                href={`/downloads/${download.id}/file`}
                download
                aria-label={`Save ${download.title}`}
                className="absolute inset-0 z-20 rounded-2xl focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
            />
            <VideoCover
                src={download.thumbnail}
                posterUrl={posterUrl}
                previewUrl={previewUrl}
                previewing={active}
                imageClassName="transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none"
                iconClassName="size-8"
            />
            <span className="absolute top-3 right-3 z-10 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                <HardDriveDownloadIcon className="size-3.5" /> Save
            </span>
            <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-0.5 p-4">
                <h3 className={cn('line-clamp-2 font-semibold text-white', large ? 'text-lg sm:text-xl' : 'text-sm')}>
                    {download.title}
                </h3>
                <p className="truncate text-xs text-white/70 tabular-nums">
                    {[download.extractor, download.format_label, length, formatBytes(download.file_size)]
                        .filter(Boolean)
                        .join(' · ')}
                </p>
            </div>
        </Card>
    );
};

export { RecentGallery };
