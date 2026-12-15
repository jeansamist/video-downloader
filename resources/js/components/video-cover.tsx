import { cn } from '@/lib/utils';
import type { Download } from '@/types/downloads';
import { FilmIcon } from 'lucide-react';
import { type PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** Sites' thumbnail hosts sometimes fail once and work a moment later, so they get one more try. */
const REMOTE_RETRIES = [1500];
/** The poster is a local file the server answers for at once; a 404 means it isn't made yet. */
const POSTER_RETRIES: number[] = [];
const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'opus', 'ogg', 'oga', 'wav', 'flac', 'weba']);

/** The server-made poster and hover preview, which exist only once the video is on the server. */
const coverOf = (download?: Pick<Download, 'id' | 'status' | 'format_ext'> | null) => {
    if (!download || download.status !== 'completed') return { posterUrl: null, previewUrl: null };
    const audio = AUDIO_EXTENSIONS.has(download.format_ext.toLowerCase());

    return {
        posterUrl: audio ? null : `/downloads/${download.id}/poster`,
        previewUrl: audio ? null : `/downloads/${download.id}/preview`,
    };
};

/** Hover intent for mouse pointers only: touch screens keep their taps for opening and saving. */
const useHoverPreview = (enabled: boolean) => {
    const [active, setActive] = useState(false);
    const timer = useRef<number | undefined>(undefined);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const onPointerEnter = useCallback(
        (event: PointerEvent) => {
            if (!enabled || event.pointerType !== 'mouse') return;
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setActive(true), 250);
        },
        [enabled],
    );
    const onPointerLeave = useCallback(() => {
        window.clearTimeout(timer.current);
        setActive(false);
    }, []);

    return { active, bind: { onPointerEnter, onPointerLeave } };
};

interface VideoCoverProps {
    src: string | null;
    posterUrl?: string | null;
    previewUrl?: string | null;
    /** Whether the hover preview should play; see `useHoverPreview`. */
    previewing?: boolean;
    className?: string;
    imageClassName?: string;
    iconClassName?: string;
}

/**
 * Fills its positioned parent with the best picture available: a frame from the downloaded video
 * (local, so fast), then the site's thumbnail (retried once), then an icon. On hover it plays a
 * short silent overview.
 */
const VideoCover = ({
    src,
    posterUrl,
    previewUrl,
    previewing = false,
    className,
    imageClassName,
    iconClassName,
}: VideoCoverProps) => {
    const sources = useMemo(
        () =>
            [
                posterUrl ? { url: posterUrl, retries: POSTER_RETRIES } : null,
                src ? { url: src, retries: REMOTE_RETRIES } : null,
            ].filter((source) => source !== null),
        [src, posterUrl],
    );
    const [position, setPosition] = useState({ source: 0, attempt: 0 });
    const [loaded, setLoaded] = useState(false);
    const retryTimer = useRef<number | undefined>(undefined);

    const sourcesKey = sources.map((source) => source.url).join('|');
    useEffect(() => {
        setPosition({ source: 0, attempt: 0 });
        setLoaded(false);
    }, [sourcesKey]);
    useEffect(() => () => window.clearTimeout(retryTimer.current), []);

    const current = sources[position.source];
    const onError = () => {
        if (!current) return;
        const delay = current.retries[position.attempt];
        if (delay === undefined) {
            setPosition(({ source }) => ({ source: source + 1, attempt: 0 }));
            return;
        }
        retryTimer.current = window.setTimeout(
            () => setPosition(({ source, attempt }) => ({ source, attempt: attempt + 1 })),
            delay,
        );
    };

    const [preview, setPreview] = useState<'idle' | 'playing' | 'failed'>('idle');
    const failedAt = useRef(0);
    useEffect(() => {
        if (!previewing) setPreview((state) => (state === 'failed' ? state : 'idle'));
    }, [previewing]);
    // A preview still being made answers 404; give it another chance on a later hover.
    const canPreview = Boolean(previewUrl) && (preview !== 'failed' || Date.now() - failedAt.current > 15_000);
    const showPreview = previewing && canPreview;

    return (
        <div className={cn('absolute inset-0 overflow-hidden bg-muted', className)}>
            {current ? (
                <img
                    key={`${current.url}#${position.attempt}`}
                    src={current.url}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onLoad={() => setLoaded(true)}
                    onError={onError}
                    className={cn(
                        'size-full object-cover transition-opacity duration-300',
                        loaded ? 'opacity-100' : 'opacity-0',
                        imageClassName,
                    )}
                />
            ) : null}
            {!current || !loaded ? (
                <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
                    <FilmIcon className={cn('size-6', iconClassName)} />
                </div>
            ) : null}
            {showPreview ? (
                <>
                    <video
                        src={previewUrl ?? undefined}
                        muted
                        autoPlay
                        loop
                        playsInline
                        preload="auto"
                        aria-hidden
                        onPlaying={() => setPreview('playing')}
                        onError={() => {
                            failedAt.current = Date.now();
                            setPreview('failed');
                        }}
                        className={cn(
                            'absolute inset-0 size-full object-cover transition-opacity duration-300',
                            preview === 'playing' ? 'opacity-100' : 'opacity-0',
                        )}
                    />
                    {preview !== 'playing' ? (
                        <span className="absolute inset-x-0 bottom-0 h-0.5 animate-pulse bg-white/70" aria-hidden />
                    ) : null}
                </>
            ) : null}
        </div>
    );
};

export { coverOf, useHoverPreview, VideoCover };
