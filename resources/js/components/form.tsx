import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { RevealError } from '@/components/reveal';
import { FieldGroup } from '@/components/ui/field';
import { FormStatusProvider, type AppForm } from '@/hooks/use-app-form';
import type { ReactNode } from 'react';
import { FormProvider, type FieldValues } from 'react-hook-form';

interface FormProps<TValues extends FieldValues> {
    form: AppForm<TValues>;
    children: ReactNode;
    /** Title of the alert, when the form displays errors that way. */
    errorTitle?: string;
    className?: string;
}

/**
 * Binds fields to a form and renders whatever the chosen `errorDisplay` needs:
 * the message line, or the alert. Put a `SubmitButton` inside.
 */
const Form = <TValues extends FieldValues>({
    form,
    children,
    errorTitle = 'Something went wrong',
    className,
}: FormProps<TValues>) => (
    <FormProvider {...form}>
        <FormStatusProvider status={{ display: form.errorDisplay, isSubmitting: form.isSubmitting }}>
            <form onSubmit={form.submit} noValidate aria-busy={form.isSubmitting} className={className}>
                {/* A disabled fieldset locks every input and button inside while the form submits. */}
                <fieldset disabled={form.isSubmitting} className="contents">
                    <FieldGroup>
                        {children}

                        {form.errorDisplay === 'message' ? (
                            <RevealError message={form.formError ?? undefined} offset="-mt-7" />
                        ) : null}
                    </FieldGroup>
                </fieldset>
            </form>

            <AlertDialog
                open={form.errorDisplay === 'alert' && Boolean(form.formError)}
                onOpenChange={(open) => !open && form.dismissError()}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{errorTitle}</AlertDialogTitle>
                        <AlertDialogDescription>{form.formError}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogAction onClick={form.dismissError}>OK</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </FormStatusProvider>
    </FormProvider>
);

export { Form };
export type { FormProps };
