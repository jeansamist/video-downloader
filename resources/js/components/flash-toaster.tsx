import { Toaster } from '@/components/ui/sonner';
import { usePage } from '@inertiajs/react';
import { useEffect } from 'react';
import { toast, type ToasterProps } from 'sonner';

export function FlashToaster(props: ToasterProps) {
    const { flash, props: shared } = usePage();

    useEffect(() => {
        if (flash.toast) toast(flash.toast);
    }, [flash]);

    useEffect(() => {
        if (shared.status) toast(shared.status);
    }, [shared.status]);

    return <Toaster richColors {...props} />;
}
