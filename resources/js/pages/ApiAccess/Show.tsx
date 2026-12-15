import { AppShell } from '@/components/app-shell';
import { DashboardHeader } from '@/components/blocks/dashboard-header/dashboard-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
    CodeBlock,
    CodeBlockActions,
    CodeBlockContent,
    CodeBlockCopyButton,
    CodeBlockHeader,
    CodeBlockTitle,
} from '@/components/ui/code-block';
import { cn } from '@/lib/utils';
import { CircleOffIcon, GlobeIcon, KeyRoundIcon } from 'lucide-react';

interface Props {
    enabled: boolean;
    token_hint: string | null;
    base_url: string;
}

type Method = 'GET' | 'POST' | 'DELETE';

const METHOD_STYLES: Record<Method, string> = {
    GET: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400',
    POST: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    DELETE: 'border-destructive/30 bg-destructive/10 text-destructive',
};

const ENDPOINTS: { method: Method; path: string; body?: string; returns: string }[] = [
    { method: 'POST', path: '/probes', body: '{ "url" }', returns: 'Title, thumbnail and every format with its size.' },
    {
        method: 'POST',
        path: '/downloads',
        body: '{ "probe_id", "format_id" }',
        returns: '201 with the queued download.',
    },
    { method: 'GET', path: '/downloads/{id}', returns: 'Status and progress.' },
    { method: 'GET', path: '/downloads/{id}/file', returns: 'The finished file.' },
    { method: 'DELETE', path: '/downloads/{id}', returns: '204. Removes the download and its file.' },
];

const FLOW = [
    'Probe the link to get its formats.',
    'Start a download with a format id.',
    'Check the download until status is completed.',
    'Fetch the file, then delete the download to free space.',
];

export default function Show({ enabled, token_hint, base_url }: Props) {
    const example = `curl -X POST ${base_url}/probes \\
  -H "Authorization: Bearer $DOWNLOADER_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"url": "https://www.youtube.com/watch?v=…"}'`;

    return (
        <AppShell title="API" width="narrow">
            <DashboardHeader
                title="API"
                description="Let other apps on your machine, like the media vault, send links and collect the files."
                live={enabled ? 'On' : false}
                meta={enabled ? 'Accepting requests.' : 'Off. Set a token to turn it on.'}
            />

            <div className="grid gap-4 md:grid-cols-2">
                <Card className="rounded-2xl">
                    <CardHeader>
                        <div className="flex items-center gap-3">
                            <span className="flex size-10 items-center justify-center rounded-full border text-muted-foreground">
                                {enabled ? <KeyRoundIcon className="size-4" /> : <CircleOffIcon className="size-4" />}
                            </span>
                            <div className="flex flex-col gap-0.5">
                                <CardTitle>Token</CardTitle>
                                <CardDescription>
                                    From <code className="font-mono text-xs">DOWNLOADER_API_TOKEN</code> in{' '}
                                    <code className="font-mono text-xs">.env</code>
                                </CardDescription>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent>
                        {enabled ? (
                            <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/40 px-4 py-3">
                                <span
                                    className="font-mono text-sm tracking-wider"
                                    aria-label={`Token ending in ${token_hint?.slice(-4)}`}
                                >
                                    {token_hint}
                                </span>
                                <Badge variant="outline">Hidden</Badge>
                            </div>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                The API is off. Set the token and restart the server to turn it on. Until then every API
                                route answers 404.
                            </p>
                        )}
                    </CardContent>
                </Card>

                <Card className="rounded-2xl">
                    <CardHeader>
                        <div className="flex items-center gap-3">
                            <span className="flex size-10 items-center justify-center rounded-full border text-muted-foreground">
                                <GlobeIcon className="size-4" />
                            </span>
                            <div className="flex flex-col gap-0.5">
                                <CardTitle>Base URL</CardTitle>
                                <CardDescription>Every request starts here.</CardDescription>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/40 py-1.5 pr-1.5 pl-4">
                            <span className="truncate font-mono text-sm">{base_url}</span>
                            <CodeBlockCopyButton value={base_url} size="icon-sm" />
                        </div>
                    </CardContent>
                </Card>
            </div>

            <section aria-labelledby="endpoints-heading" className="flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                    <h2 id="endpoints-heading" className="text-lg font-semibold">
                        Endpoints
                    </h2>
                    <p className="text-sm text-muted-foreground">
                        Send <code className="font-mono text-xs">Authorization: Bearer &lt;token&gt;</code>. Errors come
                        back as JSON with a <code className="font-mono text-xs">message</code> and per-field{' '}
                        <code className="font-mono text-xs">errors</code>.
                    </p>
                </div>
                <ul className="flex flex-col gap-2">
                    {ENDPOINTS.map((endpoint) => (
                        <li
                            key={`${endpoint.method} ${endpoint.path}`}
                            className="flex flex-col gap-2 rounded-2xl border bg-card p-4 sm:flex-row sm:items-center sm:gap-4"
                        >
                            <div className="flex min-w-0 items-center gap-3 sm:w-72 sm:shrink-0">
                                <Badge
                                    variant="outline"
                                    className={cn('w-16 font-mono', METHOD_STYLES[endpoint.method])}
                                >
                                    {endpoint.method}
                                </Badge>
                                <code className="truncate font-mono text-sm">{endpoint.path}</code>
                            </div>
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                                <span className="text-muted-foreground">{endpoint.returns}</span>
                                {endpoint.body ? (
                                    <code className="shrink-0 font-mono text-xs text-muted-foreground">
                                        {endpoint.body}
                                    </code>
                                ) : null}
                            </div>
                        </li>
                    ))}
                </ul>
            </section>

            <Card className="rounded-2xl">
                <CardHeader>
                    <CardTitle>How a download flows</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-5">
                    <ol className="grid gap-3 sm:grid-cols-2">
                        {FLOW.map((step, index) => (
                            <li key={step} className="flex items-start gap-3 text-sm">
                                <span className="flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums">
                                    {index + 1}
                                </span>
                                <span className="pt-0.5 text-muted-foreground">{step}</span>
                            </li>
                        ))}
                    </ol>
                    <CodeBlock size="sm">
                        <CodeBlockHeader>
                            <CodeBlockTitle>Probe a link</CodeBlockTitle>
                            <CodeBlockActions>
                                <CodeBlockCopyButton value={example} />
                            </CodeBlockActions>
                        </CodeBlockHeader>
                        <CodeBlockContent className="text-xs">{example}</CodeBlockContent>
                    </CodeBlock>
                </CardContent>
            </Card>
        </AppShell>
    );
}
