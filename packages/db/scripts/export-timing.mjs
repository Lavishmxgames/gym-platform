/* global console, process, URL, performance */
// Time public.export_my_data() under a statement_timeout with large synthetic accounts (issue 106, ADR 0011).
// The review of PR 103 worried that the statement_timeout of the API role (typically 8 s on Supabase) could cut the
// size measurement of a big account. A cut raises 57014, the transaction rolls back, the counter of 3 exports per hour is
// not charged and the route answers 503 "timeout". This script measures it on a real PostgreSQL instead of guessing.
//
// For each size it creates ONE synthetic person (bulk inserted with the triggers off, so the caps of 0011 and the
// snapshot triggers do not slow the load), runs export_my_data() as the role authenticated with the claims of a recent
// password sign in, with SET LOCAL statement_timeout, and records: milliseconds, what came back, the size of the
// document, whether it hit 57014 and whether the counter of 3 per hour was charged. Then it forces the timeout in the
// middle of the function with a very small timeout on the biggest account that fits.
//
// LOCAL ONLY. It refuses any host that is not localhost or 127.0.0.1 and it deletes the users it created. Use an empty
// throwaway database, never a Supabase project. The 8 s default is an ASSUMPTION about the Supabase value for
// authenticated, confirm it in the Supabase dashboard (it is not read from any project). Change it with
// EXPORT_TIMING_TIMEOUT (a PostgreSQL interval such as 2s). EXPORT_TIMING_REPEATS sets the runs per size (3 by default).
//
//   EXPORT_TIMING_DATABASE_URL=postgres://postgres@localhost:54330/postgres node packages/db/scripts/export-timing.mjs
//
// If the database has no public.profiles yet, the script applies a small Supabase stand in and every migration first.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import os from "node:os";
import postgres from "postgres";

const url = process.env.EXPORT_TIMING_DATABASE_URL;
if (!url) {
  console.error("Set EXPORT_TIMING_DATABASE_URL to a local throwaway PostgreSQL, for example postgres://postgres@localhost:54330/postgres");
  process.exit(2);
}
const host = new URL(url).hostname;
if (host !== "localhost" && host !== "127.0.0.1") {
  console.error(`Refusing to run: host "${host}" is not localhost or 127.0.0.1. This script creates and deletes users, local databases only.`);
  process.exit(2);
}

const TIMEOUT = process.env.EXPORT_TIMING_TIMEOUT ?? "8s";
if (!/^\d+(ms|s)$/.test(TIMEOUT)) {
  console.error("EXPORT_TIMING_TIMEOUT must look like 8s or 500ms");
  process.exit(2);
}
const REPEATS = Number(process.env.EXPORT_TIMING_REPEATS ?? 3);
const FORCED_TIMEOUT = "50ms";
const drizzleDir = join(import.meta.dirname, "..", "drizzle");

// Same stand in as admin-concurrency.mjs and src/testing/pglite.ts, with the roles guarded for a cluster that has them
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

/**
 * The amount of rows of each table for a target total. Health samples dominate on purpose, wearables produce most rows.
 * `hs` is the share of health samples, the rest follows the same proportions.
 */
function plan(total, hs = 0.7) {
  const rest = 1 - hs;
  const logs = Math.max(1, Math.round(total * 0.01 * (rest / 0.3)));
  return {
    healthSamples: Math.round(total * hs),
    logs,
    sets: logs * 10, // set_logs, 10 per workout log
    prescriptions: logs * 6, // workout_log_prescriptions, one per line of the planned workout
    foodLogs: Math.round(total * 0.06 * (rest / 0.3)),
    bodyMetrics: Math.round(total * 0.02 * (rest / 0.3)),
    checkIns: Math.min(2400, Math.max(1, Math.round(total * 0.015 * (rest / 0.3)))),
    weeks: Math.min(60, Math.max(1, Math.round((total * 0.02 * (rest / 0.3)) / 28))), // x3 workouts, x6 sections, x18 lines
    oneRepMaxes: Math.max(2, Math.round(total * 0.002)),
  };
}

const none = { healthSamples: 0, logs: 1, sets: 10, prescriptions: 6, foodLogs: 0, bodyMetrics: 0, checkIns: 1, weeks: 1, oneRepMaxes: 2 };

const int = (n) => {
  if (!Number.isInteger(n) || n < 0) throw new Error(`bad number ${n}`);
  return n;
};

/** Bulk insert of one synthetic person. Triggers are off in this transaction (superuser, local), constraints still apply. */
async function seedPerson(counts) {
  const id = randomUUID();
  await admin`INSERT INTO auth.users (id, email) VALUES (${id}, ${`${id}@timing.test`})`;
  await admin.begin(async (tx) => {
    await tx.unsafe("SET LOCAL session_replication_role = replica");
    const u = `'${id}'::uuid`;
    // 20 public exercises already seeded by the migrations
    await tx.unsafe(`CREATE TEMP TABLE ex ON COMMIT DROP AS
      SELECT id, (row_number() OVER (ORDER BY slug) - 1)::int AS n FROM public.exercises WHERE is_public ORDER BY slug LIMIT 20`);
    await tx.unsafe(`CREATE TEMP TABLE prog ON COMMIT DROP AS SELECT gen_random_uuid() AS id`);
    await tx.unsafe(`INSERT INTO public.programs (id, user_id, created_by, name, goal, starts_on, status, origin)
      SELECT id, ${u}, ${u}, 'Timing program', 'Synthetic data for the export timing', date '2022-01-03', 'active', 'manual' FROM prog`);
    await tx.unsafe(`INSERT INTO public.program_weeks (program_id, week_number) SELECT prog.id, g FROM prog, generate_series(1, ${int(counts.weeks)}) g`);
    await tx.unsafe(`INSERT INTO public.workouts (program_week_id, weekday, title)
      SELECT w.id, d.weekday, 'Workout ' || w.week_number || '-' || d.weekday
      FROM public.program_weeks w JOIN prog ON prog.id = w.program_id, (VALUES (1), (3), (5)) AS d(weekday)`);
    await tx.unsafe(`INSERT INTO public.workout_sections (workout_id, position, label, kind)
      SELECT wo.id, s.position, 'Block ' || s.position, 'strength'
      FROM public.workouts wo JOIN public.program_weeks w ON w.id = wo.program_week_id JOIN prog ON prog.id = w.program_id,
      (VALUES (1), (2)) AS s(position)`);
    await tx.unsafe(`INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, fixed_kg, rest_seconds, notes)
      SELECT s.id, ex.id, l.position, 3, 5, 8, 'reps', false, 'total', 'fixed_kg', 60, 120, 'Keep the bar close and the back flat'
      FROM public.workout_sections s JOIN public.workouts wo ON wo.id = s.workout_id
      JOIN public.program_weeks w ON w.id = wo.program_week_id JOIN prog ON prog.id = w.program_id
      CROSS JOIN (VALUES (1), (2), (3)) AS l(position)
      JOIN ex ON ex.n = ((s.position - 1) * 3 + l.position - 1)`);
    // The 6 lines of a workout in session order, to give each log its prescriptions and sets
    await tx.unsafe(`CREATE TEMP TABLE wlines ON COMMIT DROP AS
      SELECT wo.id AS workout_id, e.id AS line_id, e.exercise_id,
             row_number() OVER (PARTITION BY wo.id ORDER BY s.position, e.position) AS ord
      FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id
      JOIN public.workouts wo ON wo.id = s.workout_id JOIN public.program_weeks w ON w.id = wo.program_week_id JOIN prog ON prog.id = w.program_id`);
    await tx.unsafe(`CREATE TEMP TABLE wlist ON COMMIT DROP AS
      SELECT id, (row_number() OVER (ORDER BY id) - 1)::int AS n FROM public.workouts wo
      WHERE EXISTS (SELECT 1 FROM wlines WHERE wlines.workout_id = wo.id)`);
    await tx.unsafe(`CREATE TEMP TABLE tl ON COMMIT DROP AS
      SELECT g AS i, gen_random_uuid() AS id, wl.id AS workout_id
      FROM generate_series(0, ${int(counts.logs) - 1}) g JOIN wlist wl ON wl.n = g % (SELECT count(*) FROM wlist)`);
    await tx.unsafe(`INSERT INTO public.workout_logs (id, user_id, workout_id, performed_on, started_at, ended_at, perceived_effort, notes)
      SELECT id, ${u}, workout_id, date '2022-01-03' + i, timestamptz '2022-01-03 18:00+00' + i * interval '1 day',
             timestamptz '2022-01-03 19:05+00' + i * interval '1 day', 7, 'Felt strong today, slept well' FROM tl`);
    await tx.unsafe(`INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id, exercise_id, line_order, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, fixed_kg, prescribed_load_kg)
      SELECT tl.id, wl.line_id, wl.exercise_id, wl.ord, 3, 5, 8, 'reps', false, 'total', 'fixed_kg', 60, 60
      FROM tl JOIN wlines wl ON wl.workout_id = tl.workout_id`);
    await tx.unsafe(`INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, set_number, reps, load_kg, rpe, completed, measure, load_rule, per_side, planned_line_id)
      SELECT tl.id, wl.line_id, wl.exercise_id, j, 5 + j % 4, 60 + j, 8, true, 'reps', 'total', false, wl.line_id
      FROM tl CROSS JOIN generate_series(1, 10) j JOIN wlines wl ON wl.workout_id = tl.workout_id AND wl.ord = ((j - 1) % 6) + 1`);
    await tx.unsafe(`INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on)
      SELECT ${u}, ex.id, 80 + g, date '2022-01-01' + g FROM generate_series(0, ${int(counts.oneRepMaxes) - 1}) g JOIN ex ON ex.n = g % 20`);
    await tx.unsafe(`INSERT INTO public.food_logs (user_id, logged_on, meal, name, grams, kcal, protein_g, carbs_g, fat_g)
      SELECT ${u}, date '2022-01-01' + g / 6, (ARRAY['breakfast','lunch','dinner','snack'])[1 + g % 4]::public.meal, 'Test meal ' || g, 150 + g % 100, 300 + g % 400, 20, 35, 10
      FROM generate_series(0, ${int(counts.foodLogs) - 1}) g`);
    await tx.unsafe(`INSERT INTO public.body_metrics (user_id, measured_on, weight_kg, body_fat_percent)
      SELECT ${u}, date '2022-01-01' + g / 2, 80 + (g % 50) / 10.0, 15 + (g % 30) / 10.0 FROM generate_series(0, ${int(counts.bodyMetrics) - 1}) g`);
    await tx.unsafe(`CREATE TEMP TABLE tc ON COMMIT DROP AS
      SELECT g, gen_random_uuid() AS id FROM generate_series(0, ${int(counts.checkIns) - 1}) g`);
    await tx.unsafe(`INSERT INTO public.daily_check_ins (id, user_id, checked_on, sleep_hours, sleep_quality, session_effort, notes)
      SELECT id, ${u}, date '2022-01-01' + g, 7.5, 4, 6, 'Slept fine, a little tired' FROM tc`);
    await tx.unsafe(`INSERT INTO public.check_in_discomforts (check_in_id, zone, intensity)
      SELECT id, (ARRAY['neck','shoulder','elbow','wrist','upper_back','lower_back','hip','knee','ankle','foot'])[1 + g % 10]::public.discomfort_zone, 1 + g % 5 FROM tc`);
    await tx.unsafe(`INSERT INTO public.health_samples (user_id, type, value, unit, start_at, end_at, source, external_id)
      SELECT ${u}, (ARRAY['heart_rate','steps','active_energy','resting_heart_rate','sleep_minutes'])[1 + g % 5], 60 + g % 120,
             (ARRAY['bpm','count','kcal','bpm','min'])[1 + g % 5], timestamptz '2022-01-01 00:00+00' + g * interval '1 minute',
             timestamptz '2022-01-01 00:01+00' + g * interval '1 minute', 'apple_health', 'hk-' || g
      FROM generate_series(0, ${int(counts.healthSamples) - 1}) g`);
  });
  await admin.unsafe("ANALYZE");
  return id;
}

/** Rows of the person in every table export_my_data reads, the same figure the function compares with 50000 */
async function countRows(id) {
  const [{ n }] = await admin`
    SELECT ((SELECT count(*) FROM public.health_samples WHERE user_id = ${id})
      + (SELECT count(*) FROM public.set_logs t JOIN public.workout_logs l ON l.id = t.workout_log_id WHERE l.user_id = ${id})
      + (SELECT count(*) FROM public.workout_log_prescriptions t JOIN public.workout_logs l ON l.id = t.workout_log_id WHERE l.user_id = ${id})
      + (SELECT count(*) FROM public.workout_logs WHERE user_id = ${id})
      + (SELECT count(*) FROM public.food_logs WHERE user_id = ${id})
      + (SELECT count(*) FROM public.body_metrics WHERE user_id = ${id})
      + (SELECT count(*) FROM public.daily_check_ins WHERE user_id = ${id})
      + (SELECT count(*) FROM public.check_in_discomforts t JOIN public.daily_check_ins c ON c.id = t.check_in_id WHERE c.user_id = ${id})
      + (SELECT count(*) FROM public.one_rep_maxes WHERE user_id = ${id})
      + (SELECT count(*) FROM public.programs WHERE user_id = ${id})
      + (SELECT count(*) FROM public.program_weeks t JOIN public.programs p ON p.id = t.program_id WHERE p.user_id = ${id})
      + (SELECT count(*) FROM public.workouts t JOIN public.program_weeks k ON k.id = t.program_week_id JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = ${id})
      + (SELECT count(*) FROM public.workout_sections t JOIN public.workouts w ON w.id = t.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = ${id})
      + (SELECT count(*) FROM public.workout_exercises t JOIN public.workout_sections s ON s.id = t.section_id JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = ${id})
      + 1)::int AS n`; // + 1 for the profile
  return n;
}

const charged = async (id) =>
  (await admin`SELECT coalesce(max(failures), 0)::int AS n FROM public.auth_attempts WHERE user_id = ${id} AND action = 'export_data'`)[0].n;

/**
 * One call as the signed in person, in its own connection and transaction, like one request of the API. The clock covers
 * only the statement that calls the function, the document is measured with octet_length in the same statement, so
 * nothing big travels to this script (the network and PostgREST are NOT measured).
 */
async function callExport(id, timeout) {
  const conn = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await conn.begin(async (tx) => {
      const claims = JSON.stringify({
        sub: id,
        role: "authenticated",
        amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - 5 }],
      });
      await tx.unsafe("SELECT set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [claims, id]);
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx.unsafe(`SET LOCAL statement_timeout = '${timeout}'`);
      const started = performance.now();
      try {
        const [row] = await tx.unsafe(`SELECT octet_length(d::text) AS bytes, d->>'format' AS format, d->>'reason' AS reason,
          d->>'rows' AS rows, d->>'estimated_bytes' AS estimated FROM (SELECT public.export_my_data() AS d) x`);
        return { ms: performance.now() - started, ...row };
      } catch (error) {
        throw Object.assign(error, { ms: performance.now() - started });
      }
    });
  } catch (error) {
    return { ms: error.ms ?? 0, code: error.code, message: error.message };
  } finally {
    await conn.end({ timeout: 5 });
  }
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const mib = (bytes) => (Number(bytes) / 1048576).toFixed(2);
const created = [];
const table = [];

function describe(r) {
  if (r.code) return `error ${r.code}`;
  if (r.format === "gym-account-export") return "document";
  return `too large (${r.reason})`;
}

async function measure(label, counts, timeout) {
  const id = await seedPerson(counts);
  created.push(id);
  const rows = await countRows(id);
  const runs = [];
  for (let i = 0; i < REPEATS; i++) {
    await admin`DELETE FROM public.auth_attempts WHERE user_id = ${id} AND action = 'export_data'`;
    const r = await callExport(id, timeout);
    r.charged = (await charged(id)) === 1;
    runs.push(r);
  }
  const last = runs[runs.length - 1];
  const hit = runs.some((r) => r.code === "57014");
  const row = {
    label,
    rows,
    health: counts.healthSamples,
    ms: runs.map((r) => Math.round(r.ms)),
    median: Math.round(median(runs.map((r) => r.ms))),
    answer: describe(last),
    docMiB: last.format === "gym-account-export" ? mib(last.bytes) : last.estimated ? `${mib(last.estimated)} est.` : "-",
    timedOut: hit,
    charged: runs.every((r) => r.charged) ? "yes" : runs.some((r) => r.charged) ? "mixed" : "no",
  };
  table.push(row);
  console.log(
    `${label.padEnd(26)} rows ${String(rows).padStart(6)} | ms [${row.ms.join(", ")}] | ${row.answer.padEnd(22)} | doc ${String(row.docMiB).padStart(10)} MiB | 57014: ${hit ? "yes" : "no"} | charged: ${row.charged}`,
  );
  return id;
}

let failed = false;
try {
  await ensureSchema();
  const [{ version }] = await admin`SELECT version()`;
  const [{ shared }] = await admin`SELECT current_setting('shared_buffers') AS shared`;
  console.log(`${version.split(",")[0]} | shared_buffers ${shared} | ${os.cpus()[0]?.model.trim()} x${os.cpus().length} | ${Math.round(os.totalmem() / 2 ** 30)} GiB RAM`);
  console.log(`statement_timeout for the runs: ${TIMEOUT} (assumed value of authenticated on Supabase, confirm it in the dashboard), ${REPEATS} runs per size, counter reset before each run\n`);

  const sizes = [
    ["1k", plan(1000)],
    ["10k", plan(10000)],
    ["25k", plan(25000)],
    ["45k", plan(45000)],
    ["50.5k, measured gate", plan(50500)], // five big tables stay under 50000, the total passes it
    ["52k health only, counted gate", plan(52000, 0.99)], // the five big tables alone pass 50000
    // Other shapes. The 8 MiB estimate stops a mix of big rows near 26k rows, so these look for the slowest document that still fits
    ["sets heavy (1800 logs)", { ...none, logs: 1800, sets: 18000, prescriptions: 10800, weeks: 10, healthSamples: 100 }], // a correlated slug lookup per set
    ["body metrics heavy 40k", { ...none, bodyMetrics: 40000, weeks: 1, healthSamples: 100 }], // many small rows
  ];
  console.log(`Run 1: ${TIMEOUT}`);
  let biggest = null;
  for (const [label, counts] of sizes) {
    const id = await measure(label, counts, TIMEOUT);
    if (label === "45k") biggest = id;
    else await admin`DELETE FROM auth.users WHERE id = ${id}`;
  }

  // Forced timeout in the middle: the account that fits (45k), 50 ms, repeated to see whether it ever charges
  console.log(`\nRun 2: forced ${FORCED_TIMEOUT} on the 45k account, 5 calls in a row, counter reset only once`);
  await admin`DELETE FROM public.auth_attempts WHERE user_id = ${biggest} AND action = 'export_data'`;
  const forced = [];
  for (let i = 0; i < 5; i++) {
    const r = await callExport(biggest, FORCED_TIMEOUT);
    forced.push({ code: r.code ?? "none", ms: Math.round(r.ms), counter: await charged(biggest) });
  }
  console.log(`  ${forced.map((f, i) => `call ${i + 1}: ${f.code} after ${f.ms} ms, counter ${f.counter}/3`).join(" | ")}`);
  const afterForced = await callExport(biggest, TIMEOUT);
  console.log(`  then one call with ${TIMEOUT}: ${describe(afterForced)} in ${Math.round(afterForced.ms)} ms, counter ${await charged(biggest)}/3`);
  console.log("  The route (account/export/route.ts) maps 57014 to 503 { error: 'timeout' } (any other unknown code is 500 failed)");
  await admin`DELETE FROM auth.users WHERE id = ${biggest}`;

  console.log("\n| size | rows | ms per run | median ms | answer | document MiB | 57014 | charged |");
  console.log("|---|---|---|---|---|---|---|---|");
  for (const r of table) console.log(`| ${r.label} | ${r.rows} | ${r.ms.join(" / ")} | ${r.median} | ${r.answer} | ${r.docMiB} | ${r.timedOut ? "yes" : "no"} | ${r.charged} |`);
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  for (const id of created) await admin`DELETE FROM auth.users WHERE id = ${id}`.catch(() => {});
  await admin.end({ timeout: 5 });
}
process.exit(failed ? 1 : 0);
