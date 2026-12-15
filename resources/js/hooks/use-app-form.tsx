import { toFormErrors } from '@/lib/form-errors';
import { zodResolver } from '@hookform/resolvers/zod';
import { createContext, useContext, useState, type ReactNode } from 'react';
import {
    useForm,
    type DefaultValues,
    type FieldValues,
    type Path,
    type Resolver,
    type UseFormReturn,
} from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';

/**
 * Where a form shows what went wrong.
 *
 * - `input`   — under the field it belongs to (the default).
 * - `message` — one red line at the bottom of the form.
 * - `alert`   — a dialog the user has to dismiss.
 * - `toast`   — a Sonner toast.
 */
type FormErrorDisplay = 'input' | 'message' | 'alert' | 'toast';

interface UseAppFormOptions<TValues extends FieldValues> {
    /** The zod schema; its output type becomes the form's values. */
    schema: z.ZodType<TValues, FieldValues>;
    defaultValues: DefaultValues<TValues>;
    /** Throw from here (or return `submit(...)`) and the form will display it. */
    onSubmit: (values: TValues) => Promise<void> | void;
    errorDisplay?: FormErrorDisplay;
}

interface AppFormExtras {
    /** Hand this straight to a `<form>`'s `onSubmit`. */
    submit: (event?: React.BaseSyntheticEvent) => Promise<void>;
    /**
     * True while `onSubmit` is running. Tracked here rather than read from
     * `formState.isSubmitting`: that one lives behind react-hook-form's
     * subscription proxy, which does not survive being spread onto this object.
     */
    isSubmitting: boolean;
    errorDisplay: FormErrorDisplay;
    /** The form-level message, when the display mode keeps one. */
    formError: string | null;
    dismissError: () => void;
}

type AppForm<TValues extends FieldValues = FieldValues> = UseFormReturn<TValues> & AppFormExtras;

/**
 * `react-hook-form` + a zod schema + one decision about how errors surface.
 *
 * Validation errors come from the schema; submit errors come from whatever
 * `onSubmit` throws (server validation included) — both end up in the same place.
 */
const useAppForm = <TValues extends FieldValues>({
    schema,
    defaultValues,
    onSubmit,
    errorDisplay = 'input',
}: UseAppFormOptions<TValues>): AppForm<TValues> => {
    const methods = useForm<TValues>({
        // The resolver is cast once here rather than at every call site.
        resolver: zodResolver(schema) as Resolver<TValues>,
        defaultValues,
        mode: 'onTouched',
    });
    const [formError, setFormError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    /** Sends a form-level message wherever this form was told to put it. */
    const report = (message: string) => {
        if (errorDisplay === 'alert' || errorDisplay === 'message') {
            setFormError(message);
            return;
        }
        // "toast" — and the fallback for "input": a message that belongs to no
        // field (network failure...) has no input to hang on, and dropping it
        // leaves the user with a stopped spinner and no clue.
        toast.error(message);
    };

    const submit = methods.handleSubmit(
        async (values) => {
            setFormError(null);
            setIsSubmitting(true);

            try {
                await onSubmit(values);
            } catch (error) {
                const { fields, message } = toFormErrors(error);

                // Field-level messages always go back on their field: that is
                // what paints the error border, whatever the display mode is.
                Object.entries(fields).forEach(([field, text]) => {
                    methods.setError(field as Path<TValues>, { message: text });
                });

                if (message) report(message);
                else if (errorDisplay !== 'input') report(Object.values(fields)[0]);
            } finally {
                setIsSubmitting(false);
            }
        },
        (errors) => {
            // With `input`, the fields already say it. Otherwise summarise.
            if (errorDisplay === 'input') return;

            const first = Object.values(errors).find((error) => error?.message);
            report(typeof first?.message === 'string' ? first.message : 'Check the form and try again');
        },
    );

    return {
        ...methods,
        submit,
        isSubmitting,
        errorDisplay,
        formError,
        dismissError: () => setFormError(null),
    };
};

interface FormStatus {
    display: FormErrorDisplay;
    isSubmitting: boolean;
}

/** What fields and buttons inside a `Form` need to know about it. */
const FormStatusContext = createContext<FormStatus>({ display: 'input', isSubmitting: false });

const FormStatusProvider = ({ status, children }: { status: FormStatus; children: ReactNode }) => (
    <FormStatusContext.Provider value={status}>{children}</FormStatusContext.Provider>
);

/** Whether `FormField` should render its own message. */
const useFormDisplay = () => useContext(FormStatusContext).display;

/** True while the surrounding form submits — disable extra actions with it. */
const useFormBusy = () => useContext(FormStatusContext).isSubmitting;

export { FormStatusProvider, useAppForm, useFormBusy, useFormDisplay };
export type { AppForm, FormErrorDisplay, UseAppFormOptions };
