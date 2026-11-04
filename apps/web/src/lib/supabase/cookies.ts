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
