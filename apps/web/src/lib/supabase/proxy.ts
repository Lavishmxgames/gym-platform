import { createServerClient } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";
import { capCookieLifetime, sessionCookieOptions } from "./cookies";
import { supabaseEnv } from "./env";

type PendingCookie = { name: string; value: string; options: Record<string, unknown> };

/**
 * Refreshes the session before the request goes on. It does not authorize anything:
 * the proxy has had bypass advisories, so access is decided by the database, see ADR 0007.
 *
 * Order matters. A refresh rotates the refresh token, so the page that renders next must see the new
 * cookies in this same request. The cookies are written to the request first, and the caller builds its
 * response afterwards, which forwards the updated request. Then `apply` adds them to the response too,
 * so the browser stores them.
 */
export async function refreshSession(request: NextRequest): Promise<(response: NextResponse) => NextResponse> {
  const { url, key } = supabaseEnv();
  const pendingCookies: PendingCookie[] = [];
  const pendingHeaders: Record<string, string> = {};

  const supabase = createServerClient(url, key, {
    cookieOptions: sessionCookieOptions,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value, options } of cookiesToSet) {
          request.cookies.set(name, value);
          pendingCookies.push({ name, value, options: { ...capCookieLifetime(options) } });
        }
        Object.assign(pendingHeaders, headers ?? {});
      },
    },
  });

  // Validates the token and refreshes it when it is about to expire
  await supabase.auth.getClaims();

  return (response) => {
    for (const { name, value, options } of pendingCookies) {
      response.cookies.set(name, value, options);
    }
    for (const [name, value] of Object.entries(pendingHeaders)) {
      response.headers.set(name, value);
    }
    return response;
  };
}
