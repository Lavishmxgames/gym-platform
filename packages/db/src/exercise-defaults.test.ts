import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalogDefaults, seedExerciseDefaults } from "./catalog/exercise-defaults";
import { equipmentIds, newExercises } from "./catalog/exercises-2026-11";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase } from "./testing/person-data";
import { asSession } from "./testing/session";

// Migration 0037: default measure and load rule per exercise (issue 143, ADR 0028). Additive columns, a data step for the 195 public
// exercises keyed by slug, RLS unchanged. The defaults are starting points: nothing stored is rewritten and a value somebody set is kept.

const uid = (n: number) => `00000000-0000-4000-f000-${String(n).padStart(12, "0")}`;
const [alice, ben, root] = [1, 2, 3].map(uid) as [string, string, string];
const tag = "0037_exercise_default_measure_and_load_rule";
const index = migrationFiles().findIndex((file) => file.endsWith(`${tag}.sql`));
const drizzle = join(import.meta.dirname, "..", "drizzle");
const sql = readFileSync(join(drizzle, `${tag}.sql`), "utf8");
const code = sql.split("\n").filter((line) => !line.startsWith("--")).join("\n");

let db: PGlite;
type Row = Record<string, unknown>;
const q = <T extends object = Row>(who: string | null, text: string, params: unknown[] = []) => asSession(db, who, () => db.query<T>(text, params));
const n = async (text: string, params: unknown[] = []) => Number((await db.query<{ n: string }>(text, params)).rows[0]?.n ?? 0);
const one = async (text: string, params: unknown[] = []) => (await db.query<{ id: string }>(text, params)).rows[0]!.id;

let before: Record<string, string[]>;
let privateBefore: Row[];
let aliceOwn = "";
let benOwn = "";
let lineId = "";
let setsBefore = 0;

beforeAll(async () => {
  expect(index).toBe(37);
  // The database as it is just before 0037: people, a private exercise with the slug of a public one, a program line and a set
  db = await createTestDb({ migrations: index });
  for (const [id, mail] of [[alice, "a"], [ben, "b"], [root, "r"]] as const) await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [id, `${mail}@x.test`]);
  await db.query("UPDATE public.profiles SET role = 'admin' WHERE id = $1", [root]);
  aliceOwn = await one("INSERT INTO public.exercises (slug, category, is_public, created_by, equipment) VALUES ('plank', 'core', false, $1, 'my hand written text') RETURNING id", [alice]);
  benOwn = await one("INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ('ben-drill', 'core', false, $1) RETURNING id", [ben]);
  const program = await one("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, 'p', 'manual') RETURNING id", [alice]);
  const week = await one("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program]);
  const workout = await one("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 'Day') RETURNING id", [week]);
  const section = await one("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'main', 'strength') RETURNING id", [workout]);
  lineId = await one("INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, measure, load_rule) VALUES ($1, $2, 1, 3, 30, 30, 'seconds', 'total') RETURNING id", [section, aliceOwn]);
  const log = await one("INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ($1, '2026-11-04', now()) RETURNING id", [alice]);
  await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, measure) VALUES ($1, $2, 1, 40, 'seconds')", [log, aliceOwn]);
  setsBefore = await n("SELECT count(*) AS n FROM public.set_logs");
  expect(await n("SELECT count(*) AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'exercises' AND column_name IN ('default_measure', 'default_load_rule')")).toBe(0);
  before = await pictureOfDatabase(db);
  privateBefore = (await db.query<Row>("SELECT * FROM public.exercises WHERE NOT is_public ORDER BY id")).rows;
  await db.exec(sql);
});

afterAll(async () => {
  await db.close();
});

describe("the migration file", () => {
  it("is entry 37 and the snapshot chain continues from 0036 with a later when", () => {
    const journal = JSON.parse(readFileSync(join(drizzle, "meta", "_journal.json"), "utf8")) as { entries: { idx: number; tag: string; when: number }[] };
    expect(journal.entries.map((e) => e.idx)).toEqual(journal.entries.map((_, i) => i));
    const [previous, current] = [journal.entries[36]!, journal.entries[37]!];
    expect(current.tag).toBe(tag);
    expect(current.when).toBeGreaterThan(previous.when);
    const a = JSON.parse(readFileSync(join(drizzle, "meta", "0036_snapshot.json"), "utf8")) as { id: string };
    const b = JSON.parse(readFileSync(join(drizzle, "meta", "0037_snapshot.json"), "utf8")) as { id: string; prevId: string };
    expect(b.prevId).toBe(a.id);
    expect(b.id).not.toBe(a.id);
  });

  it("is additive: two columns and one update, no policy, grant, function, drop or constraint", () => {
    expect(code.match(/^ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS /gm)).toHaveLength(2);
    expect(code.match(/^UPDATE /gm)).toHaveLength(1);
    expect(code).not.toMatch(/\b(DROP|CREATE|GRANT|REVOKE|ALTER POLICY|DELETE|INSERT|TRUNCATE|NOT NULL|DEFAULT)\b/);
  });

  it("holds the same 195 values as the catalog module, row by row", () => {
    const rows = [...sql.matchAll(/^\s+\('([a-z0-9-]+)', '(\w+)', '(\w+)'\)/gm)].map((m) => [m[1]!, { measure: m[2]!, loadRule: m[3]! }] as const);
    expect(rows).toHaveLength(195);
    expect(new Map(rows)).toEqual(new Map(catalogDefaults()));
    expect(Object.keys(seedExerciseDefaults)).toHaveLength(44);
    expect(newExercises).toHaveLength(151);
  });
});

describe("the data step", () => {
  it("adds two nullable columns of the existing enums, with no default", async () => {
    const cols = await db.query<{ column_name: string; udt_name: string; is_nullable: string; column_default: string | null }>(
      "SELECT column_name, udt_name, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'exercises' AND column_name IN ('default_measure', 'default_load_rule') ORDER BY column_name",
    );
    expect(cols.rows).toEqual([
      { column_name: "default_load_rule", udt_name: "load_rule", is_nullable: "YES", column_default: null },
      { column_name: "default_measure", udt_name: "prescription_measure", is_nullable: "YES", column_default: null },
    ]);
  });

  it("gives every one of the 195 public exercises its defaults from the module", async () => {
    const rows = (await db.query<{ slug: string; default_measure: string; default_load_rule: string }>("SELECT slug, default_measure, default_load_rule FROM public.exercises WHERE is_public AND created_by IS NULL")).rows;
    expect(rows).toHaveLength(195);
    const want = catalogDefaults();
    for (const row of rows) expect(want.get(row.slug), row.slug).toEqual({ measure: row.default_measure, loadRule: row.default_load_rule });
    expect(await n("SELECT count(*) AS n FROM public.exercises WHERE is_public AND (default_measure IS NULL OR default_load_rule IS NULL)")).toBe(0);
  });

  it("matches the counts written in the header", async () => {
    const rows = (await db.query<{ m: string; r: string; n: string }>("SELECT default_measure AS m, default_load_rule AS r, count(*) AS n FROM public.exercises WHERE is_public GROUP BY 1, 2")).rows;
    expect(Object.fromEntries(rows.map((r) => [`${r.m}/${r.r}`, Number(r.n)]))).toEqual({
      "reps/total": 111, "reps/per_dumbbell": 17, "reps/added_to_bodyweight": 6, "seconds/total": 30, "meters/total": 27, "meters/combined": 2, "meters/sled": 2,
    });
  });

  it("keeps the values sensible: a sled is in meters, a hold in seconds, every equipment is an identifier of the list", async () => {
    expect(await n("SELECT count(*) AS n FROM public.exercises WHERE is_public AND default_load_rule = 'sled' AND default_measure <> 'meters'")).toBe(0);
    const equipment = (await db.query<{ equipment: string | null }>("SELECT equipment FROM public.exercises WHERE is_public")).rows.map((r) => r.equipment);
    for (const value of equipment) expect(equipmentIds as readonly string[]).toContain(value);
    const get = async (slug: string) => (await db.query("SELECT default_measure, default_load_rule FROM public.exercises WHERE is_public AND slug = $1", [slug])).rows[0];
    expect(await get("plank")).toEqual({ default_measure: "seconds", default_load_rule: "total" });
    expect(await get("farmer-walk")).toEqual({ default_measure: "meters", default_load_rule: "combined" });
    expect(await get("pull-up")).toEqual({ default_measure: "reps", default_load_rule: "added_to_bodyweight" });
    expect(await get("dumbbell-curl")).toEqual({ default_measure: "reps", default_load_rule: "per_dumbbell" });
    expect(await get("sled-push")).toEqual({ default_measure: "meters", default_load_rule: "sled" });
  });

  it("never touches a private exercise, even one that shares a public slug", async () => {
    const privateAfter = (await db.query<Row>("SELECT * FROM public.exercises WHERE NOT is_public ORDER BY id")).rows;
    expect(privateAfter.map((r) => ({ ...r, default_measure: null, default_load_rule: null }))).toEqual(privateBefore.map((r) => ({ ...r, default_measure: null, default_load_rule: null })));
    expect(await n("SELECT count(*) AS n FROM public.exercises WHERE NOT is_public AND (default_measure IS NOT NULL OR default_load_rule IS NOT NULL)")).toBe(0);
    expect(await n("SELECT count(*) AS n FROM public.exercises WHERE slug = 'plank'")).toBe(2);
  });

  it("changes nothing that was stored: lines, sets, programs and translations are the same", async () => {
    const after = await pictureOfDatabase(db);
    // The only table whose rows changed is exercises, and only by the two new keys
    const strip = (rows: string[]) =>
      rows
        .map((row) => {
          const o = JSON.parse(row) as Row;
          delete o.default_measure;
          delete o.default_load_rule;
          return JSON.stringify(o);
        })
        .sort();
    for (const table of Object.keys(before)) {
      expect(strip(after[table] ?? []), table).toEqual(strip(before[table]!));
    }
    expect(await n("SELECT count(*) AS n FROM public.set_logs")).toBe(setsBefore);
    const line = (await db.query<{ measure: string; load_rule: string }>("SELECT measure, load_rule FROM public.workout_exercises WHERE id = $1", [lineId])).rows[0];
    expect(line).toEqual({ measure: "seconds", load_rule: "total" });
  });

  it("is idempotent and keeps what somebody set: each column is filled only when it is empty", async () => {
    await db.query("UPDATE public.exercises SET default_measure = 'meters', default_load_rule = NULL WHERE is_public AND slug = 'plank'");
    await db.query("UPDATE public.exercises SET default_measure = NULL, default_load_rule = 'sled' WHERE is_public AND slug = 'walk'");
    const picture = async () => (await db.query<{ r: string }>("SELECT to_jsonb(e)::text AS r FROM public.exercises e ORDER BY id")).rows.map((r) => r.r);
    await db.exec(sql);
    const get = async (slug: string) => (await db.query("SELECT default_measure, default_load_rule FROM public.exercises WHERE is_public AND slug = $1", [slug])).rows[0];
    expect(await get("plank")).toEqual({ default_measure: "meters", default_load_rule: "total" });
    expect(await get("walk")).toEqual({ default_measure: "seconds", default_load_rule: "sled" });
    const once = await picture();
    await db.exec(sql);
    expect(await picture()).toEqual(once);
    // Put the two rows back as the catalog has them
    await db.query("UPDATE public.exercises SET default_measure = 'seconds', default_load_rule = 'total' WHERE is_public AND slug IN ('plank', 'walk')");
  });
});

describe("row level security is unchanged", () => {
  it("lets a person set the defaults of their own exercise and read them back", async () => {
    const updated = await q(alice, "UPDATE public.exercises SET default_measure = 'seconds', default_load_rule = 'per_dumbbell' WHERE id = $1 RETURNING id", [aliceOwn]);
    expect(updated.rows).toHaveLength(1);
    const read = await q<{ default_measure: string; default_load_rule: string }>(alice, "SELECT default_measure, default_load_rule FROM public.exercises WHERE id = $1", [aliceOwn]);
    expect(read.rows[0]).toEqual({ default_measure: "seconds", default_load_rule: "per_dumbbell" });
  });

  it("lets a person clear a default again with null", async () => {
    await q(alice, "UPDATE public.exercises SET default_measure = NULL, default_load_rule = NULL WHERE id = $1", [aliceOwn]);
    expect((await db.query("SELECT default_measure, default_load_rule FROM public.exercises WHERE id = $1", [aliceOwn])).rows[0]).toEqual({ default_measure: null, default_load_rule: null });
  });

  it("creates an own exercise with defaults, and refuses a value outside the enums", async () => {
    const created = await q(alice, "INSERT INTO public.exercises (slug, category, is_public, created_by, default_measure, default_load_rule) VALUES ('mine', 'core', false, $1, 'meters', 'sled') RETURNING id", [alice]);
    expect(created.rows).toHaveLength(1);
    await expect(q(alice, "UPDATE public.exercises SET default_measure = 'minutes' WHERE id = $1", [aliceOwn])).rejects.toMatchObject({ code: "22P02" });
    await expect(q(alice, "UPDATE public.exercises SET default_load_rule = 'heavy' WHERE id = $1", [aliceOwn])).rejects.toMatchObject({ code: "22P02" });
  });

  it("does not let a person change a public exercise or the exercise of somebody else", async () => {
    const publicOne = await q(alice, "UPDATE public.exercises SET default_measure = 'meters' WHERE is_public AND slug = 'plank' RETURNING id");
    expect(publicOne.rows).toHaveLength(0);
    const others = await q(alice, "UPDATE public.exercises SET default_measure = 'meters' WHERE id = $1 RETURNING id", [benOwn]);
    expect(others.rows).toHaveLength(0);
    expect((await db.query("SELECT default_measure FROM public.exercises WHERE is_public AND slug = 'plank'")).rows[0]).toEqual({ default_measure: "seconds" });
    await expect(q(alice, "INSERT INTO public.exercises (slug, category, is_public, default_measure) VALUES ('sneaky', 'core', true, 'reps')")).rejects.toMatchObject({ code: "42501" });
  });

  it("does not show another person's private defaults", async () => {
    await q(ben, "UPDATE public.exercises SET default_measure = 'meters' WHERE id = $1", [benOwn]);
    expect((await q(alice, "SELECT id FROM public.exercises WHERE id = $1", [benOwn])).rows).toHaveLength(0);
  });

  it("keeps the existing admin tool: an admin can still change a public exercise", async () => {
    const changed = await q(root, "UPDATE public.exercises SET default_measure = 'reps' WHERE is_public AND slug = 'walk' RETURNING id");
    expect(changed.rows).toHaveLength(1);
    await db.query("UPDATE public.exercises SET default_measure = 'seconds' WHERE is_public AND slug = 'walk'");
  });

  it("gives the anonymous role nothing", async () => {
    await expect(asSession(db, null, () => db.query("SELECT default_measure FROM public.exercises"), { role: "anon" })).rejects.toMatchObject({ code: "42501" });
    await expect(asSession(db, null, () => db.query("UPDATE public.exercises SET default_measure = 'reps'"), { role: "anon" })).rejects.toMatchObject({ code: "42501" });
  });

  it("puts the defaults of an own exercise in the export of the account", async () => {
    await q(alice, "UPDATE public.exercises SET default_measure = 'seconds', default_load_rule = 'combined' WHERE id = $1", [aliceOwn]);
    const doc = (await q<{ doc: { private_exercises: Row[] } }>(alice, "SELECT public.export_my_data() AS doc")).rows[0]!.doc;
    const mine = doc.private_exercises.find((e) => e.id === aliceOwn);
    expect(mine).toMatchObject({ default_measure: "seconds", default_load_rule: "combined" });
    await q(alice, "UPDATE public.exercises SET default_measure = NULL, default_load_rule = NULL WHERE id = $1", [aliceOwn]);
  });
});

describe("merging an own exercise into a public one (ADR 0023)", () => {
  it("keeps the defaults of the public exercise, drops the own ones and leaves the moved line as it was prescribed", async () => {
    await q(alice, "UPDATE public.exercises SET default_measure = 'meters', default_load_rule = 'sled' WHERE id = $1", [aliceOwn]);
    const target = await one("SELECT id FROM public.exercises WHERE is_public AND slug = 'plank'");
    const report = (await q<{ r: Row }>(alice, "SELECT public.merge_own_exercise($1, $2) AS r", [aliceOwn, target])).rows[0]!.r;
    expect(report).toMatchObject({ lines: 1, sets: 1 });
    expect((await db.query("SELECT default_measure, default_load_rule FROM public.exercises WHERE id = $1", [target])).rows[0]).toEqual({ default_measure: "seconds", default_load_rule: "total" });
    expect(await n("SELECT count(*) AS n FROM public.exercises WHERE id = $1", [aliceOwn])).toBe(0);
    const line = (await db.query<{ exercise_id: string; measure: string; load_rule: string }>("SELECT exercise_id, measure, load_rule FROM public.workout_exercises WHERE id = $1", [lineId])).rows[0];
    expect(line).toEqual({ exercise_id: target, measure: "seconds", load_rule: "total" });
    expect((await db.query("SELECT measure FROM public.set_logs WHERE exercise_id = $1", [target])).rows).toEqual([{ measure: "seconds" }]);
  });
});
