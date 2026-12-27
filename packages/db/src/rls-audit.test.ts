import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";

// Schema wide audit for issue 52. It reads the catalog, so a new table or function is covered without editing this file.
// Each exception below needs a reason and its own test elsewhere.

// Tables with row level security on and no policy on purpose: only SECURITY DEFINER functions touch them (see auth-attempts.test.ts and auth-throttle.test.ts)
const tablesWithoutPolicies = new Set(["auth_attempts", "auth_throttle", "write_throttle", "known_devices", "device_secrets"]);

// Functions that Supabase creates for us, not part of our migrations. Migration 0002 revokes their execute grants.
// The test shim defines each of them (testing/pglite.ts). The "exists" test below fails when one is gone, so an exception cannot outlive its function.
const supabaseFunctions = new Set(["public.rls_auto_enable()"]);

// Policies that match every row on purpose, as "schema.table.policy" with a reason. Empty today: no policy is open to every row
const openPolicies = new Map<string, string>();

// Schemas that hold our tables and functions. Today `app` has no relation, so a unit case with a table in `app` proves the table checks reach it.
// Out of scope here, on purpose: sequences, schemas beyond public and app (rls-matrix.test.ts classifies every relation outside the system schemas)
// and tables that have only RESTRICTIVE policies
const schemas = ["public", "app"];

// All seven table privileges. Row level security does not apply to TRUNCATE, REFERENCES and TRIGGER
const tablePrivileges = "SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER";

// The SQL of each check is a constant, so a unit case runs the same text against a throwaway database and shows it can fail.
// $1 is the list of schemas. Tables are relkind r and p
const anonTablePrivilegesSql = `
  SELECT n.nspname || '.' || c.relname AS relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = ANY ($1::text[]) AND c.relkind IN ('r', 'p')
    AND has_table_privilege('anon', c.oid, '${tablePrivileges}') ORDER BY 1`;

// Column privileges of anon on tables, partitioned tables, views, materialized views and foreign tables
const anonColumnPrivilegesSql = `
  SELECT n.nspname || '.' || c.relname || '.' || a.attname AS col, p.privilege
  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace,
       unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) AS p(privilege)
  WHERE n.nspname = ANY ($1::text[]) AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.attnum > 0 AND NOT a.attisdropped
    AND has_column_privilege('anon', c.oid, a.attnum, p.privilege)
  ORDER BY 1, 2`;

// Owners of the tables and of the definer functions. All of them must be one role that is not an API role (ADR 0045)
const ownersSql = `
  SELECT DISTINCT pg_get_userbyid(c.relowner) AS owner FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = ANY ($1::text[]) AND c.relkind IN ('r', 'p')
  UNION
  SELECT DISTINCT pg_get_userbyid(p.proowner) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = ANY ($1::text[]) AND p.prosecdef
  ORDER BY 1`;
const apiRoles = ["anon", "authenticated", "service_role"];

// The pure test of an open policy, kept apart so a unit case can show it catches a policy that matches every row.
// pg_policies.qual is NULL on INSERT and with_check is NULL on SELECT and DELETE, so only a value equal to "true" counts.
// A restrictive policy narrows access, so only permissive policies can open it.
// Limit: it matches the literal true only. It does not see 1 = 1, auth.uid() IS NOT NULL, true OR x or NOT false.
// auth.uid() IS NOT NULL is the likeliest open shape. What each policy lets an actor read is compared per table in rls-matrix.test.ts,
// which catches it on every health data table. The unit case "knows the open policies it misses" lists these shapes.
const openPoliciesSql = `
  SELECT schemaname || '.' || tablename || '.' || policyname AS policy
  FROM pg_policies
  WHERE schemaname = ANY ($1::text[]) AND permissive = 'PERMISSIVE'
    AND (roles @> '{authenticated}' OR roles @> '{public}')
    AND (qual IS NOT NULL AND lower(trim(both '() ' from qual)) = 'true' OR with_check IS NOT NULL AND lower(trim(both '() ' from with_check)) = 'true')
  ORDER BY 1`;

// Security definer functions that anon may run on purpose, before sign in (migration 0049, ADR 0044). Tested in auth-throttle.test.ts
const openBeforeSignIn = new Set(["check_auth_throttle(text,text,text)", "record_auth_failure(text,text,text)"]);

let db: PGlite;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

// Views, materialized views and foreign tables are classified in rls-matrix.test.ts (readRelations, relationProblems), not here.
describe("row level security audit", () => {
  it("finds the tables of the public and app schemas", async () => {
    const result = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = ANY ($1::text[]) AND c.relkind IN ('r', 'p')`,
      [schemas],
    );
    // A sanity floor against an empty catalog read, not the expected count (about 36 today). Do not raise it with each table
    expect(result.rows[0]?.n).toBeGreaterThan(30);
  });

  it("has row level security on every table of the public and app schemas", async () => {
    const result = await db.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = ANY ($1::text[]) AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity ORDER BY 1`,
      [schemas],
    );
    expect(result.rows.map((r) => r.relname)).toEqual([]);
  });

  it("has at least one policy on every table, except the listed ones", async () => {
    const result = await db.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = ANY ($1::text[]) AND c.relkind IN ('r', 'p')
         AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid) ORDER BY 1`,
      [schemas],
    );
    expect(result.rows.map((r) => r.relname).filter((name) => !tablesWithoutPolicies.has(name))).toEqual([]);
  });

  it("keeps the listed tables without a policy closed to every API role", async () => {
    for (const table of tablesWithoutPolicies) {
      const result = await db.query<{ policies: number; open: boolean }>(
        `SELECT (SELECT count(*)::int FROM pg_policy WHERE polrelid = c.oid) AS policies,
                bool_or(has_table_privilege(r, c.oid, '${tablePrivileges}')) AS open
         FROM pg_class c, unnest(ARRAY['anon', 'authenticated']) AS r
         WHERE c.oid = ('public.' || $1)::regclass GROUP BY c.oid`,
        [table],
      );
      expect(result.rows[0], table).toEqual({ policies: 0, open: false });
    }
  });

  it("gives the anon role no privilege on any table of the public and app schemas", async () => {
    const result = await db.query<{ relname: string }>(anonTablePrivilegesSql, [schemas]);
    expect(result.rows.map((r) => r.relname)).toEqual([]);
  });

  it("gives the anon role no column privilege on any relation of the public and app schemas", async () => {
    const result = await db.query(anonColumnPrivilegesSql, [schemas]);
    expect(result.rows).toEqual([]);
  });

  it("gives every table and every definer function one owner that is not an API role", async () => {
    // No migration creates a role or changes an owner (backdoors.test.ts). The real owners are checked in issue 151
    const result = await db.query<{ owner: string }>(ownersSql, [schemas]);
    const owners = result.rows.map((r) => r.owner);
    expect(owners).toHaveLength(1);
    expect(apiRoles).not.toContain(owners[0]);
  });

  it("has no policy that matches every row for authenticated or public, except the listed ones", async () => {
    const result = await db.query<{ policy: string }>(openPoliciesSql, [schemas]);
    expect(result.rows.map((r) => r.policy).filter((p) => !openPolicies.has(p))).toEqual([]);
  });

  it("catches a policy that matches every row, and leaves narrower ones alone", async () => {
    const scratch = await createTestDb({ migrate: false });
    try {
      await scratch.exec(`
        CREATE TABLE public.scratch (id int, owner uuid);
        ALTER TABLE public.scratch ENABLE ROW LEVEL SECURITY;
        CREATE POLICY open_read ON public.scratch FOR SELECT TO authenticated USING (true);
        CREATE POLICY open_write ON public.scratch FOR INSERT TO public WITH CHECK (true);
        CREATE POLICY open_update ON public.scratch FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
        CREATE POLICY own_delete ON public.scratch FOR DELETE TO authenticated USING (owner = auth.uid());
        CREATE POLICY own_insert ON public.scratch FOR INSERT TO authenticated WITH CHECK (owner = auth.uid());
        CREATE POLICY restrictive_all ON public.scratch AS RESTRICTIVE FOR ALL TO authenticated USING (true);
        CREATE POLICY anon_only ON public.scratch FOR SELECT TO anon USING (true);
      `);
      const result = await scratch.query<{ policy: string }>(openPoliciesSql, [schemas]);
      expect(result.rows.map((r) => r.policy)).toEqual(["public.scratch.open_read", "public.scratch.open_update", "public.scratch.open_write"]);
    } finally {
      await scratch.close();
    }
  });

  it("knows the open policies it misses: only the literal true is matched", async () => {
    const scratch = await createTestDb({ migrate: false });
    try {
      await scratch.exec(`
        CREATE TABLE public.scratch (id int, owner uuid);
        ALTER TABLE public.scratch ENABLE ROW LEVEL SECURITY;
        CREATE POLICY one_eq_one ON public.scratch FOR SELECT TO authenticated USING (1 = 1);
        CREATE POLICY signed_in ON public.scratch FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL);
        CREATE POLICY true_or ON public.scratch FOR DELETE TO authenticated USING (true OR owner = auth.uid());
        CREATE POLICY not_false ON public.scratch FOR INSERT TO authenticated WITH CHECK (NOT false);
      `);
      const result = await scratch.query(openPoliciesSql, [schemas]);
      expect(result.rows).toEqual([]);
    } finally {
      await scratch.close();
    }
  });

  it("catches an anon privilege on a table in public or app, whatever the privilege", async () => {
    const scratch = await createTestDb({ migrate: false });
    try {
      await scratch.exec(`
        CREATE SCHEMA app;
        GRANT USAGE ON SCHEMA app TO anon;
        CREATE TABLE public.only_truncate (id int);
        CREATE TABLE public.only_references (id int PRIMARY KEY);
        CREATE TABLE public.only_trigger (id int);
        CREATE TABLE app.in_app (id int);
        CREATE TABLE public.closed (id int);
        GRANT TRUNCATE ON public.only_truncate TO anon;
        GRANT REFERENCES ON public.only_references TO anon;
        GRANT TRIGGER ON public.only_trigger TO anon;
        GRANT SELECT ON app.in_app TO anon;
      `);
      const result = await scratch.query<{ relname: string }>(anonTablePrivilegesSql, [schemas]);
      expect(result.rows.map((r) => r.relname)).toEqual(["app.in_app", "public.only_references", "public.only_trigger", "public.only_truncate"]);
    } finally {
      await scratch.close();
    }
  });

  it("catches an anon privilege on a column, on a table or a view, in public or app", async () => {
    const scratch = await createTestDb({ migrate: false });
    try {
      await scratch.exec(`
        CREATE SCHEMA app;
        GRANT USAGE ON SCHEMA app TO anon;
        CREATE TABLE public.t (id int, secret text);
        CREATE TABLE app.in_app (id int, secret text);
        CREATE VIEW public.v AS SELECT id, secret FROM public.t;
        CREATE TABLE public.closed (id int, secret text);
        GRANT SELECT (id) ON public.t TO anon;
        GRANT UPDATE (secret) ON public.t TO anon;
        GRANT INSERT (id) ON app.in_app TO anon;
        GRANT SELECT (secret) ON public.v TO anon;
      `);
      const result = await scratch.query<{ col: string; privilege: string }>(anonColumnPrivilegesSql, [schemas]);
      expect(result.rows.map((r) => `${r.col}:${r.privilege}`)).toEqual([
        "app.in_app.id:INSERT",
        "public.t.id:SELECT",
        "public.t.secret:UPDATE",
        "public.v.secret:SELECT",
      ]);
      const none = await scratch.query(anonTablePrivilegesSql, [schemas]);
      expect(none.rows).toEqual([]);
    } finally {
      await scratch.close();
    }
  });

  it("catches an owner that is an API role, or two owners", async () => {
    const scratch = await createTestDb({ migrate: false });
    try {
      await scratch.exec(`
        CREATE TABLE public.a (id int);
        CREATE TABLE public.b (id int);
        ALTER TABLE public.b OWNER TO authenticated;
      `);
      const result = await scratch.query<{ owner: string }>(ownersSql, [schemas]);
      expect(result.rows.length).toBeGreaterThan(1);
      expect(result.rows.map((r) => r.owner)).toContain("authenticated");
    } finally {
      await scratch.close();
    }
  });

  it("does not force row level security on any table, on purpose (ADR 0045)", async () => {
    // Deliberate, see ADR 0045. The policies target authenticated and anon, the owner runs the migrations and the definer functions.
    // The real protection is that the API roles own nothing and no migration creates a role or grants SUPERUSER or BYPASSRLS (backdoors.test.ts)
    const result = await db.query<{ relname: string }>(
      `SELECT n.nspname || '.' || c.relname AS relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = ANY ($1::text[]) AND c.relkind IN ('r', 'p') AND c.relforcerowsecurity ORDER BY 1`,
      [schemas],
    );
    expect(result.rows.map((r) => r.relname)).toEqual([]);
  });

  it("has no policy that names the anon or public role", async () => {
    const result = await db.query<{ tablename: string; policyname: string }>(
      `SELECT tablename, policyname FROM pg_policies
       WHERE schemaname = ANY ($1::text[]) AND (roles @> '{public}' OR roles @> '{anon}') ORDER BY 1, 2`,
      [schemas],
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
    // A sanity floor against an empty catalog read, not the expected count (about 37 today). Do not raise it with each function
    expect(result.rows[0]?.n).toBeGreaterThan(20);
  });

  it("still has every Supabase function of the exception list, so the exception cannot outlive it", async () => {
    for (const fn of supabaseFunctions) {
      const result = await db.query<{ found: boolean }>(`SELECT to_regprocedure($1) IS NOT NULL AS found`, [fn]);
      expect(result.rows[0]?.found, `${fn} no longer exists: remove it from supabaseFunctions`).toBe(true);
    }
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
