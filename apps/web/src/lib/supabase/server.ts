import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { capCookieLifetime, sessionCookieOptions } from "./cookies";
import { supabaseEnv } from "./env";

/**
 * Supabase client for the person making the request, built from their cookies.
 * Every query goes through row level security, see ADR 0007.
 */
export async function createClient() {
  const cookieStore = await cookies();
  const { url, key } = supabaseEnv();

  return createServerClient(url, key, {
    cookieOptions: sessionCookieOptions,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, capCookieLifetime(options));
          }
        } catch {
          // Called from a Server Component, which cannot set cookies. The proxy refreshes the session.
        }
      },
    },
  });
}
