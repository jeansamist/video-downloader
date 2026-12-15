import { rules } from '@/lib/validation';
import { z } from 'zod';

/**
 * Shapes the download endpoints accept. Keys are snake_case, as the Rust
 * input structs expect.
 */

export const probeSchema = z.object({
    url: rules.link(),
});
export type ProbeSchema = z.infer<typeof probeSchema>;

export const newDownloadSchema = z.object({
    probe_id: rules.id('Fetch the link again.'),
    format_id: rules.id('Choose a format.'),
});
export type NewDownloadSchema = z.infer<typeof newDownloadSchema>;
