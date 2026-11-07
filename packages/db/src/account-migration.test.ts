import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase } from "./testing/person-data";

// Migration 0022 on a database that already has people and data, like gym-dev (two accounts, a workout log, a max).
// It must be additive: nothing is erased, changed or hidden, and what the previous app does keeps working.

const TAG = "0022_account_export_erasure";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const alice = "00000000-0000-4000-f000-000000000001";
const bob = "00000000-0000-4000-f000-000000000002";

let db: PGlite;
let before: Record<string, string[]>;

beforeAll(async () => {
  expect(index, "the migration must stay in the journal").toBeGreaterThan(0);
  db = await createTestDb({ migrations: index });
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${alice}';
    INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ('${alice}', '2026-11-01', now());
    INSERT INTO public.exercises (id, slug, category, created_by) VALUES ('00000000-0000-4000-f000-0000000000e1', 'mine', 'strength', '${bob}');
    INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ('${bob}', '00000000-0000-4000-f000-0000000000e1', 100, '2026-10-01');
    INSERT INTO public.auth_attempts (user_id, action, failures) VALUES ('${alice}', 'current_password', 3);
  `);
  before = await pictureOfDatabase(db);
  await db.exec(readFileSync(migrationFiles()[index]!, "utf8"));
});

afterAll(async () => {
  await db.close();
});

describe("migration 0022 on a database with data", () => {
  it("changes no row of any existing table and adds an empty audit table", async () => {
    const after = await pictureOfDatabase(db);
    for (const table of Object.keys(before)) expect(after[table], table).toEqual(before[table]);
    expect(after.role_audit).toEqual([]);
  });

  it("keeps the counter of password checks as it was, and still refuses unknown actions", async () => {
    const rows = (await db.query<{ failures: number }>("SELECT failures FROM public.auth_attempts WHERE user_id = $1", [alice])).rows;
    expect(rows).toEqual([{ failures: 3 }]);
    await expect(db.exec(`INSERT INTO public.auth_attempts (user_id, action) VALUES ('${alice}', 'anything')`)).rejects.toThrow(/auth_attempts_action_known/);
  });

  it("leaves app.set_role working for the cases the old body allowed, with the same signature", async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('00000000-0000-4000-f000-000000000003', 'c@x.test')`);
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [alice]);
    await db.exec("SET ROLE authenticated");
    try {
      await db.query("SELECT app.set_role('00000000-0000-4000-f000-000000000003', 'coach')");
    } finally {
      await db.exec("RESET ROLE");
      await db.query("SELECT set_config('request.jwt.claim.sub', '', false)");
    }
    expect((await db.query("SELECT 1 FROM public.profiles WHERE id = '00000000-0000-4000-f000-000000000003' AND role = 'coach'")).rows).toHaveLength(1);
    const acl = (await db.query<{ authenticated: boolean; anon: boolean }>(
      "SELECT has_function_privilege('authenticated', 'app.set_role(uuid, public.role)', 'EXECUTE') AS authenticated, has_function_privilege('anon', 'app.set_role(uuid, public.role)', 'EXECUTE') AS anon",
    )).rows[0];
    expect(acl).toEqual({ authenticated: true, anon: false });
  });

  it("creates only the objects it says: five functions for the API, two trigger functions and one table", async () => {
    const names = (await db.query<{ fn: string }>(
      `SELECT n.nspname || '.' || p.proname AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('app', 'public') AND p.proname IN ('export_my_data', 'erase_my_account', 'begin_export_attempt', 'admin_support_profiles', 'signed_in_within', 'audit_role_change', 'role_audit_guard')
       ORDER BY 1`,
    )).rows.map((row) => row.fn);
    expect(names).toEqual([
      "app.audit_role_change",
      "app.role_audit_guard",
      "app.signed_in_within",
      "public.admin_support_profiles",
      "public.begin_export_attempt",
      "public.erase_my_account",
      "public.export_my_data",
    ]);
  });

  it("every new function is closed to anon and PUBLIC, and the ones the API calls are granted to authenticated explicitly", async () => {
    const rows = (await db.query<{ fn: string; anon: boolean; public_can: boolean; authenticated: boolean; returns: string }>(
      `SELECT p.proname AS fn, p.prorettype::regtype::text AS returns,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
              EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('app', 'public') AND p.proname IN ('export_my_data', 'erase_my_account', 'begin_export_attempt', 'admin_support_profiles', 'signed_in_within', 'audit_role_change', 'role_audit_guard')
       ORDER BY 1`,
    )).rows;
    expect(rows).toHaveLength(7);
    for (const row of rows) {
      expect(row.anon, row.fn).toBe(false);
      expect(row.public_can, row.fn).toBe(false);
      expect(row.authenticated, row.fn).toBe(row.returns !== "trigger");
    }
  });
});
