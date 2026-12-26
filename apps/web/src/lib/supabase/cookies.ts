/**
 * Options for the session cookies. The app never creates a Supabase client in the browser, every request
 * goes through the server (ADR 0007), so the browser has no reason to read these cookies. With httpOnly
 * a script injected into a page cannot steal the refresh token. If a browser client is ever added, this
 * must be revisited on purpose.
 */
export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
} as const;

/**
 * How long the browser keeps the session cookies after the last time they were written: 30 days. @supabase/ssr forces its own
 * 400 day maximum on every write and ignores a `maxAge` in `cookieOptions`, so the cap is applied where the cookies are written
 * (`capCookieLifetime`). The cookies are written again whenever the token is refreshed, so this is an inactivity window of the
 * browser, not a fixed time box. The refresh token itself lives as long as Supabase says, see docs/session-security.md.
 */
export const SESSION_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/** Lowers a lifetime above the cap. A removal (`maxAge: 0`) and a shorter lifetime are left as they are */
export function capCookieLifetime<T extends { maxAge?: number | undefined; [key: string]: unknown }>(options: T): T {
  if (typeof options.maxAge !== "number" || options.maxAge <= SESSION_COOKIE_MAX_AGE_SECONDS) return options;
  return { ...options, maxAge: SESSION_COOKIE_MAX_AGE_SECONDS };
}
