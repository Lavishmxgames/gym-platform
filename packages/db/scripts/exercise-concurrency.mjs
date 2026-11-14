/* global console, process, setTimeout */
// Deleting and merging an own exercise while another session adds a line, a max or a set, on a REAL PostgreSQL (issues 162 and 163, ADR 0023).
// PGlite has a single connection, so it cannot show the row lock of public.delete_own_exercise and public.merge_own_exercise at work.
// This script opens two real connections, holds the first transaction open with pg_sleep after its call, starts the second one 300 ms
// later and checks that nothing is lost: no line, max or set is removed by a cascade, and nothing is left pointing to a missing exercise.
//
// LOCAL ONLY. It refuses any host that is not localhost or 127.0.0.1, and it deletes every row of auth.users between scenarios.
// Use an empty throwaway database, never a Supabase project.
//   Add --without-lock for the negative control (see below).
//
//   CONCURRENCY_DATABASE_URL=postgres://postgres@localhost:54329/postgres node packages/db/scripts/exercise-concurrency.mjs
//
// If the database has no public.profiles yet, the script applies a small Supabase stand in and every migration first.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { checkLocalOptions, checkLocalUrl } from "./local-only.mjs";

const url = process.env.CONCURRENCY_DATABASE_URL;
if (!url) {
  console.error("Set CONCURRENCY_DATABASE_URL to a local throwaway PostgreSQL, for example postgres://postgres@localhost:54329/postgres");
  process.exit(2);
}
const urlCheck = checkLocalUrl(url);
if (!urlCheck.ok) {
  console.error(`Refusing to run: ${urlCheck.reason}. This script deletes users, local throwaway databases only.`);
  process.exit(2);
}

const REPETITIONS = Number(process.env.CONCURRENCY_REPETITIONS ?? 5);
const HOLD_MS = 1500; // how long the first transaction keeps its locks after its call
const START_GAP_MS = 300; // the second session starts this long after the first
const drizzleDir = join(import.meta.dirname, "..", "drizzle");

// Same stand in as src/testing/pglite.ts, with the roles guarded for a cluster that already has them
const supabaseShim = `
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  END $$;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb
  );
  CREATE TABLE auth.audit_log_entries (
    instance_id uuid,
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payload json,
    created_at timestamptz DEFAULT now(),
    ip_address varchar(64) NOT NULL DEFAULT ''
  );
  CREATE TABLE auth.flow_state (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid,
    auth_code text NOT NULL DEFAULT ''
  );
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
  GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated;
  CREATE FUNCTION public.rls_auto_enable() RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;
`;

const admin = postgres(url, { max: 1, onnotice: () => {} });
// What the driver parsed, not what the text said: the host and port it will really use (nothing has been sent yet)
const optionsCheck = checkLocalOptions(admin.options);
if (!optionsCheck.ok) {
  console.error(`Refusing to run: ${optionsCheck.reason}. This script deletes users, local throwaway databases only.`);
  await admin.end({ timeout: 1 }).catch(() => {});
  process.exit(2);
}

/** Refuses a database that already holds accounts, unless CONFIRM_THROWAWAY_DB=yes says it is a throwaway one (the script deletes every user) */
async function refuseNonEmpty() {
  const [{ present }] = await admin`SELECT to_regclass('auth.users') IS NOT NULL AS present`;
  if (!present) return;
  const [{ n }] = await admin`SELECT count(*)::int AS n FROM auth.users`;
  if (n > 0 && process.env.CONFIRM_THROWAWAY_DB !== "yes") {
    console.error(`Refusing to run: auth.users already has ${n} rows and this script deletes them all. If this really is a throwaway database, set CONFIRM_THROWAWAY_DB=yes.`);
    await admin.end({ timeout: 1 }).catch(() => {});
    process.exit(2);
  }
}

async function ensureSchema() {
  const [{ present }] = await admin`SELECT to_regclass('public.profiles') IS NOT NULL AS present`;
  if (present) return;
  console.log("Empty database: applying the Supabase stand in and the migrations");
  await admin.unsafe(supabaseShim);
  const journal = JSON.parse(readFileSync(join(drizzleDir, "meta", "_journal.json"), "utf8"));
  for (const { tag } of journal.entries) {
    const sql = readFileSync(join(drizzleDir, `${tag}.sql`), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      if (statement.trim()) await admin.unsafe(statement);
    }
  }
  console.log(`Applied ${journal.entries.length} migrations`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A person with an own exercise, a program section and a public exercise to merge into */
async function makePerson() {
  const user = randomUUID();
  await admin`INSERT INTO auth.users (id, email) VALUES (${user}, ${`${user}@x.test`})`;
  const [exercise] = await admin`INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES (${`own-${user}`}, 'strength', false, ${user}) RETURNING id`;
  const [program] = await admin`INSERT INTO public.programs (user_id, created_by, name, origin) VALUES (${user}, ${user}, 'P', 'manual') RETURNING id`;
  const [week] = await admin`INSERT INTO public.program_weeks (program_id, week_number) VALUES (${program.id}, 1) RETURNING id`;
  const [workout] = await admin`INSERT INTO public.workouts (program_week_id, weekday, title) VALUES (${week.id}, 1, 'D') RETURNING id`;
  const [section] = await admin`INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES (${workout.id}, 1, 'm', 'strength') RETURNING id`;
  const [target] = await admin`SELECT id FROM public.exercises WHERE slug = 'back-squat'`;
  return { user, exercise: exercise.id, section: section.id, workout: workout.id, target: target.id };
}

async function reset() {
  await admin`DELETE FROM auth.users`;
}

/**
 * One call as a signed in person, in its own connection and transaction. After the statements succeed the transaction stays
 * open for `hold` ms (pg_sleep inside it), so the locks are held while the other session tries.
 */
async function action({ who, sql, params = [], hold = 0, delay = 0 }) {
  await sleep(delay);
  const conn = postgres(url, { max: 1, onnotice: () => {} });
  const started = Date.now();
  try {
    await conn.begin(async (tx) => {
      const claims = JSON.stringify({ sub: who, role: "authenticated" });
      await tx.unsafe("SELECT set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [claims, who]);
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx.unsafe(sql, params);
      if (hold) await tx.unsafe(`SELECT pg_sleep(${hold / 1000})`);
    });
    return { ok: true, ms: Date.now() - started };
  } catch (error) {
    return { ok: false, code: error.code, message: error.message, ms: Date.now() - started };
  } finally {
    await conn.end({ timeout: 5 });
  }
}

const overlap = async (first, second) => {
  const [r1, r2] = await Promise.all([action({ ...first, hold: HOLD_MS }), action({ ...second, delay: START_GAP_MS })]);
  return [r1, r2];
};

const callDelete = (p) => ({ who: p.user, sql: "SELECT public.delete_own_exercise($1::uuid)", params: [p.exercise] });
const callMerge = (p) => ({ who: p.user, sql: "SELECT public.merge_own_exercise($1::uuid, $2::uuid)", params: [p.exercise, p.target] });
const insertLine = (p, exercise = p.exercise) => ({
  who: p.user,
  sql: "INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets) VALUES ($1::uuid, $2::uuid, 1, 3)",
  params: [p.section, exercise],
});
const insertMax = (p, exercise = p.exercise) => ({
  who: p.user,
  sql: "INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1::uuid, $2::uuid, 100, '2026-10-01')",
  params: [p.user, exercise],
});

/** An open workout of the person on the day with one line that uses the own exercise, ready to be finished */
async function makeOpenWorkout(p) {
  const [line] = await admin`INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max) VALUES (${p.section}, ${p.exercise}, 1, 3, 5, 5) RETURNING id`;
  const [log] = await admin`INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES (${p.user}, ${p.workout}, '2026-11-04', now()) RETURNING id`;
  return { line: line.id, log: log.id };
}
const finishWorkout = (p, log) => ({ who: p.user, sql: "SELECT public.finish_workout($1::uuid)", params: [log] });
/** The audit query of the header of migration 0033: copies that name an exercise that does not exist */
const orphanCopies = async (p) => (await admin`SELECT count(*)::int AS n FROM public.workout_log_prescriptions c JOIN public.workout_logs l ON l.id = c.workout_log_id WHERE l.user_id = ${p.user} AND NOT EXISTS (SELECT 1 FROM public.exercises e WHERE e.id = c.exercise_id)`)[0].n;
const copiesOn = async (p, exercise) => (await admin`SELECT count(*)::int AS n FROM public.workout_log_prescriptions c JOIN public.workout_logs l ON l.id = c.workout_log_id WHERE l.user_id = ${p.user} AND c.exercise_id = ${exercise}`)[0].n;

const exerciseExists = async (id) => (await admin`SELECT 1 FROM public.exercises WHERE id = ${id}`).length === 1;
const lineCount = async (p, exercise) => (await admin`SELECT count(*)::int AS n FROM public.workout_exercises WHERE section_id = ${p.section} AND exercise_id = ${exercise}`)[0].n;
const maxCount = async (p, exercise) => (await admin`SELECT count(*)::int AS n FROM public.one_rep_maxes WHERE user_id = ${p.user} AND exercise_id = ${exercise}`)[0].n;
const describeResult = (r) => (r.ok ? `ok (${r.ms} ms)` : `${r.code} "${r.message}" (${r.ms} ms)`);
// The second session must have been blocked by the lock for about HOLD_MS minus the gap, otherwise nothing overlapped
const waited = (r) => r.ms >= HOLD_MS - START_GAP_MS - 400;

// "lost" counts the rows a cascade removed: the line or max that the other session had in flight and that vanished
const scenarios = [
  {
    inControl: true,
    name: "a. a line is being added when the exercise is deleted: the delete waits, sees the line and refuses",
    async run() {
      const p = await makePerson();
      const [r1, r2] = await overlap(insertLine(p), callDelete(p));
      const problems = [];
      if (!r1.ok) problems.push("the insert should succeed");
      if (r2.ok || r2.code !== "23503" || !/^exercise_in_use/.test(r2.message)) problems.push("the delete should fail with 23503 exercise_in_use");
      if (!waited(r2)) problems.push("the delete did not wait for the line");
      if (!(await exerciseExists(p.exercise))) problems.push("the exercise was deleted");
      const lost = (await lineCount(p, p.exercise)) === 1 ? 0 : 1;
      if (lost) problems.push("THE LINE WAS LOST");
      return { r1: { ...r1, label: "insert line" }, r2: { ...r2, label: "delete" }, lost, problems };
    },
  },
  {
    inControl: true,
    name: "b. the exercise is being deleted when a line is added: the insert waits and fails, nothing is orphaned",
    async run() {
      const p = await makePerson();
      const [r1, r2] = await overlap(callDelete(p), insertLine(p));
      const problems = [];
      if (!r1.ok) problems.push("the delete should succeed");
      if (r2.ok || r2.code !== "23503") problems.push("the insert should fail with the foreign key error 23503");
      if (!waited(r2)) problems.push("the insert did not wait for the delete");
      if (await exerciseExists(p.exercise)) problems.push("the exercise is still there");
      if ((await lineCount(p, p.exercise)) !== 0) problems.push("a line points to a missing exercise");
      return { r1: { ...r1, label: "delete" }, r2: { ...r2, label: "insert line" }, lost: 0, problems };
    },
  },
  {
    inControl: true,
    name: "c. a max is being saved when the exercise is deleted: the delete refuses and the max stays",
    async run() {
      const p = await makePerson();
      const [r1, r2] = await overlap(insertMax(p), callDelete(p));
      const problems = [];
      if (!r1.ok) problems.push("the insert should succeed");
      if (r2.ok || r2.code !== "23503" || !/^exercise_in_use/.test(r2.message)) problems.push("the delete should fail with 23503 exercise_in_use");
      if (!waited(r2)) problems.push("the delete did not wait for the max");
      const lost = (await maxCount(p, p.exercise)) === 1 ? 0 : 1;
      if (lost) problems.push("THE MAX WAS LOST");
      return { r1: { ...r1, label: "insert max" }, r2: { ...r2, label: "delete" }, lost, problems };
    },
  },
  {
    inControl: false,
    name: "d. a line is being added when the exercise is merged: the merge waits, moves the new line too, and removes the exercise",
    async run() {
      const p = await makePerson();
      const [r1, r2] = await overlap(insertLine(p), callMerge(p));
      const problems = [];
      if (!r1.ok) problems.push("the insert should succeed");
      if (!r2.ok) problems.push("the merge should succeed");
      if (!waited(r2)) problems.push("the merge did not wait for the line");
      if (await exerciseExists(p.exercise)) problems.push("the own exercise is still there");
      const moved = await lineCount(p, p.target);
      if (moved !== 1) problems.push(`THE LINE WAS LOST OR LEFT BEHIND (found ${moved} on the public exercise)`);
      return { r1: { ...r1, label: "insert line" }, r2: { ...r2, label: "merge" }, lost: moved === 1 ? 0 : 1, problems };
    },
  },
  {
    inControl: false,
    name: "e. the exercise is being merged when a max is saved on it: the insert waits and fails, the merged maxes stay",
    async run() {
      const p = await makePerson();
      await admin`INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES (${p.user}, ${p.exercise}, 90, '2026-09-01')`;
      const [r1, r2] = await overlap(callMerge(p), insertMax(p));
      const problems = [];
      if (!r1.ok) problems.push("the merge should succeed");
      if (r2.ok || r2.code !== "23503") problems.push("the insert should fail with the foreign key error 23503");
      if (!waited(r2)) problems.push("the insert did not wait for the merge");
      if ((await maxCount(p, p.target)) !== 1) problems.push("THE MERGED MAX IS NOT UNDER THE PUBLIC EXERCISE");
      if ((await maxCount(p, p.exercise)) !== 0) problems.push("a max points to a missing exercise");
      return { r1: { ...r1, label: "merge" }, r2: { ...r2, label: "insert max" }, lost: 0, problems };
    },
  },
  {
    inControl: true,
    name: "g. a workout is being finished when the exercise is merged: the copy waits, then names the public exercise (no copy of a missing exercise)",
    async run() {
      const p = await makePerson();
      const open = await makeOpenWorkout(p);
      const [r1, r2] = await overlap(callMerge(p), finishWorkout(p, open.log));
      const problems = [];
      if (!r1.ok) problems.push("the merge should succeed");
      if (!r2.ok) problems.push("the finish should succeed");
      if (!waited(r2)) problems.push("the finish did not wait for the merge");
      const orphans = await orphanCopies(p);
      if (orphans !== 0) problems.push(`${orphans} COPY NAMES AN EXERCISE THAT DOES NOT EXIST`);
      if ((await copiesOn(p, p.target)) !== 1) problems.push("the copy should name the public exercise");
      return { r1: { ...r1, label: "merge" }, r2: { ...r2, label: "finish" }, lost: orphans, problems };
    },
  },
  {
    inControl: false,
    name: "h. the exercise is being merged by a merge that comes after a finish: the merge waits and repoints the new copy",
    async run() {
      const p = await makePerson();
      const open = await makeOpenWorkout(p);
      const [r1, r2] = await overlap(finishWorkout(p, open.log), callMerge(p));
      const problems = [];
      if (!r1.ok) problems.push("the finish should succeed");
      if (!r2.ok) problems.push("the merge should succeed");
      if (!waited(r2)) problems.push("the merge did not wait for the finish");
      const orphans = await orphanCopies(p);
      if (orphans !== 0) problems.push(`${orphans} COPY NAMES AN EXERCISE THAT DOES NOT EXIST`);
      if ((await copiesOn(p, p.target)) !== 1) problems.push("the copy should name the public exercise");
      return { r1: { ...r1, label: "finish" }, r2: { ...r2, label: "merge" }, lost: orphans, problems };
    },
  },
  {
    inControl: false,
    name: "f. control: the same person deletes twice at once (double click)",
    async run() {
      const p = await makePerson();
      const [r1, r2] = await overlap(callDelete(p), callDelete(p));
      const problems = [];
      if (!r1.ok) problems.push("the first delete should succeed");
      if (r2.ok || r2.code !== "P0002") problems.push("the second delete should fail with P0002 exercise_not_found");
      if (!waited(r2)) problems.push("the second delete did not wait");
      return { r1, r2, lost: 0, problems };
    },
  },
];

const WITHOUT_LOCK = process.argv.includes("--without-lock");
const originals = [];

// Negative control: local database only (the host guard above already ran). Takes the real definitions of delete_own_exercise and fill_log_prescription with
// pg_get_functiondef, drops the lock and installs the copies. No migration file is touched, and the original is put back at the end.
async function removeLock() {
  for (const [fn, lock] of [["public.delete_own_exercise(uuid)", " FOR UPDATE;"], ["app.fill_log_prescription()", " FOR KEY SHARE;"]]) {
    const [{ def }] = await admin.unsafe(`SELECT pg_get_functiondef('${fn}'::regprocedure) AS def`);
    const stripped = def.replace(lock, ";");
    if (stripped === def) throw new Error(`No${lock} found in ${fn}`);
    originals.push(def);
    await admin.unsafe(stripped);
  }
  console.log("CONTROL: FOR UPDATE removed from public.delete_own_exercise and FOR KEY SHARE from app.fill_log_prescription (local copies, restored at the end)");
}

let failed = 0;
let lostRuns = 0;
let totalRuns = 0;
try {
  await refuseNonEmpty(); // before the schema is touched: a database with accounts is refused untouched
  await ensureSchema();
  if (WITHOUT_LOCK) await removeLock();
  for (const scenario of WITHOUT_LOCK ? scenarios.filter((entry) => entry.inControl) : scenarios) {
    console.log(`\n${scenario.name}`);
    let scenarioFailed = false;
    for (let i = 0; i < REPETITIONS; i++) {
      await reset();
      const result = await scenario.run(i);
      if (result.lost) lostRuns++;
      totalRuns++;
      const status = WITHOUT_LOCK ? (result.lost ? "DATA LOST" : "nothing lost") : result.problems.length === 0 ? "PASS" : "FAIL";
      if (!WITHOUT_LOCK && status === "FAIL") scenarioFailed = true;
      const labels = (r, fallback) => `${r.label ?? fallback}: ${describeResult(r)}`;
      console.log(`  run ${i + 1}/${REPETITIONS} ${status} | ${labels(result.r1, "first")} | ${labels(result.r2, "second")}${!WITHOUT_LOCK && result.problems.length ? ` | ${result.problems.join("; ")}` : ""}`);
    }
    if (!WITHOUT_LOCK) console.log(`  => ${scenarioFailed ? "FAIL" : "PASS"}`);
    if (scenarioFailed) failed++;
  }
} finally {
  await reset().catch(() => {});
  for (const def of originals) await admin.unsafe(def).catch((e) => console.error("Could not restore a function:", e.message));
  await admin.end({ timeout: 5 });
}

if (WITHOUT_LOCK) {
  const ok = lostRuns > 0;
  console.log(ok ? `\nCONTROL OK: sin el candado se perdieron datos (${lostRuns} de ${totalRuns} repeticiones)` : `\nCONTROL FAILED: sin el candado nunca se perdieron datos en ${totalRuns} repeticiones, the scenarios prove nothing`);
  process.exit(ok ? 0 : 1);
}
console.log(`\n${failed === 0 ? "PASS" : "FAIL"}: ${scenarios.length - failed}/${scenarios.length} scenarios, ${REPETITIONS} runs each`);
process.exit(failed === 0 ? 0 : 1);
