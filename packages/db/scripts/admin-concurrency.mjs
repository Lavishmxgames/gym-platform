/* global console, process, setTimeout */
// Two admins acting at the same time on a REAL PostgreSQL (issue 105, ADR 0011).
// PGlite has a single connection, so it cannot show the advisory lock `gym.admin_changes` at work. This script opens two
// real connections, holds the first transaction open with pg_sleep after it took the lock, starts the second one 300 ms
// later and checks that the database never ends with zero admins.
//
// LOCAL ONLY. It refuses any host that is not localhost or 127.0.0.1, and it deletes every row of auth.users between
// scenarios. Use an empty throwaway database, never a Supabase project.
//   Add --without-lock for the negative control (see below).
//
//   CONCURRENCY_DATABASE_URL=postgres://postgres@localhost:54329/postgres node packages/db/scripts/admin-concurrency.mjs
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
const HOLD_MS = 1500; // how long the first transaction keeps the lock after its call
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

async function makeUsers(roles) {
  const users = [];
  for (const role of roles) {
    const id = randomUUID();
    await admin`INSERT INTO auth.users (id, email) VALUES (${id}, ${`${id}@x.test`})`;
    if (role !== "user") await admin`UPDATE public.profiles SET role = ${role} WHERE id = ${id}`;
    users.push(id);
  }
  return users;
}

async function reset() {
  await admin`DELETE FROM auth.users`;
}

const adminCount = async () => (await admin`SELECT count(*)::int AS n FROM public.profiles WHERE role = 'admin'`)[0].n;
const profileExists = async (id) => (await admin`SELECT 1 FROM public.profiles WHERE id = ${id}`).length === 1;
const authUserExists = async (id) => (await admin`SELECT 1 FROM auth.users WHERE id = ${id}`).length === 1;

/**
 * One call as a signed in person, in its own connection and transaction. After the call succeeds the transaction stays
 * open for `hold` ms (pg_sleep inside it), so the advisory lock is held while the other session tries.
 */
async function action({ who, sql, params = [], hold = 0, delay = 0 }) {
  await sleep(delay);
  const conn = postgres(url, { max: 1, onnotice: () => {} });
  const started = Date.now();
  try {
    await conn.begin(async (tx) => {
      const claims = JSON.stringify({
        sub: who,
        role: "authenticated",
        // set_role needs a second factor (migration 0051, ADR 0041)
        aal: "aal2",
        amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - 5 }],
      });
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

/** The first call holds the lock, the second starts START_GAP_MS later and has to wait for it */
async function overlap(first, second) {
  const [r1, r2] = await Promise.all([action({ ...first, hold: HOLD_MS }), action({ ...second, delay: START_GAP_MS })]);
  return [r1, r2];
}

const setRole = (who, target, role) => ({ who, sql: "SELECT app.set_role($1::uuid, $2::public.role)", params: [target, role] });
const erase = (who) => ({ who, sql: "SELECT public.erase_my_account()" });

const describeResult = (r) => (r.ok ? `ok (${r.ms} ms)` : `${r.code} "${r.message}" (${r.ms} ms)`);
// The second session must have been blocked by the lock for about HOLD_MS minus the gap, otherwise nothing overlapped
const waited = (r) => r.ms >= HOLD_MS - START_GAP_MS - 400;

const scenarios = [
  {
    name: "a. two admins demote each other at once (app.set_role)",
    async run(i) {
      const [a, b] = await makeUsers(["admin", "admin"]);
      // Alternate who goes first so neither order is lucky
      const [x, y] = i % 2 === 0 ? [a, b] : [b, a];
      const [r1, r2] = await overlap(setRole(x, y, "user"), setRole(y, x, "user"));
      const n = await adminCount();
      const problems = [];
      if (!r1.ok) problems.push("the first call failed");
      if (r2.ok || r2.code !== "55000" && r2.code !== "42501") problems.push("the second call should fail with 55000 (or 42501 when it already lost its admin role)");
      if (r2.ok === false && r2.code === "55000" && !/there must always be an admin/.test(r2.message)) problems.push("wrong message");
      if (!waited(r2)) problems.push("the second call did not wait for the lock");
      if (n < 1) problems.push("ZERO ADMINS");
      return { r1, r2, admins: n, problems };
    },
  },
  {
    name: "b. two admins erase their own account at once (erase_my_account)",
    async run(i) {
      const [a, b] = await makeUsers(["admin", "admin"]);
      const [x, y] = i % 2 === 0 ? [a, b] : [b, a];
      const [r1, r2] = await overlap(erase(x), erase(y));
      const n = await adminCount();
      const problems = [];
      if (!r1.ok) problems.push("the first call failed");
      if (r2.ok || r2.code !== "55000" || !/cannot erase the last admin/.test(r2.message)) problems.push("the second call should fail with 55000 cannot erase the last admin");
      if (!waited(r2)) problems.push("the second call did not wait for the lock");
      if (n < 1) problems.push("ZERO ADMINS");
      if (await authUserExists(x)) problems.push("the first erased account is still there");
      if (!(await authUserExists(y)) || !(await profileExists(y))) problems.push("the refused account lost data");
      return { r1, r2, admins: n, problems };
    },
  },
  {
    name: "c. A demotes B while B erases their own account (mixed)",
    async run(i) {
      const [a, b] = await makeUsers(["admin", "admin"]);
      const demote = setRole(a, b, "user");
      const del = erase(b);
      // Alternate which of the two holds the lock first
      const [r1, r2] = i % 2 === 0 ? await overlap(demote, del) : (await overlap(del, demote)).reverse();
      const n = await adminCount();
      const problems = [];
      if (n < 1) problems.push("ZERO ADMINS");
      if ((await adminCount()) >= 1 && !(await profileExists(a))) problems.push("A disappeared");
      // Either order is fine, a clean refusal is allowed, an unexpected error is not
      const allowed = new Set(["P0002", "55000", "42501"]);
      for (const [label, r] of [["demote", r1], ["erase", r2]]) if (!r.ok && !allowed.has(r.code)) problems.push(`${label} failed with an unexpected ${r.code}`);
      return { r1: { ...r1, label: "A demotes B" }, r2: { ...r2, label: "B erases" }, admins: n, problems };
    },
  },
  {
    name: "d. control: three admins, two concurrent actions both succeed",
    async run(i) {
      const [a, b, c] = await makeUsers(["admin", "admin", "admin"]);
      // Two variants, alternating: A and B erase at once, or A demotes B while C demotes A
      const [r1, r2] = i % 2 === 0 ? await overlap(erase(a), erase(b)) : await overlap(setRole(a, b, "user"), setRole(c, a, "user"));
      const n = await adminCount();
      const problems = [];
      if (!r1.ok || !r2.ok) problems.push("both calls should succeed with three admins");
      if (n !== 1) problems.push(`exactly one admin should remain, found ${n}`);
      if (!waited(r2)) problems.push("the second call did not wait for the lock");
      return { r1, r2, admins: n, problems };
    },
  },
  {
    name: "e. the same person erases twice at once (double click)",
    async run() {
      const [a, u] = await makeUsers(["admin", "user"]);
      const [r1, r2] = await overlap(erase(u), erase(u));
      const problems = [];
      if (!r1.ok) problems.push("the first call failed");
      if (r2.ok || r2.code !== "P0002") problems.push("the second call should fail with P0002 account not found");
      if (!waited(r2)) problems.push("the second call did not wait for the lock");
      if (await authUserExists(u)) problems.push("auth.users row is still there");
      if (await profileExists(u)) problems.push("half state: the profile is still there");
      const [{ n }] = await admin`SELECT count(*)::int AS n FROM public.role_audit WHERE target_user_id = ${u} OR actor_user_id = ${u}`;
      if (n !== 0) problems.push("role_audit still names the erased person");
      if (!(await profileExists(a))) problems.push("another account was touched");
      return { r1, r2, admins: await adminCount(), problems };
    },
  },
];

const WITHOUT_LOCK = process.argv.includes("--without-lock");
const LOCKED_FUNCTIONS = ["app.set_role(uuid, public.role)", "public.erase_my_account()"];
const originals = [];

// Negative control: local database only (the host guard above already ran). Takes the real definitions with
// pg_get_functiondef, drops the advisory lock line and installs the copies. No migration file is touched, and the
// originals are put back at the end.
async function removeLock() {
  for (const fn of LOCKED_FUNCTIONS) {
    const [{ def }] = await admin.unsafe(`SELECT pg_get_functiondef('${fn}'::regprocedure) AS def`);
    const stripped = def.split(String.fromCharCode(10)).filter((line) => !line.includes("pg_advisory_xact_lock")).join(String.fromCharCode(10));
    if (stripped === def) throw new Error(`No advisory lock line found in ${fn}`);
    originals.push(def);
    await admin.unsafe(stripped);
  }
  console.log("CONTROL: advisory lock removed from app.set_role and erase_my_account (local copies, restored at the end)");
}

let failed = 0;
let zeroRuns = 0;
let totalRuns = 0;
try {
  await refuseNonEmpty(); // before the schema is touched: a database with accounts is refused untouched
  await ensureSchema();
  if (WITHOUT_LOCK) await removeLock();
  for (const scenario of WITHOUT_LOCK ? scenarios.slice(0, 3) : scenarios) {
    console.log(`
${scenario.name}`);
    let scenarioFailed = false;
    for (let i = 0; i < REPETITIONS; i++) {
      await reset();
      const result = await scenario.run(i);
      const zero = result.admins < 1;
      if (zero) zeroRuns++;
      totalRuns++;
      const status = WITHOUT_LOCK ? (zero ? "ZERO ADMINS" : "kept an admin") : result.problems.length === 0 ? "PASS" : "FAIL";
      if (!WITHOUT_LOCK && status === "FAIL") scenarioFailed = true;
      const labels = (r, fallback) => `${r.label ?? fallback}: ${describeResult(r)}`;
      console.log(`  run ${i + 1}/${REPETITIONS} ${status} | ${labels(result.r1, "first")} | ${labels(result.r2, "second")} | admins left: ${result.admins}${!WITHOUT_LOCK && result.problems.length ? ` | ${result.problems.join("; ")}` : ""}`);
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
  const ok = zeroRuns > 0;
  console.log(ok ? `
CONTROL OK: sin el candado se llegó a cero admins (${zeroRuns} de ${totalRuns} repeticiones)` : `
CONTROL FAILED: sin el candado nunca se llegó a cero admins en ${totalRuns} repeticiones, the scenarios prove nothing`);
  process.exit(ok ? 0 : 1);
}
console.log(`
${failed === 0 ? "PASS" : "FAIL"}: ${scenarios.length - failed}/${scenarios.length} scenarios, ${REPETITIONS} runs each`);
process.exit(failed === 0 ? 0 : 1);
