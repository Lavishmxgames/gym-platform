import createMiddleware from "next-intl/middleware";
import { NextRequest, type NextResponse } from "next/server";
import { routing } from "./i18n/routing";
import { buildCsp, createNonce, cspHeaderName, isCspEnforced } from "./lib/csp";
import { refreshSession } from "./lib/supabase/proxy";

const handleI18n = createMiddleware(routing);

export default async function proxy(original: NextRequest) {
  // The policy goes on the request too, that is how Next.js finds the nonce and puts it on its own scripts
  const csp = buildCsp(createNonce());
  const header = cspHeaderName(isCspEnforced());
  const headers = new Headers(original.headers);
  // Next.js reads the nonce from either header, so a copy sent by the client must never get through
  headers.delete("content-security-policy");
  headers.delete("content-security-policy-report-only");
  headers.set(header, csp);
  const request = new NextRequest(original, { headers });

  let applySession = (response: NextResponse) => response;
  try {
    // First the session, so the localized response forwards the refreshed cookies to the page
    applySession = await refreshSession(request);
  } catch (error) {
    // Refreshing the session is best effort, a failure must not take the whole site down
    console.error("session refresh failed", error instanceof Error ? error.message : "unknown error");
  }
  const response = applySession(handleI18n(request));
  response.headers.set(header, csp);
  return response;
}

export const config = {
  // Static files, the API and the auth callback are not localized, the callback sets its own cookies.
  // The folders match whole segments, so /authors or /apple are still handled
  matcher: "/((?!(?:api|auth|trpc|_next|_vercel)(?:/|$)|.*[.].*).*)",
};
