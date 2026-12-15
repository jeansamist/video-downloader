import { ValidationError } from '@/lib/form-errors';
import type { Method, RequestPayload, VisitHelperOptions } from '@inertiajs/core';
import { router } from '@inertiajs/react';

const NETWORK_ERROR = "We couldn't reach the server. Check your connection and try again.";

/**
 * An Inertia visit as a promise, so `useAppForm` can await it: resolves once
 * the visit finishes, rejects with a `ValidationError` when the server sends
 * errors back, or a plain `Error` when the request never got there.
 */
const submit = (method: Method, url: string, data: RequestPayload = {}, options: VisitHelperOptions = {}) =>
    new Promise<void>((resolve, reject) => {
        router.visit(url, {
            ...options,
            method,
            data,
            onError: (errors) => reject(new ValidationError(errors)),
            onNetworkError: () => {
                reject(new Error(NETWORK_ERROR));
                // The form reports it; skip Inertia's default handling.
                return false;
            },
            // Runs after the callbacks above too; a settled promise ignores it.
            onFinish: () => resolve(),
        });
    });

export { submit };
