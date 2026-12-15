import { Button } from '@/components/ui/button';
import { Head, Link } from '@inertiajs/react';
import { ArrowLeftIcon } from 'lucide-react';

interface Props {
    error: {
        status: number;
        message: string;
    };
}

export default function Error({ error }: Props) {
    return (
        <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background px-6 text-center">
            <Head title={`${error.status}`} />
            <div className="flex flex-col items-center gap-2">
                <span className="text-6xl font-semibold tracking-tight text-muted-foreground/60 tabular-nums">
                    {error.status}
                </span>
                <p className="max-w-sm text-muted-foreground">{error.message}</p>
            </div>
            <Button variant="outline" render={<Link href="/" />} nativeButton={false}>
                <ArrowLeftIcon data-icon="inline-start" /> Back to downloads
            </Button>
        </main>
    );
}
