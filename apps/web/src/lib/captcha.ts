import { captchaTokenSchema, turnstileSiteKeySchema } from "@gym/shared";
import { TURNSTILE_ORIGIN } from "./turnstile-origin";

/**
 * Optional Cloudflare Turnstile CAPTCHA, see ADR 0020. It is on only when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set, and
 * with it unset nothing about the sign in flows changes. The key is public by design, it ships to the browser.
 */

export const TURNSTILE_SCRIPT_URL = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js`;

type SiteKeyEnv = { NEXT_PUBLIC_TURNSTILE_SITE_KEY?: string | undefined };

/**
 * Next.js replaces `process.env.NEXT_PUBLIC_*` only when it is written out in full, so the default reads the variable
 * by name. A value with a wrong shape counts as unset, see `turnstileSiteKeySchema`.
 */
export function turnstileSiteKey(env: SiteKeyEnv = { NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY }): string | undefined {
  const parsed = turnstileSiteKeySchema.safeParse(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  return parsed.success ? parsed.data : undefined;
}

export function isCaptchaEnabled(env?: SiteKeyEnv): boolean {
  return turnstileSiteKey(env) !== undefined;
}

/** What goes into `options` of a Supabase auth call: the token when there is one, nothing otherwise. */
export type CaptchaOptions = { captchaToken?: string };

export type CaptchaRead = { ok: true; options: CaptchaOptions } | { ok: false };

/**
 * Reads the token the form posted. With the CAPTCHA off, the field is ignored and the options stay empty, so every call
 * is exactly what it was before. With it on, a missing or malformed token stops the request here: Supabase would refuse
 * it anyway and it would only spend a call. The token is never logged and never echoed back.
 */
export function readCaptcha(value: unknown, env?: SiteKeyEnv): CaptchaRead {
  if (!isCaptchaEnabled(env)) return { ok: true, options: {} };
  const token = captchaTokenSchema.safeParse(value);
  return token.success ? { ok: true, options: { captchaToken: token.data } } : { ok: false };
}

/** Supabase answers `captcha_failed` when the token is missing, wrong, expired or already used. */
export function isCaptchaRefusal(error: { code?: string | undefined }): boolean {
  return error.code === "captcha_failed";
}

/**
 * What the person is told when Supabase refuses the token. With the CAPTCHA on, a retry makes sense. With the site key
 * unset the app sent no token on purpose, so the refusal means CAPTCHA was enabled in Supabase before the key was
 * deployed: nothing the person can do, and the honest answer is that the service is not available right now.
 */
export function captchaRefusalAnswer(env?: SiteKeyEnv): "captcha_failed" | "unavailable" {
  return isCaptchaEnabled(env) ? "captcha_failed" : "unavailable";
}

/**
 * Supabase refuses a sign up when new users are not allowed. The answer is the same for any email, existing or not, so
 * recognizing it tells nothing about who has an account. GoTrue sends the code `signup_disabled` with the message
 * "Signups not allowed for this instance", and "Signups not allowed for otp" for the one time code flow (code
 * `otp_disabled`). Older servers sent only the message, so both are read.
 */
export function isSignupClosed(error: { code?: string | undefined; message?: string | undefined }): boolean {
  if (error.code === "signup_disabled" || error.code === "otp_disabled") return true;
  return /signups? not allowed/i.test(error.message ?? "");
}
