import { z } from 'zod';

/**
 * Shared field schemas. Keep validation rules here rather than in pages, so
 * the same rule cannot drift between two forms.
 */

const link = () =>
    z
        .string()
        .trim()
        .min(1, 'Paste a link to a page with a video.')
        .max(4096, 'That link is too long.')
        .pipe(z.url({ protocol: /^https?$/, error: 'Use a full http:// or https:// link.' }));

const id = (message: string) => z.string().min(1, message);

export const rules = { link, id };
