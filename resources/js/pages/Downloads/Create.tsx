import { AppShell, LinkButton } from '@/components/app-shell';
import { DashboardHeader } from '@/components/blocks/dashboard-header/dashboard-header';
import {
    RetryButton,
    SaveButton,
    StatusBadge,
    describe,
    engineName,
    isActive,
    progressOf,
    remove,
} from '@/components/download-row';
import { ProbeForm } from '@/components/forms/probe.form';
import { ProbeCard } from '@/components/probe-card';
import { Steps } from '@/components/steps';
import { Thumbnail } from '@/components/thumbnail';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { formatBytes } from '@/lib/format';
import type { Download, ProbeResult } from '@/types/downloads';
import { Link, router, usePage, usePoll } from '@inertiajs/react';
import { ArrowRightIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';

interface Props {
    current: Download | null;
    recent: Download[];
}

const STEPS = ['Paste a link', 'Pick a format', 'Save'];

/** What the extractor reports while it reads a link (see `extractor/extract.py`). */
const PROBE_STAGES: Record<string, string> = {
    site: 'Asking the site for its formats…',
    page: 'Reading the page for video links…',
    browser: 'Playing the page in a headless browser…',
    streams: 'Checking each stream’s quality and size…',
};

export default function Create({ current, recent }: Props) {
    const { url } = usePage();
    const sharedLink = new URLSearchParams(url.split('?')[1] ?? '').get('url');

    const [probe, setProbe] = useState<ProbeResult | null>(null);
    const [probing, setProbing] = useState<string | null>(null);

    const step = probe || probing ? 1 : current ? 2 : 0;
    const tracking = !probe && !probing ? current : null;
    const others = recent.filter((download) => download.id !== current?.id);

    const changing = tracking ? isActive(tracking) : false;
    const { start, stop } = usePoll(1000, { only: ['current', 'recent'] }, { autoStart: false });
    useEffect(() => {
        if (changing) start();
        else stop();
    }, [changing, start, stop]);

    return (
        <AppShell title="New download" quickLink={false} width="narrow">
            <DashboardHeader
                title="New download"
                description="Paste a link, pick a format, then save the file. The server does the heavy lifting."
                live={changing ? 'Downloading' : false}
                tabs={<Steps steps={STEPS} current={step} />}
            />

            <ProbeForm
                initialUrl={sharedLink}
                onStart={(progress) => {
                    setProbe(null);
                    setProbing(progress);
                }}
                onResult={(result) => {
                    setProbing(null);
                    setProbe(result);
                }}
                onFail={() => setProbing(null)}
            />

            {probing ? <ProbeSkeleton key={probing} progress={probing} /> : null}
            {probe ? <ProbeCard probe={probe} onDismiss={() => setProbe(null)} /> : null}
            {tracking ? <Tracking download={tracking} /> : null}

            {others.length && !probe && !probing ? <Recent downloads={others} /> : null}
        </AppShell>
    );
}

/** Step three: the download that was just queued, followed live until it's ready to save. */
const Tracking = ({ download }: { download: Download }) => {
    const active = isActive(download);
    const { percent, speed, eta, summary } = progressOf(download);

    return (
        <Card className="animate-in rounded-2xl py-0 duration-300 fade-in slide-in-from-bottom-2" aria-live="polite">
            <div className="flex flex-col gap-4 p-4 sm:flex-row sm:p-5">
                <Thumbnail
                    src={download.thumbnail}
                    duration={download.duration}
                    download={download}
                    className="aspect-video w-full shrink-0 rounded-xl sm:w-48"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div>
                        <StatusBadge status={download.status} />
                    </div>
                    <h2 className="line-clamp-2 text-lg leading-snug font-semibold">{download.title}</h2>
                    <p className="truncate text-sm text-muted-foreground">{describe(download)}</p>
                </div>
            </div>

            {active ? (
                <CardContent className="flex flex-col gap-4 border-t p-4 sm:p-5">
                    <div className="flex flex-col gap-2">
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="text-sm text-muted-foreground tabular-nums">{summary}</span>
                            {percent !== null ? (
                                <span className="text-2xl font-semibold tabular-nums">{percent.toFixed(0)}%</span>
                            ) : null}
                        </div>
                        <Progress value={percent} aria-label="Download progress" />
                    </div>
                    <dl className="grid grid-cols-3 gap-2">
                        <Stat label="Speed" value={speed ?? '—'} />
                        <Stat label="Time left" value={eta ?? '—'} />
                        <Stat label="Engine" value={engineName(download.engine) ?? '—'} />
                    </dl>
                </CardContent>
            ) : null}

            {download.status === 'completed' ? (
                <CardContent className="border-t p-4 text-sm text-muted-foreground sm:p-5">
                    Done. {formatBytes(download.file_size)} is waiting on the server; save it whenever you like.
                </CardContent>
            ) : null}
            {download.status === 'failed' ? (
                <CardContent className="border-t p-4 text-sm text-destructive sm:p-5">
                    {download.error ?? 'The download failed.'}
                </CardContent>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 border-t bg-muted/30 p-4 sm:px-5">
                {download.status === 'completed' ? <SaveButton download={download} size="lg" /> : null}
                {download.status === 'failed' ? <RetryButton download={download} /> : null}
                <Button variant="outline" onClick={() => router.visit('/')}>
                    <PlusIcon data-icon="inline-start" /> Another link
                </Button>
                <Button variant="ghost" className="ml-auto text-muted-foreground" onClick={() => remove(download)}>
                    <Trash2Icon data-icon="inline-start" /> {active ? 'Cancel' : 'Remove'}
                </Button>
            </div>
        </Card>
    );
};

const Stat = ({ label, value }: { label: string; value: string }) => (
    <div className="flex flex-col gap-0.5 rounded-xl border bg-muted/30 px-3 py-2">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="truncate text-sm font-medium tabular-nums">{value}</dd>
    </div>
);

const Recent = ({ downloads }: { downloads: Download[] }) => (
    <section className="flex flex-col gap-3" aria-labelledby="recent-heading">
        <div className="flex items-center justify-between">
            <h2 id="recent-heading" className="text-sm font-semibold">
                Recent
            </h2>
            <LinkButton href="/library" variant="ghost" size="sm">
                Library <ArrowRightIcon data-icon="inline-end" />
            </LinkButton>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
            {downloads.map((download) => (
                <li key={download.id}>
                    <Link
                        href="/library"
                        className="flex items-center gap-3 rounded-2xl border bg-card p-2.5 transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                        <Thumbnail
                            src={download.thumbnail}
                            download={download}
                            className="aspect-video w-24 shrink-0 rounded-lg"
                        />
                        <div className="flex min-w-0 flex-col gap-1">
                            <span className="line-clamp-1 text-sm font-medium">{download.title}</span>
                            <StatusBadge status={download.status} />
                        </div>
                    </Link>
                </li>
            ))}
        </ul>
    </section>
);

/** While the server reads the link: the stage it is really at, and how long it has taken so far. */
const ProbeSkeleton = ({ progress }: { progress: string }) => {
    const stage = useProbeStage(progress);
    const [seconds, setSeconds] = useState(0);

    useEffect(() => {
        const started = Date.now();
        const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500);
        return () => clearInterval(timer);
    }, []);

    return (
        <Card className="rounded-2xl">
            <CardContent className="flex flex-col gap-4 sm:flex-row">
                <Skeleton className="aspect-video w-full rounded-xl sm:w-48" />
                <div className="flex flex-1 flex-col gap-3">
                    <Skeleton className="h-5 w-3/4" />
                    <Skeleton className="h-4 w-1/3" />
                    <p className="flex items-baseline justify-between gap-3 text-sm text-muted-foreground">
                        <span aria-live="polite">{(stage && PROBE_STAGES[stage]) ?? 'Opening the link…'}</span>
                        <span className="tabular-nums" aria-label={`${seconds} seconds so far`}>
                            {seconds}s
                        </span>
                    </p>
                </div>
            </CardContent>
        </Card>
    );
};

/** Polls the stage a running probe reported, every half second, until the probe answers. */
const useProbeStage = (progress: string) => {
    const [stage, setStage] = useState<string | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        let waiting = false;
        const poll = async () => {
            if (waiting) return;
            waiting = true;
            try {
                const response = await fetch(`/probe-progress/${progress}`, {
                    headers: { Accept: 'application/json' },
                    signal: controller.signal,
                });
                const payload = (await response.json()) as { stage: string | null };
                if (payload.stage) setStage(payload.stage);
            } catch {
                // A missed poll only delays the next stage by half a second...
            } finally {
                waiting = false;
            }
        };
        const timer = setInterval(poll, 500);
        return () => {
            clearInterval(timer);
            controller.abort();
        };
    }, [progress]);

    return stage;
};
