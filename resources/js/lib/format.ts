const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

export function formatBytes(bytes: number | null | undefined, estimated = false): string {
    if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'Unknown size';

    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < UNITS.length - 1) {
        value /= 1024;
        unit++;
    }

    const digits = value >= 100 || unit === 0 ? 0 : 1;
    return `${estimated ? '~' : ''}${value.toFixed(digits)} ${UNITS[unit]}`;
}

export function formatDuration(seconds: number | null | undefined): string | null {
    if (!seconds) return null;

    const total = Math.round(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');

    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function formatEta(remaining: number, speed: number | null): string | null {
    if (!speed || speed <= 0 || remaining <= 0) return null;
    return formatDuration(remaining / speed);
}

export function percentOf(done: number, total: number | null): number | null {
    if (!total || total <= 0) return null;
    return Math.min(100, (done / total) * 100);
}
