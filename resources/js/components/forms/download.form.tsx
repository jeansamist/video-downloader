import { Form } from '@/components/form';
import { RevealError } from '@/components/reveal';
import { SubmitButton } from '@/components/submit-button';
import { Badge } from '@/components/ui/badge';
import { FieldSet, FieldLegend } from '@/components/ui/field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAppForm } from '@/hooks/use-app-form';
import { formatBytes } from '@/lib/format';
import { submit } from '@/lib/submit';
import { cn } from '@/lib/utils';
import { newDownloadSchema, type NewDownloadSchema } from '@/schemas/downloads.schemas';
import type { FormatOption, ProbeResult } from '@/types/downloads';
import { AudioLinesIcon, DownloadIcon, FilmIcon, ZapIcon } from 'lucide-react';
import { useState } from 'react';
import { useController, useFormContext, useWatch } from 'react-hook-form';

interface DownloadFormProps {
    probe: ProbeResult;
    onQueued: () => void;
}

type Kind = 'video' | 'audio';

/** Step two: pick a resolution or an audio track, and the server starts downloading it. */
const DownloadForm = ({ probe, onQueued }: DownloadFormProps) => {
    const videos = probe.formats.filter((format) => format.kind !== 'audio');
    const audios = probe.formats.filter((format) => format.kind === 'audio');
    const [tab, setTab] = useState<Kind>(videos.length ? 'video' : 'audio');

    const form = useAppForm<NewDownloadSchema>({
        schema: newDownloadSchema,
        defaultValues: { probe_id: probe.id, format_id: defaultFormat(probe.formats)?.id ?? '' },
        errorDisplay: 'toast',
        onSubmit: async (values) => {
            await submit('post', '/downloads', values, { preserveScroll: true });
            onQueued();
        },
    });

    const switchTo = (next: Kind) => {
        setTab(next);
        const first = (next === 'video' ? defaultFormat(videos) : audios[0]) ?? undefined;
        if (first) form.setValue('format_id', first.id, { shouldValidate: true });
    };

    return (
        <Form form={form}>
            <Tabs value={tab} onValueChange={(value) => switchTo(value as Kind)}>
                <TabsList variant="line" className="border-b pb-1">
                    <TabsTrigger value="video" disabled={!videos.length}>
                        <FilmIcon /> Video
                        <CountBadge count={videos.length} />
                    </TabsTrigger>
                    <TabsTrigger value="audio" disabled={!audios.length}>
                        <AudioLinesIcon /> Audio only
                        <CountBadge count={audios.length} />
                    </TabsTrigger>
                </TabsList>
            </Tabs>

            <FormatPicker formats={tab === 'video' ? videos : audios} />

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Choice formats={probe.formats} />
                <SubmitButton className="w-full sm:w-auto">
                    <DownloadIcon data-icon="inline-start" /> Download
                </SubmitButton>
            </div>
        </Form>
    );
};

const CountBadge = ({ count }: { count: number }) => (
    <Badge variant="secondary" className="h-4.5 min-w-4.5 px-1.5 text-[10px] tabular-nums">
        {count}
    </Badge>
);

/** Formats as cards: the resolution big, the size and file type beside it. */
const FormatPicker = ({ formats }: { formats: FormatOption[] }) => {
    const { control } = useFormContext<NewDownloadSchema>();
    const { field, fieldState } = useController({ name: 'format_id', control });

    return (
        <FieldSet data-invalid={Boolean(fieldState.error)}>
            <FieldLegend className="sr-only">Format</FieldLegend>
            <RadioGroup
                name={field.name}
                value={field.value}
                onValueChange={(value) => field.onChange(value as string)}
                className="grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4"
            >
                {formats.map((format) => {
                    const checked = field.value === format.id;
                    const id = `format-${format.id}`;

                    return (
                        <label
                            key={format.id}
                            htmlFor={id}
                            className={cn(
                                'relative flex cursor-pointer flex-col gap-3 rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/50',
                                'has-focus-visible:ring-3 has-focus-visible:ring-ring/50',
                                checked && 'border-primary bg-primary/5 ring-1 ring-primary hover:bg-primary/5',
                            )}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <span className="text-lg leading-none font-semibold tracking-tight">
                                    {headline(format)}
                                </span>
                                <RadioGroupItem id={id} value={format.id} />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <span className="text-sm font-medium tabular-nums">
                                    {formatBytes(format.filesize, format.filesize_estimated)}
                                </span>
                                <div className="flex flex-wrap items-center gap-1">
                                    <Badge variant="outline" className="uppercase">
                                        {format.ext}
                                    </Badge>
                                    {format.fps && format.fps > 30 ? (
                                        <Badge variant="outline">{Math.round(format.fps)} fps</Badge>
                                    ) : null}
                                    {format.engine === 'rust-segmented' ? (
                                        <Badge variant="secondary">
                                            <ZapIcon data-icon="inline-start" /> Fast
                                        </Badge>
                                    ) : null}
                                </div>
                                <span className="truncate text-xs text-muted-foreground" title={codecs(format)}>
                                    {codecs(format) || format.label}
                                </span>
                            </div>
                        </label>
                    );
                })}
            </RadioGroup>
            <RevealError message={fieldState.error?.message} offset="-mt-3" />
        </FieldSet>
    );
};

/** Repeats the pick in words next to the button, so it's clear what will download. */
const Choice = ({ formats }: { formats: FormatOption[] }) => {
    const id = useWatch<NewDownloadSchema, 'format_id'>({ name: 'format_id' });
    const format = formats.find((candidate) => candidate.id === id);
    if (!format) return <span className="text-sm text-muted-foreground">Pick a format.</span>;

    return (
        <span className="text-sm text-muted-foreground">
            You'll get <span className="font-medium text-foreground">{headline(format)}</span> as{' '}
            {format.ext.toUpperCase()}, {formatBytes(format.filesize, format.filesize_estimated).replace('~', 'about ')}
            .
        </span>
    );
};

const headline = (format: FormatOption) => (format.height ? `${format.height}p` : format.label);

const codecs = (format: FormatOption) =>
    [format.vcodec, format.acodec]
        .filter(Boolean)
        .map((codec) => codec!.split('.')[0])
        .join(' + ');

/** The best video at or below 1080p suits most screens without a huge file. */
const defaultFormat = (formats: FormatOption[]) => {
    const videos = formats.filter((format) => format.kind !== 'audio');
    return videos.find((format) => format.height && format.height <= 1080) ?? videos[0] ?? formats[0];
};

export { DownloadForm };
