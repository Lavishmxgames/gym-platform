import { z } from "zod";

/** Where the form of the export posts to. Under the localized private area, so the proxy refreshes the session first. */
export const exportPath = (locale: string) => `/${locale}/app/account/export`;

/**
 * What the route answers when it does not hand over the file, as a code and nothing else. The words shown to the person
 * come from the messages of the page, the route never sends text and never anything from the data.
 */
export const EXPORT_ERRORS = [
  "invalid_input",
  "bad_origin",
  "unauthenticated",
  "wrong_password",
  "locked",
  "rate_limited",
  "export_limited",
  "too_large",
  "recent_sign_in",
  "captcha_required",
  "captcha_failed",
  "timeout",
  "unavailable",
  "failed",
] as const;

export type ExportError = (typeof EXPORT_ERRORS)[number];

export const exportErrorSchema = z.object({
  error: z.enum(EXPORT_ERRORS),
  /** Minutes until the next try, only with `locked` and `export_limited` */
  retryMinutes: z.number().int().min(1).max(1440).optional(),
});

export type ExportFailure = z.infer<typeof exportErrorSchema>;

/** The file name the server proposed, only if it is a plain one, else a fixed name. */
export function fileNameFrom(disposition: string | null): string {
  const match = disposition ? /filename="(gym-export-\d{4}-\d{2}-\d{2}\.json)"/.exec(disposition) : null;
  return match?.[1] ?? "gym-export.json";
}
