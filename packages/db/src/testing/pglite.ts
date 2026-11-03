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
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
`;

export function migrationFiles(): string[] {
  const journal = JSON.parse(readFileSync(join(drizzleDir, "meta", "_journal.json"), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map((entry) => join(drizzleDir, `${entry.tag}.sql`));
}

/** A fresh in memory PostgreSQL with every migration applied, connected as a superuser. */
export async function createTestDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(supabaseShim);
  for (const file of migrationFiles()) {
    await db.exec(readFileSync(file, "utf8"));
  }
  return db;
}

type Role = "authenticated" | "anon";

/** Runs the callback the way Supabase would for a request made by this person. */
export async function asUser<T>(
  db: PGlite,
  userId: string | null,
  fn: () => Promise<T>,
  role: Role = "authenticated",
): Promise<T> {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`SET ROLE ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("RESET ROLE");
  }
}
