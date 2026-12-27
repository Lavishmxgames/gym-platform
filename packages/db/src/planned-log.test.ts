import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";
import { asSession } from "./testing/session";

// Logging against a planned session (issue 53). The link from a log to a workout and from a set to a prescription
// line is decided by the database: a forged id, a line of another workout, another exercise or another measure is refused.

const id = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coach = id(3);
const denied = /permission denied|row-level security/i;
const check = /check constraint/i;

let db: PGlite;
let squat = "";
let plankExercise = "";
// Alice: workout A has a squat line and a plank (seconds) line, workout B has a squat line
let workoutA = "";
let workoutB = "";
let lineSquatA = "";
let linePlankA = "";
let lineSquatB = "";
// Bob has his own program
let workoutBob = "";
let lineBob = "";
// A program that the coach made for Alice
let workoutCoach = "";
let lineCoach = "";

const q = <T extends object>(userId: string, sql: string, params: unknown[] = []) => asUser(db, userId, () => db.query<T>(sql, params));

async function plan(owner: string, creator: string, name: string, lines: { exercise: string; measure: string }[][]) {
  const program = await q<{ id: string }>(creator, "INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $2, $3, $4) RETURNING id", [
    owner,
    creator,
    name,
    creator === owner ? "manual" : "coach",
  ]);
  const week = await q<{ id: string }>(creator, "INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program.rows[0]!.id]);
  const workouts: string[] = [];
  const lineIds: string[][] = [];
  for (const [index, group] of lines.entries()) {
    const workout = await q<{ id: string }>(creator, "INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, $2, 't') RETURNING id", [week.rows[0]!.id, index + 1]);
    const section = await q<{ id: string }>(creator, "INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'l', 'strength') RETURNING id", [workout.rows[0]!.id]);
    workouts.push(workout.rows[0]!.id);
    const ids: string[] = [];
    for (const [position, line] of group.entries()) {
      const row = await q<{ id: string }>(
        creator,
        "INSERT INTO public.workout_exercises (section_id, exercise_id, position, measure, sets, reps_min, reps_max) VALUES ($1, $2, $3, $4, 3, 10, 10) RETURNING id",
        [section.rows[0]!.id, line.exercise, position + 1, line.measure],
      );
      ids.push(row.rows[0]!.id);
    }
    lineIds.push(ids);
  }
  return { workouts, lineIds };
}

// A person has one open workout at a time (workout_logs_one_open), so each test closes the earlier ones first
const startLog = async (userId: string, workoutId: string | null) => {
  await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE user_id = $1 AND ended_at IS NULL", [userId]);
  return openLog(userId, workoutId);
};

const openLog = async (userId: string, workoutId: string | null) =>
  (
    await q<{ id: string }>(userId, "INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, (timezone('UTC', now()))::date, now()) RETURNING id", [
      userId,
      workoutId,
    ])
  ).rows[0]!.id;

let setNumber = 0;
const addSet = (userId: string, logId: string, values: { line: string | null; exercise: string; measure?: string; reps?: number }) =>
  q(
    userId,
    "INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, measure, set_number, reps, load_kg) VALUES ($1, $2, $3, $4, $5, $6, 100) RETURNING id",
    [logId, values.line, values.exercise, values.measure ?? "reps", (setNumber += 1), values.reps ?? 5],
  );

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training}');
  `);
  squat = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]!.id;
  plankExercise = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug <> 'back-squat' ORDER BY slug LIMIT 1")).rows[0]!.id;

  const mine = await plan(alice, alice, "Alice", [
    [{ exercise: squat, measure: "reps" }, { exercise: plankExercise, measure: "seconds" }],
    [{ exercise: squat, measure: "reps" }],
  ]);
  [workoutA, workoutB] = mine.workouts as [string, string];
  [lineSquatA, linePlankA] = mine.lineIds[0] as [string, string];
  lineSquatB = mine.lineIds[1]![0]!;

  const theirs = await plan(bob, bob, "Bob", [[{ exercise: squat, measure: "reps" }]]);
  workoutBob = theirs.workouts[0]!;
  lineBob = theirs.lineIds[0]![0]!;

  const made = await plan(alice, coach, "By the coach", [[{ exercise: squat, measure: "reps" }]]);
  workoutCoach = made.workouts[0]!;
  lineCoach = made.lineIds[0]![0]!;
});

afterAll(async () => {
  await db.close();
});

describe("starting a log against a planned workout", () => {
  it("lets a person link a log to a workout of the own program", async () => {
    const log = await startLog(alice, workoutA);
    const row = await db.query<{ workout_id: string }>("SELECT workout_id FROM public.workout_logs WHERE id = $1", [log]);
    expect(row.rows[0]?.workout_id).toBe(workoutA);
  });

  it("lets a person log against a program that the coach made for them", async () => {
    await expect(startLog(alice, workoutCoach)).resolves.toBeTruthy();
  });

  it("refuses a forged workout_id of the program of another person", async () => {
    await expect(startLog(alice, workoutBob)).rejects.toThrow(denied);
    await expect(startLog(bob, workoutA)).rejects.toThrow(denied);
  });

  it("refuses a workout_id that does not exist", async () => {
    await expect(startLog(alice, id(999))).rejects.toThrow(/row-level security|foreign key/i);
  });

  it("does not let a coach with consent start a log of their own on the program of a client", async () => {
    // The coach can read the program, but the log would be the coach's, not the client's
    await expect(startLog(coach, workoutCoach)).rejects.toThrow(denied);
  });

  it("does not let a coach with consent log in the name of the client", async () => {
    await expect(q(coach, "INSERT INTO public.workout_logs (user_id, workout_id, performed_on) VALUES ($1, $2, (timezone('UTC', now()))::date)", [alice, workoutCoach])).rejects.toThrow(denied);
  });
});

describe("linking a set to a prescription line", () => {
  it("accepts a line of the workout of the log with its exercise and measure", async () => {
    const log = await startLog(alice, workoutA);
    await expect(addSet(alice, log, { line: lineSquatA, exercise: squat })).resolves.toBeTruthy();
    // Seconds go beyond the 200 of reps when the line counts seconds
    await expect(addSet(alice, log, { line: linePlankA, exercise: plankExercise, measure: "seconds", reps: 300 })).resolves.toBeTruthy();
  });

  it("accepts a line of a program that the coach made for the person", async () => {
    const log = await startLog(alice, workoutCoach);
    await expect(addSet(alice, log, { line: lineCoach, exercise: squat })).resolves.toBeTruthy();
  });

  it("refuses a line of another workout of the same program", async () => {
    const log = await startLog(alice, workoutA);
    await expect(addSet(alice, log, { line: lineSquatB, exercise: squat })).rejects.toThrow(denied);
  });

  it("refuses a forged line of the program of another person", async () => {
    const log = await startLog(alice, workoutA);
    await expect(addSet(alice, log, { line: lineBob, exercise: squat })).rejects.toThrow(denied);
  });

  it("refuses a line that does not exist", async () => {
    const log = await startLog(alice, workoutA);
    await expect(addSet(alice, log, { line: id(998), exercise: squat })).rejects.toThrow(denied);
  });

  it("refuses a link on a free log, which has no planned workout", async () => {
    const log = await startLog(alice, null);
    await expect(addSet(alice, log, { line: lineSquatA, exercise: squat })).rejects.toThrow(denied);
  });

  it("refuses a set that names another exercise than its line", async () => {
    const log = await startLog(alice, workoutA);
    await expect(addSet(alice, log, { line: lineSquatA, exercise: plankExercise })).rejects.toThrow(denied);
  });

  it("refuses a set that uses another measure than its line", async () => {
    const log = await startLog(alice, workoutA);
    await expect(addSet(alice, log, { line: lineSquatA, exercise: squat, measure: "seconds" })).rejects.toThrow(denied);
    await expect(addSet(alice, log, { line: linePlankA, exercise: plankExercise, measure: "reps" })).rejects.toThrow(denied);
  });

  it("does not let someone else link a set to the log of another person", async () => {
    const log = await startLog(alice, workoutA);
    await expect(addSet(bob, log, { line: lineSquatA, exercise: squat })).rejects.toThrow(denied);
  });

  it("refuses to move a linked set to a line of another workout", async () => {
    const log = await startLog(alice, workoutA);
    const set = await addSet(alice, log, { line: lineSquatA, exercise: squat });
    await expect(q(alice, "UPDATE public.set_logs SET workout_exercise_id = $1 WHERE id = $2", [lineSquatB, (set.rows[0] as { id: string }).id])).rejects.toThrow(denied);
  });
});

describe("keeping the links consistent after the fact", () => {
  it("refuses to change or clear the workout of a log that has linked sets", async () => {
    const log = await startLog(alice, workoutA);
    await addSet(alice, log, { line: lineSquatA, exercise: squat });
    await expect(q(alice, "UPDATE public.workout_logs SET workout_id = $1 WHERE id = $2", [workoutB, log])).rejects.toThrow(denied);
    await expect(q(alice, "UPDATE public.workout_logs SET workout_id = NULL WHERE id = $1", [log])).rejects.toThrow(denied);
    await expect(q(alice, "UPDATE public.workout_logs SET workout_id = $1 WHERE id = $2", [workoutBob, log])).rejects.toThrow(denied);
  });

  it("still lets the owner finish that log", async () => {
    const log = await startLog(alice, workoutA);
    await addSet(alice, log, { line: lineSquatA, exercise: squat });
    const done = await q(alice, "UPDATE public.workout_logs SET ended_at = now() WHERE id = $1 RETURNING id", [log]);
    expect(done.rows).toHaveLength(1);
  });

  it("lets a log without linked sets change its workout, to another one of the own program", async () => {
    const log = await startLog(alice, workoutA);
    const moved = await q(alice, "UPDATE public.workout_logs SET workout_id = $1 WHERE id = $2 RETURNING id", [workoutB, log]);
    expect(moved.rows).toHaveLength(1);
  });

  it("keeps the log and its sets when the program is removed, and clears the links", async () => {
    const owned = await plan(alice, alice, "Temporary", [[{ exercise: squat, measure: "reps" }]]);
    const log = await startLog(alice, owned.workouts[0]!);
    await addSet(alice, log, { line: owned.lineIds[0]![0]!, exercise: squat });
    await q(alice, "DELETE FROM public.programs WHERE name = 'Temporary'");
    const log_ = await db.query<{ workout_id: string | null }>("SELECT workout_id FROM public.workout_logs WHERE id = $1", [log]);
    const sets = await db.query<{ workout_exercise_id: string | null }>("SELECT workout_exercise_id FROM public.set_logs WHERE workout_log_id = $1", [log]);
    expect(log_.rows[0]?.workout_id).toBeNull();
    expect(sets.rows.map((row) => row.workout_exercise_id)).toEqual([null]);
  });
});

describe("the measure on a performed set", () => {
  it("defaults to reps", async () => {
    const log = await startLog(alice, null);
    await addSet(alice, log, { line: null, exercise: squat });
    const row = await db.query<{ measure: string }>("SELECT measure FROM public.set_logs WHERE workout_log_id = $1", [log]);
    expect(row.rows[0]?.measure).toBe("reps");
  });

  it("keeps the ceiling of each measure: 200 reps, 24 hours, 500 km", async () => {
    const log = await startLog(alice, null);
    await expect(addSet(alice, log, { line: null, exercise: squat, reps: 201 })).rejects.toThrow(check);
    await expect(addSet(alice, log, { line: null, exercise: squat, measure: "seconds", reps: 86401 })).rejects.toThrow(check);
    await expect(addSet(alice, log, { line: null, exercise: squat, measure: "meters", reps: 500001 })).rejects.toThrow(check);
    await expect(addSet(alice, log, { line: null, exercise: squat, measure: "seconds", reps: 86400 })).resolves.toBeTruthy();
    await expect(addSet(alice, log, { line: null, exercise: squat, measure: "meters", reps: 500000 })).resolves.toBeTruthy();
  });

  it("keeps the time of a distance, only for a set in meters", async () => {
    const log = await startLog(alice, null);
    await addSet(alice, log, { line: null, exercise: squat, measure: "meters", reps: 5200 });
    const time = (value: number) => q(alice, "UPDATE public.set_logs SET duration_seconds = $2 WHERE workout_log_id = $1", [log, value]);
    await time(1745);
    const row = await db.query<{ reps: number; duration_seconds: number }>("SELECT reps, duration_seconds FROM public.set_logs WHERE workout_log_id = $1", [log]);
    expect(row.rows).toEqual([{ reps: 5200, duration_seconds: 1745 }]);
    await expect(time(0)).rejects.toThrow(check);
    await expect(time(86401)).rejects.toThrow(check);
    await expect(q(alice, "UPDATE public.set_logs SET reps = NULL WHERE workout_log_id = $1", [log])).rejects.toThrow(check);
    await expect(q(alice, "UPDATE public.set_logs SET measure = 'seconds' WHERE workout_log_id = $1", [log])).rejects.toThrow(check);
    // The row policies do not change: another person sees and writes nothing
    const other = await q(bob, "UPDATE public.set_logs SET duration_seconds = 60 WHERE workout_log_id = $1 RETURNING id", [log]);
    expect(other.rows).toEqual([]);
    // A coach with an accepted link and the training scope reads the time, as the rest of the set, and writes nothing
    const read = await q(coach, "SELECT duration_seconds FROM public.set_logs WHERE workout_log_id = $1", [log]);
    expect(read.rows).toEqual([{ duration_seconds: 1745 }]);
    const byCoach = await q(coach, "UPDATE public.set_logs SET duration_seconds = 60 WHERE workout_log_id = $1 RETURNING id", [log]);
    expect(byCoach.rows).toEqual([]);
    // The export asks for a recent password sign in
    const exported = await asSession(db, alice, () => db.query<{ doc: unknown }>("SELECT public.export_my_data() AS doc"));
    expect(JSON.stringify(exported.rows[0]!.doc)).toContain('"duration_seconds":1745');
  });

  it("refuses a time on a new set that is not in meters", async () => {
    const log = await startLog(alice, null);
    await addSet(alice, log, { line: null, exercise: squat });
    await expect(q(alice, "UPDATE public.set_logs SET duration_seconds = 60 WHERE workout_log_id = $1", [log])).rejects.toThrow(check);
    await expect(
      q(alice, "INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, measure, reps, duration_seconds) VALUES ($1, $2, 2, 'reps', 5, 60)", [log, squat]),
    ).rejects.toThrow(check);
  });
});

describe("one open workout per person", () => {
  const unique = /workout_logs_one_open|duplicate key/i;

  it("refuses a second open workout of the same person", async () => {
    await startLog(alice, workoutA);
    await expect(openLog(alice, workoutB)).rejects.toThrow(unique);
    await expect(openLog(alice, null)).rejects.toThrow(unique);
  });

  it("lets two people each have one open workout", async () => {
    await startLog(alice, null);
    await expect(startLog(bob, null)).resolves.toBeTruthy();
  });

  it("allows a new one once the earlier one is finished", async () => {
    const first = await startLog(alice, workoutA);
    await q(alice, "UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [first]);
    await expect(openLog(alice, workoutA)).resolves.toBeTruthy();
  });

  it("lets only one of two starts at the same moment win, and the loser sees the code 23505", async () => {
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE user_id = $1 AND ended_at IS NULL", [alice]);
    const results = await Promise.allSettled([openLog(alice, workoutA), openLog(alice, workoutA)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect((lost.reason as { code?: string }).code).toBe("23505");
    const open = await db.query("SELECT id FROM public.workout_logs WHERE user_id = $1 AND ended_at IS NULL", [alice]);
    expect(open.rows).toHaveLength(1);
  });
});

describe("audit queries in the header of migration 0014", () => {
  it("run on a consistent database and find nothing", async () => {
    const file = readFileSync(join(import.meta.dirname, "..", "drizzle", "0014_set_logs_planned_link.sql"), "utf8");
    const header = file.split(/\r?\n/).filter((line) => line.startsWith("--   ") && !line.startsWith("--   --"));
    const queries = header.map((line) => line.slice(5)).join(" ").split(";").map((query) => query.trim()).filter(Boolean);
    expect(queries).toHaveLength(2);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE ended_at IS NULL");
    for (const query of queries) expect((await db.query(query)).rows).toHaveLength(0);

    // A legacy row written before the policies existed (superuser skips them) is found by the second query
    const log = await openLog(alice, workoutA);
    await db.query("INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, set_number, reps) VALUES ($1, $2, $3, 1, 5)", [log, lineSquatB, squat]);
    expect((await db.query(queries[0]!)).rows).toHaveLength(0);
    expect((await db.query(queries[1]!)).rows).toHaveLength(1);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
  });
});
