import { AppShell, LinkButton } from '@/components/app-shell';
import { DashboardHeader } from '@/components/blocks/dashboard-header/dashboard-header';
import { DownloadsTable } from '@/components/blocks/dashboard-shell/downloads-table';
import { SitesChart, StatusChart } from '@/components/blocks/dashboard-shell/library-charts';
import { StatCard } from '@/components/blocks/dashboard-shell/stat-card';
import { RecentGallery } from '@/components/blocks/gallery/recent-gallery';
import { isActive } from '@/components/download-row';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Download } from '@/types/downloads';
import { router, usePoll } from '@inertiajs/react';
import {
    CircleAlertIcon,
    CircleCheckIcon,
    HardDriveIcon,
    InboxIcon,
    LayersIcon,
    PlusIcon,
    RefreshCwIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

interface Props {
    downloads: Download[];
}

const FILTERS = {
    all: { label: 'All', matches: () => true },
    active: { label: 'In progress', matches: isActive },
    ready: { label: 'Ready', matches: (download: Download) => download.status === 'completed' },
    failed: { label: 'Failed', matches: (download: Download) => download.status === 'failed' },
} as const;

type Filter = keyof typeof FILTERS;

const EMPTY: Record<Filter, string> = {
    all: 'Downloads you start show up here, ready to save to your device.',
    active: 'Nothing is downloading right now.',
    ready: 'No finished downloads yet.',
    failed: 'No failed downloads. Nice.',
};

export default function Index({ downloads }: Props) {
    const [filter, setFilter] = useState<Filter>('all');
    const [refreshing, setRefreshing] = useState(false);
    const shown = useMemo(() => downloads.filter(FILTERS[filter].matches), [downloads, filter]);
    const counts = useMemo(
        () =>
            Object.fromEntries(
                (Object.keys(FILTERS) as Filter[]).map((key) => [key, downloads.filter(FILTERS[key].matches).length]),
            ) as Record<Filter, number>,
        [downloads],
    );

    const running = counts.active;
    const { start, stop } = usePoll(1500, { only: ['downloads'] }, { autoStart: false });
    useEffect(() => {
        if (running) start();
        else stop();
    }, [running, start, stop]);

    const completed = useMemo(() => downloads.filter(FILTERS.ready.matches), [downloads]);
    const failed = counts.failed;
    const bytes = useMemo(() => completed.reduce((sum, download) => sum + (download.file_size ?? 0), 0), [completed]);
    // Polling hands over a new list every time; the charts only redraw when what they show changed.
    const siteKey = JSON.stringify(downloads.map((download) => download.extractor));
    const sites = useMemo(() => JSON.parse(siteKey) as (string | null)[], [siteKey]);
    const share = (count: number) =>
        downloads.length ? `${Math.round((count / downloads.length) * 100)}%` : undefined;

    const refresh = () =>
        router.reload({
            only: ['downloads'],
            onStart: () => setRefreshing(true),
            onFinish: () => setRefreshing(false),
        });

    return (
        <AppShell title="Library">
            <DashboardHeader
                title="Library"
                description="Everything you downloaded in this browser. Files stay on the server until you remove them."
                live={running ? `${running} downloading` : false}
                meta={running ? 'Progress updates on its own.' : undefined}
                actions={
                    <>
                        <Button
                            variant="outline"
                            size="icon"
                            onClick={refresh}
                            aria-label="Refresh"
                            disabled={refreshing}
                        >
                            <RefreshCwIcon className={cn(refreshing && 'animate-spin')} />
                        </Button>
                        <LinkButton href="/">
                            <PlusIcon data-icon="inline-start" /> New download
                        </LinkButton>
                    </>
                }
            />

            {downloads.length ? (
                <>
                    <section aria-label="Summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        <StatCard label="Downloads" value={String(downloads.length)} icon={LayersIcon} />
                        <StatCard
                            label="Ready to save"
                            value={String(completed.length)}
                            badge={share(completed.length)}
                            icon={CircleCheckIcon}
                            tone="good"
                            action={
                                completed.length
                                    ? { label: 'Show ready', onClick: () => setFilter('ready') }
                                    : undefined
                            }
                        />
                        <StatCard label="Space used" value={formatBytes(bytes)} icon={HardDriveIcon} />
                        <StatCard
                            label="Failed"
                            value={String(failed)}
                            badge={failed ? share(failed) : undefined}
                            icon={CircleAlertIcon}
                            tone={failed ? 'bad' : 'default'}
                            action={failed ? { label: 'Show failed', onClick: () => setFilter('failed') } : undefined}
                        />
                    </section>

                    {completed.length ? (
                        <section aria-labelledby="latest-heading" className="flex flex-col gap-3">
                            <h2 id="latest-heading" className="text-lg font-semibold">
                                Latest finished
                            </h2>
                            <RecentGallery downloads={completed.slice(0, 4)} />
                        </section>
                    ) : null}

                    <section aria-label="Charts" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                        <div className="lg:col-span-8">
                            <SitesChart sites={sites} />
                        </div>
                        <div className="lg:col-span-4">
                            <StatusChart ready={completed.length} active={running} failed={failed} />
                        </div>
                    </section>

                    <Card className="gap-0 rounded-2xl pb-0">
                        <CardHeader className="gap-4 border-b pb-0 sm:grid-cols-[1fr_auto]">
                            <div className="flex flex-col gap-1">
                                <CardTitle>All downloads</CardTitle>
                                <CardDescription>Newest first. The last 100 are kept here.</CardDescription>
                            </div>
                            <Tabs
                                value={filter}
                                onValueChange={(value) => setFilter(value as Filter)}
                                className="sm:col-span-2"
                            >
                                <TabsList
                                    variant="line"
                                    className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
                                >
                                    {(Object.keys(FILTERS) as Filter[]).map((key) => (
                                        <TabsTrigger key={key} value={key}>
                                            {FILTERS[key].label}
                                            <Badge
                                                variant="secondary"
                                                className="h-4.5 min-w-4.5 px-1.5 text-[10px] tabular-nums"
                                            >
                                                {counts[key]}
                                            </Badge>
                                        </TabsTrigger>
                                    ))}
                                </TabsList>
                            </Tabs>
                        </CardHeader>
                        {shown.length ? (
                            <DownloadsTable downloads={shown} />
                        ) : (
                            <p className="px-6 py-12 text-center text-sm text-muted-foreground">{EMPTY[filter]}</p>
                        )}
                    </Card>
                </>
            ) : (
                <Empty className="rounded-2xl border border-dashed py-16">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <InboxIcon />
                        </EmptyMedia>
                        <EmptyTitle>Nothing here yet</EmptyTitle>
                        <EmptyDescription>{EMPTY.all}</EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                        <LinkButton href="/">
                            <PlusIcon data-icon="inline-start" /> Paste a link
                        </LinkButton>
                    </EmptyContent>
                </Empty>
            )}
        </AppShell>
    );
}
