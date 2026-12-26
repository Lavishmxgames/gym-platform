import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const drizzleDir = join(import.meta.dirname, "..", "..", "drizzle");

/**
 * Minimal stand in for the parts of Supabase our migrations rely on:
 * the `anon` and `authenticated` roles, `auth.users` and `auth.uid()`.
 * `auth.uid()` mirrors Supabase and reads the claim set for the request.
 */
const supabaseShim = `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb
  );
  -- Two tables Supabase keeps next to auth.users, with the columns erase_my_account looks at
  CREATE TABLE auth.audit_log_entries (
    instance_id uuid,
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payload json,
    created_at timestamptz DEFAULT now(),
    ip_address varchar(64) NOT NULL DEFAULT ''
  );
  CREATE TABLE auth.flow_state (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid,
    auth_code text NOT NULL DEFAULT ''
  );
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
  -- Like Supabase: the claims of the request as jsonb, which is where the claim aal of the second factor (ADR 0041) is read
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
  GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated;

  -- Supabase adds this helper when "Enable automatic RLS" is checked. Like on the real
  -- project it starts with the default PUBLIC execute grant, which a migration must remove.
  CREATE FUNCTION public.rls_auto_enable() RETURNS void
  LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;
`;

export function migrationFiles(): string[] {
  const journal = JSON.parse(readFileSync(join(drizzleDir, "meta", "_journal.json"), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map((entry) => join(drizzleDir, `${entry.tag}.sql`));
}

/** A fresh in memory PostgreSQL with every migration applied, connected as a superuser. */
export async function createTestDb(options: { migrate?: boolean; migrations?: number } = {}): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(supabaseShim);
  if (options.migrate === false) return db;
  // `migrations` applies only the first N files, to show what a database looked like before a migration
  for (const file of migrationFiles().slice(0, options.migrations)) {
    await db.exec(readFileSync(file, "utf8"));
  }
  return db;
}

type Role = "authenticated" | "anon";

/**
 * Runs the callback the way Supabase would for a request made by this person.
 * The token is `aal2` by default (ADR 0041): most tests are about who owns a row, not about the second factor. A test of the second
 * factor passes `{ aal: "aal1" }` or `{ aal: null }` (a token with no claim), see totp-second-factor.test.ts.
 */
export async function asUser<T>(
  db: PGlite,
  userId: string | null,
  fn: () => Promise<T>,
  role: Role = "authenticated",
  options: { aal?: "aal1" | "aal2" | null } = {},
): Promise<T> {
  const aal = options.aal === undefined ? "aal2" : options.aal;
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: userId, role, ...(aal ? { aal } : {}) }),
  ]);
  await db.exec(`SET ROLE ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("RESET ROLE");
    // Per request on a real server: the claims of this person do not stay on the connection
    await db.query("SELECT set_config('request.jwt.claims', '', false)");
  }
}
