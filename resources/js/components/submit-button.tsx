import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useFormBusy } from '@/hooks/use-app-form';
import type { ComponentProps } from 'react';
import { useFormState } from 'react-hook-form';

/**
 * The submit button of a `Form`: disabled until the values pass the schema,
 * and showing a spinner while the form submits.
 */
const SubmitButton = ({ children, size = 'lg', className, ...props }: ComponentProps<typeof Button>) => {
    const { isValid } = useFormState();
    const busy = useFormBusy();

    return (
        <Button {...props} type="submit" size={size} className={className ?? 'w-full'} disabled={busy || !isValid}>
            {busy ? <Spinner /> : null}
            {children}
        </Button>
    );
};

export { SubmitButton };
