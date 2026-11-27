import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase } from "./testing/person-data";
import { asSession } from "./testing/session";

// Migration 0042: nutrition_preferences.hide_water, an owner only flag (health reviewer decision 2, ADR 0029 addendum). It runs on a database that
// already has people and rows, it is additive, and the column follows the column grants and the owner only policies of 0038. All data is fictitious.

const TAG = "0042_nutrition_hide_water";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const uid = (n: number) => `00000000-0000-4000-d842-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
const coach = uid(3);
const admin = uid(4);
const carol = uid(5);
const noGrant = /permission denied/i;
const rls = /row-level security/i;

let db: PGlite;
let before: Record<string, string[]>;

const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asSession(db, who, () => db.query<T>(sql, params), { role });
const water = async (user: string) => (await db.query<{ hide_water: boolean }>("SELECT hide_water FROM public.nutrition_preferences WHERE user_id = $1", [user])).rows[0]?.hide_water;

beforeAll(async () => {
  expect(index, "the migration must stay in the journal and be the last one that this test knows").toBeGreaterThan(0);
  db = await createTestDb({ migrations: index });
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test'), ('${admin}', 'ad@x.test'), ('${carol}', 'ca@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training}');
    INSERT INTO public.nutrition_preferences (user_id, nutrition_enabled, hide_calories, hide_macros) VALUES ('${alice}', true, true, false), ('${bob}', true, false, true);
    INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ('${alice}', current_date, 500, 'ml', 500);
    INSERT INTO public.nutrition_targets (user_id, valid_from, water_ml, source) VALUES ('${alice}', current_date, 2000, 'manual');
  `);
  before = await pictureOfDatabase(db);
  await db.exec(readFileSync(migrationFiles()[index]!, "utf8"));
});

afterAll(async () => {
  await db.close();
});

describe("migration 0042 on a database with data", () => {
  it("adds one column and changes no row of any table except that column", async () => {
    const after = await pictureOfDatabase(db);
    for (const table of Object.keys(before)) {
      if (table === "nutrition_preferences") continue;
      expect(after[table], table).toEqual(before[table]);
    }
    const strip = (rows: string[]) => rows.map((row) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(row) as Record<string, unknown>).filter(([key]) => key !== "hide_water")))).sort();
    expect(strip(after.nutrition_preferences!)).toEqual(strip(before.nutrition_preferences!));
    expect(after.nutrition_preferences!.every((row) => (JSON.parse(row) as { hide_water: boolean }).hide_water === false)).toBe(true);
  });

  it("keeps the saved water, nothing is hidden or deleted by the flag", async () => {
    expect((await db.query("SELECT 1 FROM public.water_logs")).rows).toHaveLength(1);
    expect((await db.query("SELECT 1 FROM public.nutrition_targets WHERE water_ml IS NOT NULL")).rows).toHaveLength(1);
  });

  it("is boolean, not null and false by default, so the water stays visible", async () => {
    const column = (await db.query<{ data_type: string; is_nullable: string; column_default: string }>(
      "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'nutrition_preferences' AND column_name = 'hide_water'",
    )).rows[0];
    expect(column).toEqual({ data_type: "boolean", is_nullable: "NO", column_default: "false" });
    expect(await water(alice)).toBe(false);
    expect(await water(bob)).toBe(false);
    // A new row made as the app makes it (the other flags only) is visible
    await q(carol, "INSERT INTO public.nutrition_preferences (user_id, nutrition_enabled) VALUES ($1, true)", [carol]);
    expect(await water(carol)).toBe(false);
  });

  it("is a plain additive file with no statement that drops, renames or rewrites, and can be run twice", async () => {
    const sql = readFileSync(migrationFiles()[index]!, "utf8");
    const code = sql.replace(/^--.*$/gm, "");
    expect(code).not.toMatch(/\b(DROP|RENAME|DELETE|TRUNCATE)\b|\bUPDATE\s+\S+\s+SET\b|\bCREATE\s+POLICY\b|\bALTER\s+POLICY\b/i);
    expect(code).toMatch(/ADD COLUMN IF NOT EXISTS "hide_water" boolean DEFAULT false NOT NULL/);
    // The header carries the rollback, the audits and the rehearsal, and says that agents do not apply it
    expect(sql).toMatch(/ROLLBACK/);
    expect(sql).toMatch(/DROP COLUMN hide_water/);
    expect(sql).toMatch(/AUDIT BEFORE APPLYING/);
    expect(sql).toMatch(/AUDIT AFTER APPLYING/);
    expect(sql).toMatch(/REHEARSAL on gym-QAE/);
    await db.exec(sql);
    expect(await water(alice)).toBe(false);
  });
});

describe("who can change the flag", () => {
  it("lets a person set and clear their own value, together with the other flags", async () => {
    expect((await q(alice, "UPDATE public.nutrition_preferences SET hide_water = true, updated_at = now() WHERE user_id = $1 RETURNING user_id", [alice])).rows).toHaveLength(1);
    expect(await water(alice)).toBe(true);
    const row = (await q<{ hide_calories: boolean; hide_macros: boolean; hide_water: boolean }>(alice, "SELECT hide_calories, hide_macros, hide_water FROM public.nutrition_preferences")).rows;
    expect(row).toEqual([{ hide_calories: true, hide_macros: false, hide_water: true }]);
    expect((await q(alice, "UPDATE public.nutrition_preferences SET hide_water = false WHERE user_id = $1 RETURNING user_id", [alice])).rows).toHaveLength(1);
    expect(await water(alice)).toBe(false);
  });

  it("lets a person create their own row with the flag", async () => {
    await q(alice, "DELETE FROM public.nutrition_preferences WHERE user_id = $1", [alice]);
    await q(alice, "INSERT INTO public.nutrition_preferences (user_id, nutrition_enabled, hide_calories, hide_macros, hide_water) VALUES ($1, true, true, true, true)", [alice]);
    expect(await water(alice)).toBe(true);
    await q(alice, "UPDATE public.nutrition_preferences SET hide_water = false WHERE user_id = $1", [alice]);
  });

  it("does not let a person change or create the value of somebody else", async () => {
    expect((await q(alice, "UPDATE public.nutrition_preferences SET hide_water = true WHERE user_id = $1 RETURNING user_id", [bob])).rows).toHaveLength(0);
    expect(await water(bob)).toBe(false);
    await expect(q(alice, "INSERT INTO public.nutrition_preferences (user_id, hide_water) VALUES ($1, true)", [uid(9)])).rejects.toThrow(rls);
    await expect(q(alice, "UPDATE public.nutrition_preferences SET user_id = $2, hide_water = true WHERE user_id = $1", [alice, bob])).rejects.toThrow(noGrant);
  });

  it("does not let a coach with an accepted link, an admin or anonymous read or write it", async () => {
    for (const other of [coach, admin, bob]) {
      expect((await q(other, "SELECT hide_water FROM public.nutrition_preferences WHERE user_id = $1", [alice])).rows, other).toEqual([]);
      expect((await q(other, "UPDATE public.nutrition_preferences SET hide_water = true WHERE user_id = $1 RETURNING user_id", [alice])).rows, other).toHaveLength(0);
    }
    expect(await water(alice)).toBe(false);
    await expect(q(null, "SELECT hide_water FROM public.nutrition_preferences", [], "anon")).rejects.toThrow(noGrant);
    await expect(q(null, "UPDATE public.nutrition_preferences SET hide_water = true", [], "anon")).rejects.toThrow(noGrant);
    await expect(q(null, "INSERT INTO public.nutrition_preferences (user_id, hide_water) VALUES ($1, true)", [alice], "anon")).rejects.toThrow(noGrant);
  });

  it("refuses NULL", async () => {
    await expect(q(alice, "UPDATE public.nutrition_preferences SET hide_water = NULL WHERE user_id = $1", [alice])).rejects.toThrow(/not-null|null value/i);
  });

  it("is a column grant for authenticated only, and the policies are still the four owner only ones", async () => {
    const grants = (await db.query<Record<string, boolean>>(
      `SELECT has_column_privilege('authenticated', 'public.nutrition_preferences', 'hide_water', 'INSERT') AS can_insert,
              has_column_privilege('authenticated', 'public.nutrition_preferences', 'hide_water', 'UPDATE') AS can_update,
              has_column_privilege('anon', 'public.nutrition_preferences', 'hide_water', 'SELECT') AS anon_reads,
              has_column_privilege('anon', 'public.nutrition_preferences', 'hide_water', 'UPDATE') AS anon_updates,
              has_column_privilege('anon', 'public.nutrition_preferences', 'hide_water', 'INSERT') AS anon_inserts`,
    )).rows[0];
    expect(grants).toEqual({ can_insert: true, can_update: true, anon_reads: false, anon_updates: false, anon_inserts: false });
    const policies = (await db.query<{ policyname: string; roles: string }>("SELECT policyname, roles::text FROM pg_policies WHERE schemaname = 'public' AND tablename = 'nutrition_preferences' ORDER BY 1")).rows;
    expect(policies.map((p) => p.policyname)).toEqual(["nutrition_preferences_delete", "nutrition_preferences_insert", "nutrition_preferences_select", "nutrition_preferences_update"]);
    expect(policies.every((p) => p.roles === "{authenticated}")).toBe(true);
    expect((await db.query<{ relrowsecurity: boolean }>("SELECT relrowsecurity FROM pg_class WHERE oid = 'public.nutrition_preferences'::regclass")).rows[0]!.relrowsecurity).toBe(true);
  });
});

describe("export and erasure", () => {
  it("puts the flag in the export of the account without changing the function", async () => {
    await q(alice, "UPDATE public.nutrition_preferences SET hide_water = true WHERE user_id = $1", [alice]);
    const doc = (await q<{ doc: { nutrition_preferences: Record<string, unknown>[] } }>(alice, "SELECT public.export_my_data() AS doc")).rows[0]!.doc;
    expect(doc.nutrition_preferences).toHaveLength(1);
    expect(doc.nutrition_preferences[0]).toMatchObject({ hide_water: true });
    expect(JSON.stringify(doc.nutrition_preferences)).not.toContain(bob);
  });

  it("erases the row with the profile", async () => {
    await db.exec(`DELETE FROM public.profiles WHERE id = '${carol}'`);
    expect(await water(carol)).toBeUndefined();
  });
});
