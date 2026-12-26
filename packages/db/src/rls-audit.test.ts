import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";

// Schema wide audit for issue 52. It reads the catalog, so a new table or function is covered without editing this file.
// Each exception below needs a reason and its own test elsewhere.

// Tables with row level security on and no policy on purpose: only SECURITY DEFINER functions touch them (see auth-attempts.test.ts and auth-throttle.test.ts)
const tablesWithoutPolicies = new Set(["auth_attempts", "auth_throttle"]);

// Functions that Supabase creates for us, not part of our migrations. Migration 0002 revokes their execute grants
const supabaseFunctions = new Set(["public.rls_auto_enable()"]);

// Security definer functions that anon may run on purpose, before sign in (migration 0049, ADR 0044). Tested in auth-throttle.test.ts
const openBeforeSignIn = new Set(["check_auth_throttle(text,text,text)", "record_auth_failure(text,text,text)"]);

let db: PGlite;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

describe("row level security audit", () => {
  it("finds the tables of the public schema", async () => {
    const result = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`,
    );
    expect(result.rows[0]?.n).toBeGreaterThan(30);
  });

  it("has row level security on every table of the public schema", async () => {
    const result = await db.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity ORDER BY 1`,
    );
    expect(result.rows.map((r) => r.relname)).toEqual([]);
  });

  it("has at least one policy on every table, except the listed ones", async () => {
    const result = await db.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
         AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid) ORDER BY 1`,
    );
    expect(result.rows.map((r) => r.relname).filter((name) => !tablesWithoutPolicies.has(name))).toEqual([]);
  });

  it("keeps the listed tables without a policy closed to every API role", async () => {
    for (const table of tablesWithoutPolicies) {
      const result = await db.query<{ policies: number; open: boolean }>(
        `SELECT (SELECT count(*)::int FROM pg_policy WHERE polrelid = c.oid) AS policies,
                bool_or(has_table_privilege(r, c.oid, 'SELECT, INSERT, UPDATE, DELETE')) AS open
         FROM pg_class c, unnest(ARRAY['anon', 'authenticated']) AS r
         WHERE c.oid = ('public.' || $1)::regclass GROUP BY c.oid`,
        [table],
      );
      expect(result.rows[0], table).toEqual({ policies: 0, open: false });
    }
  });

  it("gives the anon role no privilege on any table of the public schema", async () => {
    const result = await db.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
         AND has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE') ORDER BY 1`,
    );
    expect(result.rows.map((r) => r.relname)).toEqual([]);
  });

  it("has no policy that names the anon or public role", async () => {
    const result = await db.query<{ tablename: string; policyname: string }>(
      `SELECT tablename, policyname FROM pg_policies
       WHERE schemaname = 'public' AND (roles @> '{public}' OR roles @> '{anon}') ORDER BY 1, 2`,
    );
    expect(result.rows).toEqual([]);
  });
});

describe("security definer audit", () => {
  it("finds the security definer functions", async () => {
    const result = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('public', 'app') AND p.prosecdef`,
    );
    expect(result.rows[0]?.n).toBeGreaterThan(20);
  });

  it("fixes an empty search_path on every security definer function, except the Supabase ones", async () => {
    const result = await db.query<{ fn: string; proconfig: string[] | null }>(
      `SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS fn, p.proconfig
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('public', 'app') AND p.prosecdef
         AND NOT ('search_path=""' = ANY (coalesce(p.proconfig, '{}'))) ORDER BY 1`,
    );
    expect(result.rows.filter((r) => !supabaseFunctions.has(r.fn))).toEqual([]);
  });

  it("lets no API role but authenticated execute a security definer function", async () => {
    const result = await db.query<{ fn: string; role: string }>(
      `SELECT p.oid::regprocedure::text AS fn, r AS role
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace, unnest(ARRAY['anon', 'public']) AS r
       WHERE n.nspname IN ('public', 'app') AND p.prosecdef
         AND CASE WHEN r = 'public' THEN has_function_privilege(0, p.oid, 'EXECUTE')
                  ELSE has_function_privilege(r, p.oid, 'EXECUTE') END
       ORDER BY 1, 2`,
    );
    expect(result.rows.filter((r) => !(r.role === "anon" && openBeforeSignIn.has(r.fn.replaceAll(" ", ""))))).toEqual([]);
  });

  it("keeps the Supabase helper functions closed to the API roles", async () => {
    for (const fn of supabaseFunctions) {
      const result = await db.query<{ role: string; ok: boolean }>(
        `SELECT r AS role, has_function_privilege(r, $1::regprocedure, 'EXECUTE') AS ok FROM unnest(ARRAY['anon', 'authenticated']) AS r`,
        [fn],
      );
      expect(result.rows.filter((r) => r.ok), fn).toEqual([]);
    }
  });
});
