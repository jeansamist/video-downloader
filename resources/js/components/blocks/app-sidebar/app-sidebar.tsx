import { Button } from '@/components/ui/button';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarRail,
} from '@/components/ui/sidebar';
import { Link, usePage } from '@inertiajs/react';
import { ArrowRightIcon, HardDriveDownloadIcon, LibraryIcon, PlugIcon, PlusIcon, type LucideIcon } from 'lucide-react';
import type { ComponentProps } from 'react';

interface NavItem {
    title: string;
    href: string;
    icon: LucideIcon;
}

const SECTIONS: { label: string; items: NavItem[] }[] = [
    { label: 'Download', items: [{ title: 'New download', href: '/', icon: PlusIcon }] },
    { label: 'Library', items: [{ title: 'Library', href: '/library', icon: LibraryIcon }] },
    { label: 'Developers', items: [{ title: 'API', href: '/api-access', icon: PlugIcon }] },
];

/** Logo on top, uppercase sections, and a short pointer to the API at the bottom. Collapses to icons. */
const AppSidebar = (props: ComponentProps<typeof Sidebar>) => {
    const { url } = usePage();
    const path = url.split('?')[0];

    return (
        <Sidebar collapsible="icon" {...props}>
            <SidebarHeader className="h-16 justify-center border-b border-sidebar-border">
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton
                            size="lg"
                            tooltip="Downloader"
                            render={<Link href="/" />}
                            className="h-12 group-data-[collapsible=icon]:p-0!"
                        >
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                                <HardDriveDownloadIcon className="size-4" />
                            </span>
                            <span className="flex min-w-0 flex-col leading-tight">
                                <span className="truncate text-base font-semibold">Downloader</span>
                                <span className="truncate text-xs text-muted-foreground">
                                    Save videos from any link
                                </span>
                            </span>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>

            <SidebarContent className="gap-0 py-2">
                {SECTIONS.map((section) => (
                    <SidebarGroup key={section.label}>
                        <SidebarGroupLabel className="text-[11px] font-semibold tracking-wider uppercase">
                            {section.label}
                        </SidebarGroupLabel>
                        <SidebarMenu>
                            {section.items.map((item) => (
                                <SidebarMenuItem key={item.href}>
                                    <SidebarMenuButton
                                        isActive={path === item.href}
                                        tooltip={item.title}
                                        render={<Link href={item.href} />}
                                    >
                                        <item.icon />
                                        <span>{item.title}</span>
                                    </SidebarMenuButton>
                                </SidebarMenuItem>
                            ))}
                        </SidebarMenu>
                    </SidebarGroup>
                ))}
            </SidebarContent>

            <SidebarFooter className="group-data-[collapsible=icon]:hidden">
                <div className="flex flex-col gap-3 rounded-2xl border border-sidebar-border bg-background p-4">
                    <span className="flex size-9 items-center justify-center rounded-full border text-muted-foreground">
                        <PlugIcon className="size-4" />
                    </span>
                    <div className="flex flex-col gap-1">
                        <p className="text-sm font-medium">Use it from other apps</p>
                        <p className="text-xs text-muted-foreground">
                            Send links over the API and collect the files when they're ready.
                        </p>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        className="self-start"
                        render={<Link href="/api-access" />}
                        nativeButton={false}
                    >
                        See the API <ArrowRightIcon data-icon="inline-end" />
                    </Button>
                </div>
            </SidebarFooter>
            <SidebarRail />
        </Sidebar>
    );
};

export { AppSidebar };
