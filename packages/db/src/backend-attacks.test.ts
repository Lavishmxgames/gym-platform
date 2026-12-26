import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";
import { asSession } from "./testing/session";

// Direct attacks on the backend (issue 38), the database side. A person can call the API by hand with any id, so row level security and the
// functions must hold with no help from the web app. Bob calls everything the app calls, and some more, with the ids of Alice: nothing of Alice
// may change and nothing of Alice may be read. Anonymous callers get nothing. The web side (sessions, ids, forged owners) is in
// apps/web/src/backend-attacks.test.ts. All data is fictitious.

const id = (n: number) => `00000000-0000-4000-a380-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const ghost = id(99);

let db: PGlite;
let ids: Record<string, string>;
const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0]!.id;
const as = <T extends object = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asSession(db, user, () => db.query<T>(sql, params), { role });
/** Runs a call and gives its outcome. A refusal is as good as no effect, what matters is the state afterwards */
const attempt = async (user: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") => {
  try {
    return { rows: (await as(user, sql, params, role)).rows, error: null as string | null };
  } catch (error) {
    return { rows: [], error: (error as { message?: string }).message ?? "failed" };
  }
};

/** Every row of Alice in the tables the app writes, as one text. Bob must leave it exactly as it is */
const TABLES = ["programs", "meal_plans", "meal_plan_items", "workout_logs", "set_logs", "daily_check_ins", "exercises", "foods", "food_portions", "food_logs", "nutrition_targets", "one_rep_maxes", "body_metrics", "water_logs", "nutrition_preferences", "profiles"];
const fingerprint = async () => {
  const parts: string[] = [];
  for (const table of TABLES) parts.push(`${table}: ${(await db.query<{ t: string }>(`SELECT coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY to_jsonb(x)::text), '') AS t FROM public.${table} x`)).rows[0]!.t}`);
  return parts.join("\n");
};

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'alice@x.test'), ('${bob}', 'bob@x.test')`);
  const exercise = await one("INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ('alice-own', 'strength', false, $1) RETURNING id", [alice]);
  const publicExercise = await one("INSERT INTO public.exercises (slug, category, is_public) VALUES ('public-squat', 'strength', true) RETURNING id");
  const program = await one("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, 'Alice program', 'manual') RETURNING id", [alice]);
  const plan = await one("INSERT INTO public.meal_plans (user_id, name) VALUES ($1, 'Alice menu') RETURNING id", [alice]);
  const item = await one("INSERT INTO public.meal_plan_items (meal_plan_id, meal, name, position) VALUES ($1, 'lunch', 'Oats', 0) RETURNING id", [plan]);
  const log = await one("INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ($1, '2026-11-05', now()) RETURNING id", [alice]);
  const set = await one("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 5, 100) RETURNING id", [log, exercise]);
  const checkIn = await one("INSERT INTO public.daily_check_ins (user_id, checked_on, notes) VALUES ($1, CURRENT_DATE, 'private note') RETURNING id", [alice]);
  const food = await one("INSERT INTO public.foods (name, kcal_per_100g, created_by) VALUES ('Alice oats', 380, $1) RETURNING id", [alice]);
  const entry = await one("INSERT INTO public.food_logs (user_id, logged_on, meal, name, grams, kcal) VALUES ($1, '2026-11-04', 'lunch', 'Oats', 100, 380) RETURNING id", [alice]);
  const target = await one("INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ($1, '2026-11-01', 2500) RETURNING id", [alice]);
  const max = await one("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1, $2, 100, '2026-10-01') RETURNING id", [alice, exercise]);
  const metric = await one("INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ($1, '2026-11-04', 80) RETURNING id", [alice]);
  ids = { exercise, publicExercise, program, plan, item, log, set, checkIn, food, entry, target, max, metric };
});

afterAll(async () => {
  await db.close();
});

// Every function the web app calls with an id, called with an id of Alice and with an id that does not exist. Both must look the same and change nothing
const CALLS: [string, string, (...args: string[]) => unknown[]][] = [
  ["activate_program", "SELECT public.activate_program($1::uuid, CURRENT_DATE)", (target) => [target]],
  ["finish_program", "SELECT public.finish_program($1::uuid)", (target) => [target]],
  ["activate_meal_plan", "SELECT public.activate_meal_plan($1::uuid, CURRENT_DATE)", (target) => [target]],
  ["finish_meal_plan", "SELECT public.finish_meal_plan($1::uuid)", (target) => [target]],
  ["remove_meal_plan", "SELECT public.remove_meal_plan($1::uuid)", (target) => [target]],
  ["finish_workout", "SELECT public.finish_workout($1::uuid)", (target) => [target]],
  ["delete_own_exercise", "SELECT public.delete_own_exercise($1::uuid)", (target) => [target]],
  ["merge_own_exercise", "SELECT public.merge_own_exercise($1::uuid, $2::uuid)", (target, other) => [target, other]],
  ["update_food_with_portions", "SELECT public.update_food_with_portions(jsonb_build_object('food_id', $1::text, 'name', 'hacked', 'portions', '[]'::jsonb))", (target) => [target]],
];

describe("Bob calls with the ids of Alice", () => {
  it("cannot read a single row of Alice, in any table the app uses", async () => {
    for (const table of TABLES.filter((name) => !["profiles", "exercises", "foods"].includes(name))) {
      const { rows, error } = await attempt(bob, `SELECT * FROM public.${table}`);
      expect(error, table).toBeNull();
      expect(rows, table).toEqual([]);
    }
    // Profiles, exercises and foods: only his own rows and the public ones
    expect((await as(bob, "SELECT id FROM public.profiles WHERE id = $1", [alice])).rows).toEqual([]);
    // The policies are not just closed: Bob still reads his own row
    expect((await as(bob, "SELECT id FROM public.profiles WHERE id = $1", [bob])).rows).toEqual([{ id: bob }]);
    expect((await as(bob, "SELECT id FROM public.exercises WHERE id = $1", [ids.exercise!])).rows).toEqual([]);
    expect((await as(bob, "SELECT id FROM public.foods WHERE id = $1", [ids.food!])).rows).toEqual([]);
  });

  it("cannot change or delete a row of Alice with a direct write by id", async () => {
    const before = await fingerprint();
    const writes: [string, string, unknown[]][] = [
      ["programs", "name = 'hacked'", [ids.program!]],
      ["meal_plans", "name = 'hacked'", [ids.plan!]],
      ["meal_plan_items", "name = 'hacked'", [ids.item!]],
      ["workout_logs", "ended_at = now()", [ids.log!]],
      ["set_logs", "reps = 99", [ids.set!]],
      ["daily_check_ins", "notes = 'hacked'", [ids.checkIn!]],
      ["exercises", "slug = 'hacked'", [ids.exercise!]],
      ["foods", "name = 'hacked'", [ids.food!]],
      ["food_logs", "name = 'hacked'", [ids.entry!]],
      ["nutrition_targets", "kcal = 1", [ids.target!]],
      ["one_rep_maxes", "value_kg = 1", [ids.max!]],
      ["body_metrics", "weight_kg = 1", [ids.metric!]],
    ];
    for (const [table, assignment, params] of writes) {
      const update = await attempt(bob, `UPDATE public.${table} SET ${assignment} WHERE id = $1 RETURNING id`, params);
      expect(update.rows, `update ${table}`).toEqual([]);
      const removal = await attempt(bob, `DELETE FROM public.${table} WHERE id = $1 RETURNING id`, params);
      expect(removal.rows, `delete ${table}`).toEqual([]);
    }
    expect(await fingerprint()).toBe(before);
  });

  it("cannot plant a row in the name of Alice", async () => {
    const before = await fingerprint();
    const inserts: [string, unknown[]][] = [
      ["INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, 'planted', 'manual')", [alice]],
      ["INSERT INTO public.meal_plans (user_id, name) VALUES ($1, 'planted')", [alice]],
      ["INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ($1, '2026-11-06', now())", [alice]],
      ["INSERT INTO public.daily_check_ins (user_id, checked_on, notes) VALUES ($1, CURRENT_DATE - 1, 'planted')", [alice]],
      ["INSERT INTO public.food_logs (user_id, logged_on, meal, name, grams, kcal) VALUES ($1, '2026-11-04', 'lunch', 'planted', 1, 1)", [alice]],
      ["INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ($1, '2026-12-01', 1)", [alice]],
      ["INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1, $2, 1, '2026-10-02')", [alice, ids.publicExercise!]],
      ["INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ($1, '2026-11-05', 1)", [alice]],
      ["INSERT INTO public.foods (name, kcal_per_100g, created_by) VALUES ('planted', 1, $1)", [alice]],
      ["INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ('planted', 'strength', false, $1)", [alice]],
      // A set in the workout of Alice, and a line in her menu
      ["INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 9, 1, 1)", [ids.log!, ids.publicExercise!]],
      ["INSERT INTO public.meal_plan_items (meal_plan_id, meal, name, position) VALUES ($1, 'lunch', 'planted', 9)", [ids.plan!]],
    ];
    for (const [sql, params] of inserts) {
      const result = await attempt(bob, sql, params);
      expect(result.error, sql).not.toBeNull();
    }
    expect(await fingerprint()).toBe(before);
  });

  it.each(CALLS)("%s leaves Alice alone and answers the same for her id and for a missing id", async (_name, sql, params) => {
    const before = await fingerprint();
    const targets: Record<string, string> = {
      activate_program: ids.program!, finish_program: ids.program!, activate_meal_plan: ids.plan!, finish_meal_plan: ids.plan!, remove_meal_plan: ids.plan!,
      finish_workout: ids.log!, delete_own_exercise: ids.exercise!, merge_own_exercise: ids.exercise!, update_food_with_portions: ids.food!,
    };
    const name = _name;
    const real = await attempt(bob, sql, params(targets[name]!, ids.publicExercise!));
    const missing = await attempt(bob, sql, params(ghost, ids.publicExercise!));
    expect(await fingerprint()).toBe(before);
    // The answer must not tell a row of somebody else from a row that is not there (no way to probe which ids exist)
    expect({ error: real.error, rows: real.rows }).toEqual({ error: missing.error, rows: missing.rows });
  });

  it("cannot reach the data of Alice through the account functions", async () => {
    const before = await fingerprint();
    // export_my_data needs a password sign in of the last 60 seconds: the default session of the helper has one, so it works and gives only Bob's data
    const exported = await attempt(bob, "SELECT public.export_my_data() AS doc");
    expect(exported.error).toBeNull();
    const text = JSON.stringify(exported.rows);
    expect(text).toContain(bob);
    expect(text).not.toContain("private note");
    expect(text).not.toContain(alice);
    expect(await fingerprint()).toBe(before);
  });

  it("cannot make himself an admin or skip the consent by editing his profile", async () => {
    const result = await attempt(bob, "UPDATE public.profiles SET role = 'admin', privacy_consent_at = '2020-01-01' WHERE id = $1 RETURNING id", [bob]);
    expect(result.error ?? "").toMatch(/permission denied|row-level security/i);
    expect((await db.query<{ role: string }>("SELECT role::text FROM public.profiles WHERE id = $1", [bob])).rows[0]!.role).toBe("user");
  });
});

describe("anonymous callers", () => {
  it("cannot read or write any table the app uses", async () => {
    for (const table of TABLES) {
      expect((await attempt(null, `SELECT * FROM public.${table}`, [], "anon")).error, `select ${table}`).toMatch(/permission denied/i);
      expect((await attempt(null, `DELETE FROM public.${table}`, [], "anon")).error, `delete ${table}`).toMatch(/permission denied/i);
    }
  });

  it.each(CALLS)("cannot run %s", async (_name, sql, params) => {
    const before = await fingerprint();
    const result = await attempt(null, sql, params(ids.program!, ids.publicExercise!), "anon");
    expect(result.error ?? "").toMatch(/permission denied/i);
    expect(await fingerprint()).toBe(before);
  });

  it("cannot run the functions that need a person, with a token that has no subject", async () => {
    const result = await attempt(null, "SELECT public.create_meal_plan('{}'::jsonb)", [], "anon");
    expect(result.error ?? "").toMatch(/permission denied/i);
  });
});
