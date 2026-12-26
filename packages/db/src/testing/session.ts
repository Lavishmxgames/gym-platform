import type { PGlite } from "@electric-sql/pglite";

type Role = "authenticated" | "anon";

export type SessionOptions = {
  /** Seconds since the password sign in, written in the amr claim. `null` leaves the amr claim out. Default 10. */
  passwordAgeSeconds?: number | null;
  /** The method of the amr entry, `password` by default */
  method?: string;
  /** Claims of the token that do not match the person, to try a forged one */
  subClaim?: string;
  role?: Role;
  /** The assurance level of the token. `aal2` by default, like asUser (ADR 0041). `null` leaves the claim out */
  aal?: "aal1" | "aal2" | null;
};

/**
 * Runs the callback the way PostgREST would for a person with a token: the claims are set as a whole (sub and amr), the
 * way Supabase does it, not only the sub that asUser sets. The default is a sign in 10 seconds ago.
 */
export async function asSession<T>(db: PGlite, userId: string | null, fn: () => Promise<T>, options: SessionOptions = {}): Promise<T> {
  const age = options.passwordAgeSeconds === undefined ? 10 : options.passwordAgeSeconds;
  const claims: Record<string, unknown> = { sub: options.subClaim ?? userId, role: options.role ?? "authenticated" };
  const aal = options.aal === undefined ? "aal2" : options.aal;
  if (aal) claims.aal = aal;
  if (age !== null) claims.amr = [{ method: options.method ?? "password", timestamp: Math.floor(Date.now() / 1000) - age }];
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
  await db.exec(`SET ROLE ${options.role ?? "authenticated"}`);
  try {
    return await fn();
  } finally {
    await db.exec("RESET ROLE");
    // Per request on a real server: nothing of the person stays on the connection
    await db.query("SELECT set_config('request.jwt.claims', '', false), set_config('request.jwt.claim.sub', '', false)");
  }
}
