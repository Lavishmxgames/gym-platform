import { createClient } from "@supabase/supabase-js";
import { supabaseEnv } from "./env";

/**
 * A client that keeps nothing: no cookies, no storage, no refresh. It is used to prove a password with a sign in that
 * must not replace the session of the person in their browser. The session it opens lives in memory for one request and
 * is closed with `signOut({ scope: "local" })` right after use, so it never lingers in Supabase. The public key only, like
 * every client of this app: row level security still applies to whatever it calls.
 */
export function createEphemeralClient() {
  const { url, key } = supabaseEnv();
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}
