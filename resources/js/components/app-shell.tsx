import { AppSidebar } from '@/components/blocks/app-sidebar/app-sidebar';
import { SiteHeader } from '@/components/blocks/site-header/site-header';
import { FlashToaster } from '@/components/flash-toaster';
import { Button } from '@/components/ui/button';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { Head, Link } from '@inertiajs/react';
import type { ComponentProps, ReactNode } from 'react';

interface AppShellProps {
    title: string;
    /** The sticky header's quick link field; off on the page that already has one. */
    quickLink?: boolean;
    /** Keep long pages readable; wide dashboards use the full width. */
    width?: 'narrow' | 'wide';
    children: ReactNode;
}

/** The frame around every page: sidebar, sticky header, and a centred content column. */
const AppShell = ({ title, quickLink = true, width = 'wide', children }: AppShellProps) => (
    <SidebarProvider>
        <Head title={title} />
        <AppSidebar />
        <SidebarInset>
            <SiteHeader title={title} quickLink={quickLink} />
            <div
                className={cn(
                    'mx-auto flex w-full flex-col gap-6 px-4 pt-6 pb-16 sm:px-6 sm:pt-8',
                    width === 'wide' ? 'max-w-7xl' : 'max-w-4xl',
                )}
            >
                {children}
            </div>
        </SidebarInset>
        <FlashToaster position="bottom-right" />
    </SidebarProvider>
);

/** A plain link styled as a button, for actions that navigate. */
const LinkButton = ({ href, ...rest }: ComponentProps<typeof Button> & { href: string }) => (
    <Button {...rest} render={<Link href={href} />} nativeButton={false} />
);

export { AppShell, LinkButton };
