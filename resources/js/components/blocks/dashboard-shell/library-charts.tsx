import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { memo, useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Label, Pie, PieChart, XAxis, YAxis } from 'recharts';

const MAX_SITES = 6;

/** Downloads per site (the extractor yt-dlp or the page reader reported). Overflow folds into "Other". */
const SitesChart = memo(({ sites }: { sites: (string | null)[] }) => {
    const data = useMemo(() => siteCounts(sites), [sites]);

    const config = { count: { label: 'Downloads', color: 'var(--chart-4)' } } satisfies ChartConfig;

    return (
        <Card className="rounded-2xl">
            <CardHeader>
                <CardTitle>By site</CardTitle>
                <CardDescription>Where your downloads come from.</CardDescription>
            </CardHeader>
            <CardContent>
                <ChartContainer config={config} className="aspect-auto h-64 w-full">
                    <BarChart data={data} margin={{ left: -20, right: 4, top: 8 }}>
                        <CartesianGrid vertical={false} />
                        <XAxis
                            dataKey="site"
                            tickLine={false}
                            axisLine={false}
                            tickMargin={8}
                            interval={0}
                            tickFormatter={(value: string) => (value.length > 10 ? `${value.slice(0, 9)}…` : value)}
                        />
                        <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={44} />
                        <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel={false} />} />
                        <Bar dataKey="count" fill="var(--color-count)" radius={[4, 4, 0, 0]} maxBarSize={40} />
                    </BarChart>
                </ChartContainer>
            </CardContent>
        </Card>
    );
});

const siteCounts = (sites: (string | null)[]) => {
    const counts = new Map<string, number>();
    sites.forEach((extractor) => {
        const site = extractor ?? 'Unknown';
        counts.set(site, (counts.get(site) ?? 0) + 1);
    });

    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const data = sorted.slice(0, MAX_SITES).map(([site, count]) => ({ site, count }));
    const rest = sorted.slice(MAX_SITES).reduce((sum, [, count]) => sum + count, 0);
    if (rest) data.push({ site: 'Other', count: rest });
    return data;
};

const STATUS_CONFIG = {
    ready: { label: 'Ready', color: 'var(--chart-4)' },
    active: { label: 'In progress', color: 'var(--chart-1)' },
    failed: { label: 'Failed', color: 'var(--destructive)' },
} satisfies ChartConfig;

type StatusKey = keyof typeof STATUS_CONFIG;

type StatusTotals = Record<StatusKey, number>;

/** Ready, in progress and failed, as a donut with the total in the middle. */
const StatusChart = memo(({ ready, active, failed }: StatusTotals) => {
    const totals: StatusTotals = { ready, active, failed };
    const total = ready + active + failed;
    const data = useMemo(
        () =>
            (Object.entries({ ready, active, failed }) as [StatusKey, number][])
                .map(([status, count]) => ({ status, count, fill: `var(--color-${status})` }))
                .filter((entry) => entry.count > 0),
        [ready, active, failed],
    );

    return (
        <Card className="rounded-2xl">
            <CardHeader>
                <CardTitle>Status</CardTitle>
                <CardDescription>How your downloads ended up.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-4">
                <ChartContainer config={STATUS_CONFIG} className="aspect-square h-48">
                    <PieChart>
                        <ChartTooltip cursor={false} content={<ChartTooltipContent nameKey="status" hideLabel />} />
                        <Pie
                            data={data}
                            dataKey="count"
                            nameKey="status"
                            innerRadius={58}
                            outerRadius={80}
                            paddingAngle={data.length > 1 ? 2 : 0}
                            strokeWidth={0}
                        >
                            {data.map((entry) => (
                                <Cell key={entry.status} fill={entry.fill} />
                            ))}
                            <Label
                                content={({ viewBox }) =>
                                    viewBox && 'cx' in viewBox && 'cy' in viewBox ? (
                                        <text
                                            x={viewBox.cx}
                                            y={viewBox.cy}
                                            textAnchor="middle"
                                            dominantBaseline="middle"
                                        >
                                            <tspan
                                                x={viewBox.cx}
                                                y={viewBox.cy}
                                                className="fill-foreground text-2xl font-semibold"
                                            >
                                                {total}
                                            </tspan>
                                            <tspan
                                                x={viewBox.cx}
                                                y={(viewBox.cy ?? 0) + 20}
                                                className="fill-muted-foreground text-xs"
                                            >
                                                total
                                            </tspan>
                                        </text>
                                    ) : null
                                }
                            />
                        </Pie>
                    </PieChart>
                </ChartContainer>
                <ul className="flex w-full flex-col gap-2 text-sm">
                    {(Object.keys(STATUS_CONFIG) as StatusKey[]).map((status) => (
                        <li key={status} className="flex items-center gap-2">
                            <span
                                className="size-2.5 shrink-0 rounded-full"
                                style={{ background: STATUS_CONFIG[status].color }}
                                aria-hidden
                            />
                            <span className="text-muted-foreground">{STATUS_CONFIG[status].label}</span>
                            <span className="ml-auto font-medium tabular-nums">{totals[status]}</span>
                        </li>
                    ))}
                </ul>
            </CardContent>
        </Card>
    );
});

export { SitesChart, StatusChart };
