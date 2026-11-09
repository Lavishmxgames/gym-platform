import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase } from "./testing/person-data";
import { asSession } from "./testing/session";

// The copy of the prescription saved when a workout is finished keeps the free text of the line, migration 0029 (issue 142).
// The migration runs on a database that already has finished workouts, it is additive, the trigger that fills the copy now
// reads the four columns of migration 0027, and nobody can write them by hand.

const TAG = "0029_log_prescription_text_lines";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const uid = (n: number) => `00000000-0000-4000-d900-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
const denied = /permission denied|row-level security/i;

type Copy = {
  workout_exercise_id: string;
  sets: number | null;
  load_type: string;
  prescription_text: string | null;
  unit_text: string | null;
  equipment: string | null;
  bar_kg: string | null;
};

let db: PGlite;
let before: Record<string, string[]>;
let migrated: Record<string, string[]>;
let bike = "";
let squat = "";
let oldLog = "";
let oldLine = "";
// Lines of the session used after the migration
let session: { workout: string; main: string };

const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asUser(db, who, () => db.query<T>(sql, params), role);
const one = async <T extends object>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

async function newSession(owner: string, name: string) {
  const program = await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, $2, 'manual') RETURNING id", [owner, name]);
  const week = await one<{ id: string }>("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program.id]);
  const workout = await one<{ id: string }>("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week.id]);
  const main = await one<{ id: string }>("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'main', 'strength') RETURNING id", [workout.id]);
  return { workout: workout.id, main: main.id };
}

async function line(section: string, exercise: string, position: number, values: Record<string, string | number | boolean | null>) {
  const columns = ["section_id", "exercise_id", "position", ...Object.keys(values)];
  const params = [section, exercise, position, ...Object.values(values)];
  return (await one<{ id: string }>(`INSERT INTO public.workout_exercises (${columns.join(", ")}) VALUES (${params.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, params)).id;
}

async function openLog(owner: string, workout: string, day: string) {
  await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE user_id = $1 AND ended_at IS NULL", [owner]);
  return (await one<{ id: string }>("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, $3, now()) RETURNING id", [owner, workout, day])).id;
}

const copies = async (log: string) =>
  (
    await db.query<Copy>(
      "SELECT workout_exercise_id, sets, load_type, prescription_text, unit_text, equipment, bar_kg::text AS bar_kg FROM public.workout_log_prescriptions WHERE workout_log_id = $1 ORDER BY line_order",
      [log],
    )
  ).rows;

const free = { sets: null, reps_min: null, reps_max: null, load_type: "bodyweight" } as const;

beforeAll(async () => {
  expect(index, "the migration must stay in the journal").toBeGreaterThan(0);
  db = await createTestDb({ migrations: index });
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
  squat = (await one<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).id;
  bike = (await one<{ id: string }>("SELECT id FROM public.exercises WHERE is_public LIMIT 1 OFFSET 3")).id;

  // A workout that was finished BEFORE the migration, with the old copy of its line
  const old = await newSession(alice, "old");
  oldLine = await line(old.main, squat, 1, { sets: 3, reps_min: 5, reps_max: 5, load_type: "fixed_kg", fixed_kg: 100 });
  oldLog = await openLog(alice, old.workout, "2026-10-01");
  await q(alice, "SELECT public.finish_workout($1)", [oldLog]);
  before = await pictureOfDatabase(db);
  await db.exec(readFileSync(migrationFiles()[index]!, "utf8"));
  migrated = await pictureOfDatabase(db);
  session = await newSession(alice, "new");
});

afterAll(async () => {
  await db.close();
});

describe("migration 0029 on a database with finished workouts", () => {
  it("adds four empty columns and changes no row of any table", async () => {
    const after = migrated;
    const strip = (rows: string[]) =>
      rows.map((row) => {
        const parsed = JSON.parse(row) as Record<string, unknown>;
        for (const column of ["prescription_text", "unit_text", "equipment", "bar_kg"]) if (!(column in (JSON.parse(before.workout_log_prescriptions![0]!) as object))) delete parsed[column];
        return JSON.stringify(parsed);
      }).sort();
    for (const table of Object.keys(before)) {
      if (table === "workout_log_prescriptions") continue;
      expect(after[table], table).toEqual(before[table]);
    }
    expect(strip(after.workout_log_prescriptions!)).toEqual(before.workout_log_prescriptions!.map((row) => JSON.stringify(JSON.parse(row))).sort());
    expect(before.workout_log_prescriptions).toHaveLength(1);
  });

  it("leaves the old copy with null in the four columns, with every old value as it was", async () => {
    const [row] = await copies(oldLog);
    expect(row).toEqual({ workout_exercise_id: oldLine, sets: 3, load_type: "fixed_kg", prescription_text: null, unit_text: null, equipment: null, bar_kg: null });
    const old = await one<{ prescribed_load_kg: string; line_order: number }>("SELECT prescribed_load_kg, line_order FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [oldLog]);
    expect(Number(old.prescribed_load_kg)).toBe(100);
    expect(old.line_order).toBe(1);
  });

  it("does not backfill from the live line: history is not rewritten with today's text", async () => {
    await db.query("UPDATE public.workout_exercises SET prescription_text = 'written later' WHERE id = $1", [oldLine]);
    expect((await copies(oldLog))[0]!.prescription_text).toBeNull();
    await db.query("UPDATE public.workout_exercises SET prescription_text = NULL WHERE id = $1", [oldLine]);
  });

  it("keeps the trigger function invoker, with an empty search path, closed to anon, authenticated and PUBLIC", async () => {
    const fn = (await one<{ prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean; public_can: boolean; returns: string }>(
      `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
              EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can, p.prorettype::regtype::text AS returns
         FROM pg_proc p WHERE p.oid = 'app.fill_log_prescription()'::regprocedure`,
    ));
    expect(fn).toEqual({ prosecdef: false, proconfig: ["search_path=\"\""], anon: false, authenticated: false, public_can: false, returns: "trigger" });
  });

  it("leaves finish_workout as it was: same signature, invoker, empty search path, authenticated only", async () => {
    const fn = (await one<{ sig: string; prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean }>(
      `SELECT p.oid::regprocedure::text AS sig, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated
         FROM pg_proc p WHERE p.proname = 'finish_workout'`,
    ));
    expect(fn).toEqual({ sig: "finish_workout(uuid)", prosecdef: false, proconfig: ["search_path=\"\""], anon: false, authenticated: true });
  });

  it("is a plain file with no statement that drops, renames or rewrites rows", () => {
    const sql = readFileSync(migrationFiles()[index]!, "utf8").replace(/^--.*$/gm, "");
    expect(sql).not.toMatch(/\b(DROP|RENAME|DELETE|TRUNCATE)\b|\bUPDATE\s+\S+\s+SET\b/i);
  });
});

describe("the copy made when a workout is finished", () => {
  it("keeps the text, the unit, the equipment and the bar of a free text line", async () => {
    const bikeLine = await line(session.main, bike, 1, { ...free, prescription_text: "10 min easy bike", unit_text: "zone 2", equipment: "assault bike" });
    const barLine = await line(session.main, squat, 2, { sets: 3, reps_min: 5, reps_max: 5, load_type: "fixed_kg", fixed_kg: 60, equipment: "Hex bar", bar_kg: 27.5 });
    const log = await openLog(alice, session.workout, "2026-11-02");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    expect(await copies(log)).toEqual([
      { workout_exercise_id: bikeLine, sets: null, load_type: "bodyweight", prescription_text: "10 min easy bike", unit_text: "zone 2", equipment: "assault bike", bar_kg: null },
      { workout_exercise_id: barLine, sets: 3, load_type: "fixed_kg", prescription_text: null, unit_text: null, equipment: "Hex bar", bar_kg: "27.50" },
    ]);
    await db.query("DELETE FROM public.workout_exercises WHERE id = ANY($1)", [[bikeLine, barLine]]);
  });

  it("keeps a line with no free text with null, and the load rules as before", async () => {
    const plain = await line(session.main, squat, 3, { sets: 4, reps_min: 6, reps_max: 6, load_type: "fixed_kg", fixed_kg: 80 });
    const log = await openLog(alice, session.workout, "2026-11-03");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    const [row] = await copies(log);
    expect(row).toMatchObject({ workout_exercise_id: plain, sets: 4, prescription_text: null, unit_text: null, equipment: null, bar_kg: null });
    expect(Number((await one<{ prescribed_load_kg: string }>("SELECT prescribed_load_kg FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log])).prescribed_load_kg)).toBe(80);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [plain]);
  });

  it("is frozen: editing or removing the line afterwards does not change the copy", async () => {
    const bikeLine = await line(session.main, bike, 1, { ...free, prescription_text: "Z2 4 km", unit_text: "easy" });
    const log = await openLog(alice, session.workout, "2026-11-04");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    await db.query("UPDATE public.workout_exercises SET prescription_text = 'changed', unit_text = NULL, equipment = 'rower' WHERE id = $1", [bikeLine]);
    expect(await copies(log)).toMatchObject([{ prescription_text: "Z2 4 km", unit_text: "easy", equipment: null }]);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [bikeLine]);
    expect(await copies(log)).toHaveLength(1);
  });

  it("keeps the prescription apart from what was performed: no performed column in the copy", async () => {
    const columns = (await db.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'workout_log_prescriptions'")).rows.map((row) => row.column_name);
    for (const performed of ["reps", "load_kg", "entered_value", "rpe", "completed"]) expect(columns).not.toContain(performed);
  });
});

describe("the old app path", () => {
  it("still finishes a workout and reads the copy with the fixed list of columns it always asked for", async () => {
    const plain = await line(session.main, squat, 1, { sets: 3, reps_min: 5, reps_max: 5, load_type: "percent_1rm", percent_1rm: 70 });
    const log = await openLog(alice, session.workout, "2026-11-05");
    // The previous app inserts nothing by hand and only calls the function, then selects its own columns
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    const rows = await q(
      alice,
      "SELECT workout_exercise_id, exercise_id, line_order, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, one_rep_max_kg, prescribed_load_kg FROM public.workout_log_prescriptions WHERE workout_log_id = $1 ORDER BY line_order",
      [log],
    );
    expect(rows.rows).toHaveLength(1);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [plain]);
  });

  it("still accepts the insert of the old shape: only the log and the line, the database fills the rest", async () => {
    const bikeLine = await line(session.main, bike, 1, { ...free, prescription_text: "10 min easy bike" });
    const log = await openLog(alice, session.workout, "2026-11-06");
    await q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, bikeLine]);
    expect((await copies(log))[0]).toMatchObject({ prescription_text: "10 min easy bike" });
    await db.query("DELETE FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log]);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [bikeLine]);
  });
});

describe("who can write the four columns", () => {
  it("lets nobody write them by hand, and a value sent in the insert is replaced by the line's", async () => {
    const bikeLine = await line(session.main, bike, 1, { ...free, prescription_text: "real text" });
    const log = await openLog(alice, session.workout, "2026-11-07");
    for (const column of ["prescription_text", "unit_text", "equipment", "bar_kg"]) {
      const value = column === "bar_kg" ? "20" : "'forged'";
      await expect(q(alice, `INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id, ${column}) VALUES ($1, $2, ${value})`, [log, bikeLine]), column).rejects.toThrow(denied);
    }
    await expect(q(alice, "UPDATE public.workout_log_prescriptions SET prescription_text = 'forged' WHERE workout_log_id = $1", [log])).rejects.toThrow(denied);
    await q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, bikeLine]);
    expect((await copies(log))[0]!.prescription_text).toBe("real text");
    await db.query("DELETE FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log]);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [bikeLine]);
  });

  it("is read only by its owner", async () => {
    const bikeLine = await line(session.main, bike, 1, { ...free, prescription_text: "private text" });
    const log = await openLog(alice, session.workout, "2026-11-08");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    expect((await q(alice, "SELECT prescription_text FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log])).rows).toHaveLength(1);
    expect((await q(bob, "SELECT prescription_text FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log])).rows).toHaveLength(0);
    await expect(q(null, "SELECT prescription_text FROM public.workout_log_prescriptions", [], "anon")).rejects.toThrow(denied);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [bikeLine]);
  });

  it("keeps the same limits as the line: 120, 120, 80 characters and a bar above 0 up to 100", async () => {
    // The trigger fills the copy from the line on insert, so the limits are tried on the stored row, as the owner of the database
    const base = await line(session.main, bike, 1, { ...free });
    const log = await openLog(alice, session.workout, "2026-11-09");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    const update = (column: string, value: string | number) => db.query(`UPDATE public.workout_log_prescriptions SET ${column} = $2 WHERE workout_log_id = $1`, [log, value]);
    for (const [column, max] of [["prescription_text", 120], ["unit_text", 120], ["equipment", 80]] as const) {
      await expect(update(column, "x".repeat(max + 1)), column).rejects.toThrow(new RegExp(`workout_log_prescriptions_${column}_len`));
      await update(column, "x".repeat(max));
    }
    for (const bad of [0, -1, 100.5]) await expect(update("bar_kg", bad), String(bad)).rejects.toThrow(/workout_log_prescriptions_bar_kg_range/);
    await update("bar_kg", 100);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [base]);
  });
});

describe("export of the account", () => {
  it("includes the four columns in the prescriptions of each workout", async () => {
    await line(session.main, bike, 1, { ...free, prescription_text: "10 min easy bike", unit_text: "zone 2", equipment: "assault bike", bar_kg: 20 });
    const log = await openLog(alice, session.workout, "2026-11-10");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    await db.query("DELETE FROM public.auth_attempts WHERE action = 'export_data'");
    const doc = (await asSession(db, alice, () => db.query<{ doc: { workout_logs: Array<{ id: string; prescriptions: Array<Record<string, unknown>> }> } }>("SELECT public.export_my_data() AS doc"))).rows[0]!.doc;
    const exported = doc.workout_logs.find((row) => row.id === log)!;
    expect(exported.prescriptions).toHaveLength(1);
    expect(exported.prescriptions[0]).toMatchObject({ prescription_text: "10 min easy bike", unit_text: "zone 2", equipment: "assault bike", bar_kg: 20 });
    // The old workout is exported with the four columns empty
    expect(doc.workout_logs.find((row) => row.id === oldLog)!.prescriptions[0]).toMatchObject({ prescription_text: null, bar_kg: null });
  });
});
