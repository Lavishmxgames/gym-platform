export const LOCAL_HOSTS: string[];
export function checkLocalUrl(text: string): { ok: true } | { ok: false; reason: string };
export function checkLocalOptions(options: { host?: unknown } | undefined): { ok: true } | { ok: false; reason: string };
