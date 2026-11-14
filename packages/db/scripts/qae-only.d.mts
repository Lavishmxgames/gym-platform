export const QAE_REF: string;
export const DEV_REF: string;
export const E2E_EMAIL_DOMAIN: string;
export const E2E_EMAIL_PREFIX: string;
export function checkQaeDatabaseUrl(text: unknown): { ok: true } | { ok: false; reason: string };
export function checkQaeOptions(options: { host?: unknown; user?: unknown } | undefined): { ok: true } | { ok: false; reason: string };
export function isE2eEmail(email: unknown): boolean;
export const E2E_MARKER_KEY: string;
export function planAccountDeletion(
  rows: { id: string; email: string; marked: boolean }[],
  allowedEmails: string[],
): { ids: string[]; unmarked: number; foreign: number; abort: boolean };
