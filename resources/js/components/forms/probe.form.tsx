import { Form } from '@/components/form';
import { RevealError } from '@/components/reveal';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';
import { useAppForm, useFormBusy } from '@/hooks/use-app-form';
import { postJson } from '@/lib/json';
import { probeSchema, type ProbeSchema } from '@/schemas/downloads.schemas';
import type { ProbeResult } from '@/types/downloads';
import { ArrowRightIcon, ClipboardPasteIcon, LinkIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useController, useFormContext, useFormState } from 'react-hook-form';

interface ProbeFormProps {
    /** A link handed over by the header's quick field; read right away. */
    initialUrl?: string | null;
    /** Called with the token the server reports this probe's progress under. */
    onStart: (progress: string) => void;
    onResult: (probe: ProbeResult) => void;
    onFail: () => void;
}

/** Step one: the server reads the link and lists every format it can download. */
const ProbeForm = ({ initialUrl, onStart, onResult, onFail }: ProbeFormProps) => {
    const form = useAppForm<ProbeSchema>({
        schema: probeSchema,
        defaultValues: { url: initialUrl ?? '' },
        onSubmit: async (values) => {
            const progress = randomUuid();
            onStart(progress);
            try {
                onResult(await postJson<ProbeResult>('/probes', { ...values, progress }));
            } catch (error) {
                onFail();
                throw error;
            }
        },
    });

    const handled = useRef<string | null>(null);
    useEffect(() => {
        if (!initialUrl || handled.current === initialUrl) return;
        handled.current = initialUrl;
        form.setValue('url', initialUrl, { shouldValidate: true, shouldTouch: true });
        void form.submit();
    }, [initialUrl, form]);

    const paste = async () => {
        try {
            const text = (await navigator.clipboard.readText()).trim();
            if (!text) return;
            form.setValue('url', text, { shouldValidate: true, shouldTouch: true });
            await form.submit();
        } catch {
            // Clipboard access was denied; typing or pasting by hand still works...
        }
    };

    return (
        <Form form={form}>
            <LinkField onPaste={paste} />
        </Form>
    );
};

/** A random v4 UUID; `crypto.randomUUID` is missing on plain-HTTP origins such as a LAN address. */
const randomUuid = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

/** The big link field, with paste and go buttons inside it. */
const LinkField = ({ onPaste }: { onPaste: () => void }) => {
    const { control } = useFormContext<ProbeSchema>();
    const { field, fieldState } = useController({ name: 'url', control });
    const { isValid } = useFormState({ control });
    const busy = useFormBusy();
    const invalid = Boolean(fieldState.error);

    return (
        <Field data-invalid={invalid}>
            <FieldLabel htmlFor="field-url" className="sr-only">
                Link to the video
            </FieldLabel>
            <InputGroup className="h-14 bg-background px-1 text-base shadow-xs has-[[data-slot=input-group-control]:focus-visible]:ring-4">
                <InputGroupAddon className="pl-3">
                    <LinkIcon className="size-5" />
                </InputGroupAddon>
                <InputGroupInput
                    {...field}
                    id="field-url"
                    type="url"
                    inputMode="url"
                    autoComplete="off"
                    autoFocus
                    placeholder="Paste a link: YouTube, Vimeo, X, TikTok…"
                    aria-invalid={invalid}
                    className="text-base md:text-base"
                />
                <InputGroupAddon align="inline-end" className="gap-1 pr-1">
                    <InputGroupButton
                        size="sm"
                        className="hidden h-9 px-3 sm:flex"
                        onClick={onPaste}
                        aria-label="Paste from clipboard and read it"
                    >
                        <ClipboardPasteIcon /> Paste
                    </InputGroupButton>
                    <Button type="submit" size="lg" disabled={busy || !isValid} className="h-11">
                        {busy ? <Spinner /> : null}
                        Get formats
                        {busy ? null : <ArrowRightIcon data-icon="inline-end" />}
                    </Button>
                </InputGroupAddon>
            </InputGroup>
            <RevealError message={fieldState.error?.message} offset="-mt-3" />
            <FieldDescription>
                Works with most video sites, embedded players, and direct .m3u8, .mpd or .mp4 links.
            </FieldDescription>
        </Field>
    );
};

export { ProbeForm };
