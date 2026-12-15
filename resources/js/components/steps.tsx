import { cn } from '@/lib/utils';
import { CheckIcon } from 'lucide-react';

/** Where the visitor is in a short, linear flow, drawn like a line of tabs. */
const Steps = ({ steps, current }: { steps: string[]; current: number }) => (
    <ol className="flex gap-1" aria-label="Steps">
        {steps.map((step, index) => {
            const done = index < current;
            const active = index === current;

            return (
                <li
                    key={step}
                    aria-current={active ? 'step' : undefined}
                    className={cn(
                        'relative flex items-center gap-2 px-2 pb-3 text-sm font-medium whitespace-nowrap transition-colors',
                        'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:transition-colors',
                        active ? 'text-foreground after:bg-foreground' : 'after:bg-transparent',
                        done ? 'text-foreground/80' : !active && 'text-muted-foreground',
                    )}
                >
                    <span
                        className={cn(
                            'flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] tabular-nums transition-colors',
                            done && 'bg-primary text-primary-foreground',
                            active && 'bg-foreground text-background',
                            !done && !active && 'bg-muted text-muted-foreground',
                        )}
                    >
                        {done ? <CheckIcon className="size-3" /> : index + 1}
                    </span>
                    {step}
                    {done ? <span className="sr-only">(done)</span> : null}
                </li>
            );
        })}
    </ol>
);

export { Steps };
