import { coverOf, useHoverPreview, VideoCover } from '@/components/video-cover';
import { formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Download } from '@/types/downloads';

/**
 * A video poster with its length. Given a finished download, it shows a frame of the downloaded
 * video first and the site's thumbnail as the fallback, and previews the video on hover.
 */
const Thumbnail = ({
    src,
    duration,
    download,
    className,
}: {
    src: string | null;
    duration?: number | null;
    download?: Download;
    className?: string;
}) => {
    const { posterUrl, previewUrl } = coverOf(download);
    const { active, bind } = useHoverPreview(Boolean(previewUrl));
    const length = formatDuration(duration);

    return (
        <div className={cn('relative overflow-hidden bg-muted', className)} {...bind}>
            <VideoCover src={src} posterUrl={posterUrl} previewUrl={previewUrl} previewing={active} />
            {length ? (
                <span className="absolute right-1.5 bottom-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
                    {length}
                </span>
            ) : null}
        </div>
    );
};

export { Thumbnail };
