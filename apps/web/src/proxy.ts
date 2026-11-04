import createMiddleware from "next-intl/middleware";
import type { NextRequest, NextResponse } from "next/server";
import { routing } from "./i18n/routing";
import { refreshSession } from "./lib/supabase/proxy";

const handleI18n = createMiddleware(routing);

export default async function proxy(request: NextRequest) {
  let applySession = (response: NextResponse) => response;
  try {
    // First the session, so the localized response forwards the refreshed cookies to the page
    applySession = await refreshSession(request);
  } catch (error) {
    // Refreshing the session is best effort, a failure must not take the whole site down
    console.error("session refresh failed", error instanceof Error ? error.message : "unknown error");
  }
  return applySession(handleI18n(request));
}

export const config = {
  // Static files, the API and the auth callback are not localized, the callback sets its own cookies.
  // The folders match whole segments, so /authors or /apple are still handled
  matcher: "/((?!(?:api|auth|trpc|_next|_vercel)(?:/|$)|.*[.].*).*)",
};
