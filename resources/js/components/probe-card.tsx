import { DownloadForm } from '@/components/forms/download.form';
import { Thumbnail } from '@/components/thumbnail';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { formatDuration } from '@/lib/format';
import type { ProbeResult } from '@/types/downloads';
import { XIcon } from 'lucide-react';

const STRATEGIES: Record<string, string> = {
    'yt-dlp': 'Site extractor',
    iframe: 'Embedded player',
    'page-sniffer': 'Found in the page',
    'headless-browser': 'Captured in a browser',
};

/** What the server found behind a link, with the choice of format. */
const ProbeCard = ({ probe, onDismiss }: { probe: ProbeResult; onDismiss: () => void }) => (
    <Card className="animate-in rounded-2xl py-0 duration-300 fade-in slide-in-from-bottom-2">
        <div className="flex flex-col gap-4 border-b p-4 sm:flex-row sm:p-5">
            <Thumbnail
                src={probe.thumbnail}
                duration={probe.duration}
                className="aspect-video w-full shrink-0 rounded-xl sm:w-48"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex items-start justify-between gap-3">
                    <h2 className="line-clamp-2 text-lg leading-snug font-semibold">{probe.title}</h2>
                    <Button variant="ghost" size="icon-sm" onClick={onDismiss} aria-label="Start over">
                        <XIcon />
                    </Button>
                </div>
                <p className="truncate text-sm text-muted-foreground">
                    {[probe.uploader, probe.extractor, formatDuration(probe.duration)].filter(Boolean).join(' · ')}
                </p>
                <div className="mt-auto flex flex-wrap gap-1.5">
                    <Badge variant="outline">{STRATEGIES[probe.strategy] ?? probe.strategy}</Badge>
                    <Badge variant="outline" className="tabular-nums">
                        {probe.formats.length} {probe.formats.length === 1 ? 'format' : 'formats'}
                    </Badge>
                </div>
            </div>
        </div>
        <CardContent className="p-4 sm:p-5">
            <DownloadForm key={probe.id} probe={probe} onQueued={onDismiss} />
        </CardContent>
    </Card>
);

export { ProbeCard };
