import { z } from "zod";

/** Name of the hidden form field that carries the Cloudflare Turnstile token to the server actions. */
export const CAPTCHA_FIELD = "captcha_token";

/** Cloudflare documents a token of up to 2048 characters. */
export const CAPTCHA_TOKEN_MAX_LENGTH = 2048;

/**
 * A Turnstile token: a text of printable ASCII without spaces, never empty and never longer than 2048 characters.
 * The server does not try to read it, Supabase checks it with Cloudflare. This only keeps odd input out of the call.
 * The token is a credential for one use, it must never be logged.
 */
export const captchaTokenSchema = z
  .string()
  .min(1)
  .max(CAPTCHA_TOKEN_MAX_LENGTH)
  .regex(/^[\x21-\x7e]+$/);

/**
 * A Turnstile site key is public by design. Real ones start with `0x`, the test keys of Cloudflare start with `1x`, `2x`
 * or `3x`. Only the shape is checked, so a pasted quote or a stray word does not turn the widget on. Surrounding
 * whitespace, such as a line break pasted with the value, is trimmed.
 */
export const turnstileSiteKeySchema = z
  .string()
  .trim()
  .regex(/^[0-3]x[A-Za-z0-9_-]{6,64}$/);
