import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase, seedPerson } from "./testing/person-data";
import { asSession } from "./testing/session";

// The preference to hide the weight, migration 0028 (issues 132 and 136, ADR 0017). It runs on a database that already has
// people and data, it is additive, and the column follows the same column level grants as the other settings: a person writes
// only their own value, nobody else can, and the export and the erasure of the account handle it without a change.

const TAG = "0028_hide_weight_preference";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const uid = (n: number) => `00000000-0000-4000-d800-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
const coach = uid(3);
const denied = /permission denied|row-level security/i;

let db: PGlite;
let before: Record<string, string[]>;

const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asSession(db, who, () => db.query<T>(sql, params), { role });
const hidden = async (user: string) => (await db.query<{ hide_weight: boolean }>("SELECT hide_weight FROM public.profiles WHERE id = $1", [user])).rows[0]!.hide_weight;

beforeAll(async () => {
  expect(index, "the migration must stay in the journal").toBeGreaterThan(0);
  db = await createTestDb({ migrations: index });
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training}');
    INSERT INTO public.body_metrics (user_id, measured_on, weight_kg, source) VALUES ('${alice}', '2026-11-01', 80.5, 'manual'), ('${bob}', '2026-11-01', 70, 'manual');
  `);
  await seedPerson(db, alice, "alice", { nutritionSchema: "before-0038" });
  before = await pictureOfDatabase(db);
  await db.exec(readFileSync(migrationFiles()[index]!, "utf8"));
});

afterAll(async () => {
  await db.close();
});

describe("migration 0028 on a database with data", () => {
  it("adds one column and changes no row of any table except that column", async () => {
    const after = await pictureOfDatabase(db);
    for (const table of Object.keys(before)) {
      if (table === "profiles") continue;
      expect(after[table], table).toEqual(before[table]);
    }
    // Every profile is the same as before plus hide_weight false
    const strip = (rows: string[]) => rows.map((row) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(row) as Record<string, unknown>).filter(([key]) => key !== "hide_weight")))).sort();
    expect(strip(after.profiles!)).toEqual(strip(before.profiles!));
    expect(after.profiles!.every((row) => (JSON.parse(row) as { hide_weight: boolean }).hide_weight === false)).toBe(true);
  });

  it("keeps the stored weights, nothing is hidden or deleted by the preference", async () => {
    expect((await db.query("SELECT 1 FROM public.body_metrics WHERE weight_kg IS NOT NULL")).rows).toHaveLength(before.body_metrics!.length);
    expect(before.body_metrics!.length).toBeGreaterThanOrEqual(2);
  });

  it("is boolean, not null and false by default, so a new sign up shows the weight", async () => {
    const column = (await db.query<{ data_type: string; is_nullable: string; column_default: string }>(
      "SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'hide_weight'",
    )).rows[0];
    expect(column).toEqual({ data_type: "boolean", is_nullable: "NO", column_default: "false" });
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${uid(9)}', 'n@x.test')`);
    expect(await hidden(uid(9))).toBe(false);
  });

  it("keeps what the previous app did working: it never names the column", async () => {
    await q(alice, "UPDATE public.profiles SET display_name = $2, locale = 'en', weight_unit = 'lb', distance_unit = 'mi', timezone = 'UTC' WHERE id = $1", [alice, "Alice"]);
    const row = (await q<{ display_name: string; weight_unit: string }>(alice, "SELECT display_name, weight_unit FROM public.profiles WHERE id = $1", [alice])).rows[0];
    expect(row).toEqual({ display_name: "Alice", weight_unit: "lb" });
    expect(await hidden(alice)).toBe(false);
  });

  it("is a plain file with no statement that drops, renames or rewrites", () => {
    const sql = readFileSync(migrationFiles()[index]!, "utf8").replace(/^--.*$/gm, "");
    expect(sql).not.toMatch(/\b(DROP|RENAME|DELETE|TRUNCATE)\b|\bUPDATE\s+\S+\s+SET\b/i);
    expect(sql).toMatch(/ADD COLUMN "hide_weight" boolean DEFAULT false NOT NULL/);
  });
});

describe("who can change the preference", () => {
  it("lets a person set and clear their own value", async () => {
    expect((await q(alice, "UPDATE public.profiles SET hide_weight = true WHERE id = $1 RETURNING id", [alice])).rows).toHaveLength(1);
    expect(await hidden(alice)).toBe(true);
    expect((await q(alice, "UPDATE public.profiles SET hide_weight = false WHERE id = $1 RETURNING id", [alice])).rows).toHaveLength(1);
    expect(await hidden(alice)).toBe(false);
  });

  it("does not let a person change the value of somebody else: no row is touched", async () => {
    const result = await q(alice, "UPDATE public.profiles SET hide_weight = true WHERE id = $1 RETURNING id", [bob]);
    expect(result.rows).toHaveLength(0);
    expect(await hidden(bob)).toBe(false);
  });

  it("does not let a person move their own row to another one, or write it for someone else", async () => {
    await expect(q(alice, "UPDATE public.profiles SET id = $2, hide_weight = true WHERE id = $1", [alice, bob])).rejects.toThrow(denied);
    expect(await hidden(alice)).toBe(false);
    expect(await hidden(bob)).toBe(false);
  });

  it("does not let a coach with an accepted link change the value of the client", async () => {
    const result = await q(coach, "UPDATE public.profiles SET hide_weight = true WHERE id = $1 RETURNING id", [alice]);
    expect(result.rows).toHaveLength(0);
    expect(await hidden(alice)).toBe(false);
  });

  it("does not let anonymous callers read or write it", async () => {
    await expect(q(null, "UPDATE public.profiles SET hide_weight = true WHERE id = $1", [alice], "anon")).rejects.toThrow(denied);
    await expect(q(null, "SELECT hide_weight FROM public.profiles", [], "anon")).rejects.toThrow(denied);
    expect(await hidden(alice)).toBe(false);
  });

  it("refuses NULL and keeps refusing the columns that never had a grant", async () => {
    await expect(q(alice, "UPDATE public.profiles SET hide_weight = NULL WHERE id = $1", [alice])).rejects.toThrow(/not-null|null value/i);
    for (const assignment of ["role = 'admin'", "created_at = now()", "privacy_consent_at = now()"]) {
      await expect(q(alice, `UPDATE public.profiles SET ${assignment} WHERE id = $1`, [alice]), assignment).rejects.toThrow(denied);
    }
  });

  it("is a column grant, only for authenticated", async () => {
    const grants = (await db.query<{ can_update: boolean; anon_update: boolean; anon_read: boolean }>(
      `SELECT has_column_privilege('authenticated', 'public.profiles', 'hide_weight', 'UPDATE') AS can_update,
              has_column_privilege('anon', 'public.profiles', 'hide_weight', 'UPDATE') AS anon_update,
              has_column_privilege('anon', 'public.profiles', 'hide_weight', 'SELECT') AS anon_read`,
    )).rows[0];
    expect(grants).toEqual({ can_update: true, anon_update: false, anon_read: false });
  });

  it("is read only by the person, and by a coach only through the accepted link that already reads the profile", async () => {
    expect((await q(bob, "SELECT hide_weight FROM public.profiles WHERE id = $1", [alice])).rows).toHaveLength(0);
    expect((await q(coach, "SELECT hide_weight FROM public.profiles WHERE id = $1", [alice])).rows).toHaveLength(1);
    expect((await q(coach, "SELECT hide_weight FROM public.profiles WHERE id = $1", [bob])).rows).toHaveLength(0);
  });
});

describe("export and erasure of the account", () => {
  it("includes the preference in the profile of the export, true and false", async () => {
    const doc = async () => (await asSession(db, alice, () => db.query<{ doc: { profile: Record<string, unknown> } }>("SELECT public.export_my_data() AS doc"))).rows[0]!.doc;
    await db.query("DELETE FROM public.auth_attempts WHERE action = 'export_data'");
    expect((await doc()).profile.hide_weight).toBe(false);
    await q(alice, "UPDATE public.profiles SET hide_weight = true WHERE id = $1", [alice]);
    await db.query("DELETE FROM public.auth_attempts WHERE action = 'export_data'");
    expect((await doc()).profile.hide_weight).toBe(true);
  });

  it("does not export the preference of somebody else", async () => {
    await q(bob, "UPDATE public.profiles SET hide_weight = true WHERE id = $1", [bob]);
    await db.query("DELETE FROM public.auth_attempts WHERE action = 'export_data'");
    const doc = (await asSession(db, alice, () => db.query<{ doc: { user_id: string; profile: { id: string } } }>("SELECT public.export_my_data() AS doc"))).rows[0]!.doc;
    expect(doc.user_id).toBe(alice);
    expect(doc.profile.id).toBe(alice);
  });

  it("erases the account with the preference set, and the weights go with it", async () => {
    expect(await hidden(alice)).toBe(true);
    await asSession(db, alice, () => db.query("SELECT public.erase_my_account()"));
    expect((await db.query("SELECT 1 FROM public.profiles WHERE id = $1", [alice])).rows).toHaveLength(0);
    expect((await db.query("SELECT 1 FROM public.body_metrics WHERE user_id = $1", [alice])).rows).toHaveLength(0);
    // Somebody else keeps their row, their weight and their choice
    expect(await hidden(bob)).toBe(true);
    expect((await db.query("SELECT 1 FROM public.body_metrics WHERE user_id = $1", [bob])).rows).toHaveLength(1);
  });
});
