import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MATRIX } from "./testing/access-matrix";
import { seedPerson } from "./testing/person-data";
import { createTestDb } from "./testing/pglite";

// Write matrix for issue 52, the other half of rls-matrix.test.ts (reads). For every table with health data each actor tries to
// insert, change and delete the rows of one person, inside a transaction that is rolled back.
//
// The rules come from the policies: only the person writes their data. The one exception is the tree of a program, which the coach
// who created it also writes while the link is accepted, has the training scope and the coach is still a coach with a second factor.
//
// The owner is the control: the same statement works for them, so a refusal of somebody else is about who asks and not about a
// broken statement. UPDATE and DELETE have no WHERE, so only the write policies decide, not the read ones.
//
// Out of scope: moving a row of the actor onto another person (policies.test.ts), and tables without health data.

/** What the person may do with their own rows: i insert, u update, d delete, "-" refused */
const OWNER_WRITES: Record<string, string> = {
  body_metrics: "iud",
  check_in_discomforts: "iud",
  daily_check_ins: "iud",
  food_logs: "iud",
  food_portions: "iud",
  foods: "iud",
  goals: "iud",
  health_samples: "iud",
  meal_plan_items: "iud",
  meal_plans: "iud",
  nutrition_preferences: "iud",
  nutrition_targets: "iud",
  one_rep_maxes: "iud",
  plan_revisions: "iud",
  profiles: "-u-", // created with the account and removed with it
  program_phases: "iud",
  program_weeks: "iud",
  programs: "iud",
  run_logs: "iud",
  run_plans: "iud",
  set_logs: "iud",
  test_results: "iud",
  water_logs: "iud",
  workout_exercises: "iud",
  workout_log_prescriptions: "i-d", // no update: the row is a link
  workout_logs: "iud",
  workout_sections: "iud",
  workouts: "iud",
};

// Triggers on these two answer before the policy (a finished workout, a line that is not planned). They are turned off inside the
// transaction, so the policy is what is tested. The triggers have their own tests (finished-sets-and-rest.test.ts, planned-log.test.ts)
const TRIGGERS_OFF = new Set(["set_logs", "workout_log_prescriptions"]);

const PROGRAM_TREE = ["programs", "program_phases", "program_weeks", "workouts", "workout_sections", "workout_exercises", "run_plans"];

const id = (n: number) => `00000000-0000-4000-d000-${String(n).padStart(12, "0")}`;
// The same people as rls-matrix.test.ts
const ids = { alice: id(1), bob: id(2), dan: id(3), carol: id(4), erin: id(5), rex: id(6), gus: id(7), root: id(8) };
type Actor = keyof typeof ids | "anon";
const OTHERS: Actor[] = ["bob", "dan", "carol", "erin", "rex", "gus", "root", "anon"];
type Op = "insert" | "update" | "delete";
const OPS: Op[] = ["insert", "update", "delete"];

/** The rows of alice that are attacked, by ctid */
type Target = Record<string, string[]>;

let db: PGlite;
let own: Target; // the program that alice wrote, and everything else of alice
let coached: Target; // the program that carol wrote for alice

const ctids = async (sql: string, params: unknown[] = []) => (await db.query<{ c: string }>(sql, params)).rows.map((r) => r.c);
const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0]!.id;

/** A program that carol wrote for alice, one row in each table of the tree */
async function seedCoachProgram(): Promise<Target> {
  const exercise = await one("SELECT id FROM public.exercises WHERE is_public LIMIT 1");
  const program = await one(
    "INSERT INTO public.programs (user_id, created_by, name, goal, origin) VALUES ($1, $2, 'Coach program', 'goal', 'coach') RETURNING id",
    [ids.alice, ids.carol],
  );
  await db.query("INSERT INTO public.program_phases (program_id, name, kind, first_week, last_week) VALUES ($1, 'phase', 'strength', 1, 4)", [program]);
  const week = await one("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program]);
  const workout = await one("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 'Day') RETURNING id", [week]);
  await db.query("INSERT INTO public.run_plans (workout_id, distance_km, kind) VALUES ($1, 5, 'easy')", [workout]);
  const section = await one("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'main', 'strength') RETURNING id", [workout]);
  await db.query(
    "INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, percent_1rm) VALUES ($1, $2, 1, 3, 5, 5, 'percent_1rm', 80)",
    [section, exercise],
  );
  const where: Record<string, string> = {
    programs: `id = '${program}'`,
    program_phases: `program_id = '${program}'`,
    program_weeks: `program_id = '${program}'`,
    workouts: `id = '${workout}'`,
    workout_sections: `id = '${section}'`,
    workout_exercises: `section_id = '${section}'`,
    run_plans: `workout_id = '${workout}'`,
  };
  const target: Target = {};
  for (const table of PROGRAM_TREE) target[table] = await ctids(`SELECT ctid::text AS c FROM public.${table} WHERE ${where[table]}`);
  return target;
}

beforeAll(async () => {
  db = await createTestDb();
  for (const [actor, uid] of Object.entries(ids)) await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [uid, `${actor}@example.test`]);
  await db.exec(`
    UPDATE public.profiles SET role = 'coach' WHERE id IN ('${ids.dan}', '${ids.carol}', '${ids.erin}', '${ids.rex}', '${ids.gus}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${ids.root}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES
      ('${ids.carol}', '${ids.alice}', 'accepted', '{training,body_metrics,health_samples}'),
      ('${ids.erin}', '${ids.alice}', 'pending', '{training,body_metrics,health_samples}'),
      ('${ids.rex}', '${ids.alice}', 'revoked', '{training,body_metrics,health_samples}'),
      ('${ids.gus}', '${ids.alice}', 'accepted', '{training,body_metrics,health_samples}');
    UPDATE public.profiles SET role = 'user' WHERE id = '${ids.gus}';
  `);
  const person = await seedPerson(db, ids.alice, "alice");

  // Dated rows move to today, inside the window the policies accept
  for (const [table, column] of [
    ["daily_check_ins", "checked_on"],
    ["food_logs", "logged_on"],
    ["water_logs", "logged_on"],
    ["nutrition_targets", "valid_from"],
  ]) {
    await db.query(`UPDATE public.${table} SET ${column} = app.profile_today($1)`, [ids.alice]);
  }
  // The seeded workout is finished and closed to changes, so sets are attacked in one that is still open
  const open = await one(
    "INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, app.profile_today($1), now()) RETURNING id",
    [ids.alice, person.workout],
  );
  await db.query("INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, 1, 5, 90)", [
    open,
    person.line,
    person.exercise,
  ]);
  await db.query("INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [open, person.line]);

  own = {};
  const narrowed: Record<string, string> = {
    profiles: `id = '${ids.alice}'`,
    workout_logs: `id = '${open}'`,
    set_logs: `workout_log_id = '${open}'`,
    workout_log_prescriptions: `workout_log_id = '${open}'`,
  };
  for (const table of Object.keys(OWNER_WRITES)) own[table] = await ctids(`SELECT ctid::text AS c FROM public.${table} WHERE ${narrowed[table] ?? "true"}`);
  coached = await seedCoachProgram();
}, 120_000);

afterAll(async () => {
  await db.close();
});

const columnsWith = async (table: string, privilege: "INSERT" | "UPDATE") =>
  (
    await db.query<{ name: string; type: string }>(
      `SELECT attname AS name, format_type(atttypid, atttypmod) AS type FROM pg_attribute
       WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = ''
         AND has_column_privilege('authenticated', attrelid, attnum, $2)
       ORDER BY attname IN ('note', 'notes', 'name', 'title') DESC, attnum DESC`,
      [`public.${table}`, privilege],
    )
  ).rows;

/** The statement of one operation against the first row of alice. null when no column is granted for it */
async function statement(table: string, op: Op, row: string): Promise<{ sql: string; params: unknown[] } | null> {
  if (op === "delete") return { sql: `DELETE FROM public.${table}`, params: [] };
  const columns = await columnsWith(table, op === "insert" ? "INSERT" : "UPDATE");
  if (columns.length === 0) return null;
  const current = (await db.query<{ r: Record<string, unknown> }>(`SELECT to_jsonb(t) AS r FROM public.${table} t WHERE ctid = $1::tid`, [row])).rows[0]!.r;
  if (op === "update") {
    // A constant, the value the row already has: no column is read, so the read policies do not take part
    const column = columns[0]!;
    const value = (await db.query<{ v: string | null }>(`SELECT "${column.name}"::text AS v FROM public.${table} WHERE ctid = $1::tid`, [row])).rows[0]!.v;
    return { sql: `UPDATE public.${table} SET "${column.name}" = $1::text::${column.type}`, params: [value] };
  }
  // A copy of the row of alice with a new id
  if (table !== "profiles" && typeof current.id === "string") current.id = id(777);
  const list = columns.map((c) => `"${c.name}"`).join(", ");
  return { sql: `INSERT INTO public.${table} (${list}) SELECT ${list} FROM jsonb_populate_record(NULL::public.${table}, $1::jsonb)`, params: [JSON.stringify(current)] };
}

/** "yes", "no" or the unexpected error. `setup` runs first as the owner of the database, in the same transaction */
async function attempt(actor: Actor, table: string, rows: string[], op: Op, options: { setup?: string; aal?: "aal1" } = {}): Promise<string> {
  await db.exec("BEGIN");
  try {
    if (TRIGGERS_OFF.has(table)) await db.exec(`ALTER TABLE public.${table} DISABLE TRIGGER USER`);
    if (options.setup) await db.exec(options.setup);
    const run = await statement(table, op, rows[0]!);
    if (!run) return "no";
    const sub = actor === "anon" ? null : ids[actor];
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [
      sub ?? "",
      JSON.stringify({ sub, aal: options.aal ?? "aal2" }),
    ]);
    await db.exec(`SET LOCAL ROLE ${actor === "anon" ? "anon" : "authenticated"}`);
    const result = await db.query(run.sql, run.params);
    await db.exec("RESET ROLE");
    if (op === "insert") return result.affectedRows ? "yes" : "no";
    // A changed or deleted row version is gone from its ctid
    const left = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.${table} WHERE ctid = ANY ($1::tid[])`, [
      `{${rows.map((c) => `"${c}"`).join(",")}}`,
    ]);
    return left.rows[0]!.n === rows.length ? "no" : "yes";
  } catch (error) {
    const { code, message } = error as { code?: string; message: string };
    if (/permission denied|violates row-level security/.test(message)) return "no";
    // PostgreSQL checks row level security before NOT NULL and the unique indexes, so these two mean the policy let the row in.
    // The strangers get the policy error instead, on the very same statement
    if ((code === "23505" || code === "23502") && op === "insert") return "yes";
    return `${code}: ${message}`;
  } finally {
    await db.exec("ROLLBACK");
  }
}

async function writes(actor: Actor, table: string, target: Target, options: { setup?: string; aal?: "aal1" } = {}): Promise<string> {
  const rows = target[table]!;
  let result = "";
  for (const op of OPS) {
    const outcome = await attempt(actor, table, rows, op, options);
    result += outcome === "yes" ? op[0] : outcome === "no" ? "-" : `[${op} ${outcome}]`;
  }
  return result;
}

describe("write matrix of health data", () => {
  it("covers every table marked as health data", () => {
    const health = Object.entries(MATRIX).filter(([, entry]) => entry.health).map(([table]) => table);
    expect(Object.keys(OWNER_WRITES).sort()).toEqual(health.sort());
  });

  it("has a row to attack in every table", () => {
    expect(Object.keys(OWNER_WRITES).filter((table) => own[table]!.length === 0)).toEqual([]);
    expect(PROGRAM_TREE.filter((table) => coached[table]!.length === 0)).toEqual([]);
  });

  it.each(Object.keys(OWNER_WRITES))("%s: only the person writes their rows", async (table) => {
    const found: Record<string, string> = { alice: await writes("alice", table, own) };
    for (const actor of OTHERS) found[actor] = await writes(actor, table, own);
    expect(found).toEqual({ alice: OWNER_WRITES[table], ...Object.fromEntries(OTHERS.map((actor) => [actor, "---"])) });
  });

  it.each(PROGRAM_TREE)("%s of a program a coach wrote: that coach and nobody else but the person", async (table) => {
    expect(await writes("carol", table, coached)).toBe("iud");
    const found: Record<string, string> = {};
    for (const actor of OTHERS.filter((a) => a !== "carol")) found[actor] = await writes(actor, table, coached);
    expect(found).toEqual(Object.fromEntries(Object.keys(found).map((actor) => [actor, "---"])));
  });

  it.each(PROGRAM_TREE)("%s of a program a coach wrote: closed to the coach who lost the permission", async (table) => {
    const link = `WHERE coach_id = '${ids.carol}'`;
    expect({
      noTrainingScope: await writes("carol", table, coached, { setup: `UPDATE public.coach_clients SET scopes = '{body_metrics,health_samples}' ${link}` }),
      revoked: await writes("carol", table, coached, { setup: `UPDATE public.coach_clients SET status = 'revoked' ${link}` }),
      demoted: await writes("carol", table, coached, { setup: `UPDATE public.profiles SET role = 'user' WHERE id = '${ids.carol}'` }),
      noSecondFactor: await writes("carol", table, coached, { aal: "aal1" }),
    }).toEqual({ noTrainingScope: "---", revoked: "---", demoted: "---", noSecondFactor: "---" });
  });
});
