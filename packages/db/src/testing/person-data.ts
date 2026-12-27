import type { PGlite } from "@electric-sql/pglite";

// A person with data in EVERY table that holds personal data, for the export and erasure tests (issue 32). Written as the
// owner of the database, so it does not depend on the policies it is going to test. A table without data here makes the
// tests fail on purpose: a new table with personal data has to be added here, to export_my_data and to the tests.

export type PersonIds = {
  user: string;
  bar: string;
  exercise: string;
  program: string;
  week: string;
  workout: string;
  section: string;
  line: string;
  log: string;
  maxFirst: string;
  maxCorrection: string;
  checkIn: string;
  food: string;
};

const one = async (db: PGlite, sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0]!.id;

/** The tables of the schema public that hold NO personal data of their own: reference data shared by everybody. */
export const NO_PERSONAL_DATA: string[] = [];

/**
 * `nutritionSchema: "before-0038"` is for a test that seeds a database BEFORE migration 0038 on purpose (the upgrade tests). It is explicit: by
 * default the new tables are used, and a database without them makes the seed fail instead of falling back to the old row shape.
 */
export async function seedPerson(db: PGlite, user: string, tag: string, options: { nutritionSchema?: "current" | "before-0039" | "before-0038" } = {}): Promise<PersonIds> {
  const bar = await one(db, "INSERT INTO public.bars (user_id, name, weight_kg) VALUES ($1, $2, 15) RETURNING id", [user, `Bar ${tag}`]);
  const exercise = await one(
    db,
    "INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ($1, 'strength', false, $2) RETURNING id",
    [`private-${tag}`, user],
  );
  await db.query("INSERT INTO public.exercise_translations (exercise_id, locale, name) VALUES ($1, 'es', $2), ($1, 'en', $3)", [
    exercise,
    `Ejercicio ${tag}`,
    `Exercise ${tag}`,
  ]);
  await db.query("UPDATE public.profiles SET display_name = $2, birth_date = '1990-05-05', sex = 'f', height_cm = 170 WHERE id = $1", [user, `Name ${tag}`]);

  const program = await one(db, "INSERT INTO public.programs (user_id, created_by, name, goal, origin) VALUES ($1, $1, $2, 'goal', 'manual') RETURNING id", [
    user,
    `Program ${tag}`,
  ]);
  await db.query("INSERT INTO public.program_phases (program_id, name, kind, first_week, last_week) VALUES ($1, 'phase', 'strength', 1, 4)", [program]);
  const week = await one(db, "INSERT INTO public.program_weeks (program_id, week_number, notes) VALUES ($1, 1, 'week notes') RETURNING id", [program]);
  const workout = await one(db, "INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 'Day') RETURNING id", [week]);
  await db.query("INSERT INTO public.run_plans (workout_id, distance_km, kind) VALUES ($1, 5, 'easy')", [workout]);
  const section = await one(db, "INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'main', 'strength') RETURNING id", [workout]);
  const line = await one(
    db,
    "INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, percent_1rm) VALUES ($1, $2, 1, 3, 5, 5, 'percent_1rm', 80) RETURNING id",
    [section, exercise],
  );
  await db.query("INSERT INTO public.plan_revisions (program_id, input_summary, proposal, model) VALUES ($1, '{\"k\":1}', '{\"p\":1}', 'model')", [program]);
  await db.query("INSERT INTO public.goals (user_id, program_id, metric, target, unit) VALUES ($1, $2, 'squat', 150, 'kg')", [user, program]);
  await db.query("INSERT INTO public.test_results (user_id, program_id, metric, value, unit, measured_on) VALUES ($1, $2, 'squat', 140, 'kg', '2026-10-01')", [user, program]);

  const maxFirst = await one(
    db,
    "INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on, source) VALUES ($1, $2, 100, '2026-10-01', 'manual') RETURNING id",
    [user, exercise],
  );
  const maxCorrection = await one(
    db,
    "INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on, source, corrects_id) VALUES ($1, $2, 110, '2026-10-01', 'manual', $3) RETURNING id",
    [user, exercise, maxFirst],
  );

  const log = await one(
    db,
    "INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at, notes) VALUES ($1, $2, '2026-11-01', now(), 'felt fine') RETURNING id",
    [user, workout],
  );
  await db.query(
    "INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, 1, 5, 90), ($1, $2, $3, 2, 5, 90)",
    [log, line, exercise],
  );
  await db.query("INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, line]);
  await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);

  await db.query("INSERT INTO public.run_logs (user_id, workout_id, performed_on, distance_km, duration_seconds, avg_heart_rate) VALUES ($1, $2, '2026-11-02', 5, 1800, 150)", [user, workout]);
  await db.query("INSERT INTO public.body_metrics (user_id, measured_on, weight_kg, body_fat_percent) VALUES ($1, '2026-11-01', 80, 15)", [user]);
  const checkIn = await one(
    db,
    "INSERT INTO public.daily_check_ins (user_id, checked_on, sleep_hours, sleep_quality, session_effort, digestive_tolerance, notes) VALUES ($1, '2026-11-03', 7, 4, 6, 3, 'knee hurts') RETURNING id",
    [user],
  );
  await db.query("INSERT INTO public.check_in_discomforts (check_in_id, zone, intensity) VALUES ($1, 'knee', 5), ($1, 'neck', 2)", [checkIn]);
  const food = await one(db, "INSERT INTO public.foods (source, name, kcal_per_100g, created_by) VALUES ('custom', $2, 100, $1) RETURNING id", [user, `Food ${tag}`]);
  // Migration 0038 reshaped the nutrition tables and added three
  if (options.nutritionSchema !== "before-0038") {
    await db.query(
      "INSERT INTO public.food_logs (user_id, logged_on, meal, name, food_id, entered_value, entered_unit, grams, kcal) VALUES ($1, '2026-11-01', 'lunch', $3, $2, 200, 'g', 200, 200)",
      [user, food, `Food ${tag}`],
    );
    await db.query("INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, 'cup', 80)", [food]);
    await db.query("INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, '2026-11-01', 500, 'ml', 500)", [user]);
    await db.query("INSERT INTO public.nutrition_preferences (user_id, nutrition_enabled, hide_calories) VALUES ($1, true, true)", [user]);
    await db.query("INSERT INTO public.nutrition_targets (user_id, valid_from, kcal, water_ml) VALUES ($1, '2026-11-01', 2500, 2000)", [user]);
    // Migration 0039 added the prescribed menu. "before-0039" is for a test that seeds a database at 0038 on purpose (the upgrade test of 0039)
    if (options.nutritionSchema !== "before-0039") {
      const plan = await one(db, "INSERT INTO public.meal_plans (user_id, name, notes, source) VALUES ($1, $2, 'Fictional menu', 'import') RETURNING id", [user, `Menu ${tag}`]);
      await db.query(
        "INSERT INTO public.meal_plan_items (meal_plan_id, weekday, meal, position, food_id, name, entered_value, entered_unit, grams, kcal) VALUES ($1, NULL, 'lunch', 0, $2, $3, 150, 'g', 150, 180)",
        [plan, food, `Food ${tag}`],
      );
    }
  } else {
    await db.query("INSERT INTO public.food_logs (user_id, logged_on, meal, food_id, grams, kcal) VALUES ($1, '2026-11-01', 'lunch', $2, 200, 200)", [user, food]);
    await db.query("INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ($1, '2026-11-01', 2500)", [user]);
  }
  await db.query(
    "INSERT INTO public.health_samples (user_id, type, value, unit, start_at, source, external_id) VALUES ($1, 'hr', 55, 'bpm', now(), 'apple_health', $2)",
    [user, `ext-${tag}`],
  );
  await db.query("INSERT INTO public.auth_attempts (user_id, action, failures) VALUES ($1, 'current_password', 2), ($1, 'export_data', 1)", [user]);
  // The counter of the write limit (0050) is removed with the account by its foreign key
  // Only when the table exists: the upgrade tests seed a database that is older than 0050 on purpose
  if ((await db.query<{ t: string | null }>("SELECT to_regclass('public.write_throttle')::text AS t")).rows[0]?.t) {
    await db.query("INSERT INTO public.write_throttle (user_id, bucket, writes) VALUES ($1, 'water', 3)", [user]);
  }

  // The new device notice (0053) keeps a salted hash and a salt per person, removed with the account by their foreign keys
  if ((await db.query<{ t: string | null }>("SELECT to_regclass('public.known_devices')::text AS t")).rows[0]?.t) {
    await db.query("INSERT INTO public.device_secrets (user_id, salt) VALUES ($1, repeat('b', 32))", [user]);
    await db.query("INSERT INTO public.known_devices (user_id, device_hash) VALUES ($1, repeat('c', 64))", [user]);
  }

  return { user, bar, exercise, program, week, workout, section, line, log, maxFirst, maxCorrection, checkIn, food };
}

/** Tables with no link to a person, left out of the export and erasure checks on purpose (see publicTables). */
const NOT_PERSON_TABLES = ["auth_throttle"];

/** Every base table of the schema public, with the name of its primary key columns not needed: rows are compared as json. */
export async function publicTables(db: PGlite): Promise<string[]> {
  const result = await db.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1",
  );
  // auth_throttle (0049) is not data of a person: its keys are keyed hashes of an email or an address, made by the server, with no link to a profile
  return result.rows.map((row) => row.table_name).filter((name) => !NOT_PERSON_TABLES.includes(name));
}

/** Every row of every table of the schema public as text, per table, sorted: a picture of the whole database. */
export async function pictureOfDatabase(db: PGlite): Promise<Record<string, string[]>> {
  const picture: Record<string, string[]> = {};
  for (const table of await publicTables(db)) {
    const rows = await db.query<{ row: string }>(`SELECT to_jsonb(t)::text AS row FROM public.${table} t`);
    picture[table] = rows.rows.map((row) => row.row).sort();
  }
  return picture;
}
