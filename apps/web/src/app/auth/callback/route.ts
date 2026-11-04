import { safeRedirectPath } from "@gym/shared";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "@/i18n/routing";
import { createClient } from "@/lib/supabase/server";

function localeOf(path: string): string {
  return routing.locales.find((locale) => path === `/${locale}` || path.startsWith(`/${locale}/`)) ?? routing.defaultLocale;
}

function redirectTo(url: URL): NextResponse {
  const response = NextResponse.redirect(url);
  // The response can carry session cookies, nothing between the server and the browser may keep it
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/**
 * Landing point of the confirmation link sent by email. Exchanges the one time code for a session.
 * The `next` parameter comes from a query string, so it only counts when it stays on this site.
 * Opening the link in a different browser from the one that signed up fails on purpose: the code
 * only works with the verifier cookie of the browser that started the sign up.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeRedirectPath(searchParams.get("next"), `/${routing.defaultLocale}/app`);

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return redirectTo(new URL(next, origin));
  }

  return redirectTo(new URL(`/${localeOf(next)}/login?error=callback`, origin));
}
