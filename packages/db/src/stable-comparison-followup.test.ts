import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Follow up of the stable comparison (issue 93, migration 0018). Each test tries to break one fixed behavior:
// the rule of a set copied again on an update to the same value, a line the caller cannot see, the error codes of
// finish_workout, and what the PARALLEL SAFE mark on app.percent_load_kg must not change.
// The invisible line branch of the trigger is DEFENSIVE code: the policies of set_logs refuse such a link anyway, so
// it only runs here with those policies dropped. The real delete of a line is tested with the policies in place.
// Tests that need a rule of the database out of the way (a policy, a trigger) run inside a transaction that is rolled back.

const id = (n: number) => `00000000-0000-4000-d000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);

let db: PGlite;
let squat = "";
let bench = "";
let workoutA = "";
let lineBench = "";
let lineBench2 = "";
let lineBob = "";

const q = <T extends object>(userId: string | null, sql: string, params: unknown[] = []) => asUser(db, userId, () => db.query<T>(sql, params));
const one = async <T extends object>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

async function line(section: string, exercise: string, position: number, values: Record<string, string | number | boolean | null>) {
  const columns = ["section_id", "exercise_id", "position", ...Object.keys(values)];
  const params = [section, exercise, position, ...Object.values(values)];
  return (await one<{ id: string }>(`INSERT INTO public.workout_exercises (${columns.join(", ")}) VALUES (${params.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, params)).id;
}

async function session(owner: string, name: string) {
  const program = await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, $2, 'manual') RETURNING id", [owner, name]);
  const week = await one<{ id: string }>("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program.id]);
  const workout = await one<{ id: string }>("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week.id]);
  const main = await one<{ id: string }>("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'main', 'strength') RETURNING id", [workout.id]);
  return { workout: workout.id, main: main.id, program: program.id };
}

async function openLog(userId: string, workoutId: string | null, day = "2026-11-04") {
  await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE user_id = $1 AND ended_at IS NULL", [userId]);
  return (await one<{ id: string }>("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, $3, now()) RETURNING id", [userId, workoutId, day])).id;
}

let setNumber = 0;
const addSet = async (userId: string, log: string, lineId: string | null, exercise: string) =>
  (
    await q<{ id: string }>(
      userId,
      "INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, $4, 5, 100) RETURNING id",
      [log, lineId, exercise, (setNumber += 1)],
    )
  ).rows[0]!.id;

const stored = (setId: string) => one<{ workout_exercise_id: string | null; load_rule: string | null; per_side: boolean | null; planned_line_id: string | null }>("SELECT workout_exercise_id, load_rule, per_side, planned_line_id FROM public.set_logs WHERE id = $1", [setId]);

/** Runs the callback in a transaction that is always rolled back, so a dropped policy or a test trigger never leaks. */
async function inRollback(fn: () => Promise<void>) {
  await db.exec("BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK");
  }
}

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test');`);
  squat = (await one<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).id;
  bench = (await one<{ id: string }>("SELECT id FROM public.exercises WHERE slug <> 'back-squat' ORDER BY slug LIMIT 1")).id;
  const a = await session(alice, "Alice");
  workoutA = a.workout;
  lineBench = await line(a.main, bench, 1, { sets: 3, reps_min: 8, reps_max: 10, load_type: "fixed_kg", fixed_kg: 20, load_rule: "per_dumbbell", per_side: true });
  lineBench2 = await line(a.main, bench, 2, { sets: 3, reps_min: 8, reps_max: 10, load_type: "fixed_kg", fixed_kg: 25, load_rule: "combined", per_side: false });
  const theirs = await session(bob, "Bob");
  lineBob = await line(theirs.main, squat, 1, { sets: 3, reps_min: 5, reps_max: 5, load_type: "fixed_kg", fixed_kg: 50 });
});

afterAll(async () => {
  await db.close();
});

describe("the rule of a set is copied from the line only when the link really changes", () => {
  it("keeps the historical rule when an update sends the same link after the line was edited", async () => {
    const log = await openLog(alice, workoutA);
    const set = await addSet(alice, log, lineBench, bench);
    await db.query("UPDATE public.workout_exercises SET load_rule = 'total', per_side = false WHERE id = $1", [lineBench]);
    try {
      // The same value, sent again: the 0016 trigger read the edited line here and rewrote the rule
      await q(alice, "UPDATE public.set_logs SET workout_exercise_id = $2 WHERE id = $1", [set, lineBench]);
      expect(await stored(set)).toEqual({ workout_exercise_id: lineBench, load_rule: "per_dumbbell", per_side: true, planned_line_id: lineBench });
      await q(alice, "UPDATE public.set_logs SET workout_exercise_id = $2, load_rule = 'sled', per_side = false WHERE id = $1", [set, lineBench]);
      expect(await stored(set)).toMatchObject({ load_rule: "per_dumbbell", per_side: true });
      await q(alice, "UPDATE public.set_logs SET per_side = false WHERE id = $1", [set]);
      expect(await stored(set)).toMatchObject({ load_rule: "per_dumbbell", per_side: true });
    } finally {
      await db.query("UPDATE public.workout_exercises SET load_rule = 'per_dumbbell', per_side = true WHERE id = $1", [lineBench]);
    }
  });

  it("copies the rule of the new line, once, when the set moves to another line", async () => {
    const log = await openLog(alice, workoutA);
    const set = await addSet(alice, log, lineBench, bench);
    await q(alice, "UPDATE public.set_logs SET workout_exercise_id = $2 WHERE id = $1", [set, lineBench2]);
    expect(await stored(set)).toEqual({ workout_exercise_id: lineBench2, load_rule: "combined", per_side: false, planned_line_id: lineBench2 });
    // Later edits of that line do not move it, and neither does sending the new link again
    await db.query("UPDATE public.workout_exercises SET load_rule = 'sled' WHERE id = $1", [lineBench2]);
    await q(alice, "UPDATE public.set_logs SET workout_exercise_id = $2 WHERE id = $1", [set, lineBench2]);
    expect(await stored(set)).toMatchObject({ load_rule: "combined", per_side: false });
    await db.query("UPDATE public.workout_exercises SET load_rule = 'combined' WHERE id = $1", [lineBench2]);
  });

  it("still copies the rule on insert, whatever the browser sends", async () => {
    const log = await openLog(alice, workoutA);
    const set = (
      await q<{ id: string }>(
        alice,
        "INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, set_number, reps, load_kg, load_rule, per_side) VALUES ($1, $2, $3, $4, 5, 100, 'sled', false) RETURNING id",
        [log, lineBench, bench, (setNumber += 1)],
      )
    ).rows[0]!.id;
    expect(await stored(set)).toMatchObject({ load_rule: "per_dumbbell", per_side: true, planned_line_id: lineBench });
  });

  it("keeps the stored values and the copy of the line id when the link is cleared, by the owner or by a deleted line", async () => {
    const log = await openLog(alice, workoutA);
    const set = await addSet(alice, log, lineBench2, bench);
    await q(alice, "UPDATE public.set_logs SET workout_exercise_id = NULL, load_rule = 'sled' WHERE id = $1", [set]);
    expect(await stored(set)).toEqual({ workout_exercise_id: null, load_rule: "combined", per_side: false, planned_line_id: lineBench2 });
    await q(alice, "UPDATE public.set_logs SET reps = 6, planned_line_id = $2 WHERE id = $1", [set, lineBench]);
    expect(await stored(set)).toMatchObject({ planned_line_id: lineBench2 });
  });

  it("keeps the rule, the side and the copy of the line id of the sets when the line is deleted", async () => {
    const section = (await one<{ id: string }>("SELECT id FROM public.workout_sections WHERE workout_id = $1", [workoutA])).id;
    const doomed = await line(section, bench, 40, { load_rule: "added_to_bodyweight", per_side: true });
    const log = await openLog(alice, workoutA);
    const set = await addSet(alice, log, doomed, bench);
    expect(await stored(set)).toMatchObject({ load_rule: "added_to_bodyweight", per_side: true, planned_line_id: doomed });
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [doomed]);
    expect(await stored(set)).toEqual({ workout_exercise_id: null, load_rule: "added_to_bodyweight", per_side: true, planned_line_id: doomed });
  });

  it("does not let a forged copy of the line id through when the link stays the same", async () => {
    const log = await openLog(alice, workoutA);
    const set = await addSet(alice, log, lineBench, bench);
    await q(alice, "UPDATE public.set_logs SET planned_line_id = $2 WHERE id = $1", [set, lineBench2]);
    expect(await stored(set)).toMatchObject({ planned_line_id: lineBench });
  });
});

describe("a line the caller cannot see", () => {
  // The policies of set_logs refuse such a link before and after the trigger. They are dropped inside a rolled back
  // transaction, to see what the trigger itself does when nothing is found
  async function blind(fn: (set: string) => Promise<void>) {
    const log = await openLog(alice, workoutA);
    const set = await addSet(alice, log, lineBench, bench);
    await inRollback(async () => {
      await db.exec("DROP POLICY set_logs_line_update ON public.set_logs; DROP POLICY set_logs_refs_update ON public.set_logs; DROP POLICY set_logs_line_insert ON public.set_logs; DROP POLICY set_logs_refs_insert ON public.set_logs;");
      await fn(set);
    });
  }

  it("keeps the stored values on UPDATE instead of writing NULL", async () => {
    await blind(async (set) => {
      // Alice cannot read the line of Bob: the trigger finds nothing
      expect(await q(alice, "SELECT id FROM public.workout_exercises WHERE id = $1", [lineBob])).toMatchObject({ rows: [] });
      await q(alice, "UPDATE public.set_logs SET workout_exercise_id = $2 WHERE id = $1", [set, lineBob]);
      expect(await stored(set)).toEqual({ workout_exercise_id: lineBob, load_rule: "per_dumbbell", per_side: true, planned_line_id: lineBench });
    });
  });

  it("stores the rule as unknown on INSERT, as before, and the pair stays consistent", async () => {
    const log = await openLog(alice, workoutA);
    await inRollback(async () => {
      await db.exec("DROP POLICY set_logs_line_insert ON public.set_logs; DROP POLICY set_logs_refs_insert ON public.set_logs;");
      const set = await addSet(alice, log, lineBob, squat);
      expect(await stored(set)).toEqual({ workout_exercise_id: lineBob, load_rule: null, per_side: null, planned_line_id: lineBob });
    });
  });

  it("is still refused by the policies when they are in place", async () => {
    const log = await openLog(alice, workoutA);
    const set = await addSet(alice, log, lineBench, bench);
    await expect(q(alice, "UPDATE public.set_logs SET workout_exercise_id = $2 WHERE id = $1", [set, lineBob])).rejects.toThrow(/row-level security|permission denied/i);
    expect(await stored(set)).toMatchObject({ workout_exercise_id: lineBench, load_rule: "per_dumbbell" });
  });
});

describe("finish_workout error codes", () => {
  const finish = (log: string) => q(alice, "SELECT public.finish_workout($1)", [log]);

  it("keeps 55000 for a workout that is already finished", async () => {
    const log = await openLog(alice, workoutA);
    await finish(log);
    await expect(finish(log)).rejects.toMatchObject({ code: "55000", message: expect.stringMatching(/already finished/) });
  });

  it("uses 55006 when the workout could not be finished, and leaves nothing behind", async () => {
    const log = await openLog(alice, workoutA);
    await inRollback(async () => {
      // A trigger that skips the update of the end, the case the function guards against
      await db.exec(`
        CREATE FUNCTION public.skip_end() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
        CREATE TRIGGER skip_end BEFORE UPDATE OF ended_at ON public.workout_logs FOR EACH ROW EXECUTE FUNCTION public.skip_end();
        SAVEPOINT before_finish;
      `);
      // An error inside a transaction aborts it, so the role is reset only after going back to the savepoint
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [alice]);
      await db.exec("SET ROLE authenticated");
      let failure: unknown;
      try {
        await db.query("SELECT public.finish_workout($1)", [log]);
      } catch (error) {
        failure = error;
      }
      await db.exec("ROLLBACK TO SAVEPOINT before_finish; RESET ROLE");
      expect(failure).toMatchObject({ code: "55006", message: expect.stringMatching(/could not be finished/) });
      expect((await one<{ ended_at: string | null }>("SELECT ended_at FROM public.workout_logs WHERE id = $1", [log])).ended_at).toBeNull();
      expect((await one<{ n: number }>("SELECT count(*)::int AS n FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log])).n).toBe(0);
    });
    // Rolled back: the real function works for the same log
    await expect(finish(log)).resolves.toBeTruthy();
  });

  it("keeps the other codes and the grants", async () => {
    const log = await openLog(alice, workoutA);
    await expect(q(bob, "SELECT public.finish_workout($1)", [log])).rejects.toMatchObject({ code: "P0002" });
    await expect(q(null, "SELECT public.finish_workout($1)", [log])).rejects.toMatchObject({ code: "42501" });
    const info = await one<{ prosecdef: boolean; anon: boolean; auth: boolean; public_: boolean; config: string[] }>(
      `SELECT p.prosecdef, p.proconfig AS config,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
              has_function_privilege('public', p.oid, 'EXECUTE') AS public_
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'finish_workout'`,
    );
    expect(info).toMatchObject({ prosecdef: false, anon: false, auth: true, public_: false });
    expect(info.config).toContain('search_path=""');
  });
});

describe("app.percent_load_kg after PARALLEL SAFE", () => {
  const load = async (max: number | null, percent: number | null, unit: string | null) =>
    (await one<{ v: string | null }>("SELECT app.percent_load_kg($1::numeric, $2::numeric, $3::public.weight_unit) AS v", [max, percent, unit])).v;

  it("is PARALLEL SAFE and IMMUTABLE, and not STRICT because a NULL unit still answers in kilograms", async () => {
    const info = await one<{ proparallel: string; provolatile: string; proisstrict: boolean; prosecdef: boolean; config: string[] }>(
      "SELECT p.proparallel, p.provolatile, p.proisstrict, p.prosecdef, p.proconfig AS config FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname = 'percent_load_kg'",
    );
    expect(info).toMatchObject({ proparallel: "s", provolatile: "i", proisstrict: false, prosecdef: false });
    expect(info.config).toContain('search_path=""');
    // 80 percent of 115 kg is 92 kg, rounded to 2.5 kg plates. A NULL unit gives the same as kg, as in 0016
    expect(Number(await load(115, 80, "kg"))).toBe(92.5);
    expect(Number(await load(115, 80, null))).toBe(92.5);
    expect(Number(await load(115, 80, "lb"))).toBeCloseTo(92.986, 3);
  });

  it("still returns NULL for a missing max or percent, and outside the limits", async () => {
    expect(await load(null, 80, "kg")).toBeNull();
    expect(await load(115, null, "kg")).toBeNull();
    expect(await load(0, 80, "kg")).toBeNull();
    expect(await load(115, 0, "kg")).toBeNull();
    expect(await load(115, 121, "kg")).toBeNull();
    expect(await load(2000, 120, "kg")).toBeNull();
  });

  it("is revoked from PUBLIC and anon, and granted to authenticated only", async () => {
    const info = await one<{ anon: boolean; auth: boolean; public_: boolean; acl: string[] }>(
      `SELECT has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
              has_function_privilege('public', p.oid, 'EXECUTE') AS public_, p.proacl::text[] AS acl
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname = 'percent_load_kg'`,
    );
    expect(info).toMatchObject({ anon: false, auth: true, public_: false });
    // No entry with an empty grantee (PUBLIC) and none for anon
    expect(info.acl.some((entry) => entry.startsWith("="))).toBe(false);
    expect(info.acl.some((entry) => entry.startsWith("anon="))).toBe(false);
    expect(info.acl.some((entry) => entry.startsWith("authenticated="))).toBe(true);
    await expect(q(null, "SELECT app.percent_load_kg(100, 80, 'kg')", [])).resolves.toBeTruthy();
    await expect(asUser(db, null, () => db.query("SELECT app.percent_load_kg(100, 80, 'kg')"), "anon")).rejects.toThrow(/permission denied/i);
  });

  it("still works for a signed in person through finish_workout, which reads it from the snapshot trigger", async () => {
    const percentLine = await line((await one<{ id: string }>("SELECT id FROM public.workout_sections WHERE workout_id = $1", [workoutA])).id, squat, 30, {
      sets: 5, reps_min: 5, reps_max: 5, load_type: "percent_1rm", percent_1rm: 80,
    });
    await db.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1, $2, 100, '2026-10-01')", [alice, squat]);
    const log = await openLog(alice, workoutA, "2026-11-04");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    const row = await one<{ prescribed_load_kg: string }>("SELECT prescribed_load_kg FROM public.workout_log_prescriptions WHERE workout_log_id = $1 AND workout_exercise_id = $2", [log, percentLine]);
    expect(Number(row.prescribed_load_kg)).toBe(80);
  });
});

describe("the trigger function keeps its security settings", () => {
  it("is SECURITY INVOKER with an empty search_path, and nobody can call it", async () => {
    const info = await one<{ prosecdef: boolean; config: string[]; anon: boolean; auth: boolean }>(
      `SELECT p.prosecdef, p.proconfig AS config,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname = 'set_log_snapshot'`,
    );
    expect(info).toMatchObject({ prosecdef: false, anon: false, auth: false });
    expect(info.config).toContain('search_path=""');
  });
});
