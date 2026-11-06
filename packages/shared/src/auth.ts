import { z } from "zod";

/** Between 10 and 72 characters. 72 is the limit of bcrypt, which Supabase uses for passwords. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 72;

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** Length in bytes of the UTF-8 form of a text, bcrypt counts bytes and not characters. */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH)
  .max(PASSWORD_MAX_LENGTH)
  .refine((password) => utf8ByteLength(password) <= PASSWORD_MAX_LENGTH, "password is longer than 72 bytes");

export const credentialsSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export type Credentials = z.infer<typeof credentialsSchema>;

/**
 * Returns a path that stays on this site, or the fallback.
 * A redirect target that comes from a query string must never send people to another host.
 * Rejects absolute URLs, scheme relative `//host`, backslashes and control characters.
 */
export function safeRedirectPath(input: unknown, fallback: string): string {
  if (typeof input !== "string") return fallback;
  if (!input.startsWith("/")) return fallback;
  if (input.startsWith("//")) return fallback;
  for (const character of input) {
    const code = character.codePointAt(0) ?? 0;
    // Control characters are stripped by URL parsers, which can turn "/\t/host" into "//host"
    if (code <= 0x1f || code === 0x7f || character === "\\") return fallback;
  }
  return input;
}

export const resetRequestSchema = z.object({ email: emailSchema });

/** A new password typed twice. The two must match, a typo would lock the person out. */
export const newPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((value) => value.password === value.confirm, { path: ["confirm"], message: "the passwords do not match" });

export const emailChangeSchema = z.object({ email: emailSchema });

/**
 * The current password, asked again before a sensitive change. It only has to be there and fit bcrypt, an older account
 * may have a shorter one than we ask for now.
 */
export const currentPasswordSchema = z
  .string()
  .min(1)
  .max(PASSWORD_MAX_LENGTH)
  .refine((password) => utf8ByteLength(password) <= PASSWORD_MAX_LENGTH, "password is longer than 72 bytes");

/** Name of the counter of wrong current passwords in the database, see migration 0019. */
export const CURRENT_PASSWORD_ACTION = "current_password";

/** What `begin_password_attempt` answers: one row, may the attempt go on and how long until the window ends. */
export const attemptGateSchema = z
  .array(z.object({ allowed: z.boolean(), retry_after_seconds: z.number().int().min(0).max(86_400) }))
  .length(1);

/** How long after the reset link a session still counts as a recovery session. */
export const RECOVERY_WINDOW_SECONDS = 3600;

/**
 * Tells a session opened by the link of a password reset from a normal one, with the authentication methods (amr)
 * claim of the access token. The claim must come from a token that was already verified, never from the client.
 * It fails closed: anything that is not a recent entry with the method `recovery` and a timestamp is a normal session.
 */
export function isRecoveryAmr(amr: unknown, nowSeconds: number): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (method !== "recovery" || typeof timestamp !== "number" || !Number.isFinite(timestamp)) return false;
    // A timestamp in the future is not believed beyond a minute of clock difference
    return timestamp <= nowSeconds + 60 && nowSeconds - timestamp <= RECOVERY_WINDOW_SECONDS;
  });
}
