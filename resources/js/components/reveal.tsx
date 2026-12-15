import { FieldError } from '@/components/ui/field';
import { cn } from '@/lib/utils';
import { useState, type ReactNode } from 'react';

interface RevealProps {
    open: boolean;
    /**
     * A negative top margin equal to the parent's gap (`-mt-3` in a gap-3
     * column), so a closed Reveal takes no room at all.
     */
    offset?: string;
    className?: string;
    children: ReactNode;
}

/** Opens and folds its content smoothly instead of popping it in and out. */
const Reveal = ({ open, offset, className, children }: RevealProps) => (
    <div
        aria-hidden={!open}
        inert={!open}
        className={cn(
            'grid transition-[grid-template-rows,opacity,margin] duration-300 ease-out motion-reduce:transition-none',
            open ? 'mt-0 grid-rows-[1fr] opacity-100' : cn('grid-rows-[0fr] opacity-0', offset),
            className,
        )}
    >
        <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
);

/**
 * A field error that slides in, and keeps its last words while sliding out so
 * the text doesn't vanish before the space closes.
 */
const RevealError = ({ message, offset }: { message?: string; offset?: string }) => {
    const [last, setLast] = useState(message);
    if (message && message !== last) setLast(message);

    return (
        <Reveal open={Boolean(message)} offset={offset}>
            {last ? <FieldError>{last}</FieldError> : null}
        </Reveal>
    );
};

export { Reveal, RevealError };
