import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadAtPercent } from "@gym/shared";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

// A stable comparison (issue 78): the rule of the load is kept on every set, and the prescription of a workout is
// saved when it is finished. These tests try to break both: another person, a coach, anonymous visitors, forged ids
// and numbers, a line of another session, writing after the end, finishing twice, and the backfill of old rows.

const id = (n: number) => `00000000-0000-4000-c000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coach = id(3);
const denied = /permission denied|row-level security/i;

let db: PGlite;
let squat = "";
let bench = "";
let workoutA = "";
let lineSquat = "";
let lineBench = "";
let lineCurl = "";
let lineOther = "";
let lineBob = "";

const q = <T extends object>(userId: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asUser(db, userId, () => db.query<T>(sql, params), role);

const one = async <T extends object>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

async function line(section: string, exercise: string, position: number, values: Record<string, string | number | boolean | null>) {
  const columns = ["section_id", "exercise_id", "position", ...Object.keys(values)];
  const params = [section, exercise, position, ...Object.values(values)];
  const row = await one<{ id: string }>(
    `INSERT INTO public.workout_exercises (${columns.join(", ")}) VALUES (${params.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
    params,
  );
  return row.id;
}

async function session(owner: string, name: string) {
  const program = await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, $2, 'manual') RETURNING id", [owner, name]);
  const week = await one<{ id: string }>("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program.id]);
  const workout = await one<{ id: string }>("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week.id]);
  const warm = await one<{ id: string }>("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'warm', 'strength') RETURNING id", [workout.id]);
  const main = await one<{ id: string }>("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 2, 'main', 'strength') RETURNING id", [workout.id]);
  return { workout: workout.id, warm: warm.id, main: main.id, program: program.id };
}

/** A person has one open workout at a time, so the earlier ones are closed first, and each log gets its own day. */
async function openLog(userId: string, workoutId: string | null, day = "2026-11-04") {
  await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE user_id = $1 AND ended_at IS NULL", [userId]);
  return (await one<{ id: string }>("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, $3, now()) RETURNING id", [userId, workoutId, day])).id;
}

const snapshot = async (log: string) =>
  (
    await db.query<{
      workout_exercise_id: string;
      exercise_id: string;
      line_order: number;
      sets: number | null;
      reps_min: number | null;
      reps_max: number | null;
      measure: string;
      per_side: boolean;
      load_rule: string;
      load_type: string;
      percent_1rm: string | null;
      fixed_kg: string | null;
      one_rep_max_kg: string | null;
      prescribed_load_kg: string | null;
    }>("SELECT * FROM public.workout_log_prescriptions WHERE workout_log_id = $1 ORDER BY line_order", [log])
  ).rows;

let setNumber = 0;
const addSet = (userId: string, log: string, values: { line?: string | null; exercise: string; loadRule?: string | null; perSide?: boolean | null }) =>
  q<{ id: string; load_rule: string | null; per_side: boolean | null }>(
    userId,
    "INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, set_number, reps, load_kg, load_rule, per_side) VALUES ($1, $2, $3, $4, 5, 100, $5, $6) RETURNING id, load_rule, per_side",
    [log, values.line ?? null, values.exercise, (setNumber += 1), values.loadRule ?? null, values.perSide ?? null],
  );

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training}');
  `);
  squat = (await one<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).id;
  bench = (await one<{ id: string }>("SELECT id FROM public.exercises WHERE slug <> 'back-squat' ORDER BY slug LIMIT 1")).id;

  const a = await session(alice, "Alice");
  workoutA = a.workout;
  // The warm up section comes first, so its line is the first one of the session even if it was created last
  lineBench = await line(a.main, bench, 1, { sets: 3, reps_min: 8, reps_max: 10, load_type: "fixed_kg", fixed_kg: 20, load_rule: "per_dumbbell", per_side: true });
  lineSquat = await line(a.main, squat, 2, { sets: 5, reps_min: 5, reps_max: 5, load_type: "percent_1rm", percent_1rm: 80 });
  lineCurl = await line(a.warm, bench, 1, { sets: 2, reps_min: 30, reps_max: 45, measure: "seconds", load_type: "bodyweight", load_rule: "added_to_bodyweight" });
  const b = await session(alice, "Alice B");
  lineOther = await line(b.main, squat, 1, { sets: 3, reps_min: 5, reps_max: 5, load_type: "fixed_kg", fixed_kg: 50 });
  const theirs = await session(bob, "Bob");
  lineBob = await line(theirs.main, squat, 1, { sets: 3, reps_min: 5, reps_max: 5, load_type: "fixed_kg", fixed_kg: 50 });

  await db.exec(`
    INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on, created_at) VALUES
      ('${alice}', '${squat}', 100, '2026-10-01', '2026-10-01T08:00:00Z'),
      ('${alice}', '${squat}', 110, '2026-11-04', '2026-11-04T08:00:00Z'),
      ('${alice}', '${squat}', 115, '2026-11-04', '2026-11-04T09:00:00Z'),
      ('${alice}', '${squat}', 150, '2026-11-20', '2026-11-20T09:00:00Z');
  `);
});

afterAll(async () => {
  await db.close();
});

describe("the rule of the load stored on the set", () => {
  it("copies the rule and the side of the line the set answers", async () => {
    const log = await openLog(alice, workoutA);
    const set = (await addSet(alice, log, { line: lineBench, exercise: bench })).rows[0]!;
    expect(set).toMatchObject({ load_rule: "per_dumbbell", per_side: true });
  });

  it("ignores a rule that the browser sends for a linked set", async () => {
    const log = await openLog(alice, workoutA);
    const set = (await addSet(alice, log, { line: lineBench, exercise: bench, loadRule: "total", perSide: false })).rows[0]!;
    expect(set).toMatchObject({ load_rule: "per_dumbbell", per_side: true });
  });

  it("gives a free set total and both sides, and keeps what a free set says", async () => {
    const log = await openLog(alice, null);
    expect((await addSet(alice, log, { exercise: squat })).rows[0]).toMatchObject({ load_rule: "total", per_side: false });
    expect((await addSet(alice, log, { exercise: bench, loadRule: "combined", perSide: false })).rows[0]).toMatchObject({ load_rule: "combined", per_side: false });
  });

  it("keeps the rule when the line is edited or deleted afterwards", async () => {
    const log = await openLog(alice, workoutA);
    const set = (await addSet(alice, log, { line: lineBench, exercise: bench })).rows[0]!;
    await db.query("UPDATE public.workout_exercises SET load_rule = 'total', per_side = false WHERE id = $1", [lineBench]);
    expect((await one<{ load_rule: string; per_side: boolean }>("SELECT load_rule, per_side FROM public.set_logs WHERE id = $1", [set.id]))).toEqual({ load_rule: "per_dumbbell", per_side: true });
    await db.query("UPDATE public.workout_exercises SET load_rule = 'per_dumbbell', per_side = true WHERE id = $1", [lineBench]);

    const gone = await line((await one<{ id: string }>("SELECT id FROM public.workout_sections WHERE workout_id = $1 AND position = 2", [workoutA])).id, bench, 9, { load_rule: "combined", per_side: false });
    const second = (await addSet(alice, log, { line: gone, exercise: bench })).rows[0]!;
    expect(second.load_rule).toBe("combined");
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [gone]);
    expect(await one("SELECT workout_exercise_id, load_rule, per_side FROM public.set_logs WHERE id = $1", [second.id])).toEqual({ workout_exercise_id: null, load_rule: "combined", per_side: false });
  });

  it("does not let the owner rewrite the rule of a linked set by an update", async () => {
    const log = await openLog(alice, workoutA);
    const set = (await addSet(alice, log, { line: lineBench, exercise: bench })).rows[0]!;
    await q(alice, "UPDATE public.set_logs SET load_rule = 'sled', per_side = false WHERE id = $1", [set.id]);
    expect(await one("SELECT load_rule, per_side FROM public.set_logs WHERE id = $1", [set.id])).toEqual({ load_rule: "per_dumbbell", per_side: true });
  });

  it("keeps the stored rule of a free set whatever an update sends, and keeps the default on insert", async () => {
    const log = await openLog(alice, null);
    const set = (await addSet(alice, log, { exercise: squat })).rows[0]!;
    expect(set).toMatchObject({ load_rule: "total", per_side: false });
    await q(alice, "UPDATE public.set_logs SET load_rule = 'sled', per_side = true WHERE id = $1", [set.id]);
    await q(alice, "UPDATE public.set_logs SET load_rule = NULL WHERE id = $1", [set.id]);
    expect(await one("SELECT load_rule, per_side FROM public.set_logs WHERE id = $1", [set.id])).toEqual({ load_rule: "total", per_side: false });
  });

  it("keeps the stored rule of a set whose link was cleared, and never lets the client change it", async () => {
    const log = await openLog(alice, workoutA);
    const set = (await addSet(alice, log, { line: lineBench, exercise: bench })).rows[0]!;
    await q(alice, "UPDATE public.set_logs SET workout_exercise_id = NULL, load_rule = 'sled', per_side = false WHERE id = $1", [set.id]);
    expect(await one("SELECT workout_exercise_id, load_rule, per_side, planned_line_id FROM public.set_logs WHERE id = $1", [set.id])).toEqual({
      workout_exercise_id: null,
      load_rule: "per_dumbbell",
      per_side: true,
      planned_line_id: lineBench,
    });
  });

  it("still refuses a line of another person, whatever rule is sent", async () => {
    const log = await openLog(alice, workoutA);
    await expect(addSet(alice, log, { line: lineBob, exercise: squat, loadRule: "total", perSide: false })).rejects.toThrow(denied);
    await expect(addSet(bob, log, { line: lineBench, exercise: bench })).rejects.toThrow(denied);
  });
});

describe("finishing a workout", () => {
  it("ends the workout and saves one row per line of the session, in order", async () => {
    const log = await openLog(alice, workoutA);
    const ended = await q<{ finish_workout: string }>(alice, "SELECT public.finish_workout($1)", [log]);
    expect(ended.rows[0]?.finish_workout).toBeTruthy();
    expect((await one<{ ended_at: string | null }>("SELECT ended_at FROM public.workout_logs WHERE id = $1", [log])).ended_at).not.toBeNull();

    const rows = await snapshot(log);
    expect(rows.map((row) => row.workout_exercise_id)).toEqual([lineCurl, lineBench, lineSquat]);
    expect(rows.map((row) => row.line_order)).toEqual([1, 2, 3]);
    expect(rows[1]).toMatchObject({ sets: 3, reps_min: 8, reps_max: 10, load_type: "fixed_kg", load_rule: "per_dumbbell", per_side: true, measure: "reps" });
    expect(Number(rows[1]!.prescribed_load_kg)).toBe(20);
    expect(rows[0]).toMatchObject({ measure: "seconds", load_type: "bodyweight", prescribed_load_kg: null });
  });

  it("computes a percent load with the 1RM of the day performed_on, the latest saved that day, never a later one", async () => {
    const log = await openLog(alice, workoutA, "2026-11-04");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    const squatRow = (await snapshot(log)).find((row) => row.workout_exercise_id === lineSquat)!;
    expect(Number(squatRow.one_rep_max_kg)).toBe(115);
    expect(Number(squatRow.percent_1rm)).toBe(80);
    // 80 percent of 115 is 92 kg, rounded to the plates of 2.5 kg, a tie goes up
    expect(Number(squatRow.prescribed_load_kg)).toBe(92.5);
  });

  it("uses an earlier 1RM for an earlier day and leaves the load empty with no 1RM yet", async () => {
    const early = await openLog(alice, workoutA, "2026-10-15");
    await q(alice, "SELECT public.finish_workout($1)", [early]);
    const earlyRow = (await snapshot(early)).find((row) => row.workout_exercise_id === lineSquat)!;
    expect(Number(earlyRow.one_rep_max_kg)).toBe(100);
    expect(Number(earlyRow.prescribed_load_kg)).toBe(80);

    const before = await openLog(alice, workoutA, "2026-09-01");
    await q(alice, "SELECT public.finish_workout($1)", [before]);
    const beforeRow = (await snapshot(before)).find((row) => row.workout_exercise_id === lineSquat)!;
    expect(beforeRow.one_rep_max_kg).toBeNull();
    expect(beforeRow.prescribed_load_kg).toBeNull();
  });

  it("rounds to plates of 5 lb for a person who works in pounds", async () => {
    await db.query("UPDATE public.profiles SET weight_unit = 'lb' WHERE id = $1", [alice]);
    try {
      const log = await openLog(alice, workoutA, "2026-11-04");
      await q(alice, "SELECT public.finish_workout($1)", [log]);
      const row = (await snapshot(log)).find((r) => r.workout_exercise_id === lineSquat)!;
      // 92 kg is 202.8 lb, the nearest 5 lb step is 205 lb, 92.986 kg
      expect(Number(row.prescribed_load_kg)).toBeCloseTo(92.986, 3);
    } finally {
      await db.query("UPDATE public.profiles SET weight_unit = 'kg' WHERE id = $1", [alice]);
    }
  });

  it("keeps the snapshot when the program or the 1RM change afterwards", async () => {
    const log = await openLog(alice, workoutA, "2026-11-04");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    const before = await snapshot(log);
    await db.query("UPDATE public.workout_exercises SET percent_1rm = 100, sets = 9, fixed_kg = 99 WHERE id IN ($1, $2)", [lineSquat, lineBench]);
    await db.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1, $2, 200, '2026-11-04')", [alice, squat]);
    expect(await snapshot(log)).toEqual(before);
    await db.query("UPDATE public.workout_exercises SET percent_1rm = 80, sets = 5, fixed_kg = 20 WHERE id = $1", [lineSquat]);
    await db.query("UPDATE public.workout_exercises SET sets = 3 WHERE id = $1", [lineBench]);
    await db.query("DELETE FROM public.one_rep_maxes WHERE value_kg = 200");
  });

  it("survives deleting a line of the program", async () => {
    const section = (await one<{ id: string }>("SELECT id FROM public.workout_sections WHERE workout_id = $1 AND position = 2", [workoutA])).id;
    const temp = await line(section, squat, 20, { sets: 1, reps_min: 1, reps_max: 1, load_type: "fixed_kg", fixed_kg: 10 });
    const log = await openLog(alice, workoutA);
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [temp]);
    expect((await snapshot(log)).map((row) => row.workout_exercise_id)).toContain(temp);
  });

  it("saves nothing for a free workout, and still ends it", async () => {
    const log = await openLog(alice, null);
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    expect(await snapshot(log)).toEqual([]);
    expect((await one<{ ended_at: string | null }>("SELECT ended_at FROM public.workout_logs WHERE id = $1", [log])).ended_at).not.toBeNull();
  });

  it("refuses to finish twice and keeps the first end and the first snapshot", async () => {
    const log = await openLog(alice, workoutA);
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    const first = await one<{ ended_at: string }>("SELECT ended_at FROM public.workout_logs WHERE id = $1", [log]);
    const rows = await snapshot(log);
    await db.query("UPDATE public.workout_exercises SET sets = 8 WHERE id = $1", [lineBench]);
    await expect(q(alice, "SELECT public.finish_workout($1)", [log])).rejects.toThrow(/already finished/);
    await db.query("UPDATE public.workout_exercises SET sets = 3 WHERE id = $1", [lineBench]);
    expect(await one("SELECT ended_at FROM public.workout_logs WHERE id = $1", [log])).toEqual(first);
    expect(await snapshot(log)).toEqual(rows);
  });

  it("does not exist for another person, and leaves the workout open", async () => {
    const log = await openLog(alice, workoutA);
    await expect(q(bob, "SELECT public.finish_workout($1)", [log])).rejects.toThrow(/workout not found/);
    await expect(q(bob, "SELECT public.finish_workout($1)", [id(999)])).rejects.toThrow(/workout not found/);
    expect((await one<{ ended_at: string | null }>("SELECT ended_at FROM public.workout_logs WHERE id = $1", [log])).ended_at).toBeNull();
    expect(await snapshot(log)).toEqual([]);
  });

  it("is not available to a coach with consent, who cannot finish a client workout", async () => {
    const log = await openLog(alice, workoutA);
    await expect(q(coach, "SELECT public.finish_workout($1)", [log])).rejects.toThrow(/workout not found/);
    expect((await one<{ ended_at: string | null }>("SELECT ended_at FROM public.workout_logs WHERE id = $1", [log])).ended_at).toBeNull();
  });

  it("is not available to anonymous visitors, and refuses a request without a person", async () => {
    const log = await openLog(alice, workoutA);
    await expect(q(null, "SELECT public.finish_workout($1)", [log], "anon")).rejects.toThrow(denied);
    await expect(q(null, "SELECT public.finish_workout($1)", [log])).rejects.toThrow(/not signed in/);
  });

  it("is SECURITY INVOKER, granted to signed in people only", async () => {
    const info = await one<{ prosecdef: boolean; anon: boolean; auth: boolean; public_: boolean }>(
      `SELECT p.prosecdef,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
              has_function_privilege('public', p.oid, 'EXECUTE') AS public_
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'finish_workout'`,
    );
    expect(info).toEqual({ prosecdef: false, anon: false, auth: true, public_: false });
  });

  it("replaces rows written by hand before the end, so forged numbers never survive", async () => {
    const log = await openLog(alice, workoutA);
    await q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, lineSquat]);
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    expect((await snapshot(log)).filter((row) => row.workout_exercise_id === lineSquat)).toHaveLength(1);
  });
});

describe("writing the snapshot directly", () => {
  it("lets the browser name the line and nothing else: the numbers come from the program", async () => {
    const log = await openLog(alice, workoutA, "2026-11-04");
    await q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, lineSquat]);
    const [row] = await snapshot(log);
    expect(row).toMatchObject({ exercise_id: squat, sets: 5, load_type: "percent_1rm" });
    expect(Number(row!.prescribed_load_kg)).toBe(92.5);
  });

  it("refuses to send any value column, so a number cannot be forged", async () => {
    const log = await openLog(alice, workoutA);
    for (const column of ["prescribed_load_kg", "one_rep_max_kg", "sets", "exercise_id", "load_rule", "percent_1rm"]) {
      const value = column === "exercise_id" ? `'${squat}'` : column === "load_rule" ? "'total'" : "50";
      await expect(
        q(alice, `INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id, ${column}) VALUES ($1, $2, ${value})`, [log, lineSquat]),
        column,
      ).rejects.toThrow(denied);
    }
  });

  it("refuses the snapshot of a line from another session of the same program", async () => {
    const log = await openLog(alice, workoutA);
    await expect(q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, lineOther])).rejects.toThrow(/not part of the session/);
  });

  it("refuses a forged line, a line of someone else and a line that does not exist", async () => {
    const log = await openLog(alice, workoutA);
    for (const forged of [lineBob, id(998)]) {
      await expect(q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, forged])).rejects.toThrow(/not part of the session/);
    }
    const free = await openLog(alice, null);
    await expect(q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [free, lineSquat])).rejects.toThrow(/no planned session/);
  });

  it("refuses to write for the log of another person", async () => {
    const log = await openLog(alice, workoutA);
    await expect(q(bob, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, lineSquat])).rejects.toThrow();
    await expect(q(coach, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, lineSquat])).rejects.toThrow();
    expect(await snapshot(log)).toEqual([]);
  });

  it("refuses a second row for the same line", async () => {
    const log = await openLog(alice, workoutA);
    await q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, lineSquat]);
    await expect(q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, lineSquat])).rejects.toThrow(/duplicate key|unique/i);
  });

  it("refuses to write, change or delete a snapshot after the workout is finished", async () => {
    const log = await openLog(alice, workoutA);
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    const rows = await snapshot(log);
    await db.query("DELETE FROM public.workout_log_prescriptions WHERE workout_log_id = $1 AND workout_exercise_id = $2", [log, lineSquat]);
    await db.query("INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, lineSquat]);
    // The two lines above ran as the superuser to prepare the state, now the owner tries
    await expect(q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, lineBench])).rejects.toThrow(denied);
    const removed = await q(alice, "DELETE FROM public.workout_log_prescriptions WHERE workout_log_id = $1 RETURNING workout_exercise_id", [log]);
    expect(removed.rows).toHaveLength(0);
    await expect(q(alice, "UPDATE public.workout_log_prescriptions SET sets = 1 WHERE workout_log_id = $1", [log])).rejects.toThrow(denied);
    expect((await snapshot(log)).length).toBe(rows.length);
  });

  it("refuses to write for a workout that was ended by hand and not through the function", async () => {
    const log = await openLog(alice, workoutA);
    await q(alice, "UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    await expect(q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, lineSquat])).rejects.toThrow(denied);
  });
});

describe("who can read a snapshot", () => {
  let log = "";
  beforeAll(async () => {
    log = await openLog(alice, workoutA);
    await q(alice, "SELECT public.finish_workout($1)", [log]);
  });

  it("is read by the owner", async () => {
    expect((await q(alice, "SELECT * FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log])).rows.length).toBeGreaterThan(0);
  });

  it("is invisible to another person, to a coach with the training scope, and to anonymous visitors", async () => {
    expect((await q(bob, "SELECT * FROM public.workout_log_prescriptions")).rows).toHaveLength(0);
    expect((await q(coach, "SELECT * FROM public.workout_log_prescriptions")).rows).toHaveLength(0);
    await expect(q(null, "SELECT * FROM public.workout_log_prescriptions", [], "anon")).rejects.toThrow(denied);
    // The coach can read the workout itself, which is exactly why the snapshot has its own rule
    expect((await q(coach, "SELECT id FROM public.workout_logs WHERE id = $1", [log])).rows).toHaveLength(1);
  });

  it("has row level security, no grant for anon, and cascades with its log", async () => {
    expect(await one("SELECT relrowsecurity FROM pg_class WHERE relname = 'workout_log_prescriptions'")).toEqual({ relrowsecurity: true });
    expect(
      (await one<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.role_table_grants WHERE table_name = 'workout_log_prescriptions' AND grantee IN ('anon', 'PUBLIC')")).n,
    ).toBe(0);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
    expect(await snapshot(log)).toEqual([]);
  });
});

describe("the copy of the planned line id", () => {
  it("is written by the database for a linked set and is null for a free one, whatever the browser sends", async () => {
    const log = await openLog(alice, workoutA);
    const linked = (await addSet(alice, log, { line: lineBench, exercise: bench })).rows[0]!;
    expect((await one<{ planned_line_id: string }>("SELECT planned_line_id FROM public.set_logs WHERE id = $1", [linked.id])).planned_line_id).toBe(lineBench);
    await q(alice, "UPDATE public.set_logs SET planned_line_id = $2 WHERE id = $1", [linked.id, lineBob]);
    expect((await one<{ planned_line_id: string }>("SELECT planned_line_id FROM public.set_logs WHERE id = $1", [linked.id])).planned_line_id).toBe(lineBench);

    const free = await openLog(alice, null);
    await q(alice, "INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg, planned_line_id) VALUES ($1, $2, 1, 5, 50, $3)", [free, squat, lineBench]);
    expect((await one<{ planned_line_id: string | null }>("SELECT planned_line_id FROM public.set_logs WHERE workout_log_id = $1", [free])).planned_line_id).toBeNull();
  });

  it("survives a deleted line and a deleted program, and the finished comparison still matches the sets", async () => {
    const own = await session(alice, "To delete");
    const doomed = await line(own.main, squat, 1, { sets: 3, reps_min: 5, reps_max: 5, load_type: "fixed_kg", fixed_kg: 60 });
    const log = await openLog(alice, own.workout);
    const set = (await addSet(alice, log, { line: doomed, exercise: squat })).rows[0]!;
    await q(alice, "SELECT public.finish_workout($1)", [log]);

    await db.query("DELETE FROM public.programs WHERE id = $1", [own.program]);
    const after = await one<{ workout_exercise_id: string | null; planned_line_id: string; load_rule: string }>("SELECT workout_exercise_id, planned_line_id, load_rule FROM public.set_logs WHERE id = $1", [set.id]);
    expect(after).toEqual({ workout_exercise_id: null, planned_line_id: doomed, load_rule: "total" });
    expect((await one<{ workout_id: string | null }>("SELECT workout_id FROM public.workout_logs WHERE id = $1", [log])).workout_id).toBeNull();

    // The snapshot row and the set still meet through the line id, with no foreign key in between
    const joined = await db.query("SELECT s.id FROM public.set_logs s JOIN public.workout_log_prescriptions p ON p.workout_log_id = s.workout_log_id AND p.workout_exercise_id = s.planned_line_id WHERE s.id = $1", [set.id]);
    expect(joined.rows).toHaveLength(1);
    expect(Number((await snapshot(log))[0]!.prescribed_load_kg)).toBe(60);
  });
});

describe("a finished workout cannot be reopened", () => {
  it("refuses to clear ended_at, as the owner and as the superuser, and still allows other changes", async () => {
    const log = await openLog(alice, null);
    await q(alice, "UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    await expect(q(alice, "UPDATE public.workout_logs SET ended_at = NULL WHERE id = $1", [log])).rejects.toThrow(/cannot be reopened/);
    await expect(db.query("UPDATE public.workout_logs SET ended_at = NULL WHERE id = $1", [log])).rejects.toThrow(/cannot be reopened/);
    expect((await one<{ ended_at: string | null }>("SELECT ended_at FROM public.workout_logs WHERE id = $1", [log])).ended_at).not.toBeNull();
    await q(alice, "UPDATE public.workout_logs SET perceived_effort = 7 WHERE id = $1", [log]);
  });
});

describe("the 1RM tie break and the rounding", () => {
  it("picks the same max when two share the day and the creation time: the larger id", async () => {
    await db.query(
      "INSERT INTO public.one_rep_maxes (id, user_id, exercise_id, value_kg, measured_on, created_at) VALUES ($1, $2, $3, 130, '2027-03-01', '2027-03-01T08:00:00Z'), ($4, $2, $3, 140, '2027-03-01', '2027-03-01T08:00:00Z')",
      [id(9001), alice, squat, id(9002)],
    );
    const log = await openLog(alice, workoutA, "2027-03-01");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    expect(Number((await snapshot(log)).find((row) => row.workout_exercise_id === lineSquat)!.one_rep_max_kg)).toBe(140);
    await db.query("DELETE FROM public.one_rep_maxes WHERE measured_on = '2027-03-01'");
  });

  it("never takes a replaced max as the 1RM of the day (migration 0017)", async () => {
    await db.query(
      "INSERT INTO public.one_rep_maxes (id, user_id, exercise_id, value_kg, measured_on, created_at) VALUES ($1, $2, $3, 200, '2027-04-01', '2027-04-01T08:00:00Z')",
      [id(9101), alice, squat],
    );
    await db.query(
      "INSERT INTO public.one_rep_maxes (id, user_id, exercise_id, value_kg, measured_on, created_at, corrects_id) VALUES ($1, $2, $3, 100, '2027-04-01', '2027-04-01T07:00:00Z', $4)",
      [id(9102), alice, squat, id(9101)],
    );
    const log = await openLog(alice, workoutA, "2027-04-01");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    // The wrong 200 is newer by created_at, but it is replaced, so the 100 of the correction is the max of the day
    expect(Number((await snapshot(log)).find((row) => row.workout_exercise_id === lineSquat)!.one_rep_max_kg)).toBe(100);
    await db.query("DELETE FROM public.one_rep_maxes WHERE measured_on = '2027-04-01'");
  });

  it("rounds like roundLoadKg and loadAtPercent of packages/shared over a grid, in kg and lb", async () => {
    const maxes = [20, 45.5, 60, 87.5, 100, 113.75, 115, 127.3, 140, 182.5, 200, 250.25, 317.5, 450, 612.125, 999.999];
    const percents = [10, 33.33, 50, 55, 60, 62.5, 65, 70, 72.5, 75, 77.5, 80, 82.5, 85, 87.5, 90, 92.5, 95, 97.5, 100, 105, 110, 120];
    const mismatches: string[] = [];
    for (const unit of ["kg", "lb"] as const) {
      for (const max of maxes) {
        for (const percent of percents) {
          const sql = (await db.query<{ v: string | null }>("SELECT app.percent_load_kg($1::numeric, $2::numeric, $3::public.weight_unit) AS v", [max, percent, unit])).rows[0]!.v;
          const expected = loadAtPercent(max, percent, unit);
          if (sql === null || Math.abs(Number(sql) - expected) > 0.0011) mismatches.push(`${unit} ${max} ${percent}: sql ${sql} ts ${expected}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it("returns null outside the limits instead of failing", async () => {
    const value = async (max: number | null, percent: number | null) =>
      (await db.query<{ v: string | null }>("SELECT app.percent_load_kg($1::numeric, $2::numeric, 'kg') AS v", [max, percent])).rows[0]!.v;
    expect(await value(100, 0)).toBeNull();
    expect(await value(100, 120.5)).toBeNull();
    expect(await value(0, 80)).toBeNull();
    expect(await value(null, 80)).toBeNull();
    expect(await value(2000, 120)).toBeNull();
  });
});

describe("limits of the snapshot", () => {
  const insertRaw = async (values: string) => {
    const log = await openLog(alice, workoutA);
    // The superuser still runs the trigger, so the check constraints are exercised by changing a stored row
    await db.query("INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, lineSquat]);
    return db.query(`UPDATE public.workout_log_prescriptions SET ${values} WHERE workout_log_id = $1`, [log]);
  };

  it("refuses values outside the ranges of ADR 0009", async () => {
    for (const bad of ["sets = 0", "sets = 101", "percent_1rm = 0", "percent_1rm = 121", "fixed_kg = 2001", "target_rpe = 11", "one_rep_max_kg = 0", "prescribed_load_kg = 2001", "line_order = 0", "reps_min = 9, reps_max = 3", "reps_max = 201"]) {
      await expect(insertRaw(bad), bad).rejects.toThrow(/check constraint/i);
    }
  });

  it("leaves the load empty when a percent would pass the ceiling instead of failing the finish", async () => {
    await db.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1, $2, 2000, '2026-12-31')", [alice, squat]);
    try {
      const log = await openLog(alice, workoutA, "2026-12-31");
      await db.query("UPDATE public.workout_exercises SET percent_1rm = 120 WHERE id = $1", [lineSquat]);
      await q(alice, "SELECT public.finish_workout($1)", [log]);
      const row = (await snapshot(log)).find((r) => r.workout_exercise_id === lineSquat)!;
      expect(Number(row.one_rep_max_kg)).toBe(2000);
      expect(row.prescribed_load_kg).toBeNull();
    } finally {
      await db.query("UPDATE public.workout_exercises SET percent_1rm = 80 WHERE id = $1", [lineSquat]);
      await db.query("DELETE FROM public.one_rep_maxes WHERE measured_on = '2026-12-31'");
    }
  });
});

describe("the backfill of migration 0016", () => {
  it("copies the rule of the line to linked sets and leaves the others unknown, then stops guessing", async () => {
    const files = migrationFiles();
    const at = files.findIndex((file) => file.endsWith("0016_set_snapshot_and_log_prescriptions.sql"));
    const old = await createTestDb({ migrations: at });
    try {
      const run = (sql: string, params: unknown[] = []) => old.query<Record<string, unknown>>(sql, params);
      await old.exec(`
        INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test');
      `);
      const ex = (await run("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]!.id as string;
      const program = (await run("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, 'p', 'manual') RETURNING id", [alice])).rows[0]!.id;
      const week = (await run("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program])).rows[0]!.id;
      const workout = (await run("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week])).rows[0]!.id;
      const section = (await run("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'l', 'strength') RETURNING id", [workout])).rows[0]!.id;
      const dumbbell = (await run("INSERT INTO public.workout_exercises (section_id, exercise_id, position, load_rule, per_side) VALUES ($1, $2, 1, 'per_dumbbell', true) RETURNING id", [section, ex])).rows[0]!.id;
      const plain = (await run("INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ($1, $2, 2) RETURNING id", [section, ex])).rows[0]!.id;
      const log = (await run("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, ended_at) VALUES ($1, $2, '2026-11-01', now()) RETURNING id", [alice, workout])).rows[0]!.id;
      const mk = async (n: number, lineId: string | null) =>
        (await run("INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, $4, 5, 40) RETURNING id", [log, lineId, ex, n])).rows[0]!.id as string;
      const a = await mk(1, dumbbell as string);
      const b = await mk(2, plain as string);
      const free = await mk(3, null);
      const gone = (await run("INSERT INTO public.workout_exercises (section_id, exercise_id, position, load_rule) VALUES ($1, $2, 3, 'combined') RETURNING id", [section, ex])).rows[0]!.id;
      const orphan = await mk(4, gone as string);
      await run("DELETE FROM public.workout_exercises WHERE id = $1", [gone]);
      // A set whose line was deleted before the migration cannot be backfilled
      expect((await run("SELECT workout_exercise_id FROM public.set_logs WHERE id = $1", [orphan])).rows[0]).toEqual({ workout_exercise_id: null });

      await old.exec(readFileSync(files[at]!, "utf8"));

      const rule = async (setId: string) => (await run("SELECT load_rule, per_side FROM public.set_logs WHERE id = $1", [setId])).rows[0];
      expect(await rule(a)).toEqual({ load_rule: "per_dumbbell", per_side: true });
      const copy = async (setId: string) => (await run("SELECT planned_line_id FROM public.set_logs WHERE id = $1", [setId])).rows[0]!.planned_line_id;
      expect(await copy(a)).toBe(dumbbell);
      expect(await copy(b)).toBe(plain);
      expect(await copy(free)).toBeNull();
      // The line of the orphan was deleted before the migration, there is no id left to copy
      expect(await copy(orphan)).toBeNull();
      expect(await rule(b)).toEqual({ load_rule: "total", per_side: false });
      expect(await rule(free)).toEqual({ load_rule: null, per_side: null });
      expect(await rule(orphan)).toEqual({ load_rule: null, per_side: null });

      // After the migration an update does not turn an unknown set into a guess
      await run("UPDATE public.set_logs SET reps = 6 WHERE id = $1", [free]);
      await run("UPDATE public.set_logs SET workout_exercise_id = NULL WHERE id = $1", [free]);
      expect(await rule(free)).toEqual({ load_rule: null, per_side: null });
      // Finished workouts of before get no snapshot
      expect((await run("SELECT count(*)::int AS n FROM public.workout_log_prescriptions")).rows[0]).toEqual({ n: 0 });
    } finally {
      await old.close();
    }
  });

  it("runs the audit queries of the header without errors", async () => {
    const text = readFileSync(migrationFiles().find((file) => file.endsWith("0016_set_snapshot_and_log_prescriptions.sql"))!, "utf8");
    const queries = [...text.matchAll(/^-- {3}(SELECT[\s\S]*?;)\s*$/gm)];
    expect(queries.length).toBeGreaterThanOrEqual(3);
    for (const match of queries) {
      const sql = match[1]!
        .split("\n")
        .map((lineText) => lineText.replace(/^--\s{0,3}/, ""))
        .join("\n");
      await expect(db.query(sql), sql).resolves.toBeTruthy();
    }
  });
});
