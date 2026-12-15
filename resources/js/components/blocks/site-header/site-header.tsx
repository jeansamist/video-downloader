import { Form } from '@/components/form';
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Separator } from '@/components/ui/separator';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { useAppForm, useFormBusy } from '@/hooks/use-app-form';
import { probeSchema, type ProbeSchema } from '@/schemas/downloads.schemas';
import { router } from '@inertiajs/react';
import { ArrowRightIcon, LinkIcon, MoonIcon, SunIcon } from 'lucide-react';
import { useState } from 'react';
import { useFormState, type UseFormRegisterReturn } from 'react-hook-form';

interface SiteHeaderProps {
    title: string;
    /** Hide the quick link field where the page already has a big one. */
    quickLink?: boolean;
}

/** Sticky top bar: sidebar toggle, where you are, a quick "paste a link" field and the theme switch. */
const SiteHeader = ({ title, quickLink = true }: SiteHeaderProps) => (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur supports-backdrop-filter:bg-background/70 sm:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="data-vertical:h-4 data-vertical:self-center" />
        <Breadcrumb className="hidden sm:block">
            <BreadcrumbList>
                <BreadcrumbItem>
                    <BreadcrumbPage>{title}</BreadcrumbPage>
                </BreadcrumbItem>
            </BreadcrumbList>
        </Breadcrumb>
        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
            {quickLink ? <QuickLinkForm /> : null}
            <ThemeToggle />
        </div>
    </header>
);

/** Starts a new download from anywhere: the new download page picks the link up and reads it. */
const QuickLinkForm = () => {
    const form = useAppForm<ProbeSchema>({
        schema: probeSchema,
        defaultValues: { url: '' },
        errorDisplay: 'toast',
        onSubmit: ({ url }) => {
            router.visit(`/?url=${encodeURIComponent(url)}`);
            form.reset();
        },
    });

    return (
        <Form form={form} className="w-full max-w-sm">
            <QuickLinkInput register={form.register('url')} />
        </Form>
    );
};

const QuickLinkInput = ({ register }: { register: UseFormRegisterReturn<'url'> }) => {
    const { isValid } = useFormState();
    const busy = useFormBusy();

    return (
        <InputGroup className="h-9 bg-muted/50">
            <InputGroupAddon>
                <LinkIcon />
            </InputGroupAddon>
            <InputGroupInput
                {...register}
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder="Paste a link to download"
                aria-label="Link to download"
            />
            <InputGroupAddon align="inline-end">
                <InputGroupButton
                    type="submit"
                    size="icon-xs"
                    variant="default"
                    disabled={busy || !isValid}
                    aria-label="Start a download"
                >
                    <ArrowRightIcon />
                </InputGroupButton>
            </InputGroupAddon>
        </InputGroup>
    );
};

const ThemeToggle = () => {
    const [dark, setDark] = useState(
        () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
    );

    const toggle = () => {
        const next = !dark;
        document.documentElement.classList.toggle('dark', next);
        localStorage.setItem('theme', next ? 'dark' : 'light');
        setDark(next);
    };

    return (
        <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggle}
            aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
        >
            {dark ? <SunIcon /> : <MoonIcon />}
        </Button>
    );
};

export { SiteHeader };
