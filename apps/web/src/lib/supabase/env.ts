const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Session tokens and health data travel to this address (issue 47)
function isSecureUrl(text: string): boolean {
  const parsed = URL.canParse(text) ? new URL(text) : null;
  return parsed?.protocol === "https:" || (parsed?.protocol === "http:" && LOOPBACK.has(parsed.hostname));
}

/**
 * Public Supabase settings. Both values are safe for the browser, row level security protects the data.
 * Read at call time so a build without them does not fail, only a request that needs them does.
 */
export function supabaseEnv(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. See .env.example.",
    );
  }
  if (!isSecureUrl(url)) throw new Error("NEXT_PUBLIC_SUPABASE_URL must use https, http is accepted only on this machine");
  return { url, key };
}
