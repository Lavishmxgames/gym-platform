/**
 * The origin of the request, only when it matches the host that served it.
 * Used to build the link of the confirmation email. Supabase also checks the link against its allow list,
 * this makes sure a forged Origin header is never even sent there.
 */
export function trustedOrigin(headers: Headers): string | null {
  const origin = headers.get("origin");
  const host = (headers.get("x-forwarded-host") ?? headers.get("host"))?.split(",")[0]?.trim();
  if (!origin || !host) return null;
  try {
    const url = new URL(origin);
    // Plain http is only for the local machine, so an email link never points to an unencrypted address
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
    return url.host === host ? url.origin : null;
  } catch {
    return null;
  }
}
