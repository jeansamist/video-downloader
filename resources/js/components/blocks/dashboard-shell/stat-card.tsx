import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

interface StatCardProps {
    label: string;
    value: string;
    icon: LucideIcon;
    /** A small note beside the value, like a share of the total. */
    badge?: string;
    /** Optional outline button under the value. */
    action?: { label: string; onClick: () => void };
    tone?: 'default' | 'good' | 'bad';
}

const TONES = {
    default: 'text-muted-foreground',
    good: 'text-emerald-600 dark:text-emerald-400',
    bad: 'text-destructive',
};

/** One headline number with its icon in an outlined circle. */
const StatCard = ({ label, value, icon: Icon, badge, action, tone = 'default' }: StatCardProps) => (
    <Card className="gap-4 rounded-2xl p-5">
        <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
                <span className="text-sm text-muted-foreground">{label}</span>
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
                    {badge ? (
                        <Badge variant="outline" className="tabular-nums">
                            {badge}
                        </Badge>
                    ) : null}
                </div>
            </div>
            <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-full border', TONES[tone])}>
                <Icon className="size-4.5" aria-hidden />
            </span>
        </div>
        {action ? (
            <Button variant="outline" size="sm" className="self-start" onClick={action.onClick}>
                {action.label}
            </Button>
        ) : null}
    </Card>
);

export { StatCard };
