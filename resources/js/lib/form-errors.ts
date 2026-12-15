import type { Errors } from '@inertiajs/core';

/** What Inertia hands back when the server rejects a form: field → message. */
class ValidationError extends Error {
    constructor(readonly errors: Errors) {
        super(Object.values(errors)[0] ?? 'Check the form and try again');
        this.name = 'ValidationError';
    }
}

interface FormErrors {
    /** Field name → message, ready for `setError`. */
    fields: Record<string, string>;
    /** Anything that does not belong to a field. */
    message?: string;
}

/**
 * Turns whatever `onSubmit` threw into something a form can display: per-field
 * messages when the server named a field, a form-level message otherwise.
 */
const toFormErrors = (error: unknown): FormErrors => {
    if (error instanceof ValidationError) return { fields: { ...error.errors } };

    return { fields: {}, message: error instanceof Error ? error.message : 'Something went wrong' };
};

export { toFormErrors, ValidationError };
export type { FormErrors };
