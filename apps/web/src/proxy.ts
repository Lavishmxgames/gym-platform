import createMiddleware from "next-intl/middleware";
import { NextRequest, type NextResponse } from "next/server";
import { routing } from "./i18n/routing";
import { isCaptchaEnabled } from "./lib/captcha";
import { PATHNAME_HEADER } from "./lib/consent-path";
import { buildCsp, createNonce, cspHeaderName, isCspEnforced } from "./lib/csp";
import { refreshSession } from "./lib/supabase/proxy";

const handleI18n = createMiddleware(routing);

export default async function proxy(original: NextRequest) {
  // The policy goes on the request too, that is how Next.js finds the nonce and puts it on its own scripts
  const csp = buildCsp(createNonce(), { turnstile: isCaptchaEnabled() });
  const header = cspHeaderName(isCspEnforced());
  const headers = new Headers(original.headers);
  // Next.js reads the nonce from either header, so a copy sent by the client must never get through
  headers.delete("content-security-policy");
  headers.delete("content-security-policy-report-only");
  headers.set(header, csp);
  // The layout of /app cannot read the path, and the consent gate must not redirect from the consent screen (ADR 0021). Always overwritten,
  // so a value sent by the client never gets through. It is only used to avoid a redirect loop: the pages run the gate themselves
  headers.set(PATHNAME_HEADER, original.nextUrl.pathname);
  const request = new NextRequest(original, { headers });

  let applySession = (response: NextResponse) => response;
  try {
    // First the session, so the localized response forwards the refreshed cookies to the page
    applySession = await refreshSession(request);
  } catch (error) {
    // Refreshing the session is best effort, a failure must not take the whole site down
    // Only the kind of error: its message can carry a url, a token or a value
    console.error("session refresh failed", error instanceof Error ? error.name : "unknown error");
  }
  const response = applySession(handleI18n(request));
  response.headers.set(header, csp);
  return response;
}

export const config = {
  // Not localized and not handled: the API, the auth callback (it sets its own cookies) and Next.js assets.
  // The folders match whole segments, so /authors or /apple are still handled.
  // The dot exception is only for the known public files: the manifests, the icons, favicon and robots.
  // Any other path with a dot, like /es/app/log/x.y, goes through the proxy, see docs/security.md
  matcher:
    "/((?!(?:api|auth|trpc|_next|_vercel)(?:/|$)|(?:(?:es|en)/)?manifest[.]webmanifest$|icons/[^/]+[.]png$|images/home/[^/]+[.]webp$|videos/home/[^/]+[.](?:mp4|webm|vtt|webp)$|favicon[.]ico$|robots[.]txt$).*)",
};
