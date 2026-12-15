import { ValidationError } from '@/lib/form-errors';

/**
 * A JSON POST outside Inertia's page visits, shaped like `submit`: resolves with
 * the payload, rejects with a `ValidationError` on 422 so the form puts each
 * message on its field.
 */
const postJson = async <T>(url: string, body: unknown): Promise<T> => {
    const token = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content ?? '';

    let response: Response;
    try {
        response = await fetch(url, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-CSRF-TOKEN': token,
            },
            body: JSON.stringify(body),
        });
    } catch {
        throw new Error("We couldn't reach the server. Check your connection and try again.");
    }

    const payload = await response.json().catch(() => null);
    if (response.ok) return payload as T;

    if (response.status === 422 && payload?.errors) {
        const errors = Object.fromEntries(
            Object.entries(payload.errors as Record<string, string[] | string>).map(([field, messages]) => [
                field,
                Array.isArray(messages) ? messages[0] : messages,
            ]),
        );
        throw new ValidationError(errors);
    }

    throw new Error(payload?.message ?? `The server answered with an error (${response.status}).`);
};

export { postJson };
