import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

interface DashboardHeaderProps {
    title: string;
    description?: ReactNode;
    /** Shows a pulsing badge next to the title — something is happening right now. */
    live?: string | false;
    /** A quiet line under the description: last update, a count… */
    meta?: ReactNode;
    actions?: ReactNode;
    /** A line-variant `TabsList`, or a stepper, under the title row. */
    tabs?: ReactNode;
    className?: string;
}

/** Page title row with a live badge, description, actions, and an optional line of tabs underneath. */
const DashboardHeader = ({ title, description, live, meta, actions, tabs, className }: DashboardHeaderProps) => (
    <div className={cn('flex flex-col gap-5 border-b', !tabs && 'pb-6', className)}>
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
                    {live ? <LiveBadge label={live} /> : null}
                </div>
                {description ? <p className="max-w-2xl text-muted-foreground">{description}</p> : null}
                {meta ? <p className="text-xs text-muted-foreground">{meta}</p> : null}
            </div>
            {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
        {tabs ? (
            <div className="-mb-px overflow-x-auto overflow-y-hidden pb-[5px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {tabs}
            </div>
        ) : null}
    </div>
);

const LiveBadge = ({ label }: { label: string }) => (
    <Badge
        variant="outline"
        className="gap-1.5 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
    >
        <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-75 motion-reduce:animate-none" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
        </span>
        {label}
    </Badge>
);

export { DashboardHeader, LiveBadge };
