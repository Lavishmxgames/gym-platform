import { z } from "zod";
import { currentPasswordSchema } from "./auth";

// Export and erasure of the account (issue 32, ADR 0011). The rules live in the database, these are the shapes the web
// app checks around them: the request, the phrase that confirms an erasure and the document that comes back.

/** Name and version of the document made by `public.export_my_data()`. A change of shape raises the version. */
export const EXPORT_FORMAT = "gym-account-export";
export const EXPORT_FORMAT_VERSION = 1;

/** Exports allowed per account and hour, enforced by `public.begin_export_attempt()` in the database. */
export const EXPORT_LIMIT_PER_HOUR = 3;

/** The form of the export: the current password, asked again because the file holds health data. */
export const exportRequestSchema = z.object({ currentPassword: currentPasswordSchema });

/**
 * The document as far as the web app needs to trust it: what identifies it. The rest is passed through untouched, the
 * app never reads or logs the contents.
 */
export const exportDocumentSchema = z.looseObject({
  format: z.literal(EXPORT_FORMAT),
  format_version: z.literal(EXPORT_FORMAT_VERSION),
  exported_at: z.string().min(1),
  user_id: z.uuid(),
});

/**
 * What the database answers, as a value and not as an exception, when the account is too big for one document. It is
 * a value so the export is charged to the allowance of three per hour (migration 0022).
 */
export const exportTooLargeSchema = z.looseObject({
  format: z.literal("gym-account-export-error"),
  error: z.literal("export_too_large"),
});

/** A file name with no personal data: only the day, in UTC. */
export function exportFileName(now: Date): string {
  return `gym-export-${now.toISOString().slice(0, 10)}.json`;
}

/**
 * Seconds to wait, from the DETAIL of the database error of the export limit (`retry_after_seconds=1234`). Returns null
 * for anything else, so a made up text never becomes a header.
 */
export function parseRetryAfter(detail: unknown): number | null {
  if (typeof detail !== "string") return null;
  const match = /^retry_after_seconds=(\d{1,5})$/.exec(detail);
  if (!match) return null;
  const seconds = Number(match[1]);
  return seconds >= 1 && seconds <= 86_400 ? seconds : null;
}

/** The phrase typed to confirm an erasure, in the language of the screen. */
export const ERASE_PHRASES = { es: "ELIMINAR MI CUENTA", en: "DELETE MY ACCOUNT" } as const;

/** Compares ignoring case, accents of the keyboard layout cannot matter here: only spaces at the ends and in a row. */
function normalizePhrase(text: string): string {
  return text.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleUpperCase("en-US");
}

export function erasePhrase(locale: string): string {
  return locale === "es" ? ERASE_PHRASES.es : ERASE_PHRASES.en;
}

/** True only when the text is exactly the phrase of the language, spaces at the ends and letter case aside. */
export function confirmsErasure(input: unknown, locale: string): boolean {
  return typeof input === "string" && input.length <= 100 && normalizePhrase(input) === erasePhrase(locale);
}

/** The form of the erasure. The phrase is compared by `confirmsErasure`, it needs the language. */
export const eraseRequestSchema = z.object({
  currentPassword: currentPasswordSchema,
  confirmation: z.string().max(100),
});
