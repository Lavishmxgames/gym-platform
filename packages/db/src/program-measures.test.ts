import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Measures, per side, load rules and the core level of a week (issue 57).

const alice = "00000000-0000-4000-8700-000000000001";
const bob = "00000000-0000-4000-8700-000000000002";
const check = /check constraint/i;

let db: PGlite;
let weekId: string;
let sectionId: string;
let exerciseId: string;

const q = <T extends object>(userId: string, sql: string, params: unknown[] = []) =>
  asUser(db, userId, () => db.query<T>(sql, params));

const insertLine = (userId: string, columns: string, values: unknown[]) =>
  q<{ id: string }>(
    userId,
    `INSERT INTO public.workout_exercises (section_id, exercise_id, position, ${columns}) VALUES ($1, $2, 1, ${values.map((_, i) => `$${i + 3}`).join(", ")}) RETURNING id`,
    [sectionId, exerciseId, ...values],
  );

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
  const program = await q<{ id: string }>(alice, "INSERT INTO public.programs (user_id, created_by, name) VALUES ($1, $1, 'P') RETURNING id", [alice]);
  const week = await q<{ id: string }>(alice, "INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program.rows[0]!.id]);
  weekId = week.rows[0]!.id;
  const workout = await q<{ id: string }>(alice, "INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [weekId]);
  const section = await q<{ id: string }>(alice, "INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'l', 'strength') RETURNING id", [workout.rows[0]!.id]);
  sectionId = section.rows[0]!.id;
  exerciseId = (await db.query<{ id: string }>("SELECT id FROM public.exercises LIMIT 1")).rows[0]!.id;
});

afterAll(async () => {
  await db.close();
});

describe("new prescription columns", () => {
  it("default to reps, both sides together and a total load", async () => {
    const line = await insertLine(alice, "sets", [3]);
    const row = await db.query<{ measure: string; per_side: boolean; load_rule: string }>(
      "SELECT measure, per_side, load_rule FROM public.workout_exercises WHERE id = $1",
      [line.rows[0]!.id],
    );
    expect(row.rows[0]).toEqual({ measure: "reps", per_side: false, load_rule: "total" });
  });

  it("store seconds, meters, per side and every load rule", async () => {
    const rules = ["total", "per_dumbbell", "combined", "added_to_bodyweight", "sled"];
    const ids: string[] = [];
    for (const rule of rules) {
      const line = await insertLine(alice, "measure, per_side, load_rule, reps_min, reps_max", ["meters", true, rule, 20, 40]);
      ids.push(line.rows[0]!.id);
    }
    const timed = await insertLine(alice, "measure, reps_min, reps_max", ["seconds", 30, 60]);
    const stored = await db.query<{ measure: string; per_side: boolean; load_rule: string; reps_min: number; reps_max: number }>(
      "SELECT measure, per_side, load_rule, reps_min, reps_max FROM public.workout_exercises WHERE id = ANY($1) ORDER BY load_rule",
      [[...ids, timed.rows[0]!.id]],
    );
    expect(stored.rows.filter((r) => r.measure === "meters").map((r) => r.load_rule).sort()).toEqual([...rules].sort());
    expect(stored.rows.filter((r) => r.measure === "meters").every((r) => r.per_side && r.reps_min === 20 && r.reps_max === 40)).toBe(true);
    expect(stored.rows.find((r) => r.measure === "seconds")).toMatchObject({ per_side: false, load_rule: "total", reps_min: 30, reps_max: 60 });
  });

  it("keep working for create_program, which does not know the new columns", async () => {
    const payload = { weeks: [{ week_number: 1, workouts: [{ weekday: 1, title: "t", kind: "gym", sections: [{ position: 1, label: "A", kind: "strength", exercises: [{ position: 1, exercise_id: exerciseId, load_type: "bodyweight", sets: 3, reps_min: 5, reps_max: 5 }] }] }] }] };
    const created = await q<{ id: string }>(alice, "SELECT public.create_program('Defaults', NULL, $1::jsonb) AS id", [JSON.stringify(payload)]);
    const row = await db.query<{ measure: string; per_side: boolean; load_rule: string }>(
      "SELECT e.measure, e.per_side, e.load_rule FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1",
      [created.rows[0]!.id],
    );
    expect(row.rows).toEqual([{ measure: "reps", per_side: false, load_rule: "total" }]);
  });

  it("refuse a measure or a load rule that does not exist", async () => {
    await expect(insertLine(alice, "measure", ["minutes"])).rejects.toThrow(/invalid input value for enum/);
    await expect(insertLine(alice, "load_rule", ["barbell"])).rejects.toThrow(/invalid input value for enum/);
  });

  it("keep a ceiling that depends on the measure", async () => {
    await expect(insertLine(alice, "measure, reps_max", ["reps", 201])).rejects.toThrow(check);
    await expect(insertLine(alice, "measure, reps_min", ["reps", 201])).rejects.toThrow(check);
    await expect(insertLine(alice, "measure, reps_min", ["seconds", 28801])).rejects.toThrow(check);
    await expect(insertLine(alice, "measure, reps_min", ["meters", 30001])).rejects.toThrow(check);
    await insertLine(alice, "measure, reps_max", ["seconds", 28800]);
    await expect(insertLine(alice, "measure, reps_max", ["seconds", 28801])).rejects.toThrow(check);
    await insertLine(alice, "measure, reps_max", ["meters", 30000]);
    await expect(insertLine(alice, "measure, reps_max", ["meters", 30001])).rejects.toThrow(check);
  });

  it("still refuse zero, negatives and a minimum above the maximum", async () => {
    await expect(insertLine(alice, "measure, reps_min", ["seconds", 0])).rejects.toThrow(check);
    await expect(insertLine(alice, "measure, reps_min", ["meters", -5])).rejects.toThrow(check);
    await expect(insertLine(alice, "measure, reps_min, reps_max", ["seconds", 60, 30])).rejects.toThrow(check);
  });

  it("cannot be changed to a measure that breaks the ceiling", async () => {
    const line = await insertLine(alice, "measure, reps_max", ["meters", 1500]);
    await expect(q(alice, "UPDATE public.workout_exercises SET measure = 'reps' WHERE id = $1", [line.rows[0]!.id])).rejects.toThrow(check);
  });

  it("follow the row policies: another person cannot write or read them", async () => {
    await expect(insertLine(bob, "measure", ["seconds"])).rejects.toThrow(/row-level security/i);
    const seen = await q<{ n: number }>(bob, "SELECT count(*)::int AS n FROM public.workout_exercises WHERE section_id = $1", [sectionId]);
    expect(seen.rows[0]!.n).toBe(0);
    const changed = await q(bob, "UPDATE public.workout_exercises SET per_side = true WHERE section_id = $1", [sectionId]);
    expect(changed.affectedRows).toBe(0);
  });
});

describe("week core level and kilometers", () => {
  it("accept 1 to 10 or nothing", async () => {
    for (const level of [1, 10, null]) {
      await q(alice, "UPDATE public.program_weeks SET core_level = $2 WHERE id = $1", [weekId, level]);
    }
  });

  it("refuse 0, 11 and negatives", async () => {
    for (const level of [0, 11, -1]) {
      await expect(q(alice, "UPDATE public.program_weeks SET core_level = $2 WHERE id = $1", [weekId, level])).rejects.toThrow(check);
    }
  });

  it("limit the kilometers from 0 to 500", async () => {
    await q(alice, "UPDATE public.program_weeks SET target_run_km = 500 WHERE id = $1", [weekId]);
    await expect(q(alice, "UPDATE public.program_weeks SET target_run_km = -1 WHERE id = $1", [weekId])).rejects.toThrow(check);
    await expect(q(alice, "UPDATE public.program_weeks SET target_run_km = 500.1 WHERE id = $1", [weekId])).rejects.toThrow(check);
  });

  it("are not writable by someone else", async () => {
    const changed = await q(bob, "UPDATE public.program_weeks SET core_level = 5 WHERE id = $1", [weekId]);
    expect(changed.affectedRows).toBe(0);
  });
});
