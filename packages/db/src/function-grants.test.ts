import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

// Sweep of the EXECUTE grants of the functions in app and public, migration 0020 (issue 97).
// PostgreSQL gives EXECUTE to PUBLIC on every new function, so anon can run anything not revoked on purpose.
// The project stance is that anon has no privilege on anything. The guard at the end fails the build when a new
// function is left open, and the rest tries to break the migration: the policies and RPC functions of a signed in
// person must keep working because they call the helpers as the caller.

/**
 * Functions that anon or PUBLIC may run on purpose. Nothing else in this project is callable without signing in.
 * Adding a name here is a security decision, explain it in the pull request and in docs/security.md.
 * The two throttle functions of migration 0049 (issue 49, ADR 0044) run before a person has a session, so they have to be open to anon.
 * They take only keyed hashes that the server of the app makes, and they touch only the table auth_throttle, see auth-throttle.test.ts.
 */
const ALLOWED_OPEN: string[] = [
  "public.check_auth_throttle(p_action text, p_account_key text, p_client_key text)",
  "public.record_auth_failure(p_action text, p_account_key text, p_client_key text)",
];

const AUDIT = `
  SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS fn,
         p.oid::regprocedure::text AS sig,
         p.prorettype::regtype::text AS returns,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
         EXISTS (
           SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
           WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
         ) AS public_can,
         EXISTS (
           SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
           JOIN pg_roles r ON r.oid = a.grantee
           WHERE r.rolname = 'authenticated' AND a.privilege_type = 'EXECUTE'
         ) AS authenticated_explicit,
         p.pronargs AS args,
         (SELECT string_agg(coalesce(t::regtype::text, 'text'), ', ' ORDER BY ord) FROM unnest(p.proargtypes::oid[]) WITH ORDINALITY AS u(t, ord)) AS arg_types
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('app', 'public')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
  ORDER BY 1`;

type Row = {
  fn: string;
  sig: string;
  returns: string;
  anon_can: boolean;
  authenticated_can: boolean;
  public_can: boolean;
  authenticated_explicit: boolean;
  args: number;
  arg_types: string | null;
};

const audit = async (db: PGlite) => (await db.query<Row>(AUDIT)).rows;
const open = (rows: Row[]) => rows.filter((r) => (r.anon_can || r.public_can) && !ALLOWED_OPEN.includes(r.fn)).map((r) => r.fn);

// The sweep is pinned by its tag, not by position: a later migration (0021 and on) must not move these checks
const SWEEP = "0020_execute_grants_sweep";
const sweepIndex = migrationFiles().findIndex((file) => file.endsWith(`${SWEEP}.sql`));
const sweepSql = () => readFileSync(migrationFiles()[sweepIndex]!, "utf8");

/** A database with the shim, a service_role like the one Supabase has, and the first N migrations (all when empty) */
async function dbWith(migrations?: number): Promise<PGlite> {
  const db = await createTestDb({ migrate: false });
  await db.exec("CREATE ROLE service_role NOLOGIN BYPASSRLS");
  for (const file of migrationFiles().slice(0, migrations)) await db.exec(readFileSync(file, "utf8"));
  return db;
}

const id = (n: number) => `00000000-0000-4000-c000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coach = id(3);
const denied = /permission denied|row-level security/i;

let before: PGlite; // every migration before 0020, the schema of gym-dev before the sweep
let swept: PGlite; // up to and including 0020
let after: PGlite; // every migration, whatever comes after 0020
let beforeRows: Row[];
let sweptRows: Row[];
let afterRows: Row[];

beforeAll(async () => {
  expect(sweepIndex, "the sweep migration must stay in the journal").toBeGreaterThan(0);
  before = await dbWith(sweepIndex);
  swept = await dbWith(sweepIndex + 1);
  after = await dbWith();
  beforeRows = await audit(before);
  sweptRows = await audit(swept);
  afterRows = await audit(after);
});

afterAll(async () => {
  await before.close();
  await swept.close();
  await after.close();
});

describe("the audit before migration 0020", () => {
  it("found exactly the two functions of 0014 open to anon and PUBLIC", () => {
    // Result of the audit query for the test database (0000 to 0019). Recorded here on purpose
    expect(open(beforeRows)).toEqual(["app.line_fits_log(line uuid, lid uuid, eid uuid, m prescription_measure)", "app.log_links_ok(lid uuid, wid uuid)"]);
    expect(beforeRows.filter((r) => r.public_can).map((r) => r.fn)).toEqual(open(beforeRows));
  });

  it("had a good number of functions, many of them callable by authenticated", () => {
    expect(beforeRows.length).toBeGreaterThan(25);
    expect(beforeRows.filter((r) => r.authenticated_can).length).toBeGreaterThan(20);
  });
});

describe("the audit after migration 0020", () => {
  it("leaves no function in app or public executable by anon or PUBLIC", () => {
    expect(open(sweptRows)).toEqual([]);
    expect(sweptRows.filter((r) => r.anon_can || r.public_can)).toEqual([]);
  });

  it("keeps the same functions and does not change what authenticated can run", () => {
    expect(sweptRows.map((r) => r.fn)).toEqual(beforeRows.map((r) => r.fn));
    expect(sweptRows.map((r) => [r.fn, r.authenticated_can])).toEqual(beforeRows.map((r) => [r.fn, r.authenticated_can]));
  });

  it("gives authenticated an explicit grant on every function it can run, not only through PUBLIC", () => {
    const missing = sweptRows.filter((r) => r.authenticated_can && !r.authenticated_explicit).map((r) => r.fn);
    expect(missing).toEqual([]);
  });

  it("does not open the trigger functions to authenticated", () => {
    const triggers = sweptRows.filter((r) => r.returns === "trigger" || r.returns === "event_trigger");
    expect(triggers.length).toBeGreaterThan(5);
    expect(triggers.filter((r) => r.authenticated_can)).toEqual([]);
  });

  it("does not change what service_role can run", async () => {
    const query = "SELECT p.oid::regprocedure::text AS sig, has_function_privilege('service_role', p.oid, 'EXECUTE') AS can FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('app', 'public') ORDER BY 1";
    const was = (await before.query<{ sig: string; can: boolean }>(query)).rows;
    const now = (await swept.query<{ sig: string; can: boolean }>(query)).rows;
    // Only the two open functions of 0014 lose it, they were reached through PUBLIC and nothing calls them as service_role
    const changed = now.filter((r, i) => r.can !== was[i]!.can).map((r) => r.sig);
    expect(changed.sort()).toEqual(["app.line_fits_log(uuid,uuid,uuid,prescription_measure)", "app.log_links_ok(uuid,uuid)"].sort());
    // The functions the server may need (RPC and helpers it never needed through PUBLIC) are as they were
    expect(now.filter((r) => r.can).length).toBe(was.filter((r) => r.can).length - 2);
  });

  it("is safe to run twice", async () => {
    const db = await dbWith(sweepIndex + 1);
    await db.exec(sweepSql());
    expect(await audit(db)).toEqual(sweptRows);
    await db.close();
  });
});

describe("anon cannot call any function", () => {
  it("is denied on every function, even with USAGE on both schemas", async () => {
    // Worst case: USAGE on the schemas, so the only thing left to refuse the call is the function grant itself
    await after.exec("GRANT USAGE ON SCHEMA app TO anon");
    try {
      const callable = afterRows.filter((r) => r.returns !== "trigger" && r.returns !== "event_trigger" && !ALLOWED_OPEN.includes(r.fn));
      expect(callable.length).toBeGreaterThan(15);
      for (const row of callable) {
        const args = row.arg_types ? row.arg_types.split(", ").map((t) => `NULL::${t}`).join(", ") : "";
        const call = `SELECT * FROM ${row.fn.slice(0, row.fn.indexOf("("))}(${args})`;
        await expect(asUser(after, null, () => after.query(call), "anon"), row.fn).rejects.toThrow(/permission denied for function/i);
      }
    } finally {
      await after.exec("REVOKE USAGE ON SCHEMA app FROM anon");
    }
  });

  it("shows the test could see the problem: before 0020 anon passed the function grant", async () => {
    // Shows the test above is able to see the problem: on 0000 to 0019 anon passes the function grant
    await before.exec("GRANT USAGE ON SCHEMA app TO anon");
    try {
      const result = await asUser(before, null, () => before.query<{ ok: boolean }>("SELECT app.log_links_ok(NULL, NULL) AS ok"), "anon");
      expect(result.rows).toHaveLength(1);
    } finally {
      await before.exec("REVOKE USAGE ON SCHEMA app FROM anon");
    }
  });
});

describe("a signed in person keeps every path that calls a helper", () => {
  let squat = "";
  let owner = { workout: "", line: "", other: "" };
  let coachProgram = "";

  const q = <T extends object>(userId: string, sql: string, params: unknown[] = []) => asUser(after, userId, () => after.query<T>(sql, params));

  beforeAll(async () => {
    await after.exec(`
      INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test');
      UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
      INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training}');
    `);
    squat = (await after.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]!.id;

    // Alice owns a program with a squat line, written by herself
    const program = await q<{ id: string }>(alice, "INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, 'A', 'manual') RETURNING id", [alice]);
    const week = await q<{ id: string }>(alice, "INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program.rows[0]!.id]);
    const workout = await q<{ id: string }>(alice, "INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week.rows[0]!.id]);
    const other = await q<{ id: string }>(alice, "INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 2, 't') RETURNING id", [week.rows[0]!.id]);
    const section = await q<{ id: string }>(alice, "INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'l', 'strength') RETURNING id", [workout.rows[0]!.id]);
    const line = await q<{ id: string }>(
      alice,
      "INSERT INTO public.workout_exercises (section_id, exercise_id, position, measure, sets, reps_min, reps_max) VALUES ($1, $2, 1, 'reps', 3, 5, 5) RETURNING id",
      [section.rows[0]!.id, squat],
    );
    owner = { workout: workout.rows[0]!.id, line: line.rows[0]!.id, other: other.rows[0]!.id };

    // The coach writes a program for Alice with consent: app.can_write_program and the program_of helpers
    const made = await q<{ id: string }>(coach, "INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $2, 'C', 'coach') RETURNING id", [alice, coach]);
    coachProgram = made.rows[0]!.id;
    await q(coach, "INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1)", [coachProgram]);
  });

  it("lets the owner log and link a set, which runs app.line_fits_log in the policy", async () => {
    const log = await q<{ id: string }>(alice, "INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, (timezone('UTC', now()))::date, now()) RETURNING id", [alice, owner.workout]);
    const logId = log.rows[0]!.id;
    await q(alice, "INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, measure, set_number, reps, load_kg) VALUES ($1, $2, $3, 'reps', 1, 5, 100)", [logId, owner.line, squat]);
    const sets = await q(alice, "SELECT id FROM public.set_logs WHERE workout_log_id = $1", [logId]);
    expect(sets.rows).toHaveLength(1);

    // app.log_links_ok: the workout of a log with linked sets cannot move to another one
    await expect(q(alice, "UPDATE public.workout_logs SET workout_id = $2 WHERE id = $1", [logId, owner.other])).rejects.toThrow(denied);
    await expect(q(alice, "UPDATE public.workout_logs SET workout_id = NULL WHERE id = $1", [logId])).rejects.toThrow(denied);
    // And finishing works through the RPC function
    await expect(q(alice, "SELECT public.finish_workout($1)", [logId])).resolves.toBeTruthy();
  });

  it("refuses a link that is not valid, so the helper still decides", async () => {
    const log = await q<{ id: string }>(bob, "INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ($1, (timezone('UTC', now()))::date, now()) RETURNING id", [bob]);
    await expect(
      q(bob, "INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, measure, set_number, reps, load_kg) VALUES ($1, $2, $3, 'reps', 1, 5, 100)", [log.rows[0]!.id, owner.line, squat]),
    ).rejects.toThrow(denied);
  });

  it("lets the owner read the program and a stranger see nothing", async () => {
    expect((await q(alice, "SELECT id FROM public.workout_exercises WHERE id = $1", [owner.line])).rows).toHaveLength(1);
    expect((await q(bob, "SELECT id FROM public.workout_exercises WHERE id = $1", [owner.line])).rows).toHaveLength(0);
  });

  it("lets a coach with consent write the program of the client and read it back", async () => {
    expect((await q(coach, "SELECT id FROM public.program_weeks WHERE program_id = $1", [coachProgram])).rows).toHaveLength(1);
    expect((await q(alice, "SELECT id FROM public.program_weeks WHERE program_id = $1", [coachProgram])).rows).toHaveLength(1);
    expect((await q(bob, "SELECT id FROM public.program_weeks WHERE program_id = $1", [coachProgram])).rows).toHaveLength(0);
    await expect(q(bob, "INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 2)", [coachProgram])).rejects.toThrow(denied);
  });

  it("keeps the RPC and definer functions working for authenticated", async () => {
    const gate = await q<{ allowed: boolean }>(alice, "SELECT * FROM public.begin_password_attempt('current_password')");
    expect(gate.rows[0]?.allowed).toBe(true);
    await expect(q(alice, "SELECT * FROM public.pending_coach_requests()")).resolves.toBeTruthy();
    const check = await q<{ ok: boolean }>(alice, "SELECT app.log_links_ok(gen_random_uuid(), NULL) AS ok");
    expect(check.rows[0]?.ok).toBe(true);
    const fits = await q<{ ok: boolean }>(alice, "SELECT app.line_fits_log(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'reps') AS ok");
    expect(fits.rows[0]?.ok).toBe(false);
  });

  it("keeps record_privacy_consent (migration 0031, a definer function on purpose) open to authenticated only", async () => {
    // Why it is definer: the consent columns have no UPDATE grant for any API role (0023), so only a function can write them. It
    // acts on auth.uid() only, where the consent is NULL, with the clock of the database. It is not in ALLOWED_OPEN: anon cannot run it
    const row = afterRows.find((r) => r.fn === "public.record_privacy_consent(p_version text)");
    expect(row).toMatchObject({ anon_can: false, public_can: false, authenticated_can: true, authenticated_explicit: true });
    const first = await q<{ ok: boolean }>(alice, "SELECT public.record_privacy_consent('2026-11-07') AS ok");
    expect(first.rows[0]?.ok).toBe(true);
    const second = await q<{ ok: boolean }>(alice, "SELECT public.record_privacy_consent('2026-11-07') AS ok");
    expect(second.rows[0]?.ok).toBe(false);
  });

  it("keeps the exercise functions of migration 0033 closed to anon, open to authenticated, and definer only where it is needed", async () => {
    // The two public functions are INVOKER: the policies of exercises, lines, maxes and sets apply to them. The two helpers in app are
    // DEFINER on purpose: app.own_exercise_use must count rows the caller cannot read (a foreign key cascade removes them anyway) and
    // app.repoint_log_prescriptions is the only way to change workout_log_prescriptions, which has no UPDATE grant or policy (0016).
    // Both act on auth.uid() only and none is in ALLOWED_OPEN. See the header of the migration and ADR 0023
    const expected: [string, boolean][] = [
      ["app.own_exercise_use(p_exercise uuid)", true],
      ["app.repoint_log_prescriptions(p_own uuid, p_public uuid)", true],
      ["public.delete_own_exercise(p_exercise uuid)", false],
      ["public.merge_own_exercise(p_own uuid, p_public uuid)", false],
    ];
    for (const [fn] of expected) {
      expect(afterRows.find((r) => r.fn === fn), fn).toMatchObject({ anon_can: false, public_can: false, authenticated_can: true, authenticated_explicit: true });
    }
    const definer = await after.query<{ fn: string; definer: boolean }>(
      "SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS fn, p.prosecdef AS definer FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.proname IN ('delete_own_exercise', 'merge_own_exercise', 'own_exercise_use', 'repoint_log_prescriptions') ORDER BY 1",
    );
    expect(definer.rows.map((r) => [r.fn, r.definer])).toEqual(expected);
    // Alice can run the delete (an exercise she owns that nothing uses) and a stranger cannot delete hers
    const mine = await after.query<{ id: string }>("INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ('grants-own', 'strength', false, $1) RETURNING id", [alice]);
    await expect(q(bob, "SELECT public.delete_own_exercise($1)", [mine.rows[0]!.id])).rejects.toThrow(/exercise_not_found/);
    const deleted = await q<{ ok: boolean }>(alice, "SELECT public.delete_own_exercise($1) AS ok", [mine.rows[0]!.id]);
    expect(deleted.rows[0]?.ok).toBe(true);
  });

  it("has only the seven argument save_check_in after migration 0035, closed to anon and PUBLIC, open to authenticated", () => {
    // The six argument overload of migration 0015 was dropped (issue 123): nothing calls it, the app sends p_digestive_tolerance. See ADR 0025
    const saves = afterRows.filter((r) => r.fn.startsWith("public.save_check_in("));
    expect(saves.map((r) => r.args)).toEqual([7]);
    expect(saves[0]).toMatchObject({ anon_can: false, public_can: false, authenticated_can: true, authenticated_explicit: true });
    expect(saves[0]?.arg_types).toBe("date, numeric, smallint, smallint, text, jsonb, smallint");
  });

  it("keeps the time zone helpers of migration 0035 open to authenticated only, and the trigger function closed to everybody", () => {
    // The three helpers run inside a policy, a function and a trigger as the caller, so authenticated needs EXECUTE. They are in app, not exposed as RPC.
    // The trigger function needs no grant. None is in ALLOWED_OPEN. See the header of the migration and ADR 0025
    for (const fn of ["app.canonical_time_zone(p_zone text)", "app.profile_today(p_user uuid)", "app.in_check_in_window(p_user uuid, p_day date)"]) {
      expect(afterRows.find((r) => r.fn === fn), fn).toMatchObject({ anon_can: false, public_can: false, authenticated_can: true, authenticated_explicit: true });
    }
    expect(afterRows.find((r) => r.fn === "app.normalize_profile_time_zone()"), "trigger").toMatchObject({ returns: "trigger", anon_can: false, public_can: false, authenticated_can: false });
  });

  it("keeps the two trigger functions of migration 0034 closed to anon, authenticated and PUBLIC", () => {
    // app.refuse_finished_set_delete blocks deleting a set of a finished workout and app.fill_log_prescription (replaced) copies the rest.
    // Trigger functions need no EXECUTE for the caller, so nobody has it. Neither is in ALLOWED_OPEN. See the header of the migration
    for (const fn of ["app.refuse_finished_set_delete()", "app.fill_log_prescription()"]) {
      expect(afterRows.find((r) => r.fn === fn), fn).toMatchObject({ returns: "trigger", anon_can: false, public_can: false, authenticated_can: false });
    }
  });

  it("keeps the trigger function of migration 0044 closed to anon, authenticated and PUBLIC", () => {
    // app.check_workout_log_day limits the day of a workout log (issue 325). A trigger function needs no EXECUTE for the caller
    expect(afterRows.find((r) => r.fn === "app.check_workout_log_day()"), "trigger").toMatchObject({ returns: "trigger", anon_can: false, public_can: false, authenticated_can: false });
  });

  it("keeps the new insert trigger function of migration 0036 closed to everybody, and the two program functions open to authenticated only", () => {
    // app.refuse_finished_set_insert refuses a new set in a finished workout; a trigger function needs no EXECUTE for the caller and is not in ALLOWED_OPEN.
    // activate_program and finish_program were replaced (CREATE OR REPLACE, issue 199): same signature, same grants, EXECUTE for authenticated only
    expect(afterRows.find((r) => r.fn === "app.refuse_finished_set_insert()"), "trigger").toMatchObject({ returns: "trigger", anon_can: false, public_can: false, authenticated_can: false });
    for (const fn of ["public.activate_program(p_program uuid, p_starts_on date)", "public.finish_program(p_program uuid)"]) {
      expect(afterRows.find((r) => r.fn === fn), fn).toMatchObject({ anon_can: false, public_can: false, authenticated_can: true, authenticated_explicit: true });
    }
  });
});

describe("migration 0038 adds only trigger functions (the caps of the nutrition tables and the touch of the preferences)", () => {
  it("keeps the cap functions closed to anon, PUBLIC and authenticated, adds no other function and changes no signature", () => {
    // app.limit_foods, limit_food_portions, limit_nutrition_targets, limit_food_logs and limit_water_logs are SECURITY INVOKER trigger functions (they count
    // under row level security and return early for the id of another person, with an advisory lock). A trigger function needs no EXECUTE for the caller, so
    // nobody has it. None is in ALLOWED_OPEN. The migration adds no RPC function: export_my_data was replaced with the same signature and the same grants. See the header of 0038
    const caps = ["app.limit_foods()", "app.limit_food_portions()", "app.limit_nutrition_targets()", "app.limit_food_logs()", "app.limit_water_logs()", "app.touch_nutrition_preferences()"];
    for (const fn of caps) {
      expect(afterRows.find((r) => r.fn === fn), fn).toMatchObject({ returns: "trigger", anon_can: false, public_can: false, authenticated_can: false });
    }
    expect(afterRows.map((r) => r.fn)).toEqual(expect.arrayContaining(caps));
    expect(afterRows.find((r) => r.fn === "public.export_my_data()"), "export_my_data").toMatchObject({ anon_can: false, public_can: false, authenticated_can: true, authenticated_explicit: true });
  });

  it("makes all six INVOKER with an empty search_path, so none can count or touch a row the caller cannot see", async () => {
    const rows = await after.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null }>(
      "SELECT proname, prosecdef, proconfig FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname IN ('limit_foods', 'limit_food_portions', 'limit_nutrition_targets', 'limit_food_logs', 'limit_water_logs', 'touch_nutrition_preferences') ORDER BY 1",
    );
    expect(rows.rows.map((r) => r.proname)).toEqual(["limit_food_logs", "limit_food_portions", "limit_foods", "limit_nutrition_targets", "limit_water_logs", "touch_nutrition_preferences"]);
    for (const r of rows.rows) {
      expect(r.prosecdef, r.proname).toBe(false);
      expect(r.proconfig, r.proname).toEqual(["search_path=\"\""]);
    }
  });

  it("lets nobody call them by hand, not even a signed in person", async () => {
    await expect(asUser(after, alice, () => after.query("SELECT app.limit_foods()"))).rejects.toThrow(/permission denied for function|trigger functions can only be called as triggers/i);
  });

  it("keeps the helpers of the window open to authenticated for the new policies (migration 0035 grants, used by 0038)", () => {
    for (const fn of ["app.profile_today(p_user uuid)", "app.in_check_in_window(p_user uuid, p_day date)", "app.food_visible(fid uuid)"]) {
      expect(afterRows.find((r) => r.fn === fn), fn).toMatchObject({ anon_can: false, public_can: false, authenticated_can: true, authenticated_explicit: true });
    }
  });
});

describe("migration 0039 adds create_meal_plan and two cap trigger functions", () => {
  it("opens create_meal_plan to authenticated only, with one jsonb argument and no owner argument", () => {
    // SECURITY INVOKER, empty search_path, REVOKE from PUBLIC and anon, GRANT to authenticated (modelled on create_program). None is in ALLOWED_OPEN. See the header of 0039
    const row = afterRows.find((r) => r.fn === "public.create_meal_plan(p_plan jsonb)");
    expect(row, "create_meal_plan").toMatchObject({ returns: "uuid", anon_can: false, public_can: false, authenticated_can: true, authenticated_explicit: true, args: 1, arg_types: "jsonb" });
    expect(afterRows.filter((r) => r.fn.startsWith("public.create_meal_plan(")).map((r) => r.fn)).toEqual(["public.create_meal_plan(p_plan jsonb)"]);
  });

  it("keeps the two cap functions closed to anon, PUBLIC and authenticated, as INVOKER with an empty search_path", async () => {
    for (const fn of ["app.limit_meal_plans()", "app.limit_meal_plan_items()"]) {
      expect(afterRows.find((r) => r.fn === fn), fn).toMatchObject({ returns: "trigger", anon_can: false, public_can: false, authenticated_can: false });
    }
    const rows = await after.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null }>(
      "SELECT proname, prosecdef, proconfig FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname IN ('limit_meal_plans', 'limit_meal_plan_items') ORDER BY 1",
    );
    expect(rows.rows.map((r) => r.proname)).toEqual(["limit_meal_plan_items", "limit_meal_plans"]);
    for (const r of rows.rows) {
      expect(r.prosecdef, r.proname).toBe(false);
      expect(r.proconfig, r.proname).toEqual(["search_path=\"\""]);
    }
    await expect(asUser(after, alice, () => after.query("SELECT app.limit_meal_plans()"))).rejects.toThrow(/permission denied for function|trigger functions can only be called as triggers/i);
    // export_my_data was replaced again (CREATE OR REPLACE) with the same signature and the same grants
    expect(afterRows.find((r) => r.fn === "public.export_my_data()"), "export_my_data").toMatchObject({ anon_can: false, public_can: false, authenticated_can: true, authenticated_explicit: true });
  });
});

describe("migration 0040 adds the three functions that change the status of a menu", () => {
  it("opens activate, finish and remove to authenticated only, with no owner argument and nothing for anon or PUBLIC", () => {
    // None is in ALLOWED_OPEN. activate and finish are SECURITY DEFINER on purpose (the column grant of status is revoked), see the header of 0040
    const expected: [string, string, number, string][] = [
      ["public.activate_meal_plan(p_plan uuid, p_starts_on date)", "uuid", 2, "uuid, date"],
      ["public.finish_meal_plan(p_plan uuid)", "void", 1, "uuid"],
      ["public.remove_meal_plan(p_plan uuid)", "void", 1, "uuid"],
    ];
    for (const [fn, returns, args, types] of expected) {
      expect(afterRows.find((r) => r.fn === fn), fn).toMatchObject({ returns, anon_can: false, public_can: false, authenticated_can: true, authenticated_explicit: true, args, arg_types: types });
    }
    expect(afterRows.filter((r) => /^public[.](activate|finish|remove)_meal_plan[(]/.test(r.fn))).toHaveLength(3);
    expect(open(afterRows)).toEqual([]);
  });

  it("is refused to anon at run time", async () => {
    for (const call of ["SELECT public.activate_meal_plan(NULL, NULL)", "SELECT public.finish_meal_plan(NULL)", "SELECT public.remove_meal_plan(NULL)"]) {
      await expect(asUser(after, null, () => after.query(call), "anon"), call).rejects.toThrow(denied);
    }
  });
});

describe("migration 0041 adds update_food_with_portions", () => {
  it("opens it to authenticated only, with one jsonb argument and no owner argument, and nothing for anon or PUBLIC", () => {
    // SECURITY INVOKER, empty search_path, REVOKE from PUBLIC and anon, GRANT to authenticated (modelled on create_meal_plan). Not in ALLOWED_OPEN. See the header of 0041
    const row = afterRows.find((r) => r.fn === "public.update_food_with_portions(p_food jsonb)");
    expect(row, "update_food_with_portions").toMatchObject({ returns: "uuid", anon_can: false, public_can: false, authenticated_can: true, authenticated_explicit: true, args: 1, arg_types: "jsonb" });
    expect(afterRows.filter((r) => r.fn.startsWith("public.update_food_with_portions(")).map((r) => r.fn)).toEqual(["public.update_food_with_portions(p_food jsonb)"]);
    expect(open(afterRows)).toEqual([]);
  });

  it("is refused to anon at run time", async () => {
    await expect(asUser(after, null, () => after.query("SELECT public.update_food_with_portions(NULL)"), "anon")).rejects.toThrow(denied);
  });
});

describe("the sweep on functions it must handle with care", () => {
  const setup = `
    CREATE ROLE migrator NOLOGIN;
    CREATE ROLE stranger NOLOGIN;
    CREATE SCHEMA app;
    GRANT ALL ON SCHEMA app, public TO migrator, stranger;
    CREATE TABLE public.victim (id int);
    SET ROLE migrator;
    CREATE FUNCTION app.mine() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
    CREATE FUNCTION public.twice(int) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
    CREATE FUNCTION public.twice(text) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
    CREATE FUNCTION public."x(); DROP TABLE public.victim; --"() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
    CREATE FUNCTION public."Mixed Case"(int) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
    CREATE PROCEDURE public.a_procedure() LANGUAGE sql AS $$ SELECT 1 $$;
    RESET ROLE;
    SET ROLE stranger;
    CREATE FUNCTION public.theirs() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
    RESET ROLE;
  `;

  const state = async (db: PGlite, sig: string) =>
    (
      await db.query<{ anon: boolean; pub: boolean; auth: boolean }>(
        `SELECT has_function_privilege('anon', $1::regprocedure, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') AS auth,
                EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
         FROM pg_proc p WHERE p.oid = $1::regprocedure`,
        [sig],
      )
    ).rows[0]!;

  it("runs as a role that is not a superuser, skips what it does not own and aborts nothing", async () => {
    const db = await createTestDb({ migrate: false });
    await db.exec(setup);
    const notices: string[] = [];
    await db.exec("SET ROLE migrator");
    await db.exec(sweepSql(), { onNotice: (n) => notices.push(n.message ?? "") });
    await db.exec("RESET ROLE");

    // Overloads, a quoted name and an injection looking name are handled one by one and nothing else is run
    for (const sig of ['app.mine()', 'public.twice(integer)', 'public.twice(text)', 'public."x(); DROP TABLE public.victim; --"()', 'public."Mixed Case"(integer)']) {
      expect(await state(db, sig), sig).toEqual({ anon: false, pub: false, auth: true });
    }
    await expect(db.query("SELECT count(*) FROM public.victim")).resolves.toBeTruthy();

    // A function of another owner stays as it was, with a notice that says so
    expect(await state(db, "public.theirs()")).toEqual({ anon: true, pub: true, auth: true });
    expect(notices.some((n) => n.includes("public.theirs") && n.includes("stranger"))).toBe(true);
    // The helper of the shim is owned by the superuser, also skipped
    expect(notices.some((n) => n.includes("public.rls_auto_enable"))).toBe(true);

    // A procedure is not touched, and it did not make the file fail
    expect(await state(db, "public.a_procedure()")).toEqual({ anon: true, pub: true, auth: true });
    await db.close();
  });
});

describe("the guard for new functions", () => {
  it("fails when a function in app or public is left executable by anon or PUBLIC", () => {
    // This is the check that runs in CI: a CREATE FUNCTION without REVOKE ... FROM PUBLIC, anon is a failure
    expect(open(afterRows), "Every new function needs REVOKE EXECUTE ... FROM PUBLIC, anon and an explicit GRANT to authenticated, see packages/db/README.md").toEqual([]);
  });

  it("would catch a new function that forgets the revoke", async () => {
    const db = await dbWith(sweepIndex + 1);
    await db.exec("CREATE FUNCTION public.forgot() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$");
    await db.exec("CREATE FUNCTION app.forgot_too() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$");
    expect(open(await audit(db))).toEqual(["app.forgot_too()", "public.forgot()"]);
    await db.exec("REVOKE EXECUTE ON FUNCTION public.forgot(), app.forgot_too() FROM PUBLIC, anon");
    expect(open(await audit(db))).toEqual([]);
    await db.close();
  });

  it("keeps the allow list to the two documented throttle functions", () => {
    // Anything else needs a written reason, see the comment on ALLOWED_OPEN and ADR 0044
    expect(ALLOWED_OPEN).toEqual([
      "public.check_auth_throttle(p_action text, p_account_key text, p_client_key text)",
      "public.record_auth_failure(p_action text, p_account_key text, p_client_key text)",
    ]);
  });
});
