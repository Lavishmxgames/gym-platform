import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase } from "./testing/person-data";
import { asSession } from "./testing/session";

// Migration 0036, issue 194 (a NEW set cannot be added to a finished workout, ADR 0024) and issue 199 (activate_program and finish_program
// read today from app.profile_today, ADR 0025).

const TAG = "0036_finished_set_inserts_and_program_today";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const uid = (n: number) => `00000000-0000-4000-e360-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
const erin = uid(3);
const denied = /permission denied|row-level security/i;

let old: PGlite; // every migration but 0036
let db: PGlite; // every migration applied
let squat = "";
let session: { workout: string; main: string };

const one = async <T extends object>(sql: string, params: unknown[] = [], on: PGlite = db) => (await on.query<T>(sql, params)).rows[0]!;
const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated", on: PGlite = db) =>
  asUser(on, who, () => on.query<T>(sql, params), role);
const fail = (promise: Promise<unknown>) => promise.then(() => null, (e: unknown) => e as { message: string; code?: string });
const INSERT_SET = "INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, 5, 100) RETURNING id";

async function newSession(on: PGlite, owner: string, name: string) {
  const program = await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, $2, 'manual') RETURNING id", [owner, name], on);
  const week = await one<{ id: string }>("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program.id], on);
  const workout = await one<{ id: string }>("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week.id], on);
  const main = await one<{ id: string }>("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'main', 'strength') RETURNING id", [workout.id], on);
  return { workout: workout.id, main: main.id };
}

async function line(on: PGlite, section: string, position: number) {
  return (await one<{ id: string }>(
    "INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, fixed_kg) VALUES ($1, $2, $3, 3, 5, 5, 'fixed_kg', 100) RETURNING id",
    [section, squat, position],
    on,
  )).id;
}

/** A workout log of the owner. Written as the owner of the database, the policies under test come later */
async function newLog(owner: string, workout: string | null, day: string, on: PGlite = db) {
  return (await one<{ id: string }>("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, $3, now()) RETURNING id", [owner, workout, day], on)).id;
}

const count = async (log: string) => Number((await one<{ n: string }>("SELECT count(*) AS n FROM public.set_logs WHERE workout_log_id = $1", [log])).n);
const finish = (who: string, log: string) => q(who, "SELECT public.finish_workout($1)", [log]);

beforeAll(async () => {
  expect(index, "the migration must stay in the journal").toBe(36);
  old = await createTestDb({ migrations: index });
  db = await createTestDb();
  for (const on of [old, db]) {
    await on.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${erin}', 'e@x.test')`);
  }
  squat = (await one<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).id;
  session = await newSession(db, alice, "new");
});

afterAll(async () => {
  await old.close();
  await db.close();
});

describe("the migration", () => {
  it("has a journal and a snapshot chain that fit (prevId is the id of 0035, the date is later)", () => {
    const dir = new URL("../drizzle/meta/", import.meta.url);
    const read = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { id: string; prevId: string };
    const journal = JSON.parse(readFileSync(new URL("_journal.json", dir), "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    expect(journal.entries[36]).toMatchObject({ idx: 36, tag: TAG });
    expect(journal.entries[36]!.when).toBeGreaterThan(journal.entries[35]!.when);
    expect(journal.entries.length).toBeGreaterThanOrEqual(37);
    expect(read("0036_snapshot.json").prevId).toBe(read("0035_snapshot.json").id);
    expect(read("0036_snapshot.json").id).not.toBe(read("0035_snapshot.json").id);
  });

  it("only adds one function and one trigger and replaces two functions: nothing is dropped, deleted or rewritten", () => {
    const sql = readFileSync(migrationFiles()[index]!, "utf8").replace(/^--.*$/gm, "");
    expect(sql).not.toMatch(/\b(DROP|RENAME|TRUNCATE|ALTER)\b|\bDELETE\s+FROM\b|\bINSERT\s+INTO\b/i);
    expect(sql).not.toMatch(/\bUPDATE\s+\S+\s+SET\b(?![^;]*\bp\.id\b)/i);
    expect(sql.match(/^CREATE FUNCTION /gm)).toHaveLength(1);
    expect(sql.match(/^CREATE OR REPLACE FUNCTION /gm)).toHaveLength(2);
    expect(sql.match(/^CREATE TRIGGER /gm)).toHaveLength(1);
    expect(sql).not.toMatch(/SECURITY DEFINER/i);
  });

  it("changes no row of a database that already has finished workouts with sets, programs and profiles", async () => {
    const oldSquat = (await one<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'", [], old)).id;
    const s = await newSession(old, alice, "before");
    const l = await one<{ id: string }>(
      "INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, fixed_kg) VALUES ($1, $2, 1, 3, 5, 5, 'fixed_kg', 100) RETURNING id",
      [s.main, oldSquat],
      old,
    );
    expect(l.id).toBeTruthy();
    const log = await newLog(alice, s.workout, "2026-10-01", old);
    await old.query(INSERT_SET, [log, oldSquat, 1]);
    await asUser(old, alice, () => old.query("SELECT public.finish_workout($1)", [log]));
    // The gap that 0036 closes: before it, a set could be added to the finished log. The set exists and must survive the migration
    await asUser(old, alice, () => old.query(INSERT_SET, [log, oldSquat, 2]));
    const before = await pictureOfDatabase(old);
    await old.exec(readFileSync(migrationFiles()[index]!, "utf8"));
    expect(await pictureOfDatabase(old)).toEqual(before);
    expect(Number((await one<{ n: string }>("SELECT count(*) AS n FROM public.set_logs WHERE workout_log_id = $1", [log], old)).n)).toBe(2);
  });
});

describe("issue 194: a new set in a finished workout", () => {
  it("lets the owner add sets to an open workout, free or linked to a line of the plan", async () => {
    const l = await line(db, session.main, 1);
    const log = await newLog(alice, session.workout, "2026-11-01");
    expect((await q(alice, INSERT_SET, [log, squat, 1])).rows).toHaveLength(1);
    const linked = await q(
      alice,
      "INSERT INTO public.set_logs (workout_log_id, exercise_id, workout_exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, 2, 5, 100) RETURNING id",
      [log, squat, l],
    );
    expect(linked.rows).toHaveLength(1);
    expect(await count(log)).toBe(2);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [l]);
  });

  it("refuses the owner a new set in a workout finished by finish_workout, with a fixed prefix, and no set is created", async () => {
    const log = await newLog(alice, null, "2026-11-02");
    await q(alice, INSERT_SET, [log, squat, 1]);
    await finish(alice, log);
    const error = await fail(q(alice, INSERT_SET, [log, squat, 2]));
    expect(error).toMatchObject({ message: expect.stringMatching(/^set_of_finished_workout/), code: "55000" });
    expect(await count(log)).toBe(1);
  });

  it("refuses a log whose ended_at was set by a plain update, and a statement with several rows fails as a whole", async () => {
    const log = await newLog(erin, null, "2026-11-03");
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    const rows = "INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 5, 100), ($1, $2, 2, 5, 100)";
    expect(await fail(q(erin, rows, [log, squat]))).toMatchObject({ message: expect.stringMatching(/^set_of_finished_workout/), code: "55000" });
    expect(await count(log)).toBe(0);
  });

  it("refuses a set that comes from INSERT ... SELECT or ON CONFLICT DO NOTHING too", async () => {
    const log = await newLog(erin, null, "2026-11-04");
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    expect(await fail(q(erin, "INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) SELECT $1, $2, g, 5, 100 FROM generate_series(1, 3) g", [log, squat]))).toMatchObject({ code: "55000" });
    expect(await fail(q(erin, `${INSERT_SET.replace(" RETURNING id", "")} ON CONFLICT DO NOTHING`, [log, squat, 1]))).toMatchObject({ code: "55000" });
    expect(await count(log)).toBe(0);
  });

  it("is refused even for the owner of the database, because the trigger belongs to the table", async () => {
    const log = await newLog(erin, null, "2026-11-05");
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    expect(await fail(db.query(INSERT_SET, [log, squat, 1]))).toMatchObject({ code: "55000" });
  });

  it("does not tell another person anything: a set into somebody else's log, finished or open, gets the usual policy error", async () => {
    const open = await newLog(alice, null, "2026-11-06");
    const ended = await newLog(erin, null, "2026-11-06");
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [ended]);
    for (const log of [open, ended]) {
      const error = await fail(q(bob, INSERT_SET, [log, squat, 1]));
      expect(error?.message, log).toMatch(denied);
      expect(error?.message).not.toMatch(/set_of_finished_workout/);
      expect(await count(log)).toBe(0);
    }
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [open]);
  });

  it("does not tell a coach with the training scope anything either, and the coach cannot add a set", async () => {
    const carol = uid(20);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${carol}', 'k@x.test')`);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${carol}'`);
    await db.query("INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ($1, $2, 'accepted', ARRAY['training']::public.coach_scope[])", [carol, bob]);
    const open = await newLog(bob, null, "2026-11-07");
    expect((await fail(q(carol, INSERT_SET, [open, squat, 1])))?.message).toMatch(denied);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [open]);
    const error = await fail(q(carol, INSERT_SET, [open, squat, 1]));
    expect(error?.message).toMatch(denied);
    expect(error?.message).not.toMatch(/set_of_finished_workout/);
    expect(await count(open)).toBe(0);
    await db.query("DELETE FROM public.coach_clients WHERE coach_id = $1", [carol]);
  });

  it("refuses anon, and a forged token whose subject is not the owner", async () => {
    const log = await newLog(alice, null, "2026-11-08");
    expect((await fail(q(null, INSERT_SET, [log, squat, 1], "anon")))?.message).toMatch(denied);
    const forged = await fail(asSession(db, bob, () => db.query(INSERT_SET, [log, squat, 1]), { subClaim: bob }));
    expect(forged?.message).toMatch(denied);
    expect(await count(log)).toBe(0);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
  });

  it("keeps the foreign key and not null answers for a log that does not exist or is missing", async () => {
    const ghost = "00000000-0000-4000-e360-00000000dead";
    const missing = await fail(q(alice, INSERT_SET, [ghost, squat, 1]));
    expect(missing?.message).toMatch(denied);
    const none = await fail(db.query("INSERT INTO public.set_logs (exercise_id, set_number, reps, load_kg) VALUES ($1, 1, 5, 100)", [squat]));
    expect(none?.message).toMatch(/null value|workout_log_id/);
    expect(none?.message).not.toMatch(/set_of_finished_workout/);
    const noFk = await fail(db.query(INSERT_SET, [ghost, squat, 1]));
    expect(noFk?.message).toMatch(/foreign key|violates/i);
  });

  it("still lets the owner finish, delete a set of an open log and discard an open log with sets", async () => {
    const log = await newLog(alice, null, "2026-11-09");
    await q(alice, INSERT_SET, [log, squat, 1]);
    await q(alice, INSERT_SET, [log, squat, 2]);
    expect((await q(alice, "DELETE FROM public.set_logs WHERE workout_log_id = $1 AND set_number = 2 RETURNING id", [log])).rows).toHaveLength(1);
    // A number freed by a delete can be used again while the log is open
    expect((await q(alice, INSERT_SET, [log, squat, 2])).rows).toHaveLength(1);
    expect((await q(alice, "DELETE FROM public.workout_logs WHERE id = $1 AND ended_at IS NULL RETURNING id", [log])).rows).toHaveLength(1);
    expect(await count(log)).toBe(0);
    const next = await newLog(alice, null, "2026-11-10");
    await q(alice, INSERT_SET, [next, squat, 1]);
    await finish(alice, next);
    expect(await count(next)).toBe(1);
  });

  it("does not touch what 0034 left alone: the reps of an existing set of a finished log can still be edited, and delete and move stay refused", async () => {
    const log = await newLog(bob, null, "2026-11-11");
    await q(bob, INSERT_SET, [log, squat, 1]);
    await finish(bob, log);
    expect((await q(bob, "UPDATE public.set_logs SET reps = 6 WHERE workout_log_id = $1 RETURNING id", [log])).rows).toHaveLength(1);
    expect(await fail(q(bob, "DELETE FROM public.set_logs WHERE workout_log_id = $1", [log]))).toMatchObject({ code: "55000" });
  });

  it("lets an account with finished workouts and sets be erased", async () => {
    const carol = uid(30);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${carol}', 'c@x.test')`);
    const done = await newLog(carol, null, "2026-11-01");
    await q(carol, INSERT_SET, [done, squat, 1]);
    await finish(carol, done);
    const open = await newLog(carol, null, "2026-11-02");
    await q(carol, INSERT_SET, [open, squat, 1]);
    await asSession(db, carol, () => db.query("SELECT public.erase_my_account()"));
    expect(await count(done)).toBe(0);
    expect(await count(open)).toBe(0);
  });

  it("locks the log row with FOR SHARE, so finish_workout and an insert cannot run side by side", async () => {
    const def = (await one<{ def: string }>("SELECT pg_get_functiondef('app.refuse_finished_set_insert()'::regprocedure) AS def")).def;
    expect(def).toMatch(/WHERE l\.id = NEW\.workout_log_id FOR SHARE/);
    expect(def).toMatch(/ERRCODE = '55000'/);
  });

  it("holds a share lock on the log row until the end of the transaction, so a finish has to wait for the insert", async () => {
    // PGlite has one connection, so the lock is read from the row (xmax) in the same transaction instead of racing two sessions
    const log = await newLog(erin, null, "2026-11-12");
    const locker = () => one<{ x: string }>("SELECT xmax::text AS x FROM public.workout_logs WHERE id = $1", [log]);
    expect((await locker()).x).toBe("0");
    await db.exec("BEGIN");
    try {
      await asUser(db, erin, () => db.query(INSERT_SET, [log, squat, 1]));
      expect((await locker()).x).not.toBe("0");
    } finally {
      await db.exec("ROLLBACK");
    }
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
  });

  it("is installed enabled on set_logs, invoker, with an empty search path, and closed to anon, authenticated and PUBLIC", async () => {
    const trigger = await one<{ tgenabled: string; tgtype: number }>("SELECT tgenabled, tgtype FROM pg_trigger WHERE tgrelid = 'public.set_logs'::regclass AND tgname = 'set_logs_no_insert_finished'");
    // BEFORE (2) + ROW (1) + INSERT (4)
    expect(trigger).toEqual({ tgenabled: "O", tgtype: 7 });
    const fn = await one<{ prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean; public_can: boolean }>(
      `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
              EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
         FROM pg_proc p WHERE p.oid = 'app.refuse_finished_set_insert()'::regprocedure`,
    );
    expect(fn).toEqual({ prosecdef: false, proconfig: ['search_path=""'], anon: false, authenticated: false, public_can: false });
  });

  it("leaves the three triggers of 0034 and 0016 as they were", async () => {
    const names = (await db.query<{ tgname: string }>("SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.set_logs'::regclass AND NOT tgisinternal ORDER BY 1")).rows.map((r) => r.tgname);
    expect(names).toEqual(expect.arrayContaining(["set_logs_no_delete_finished", "set_logs_no_move_finished", "set_logs_no_insert_finished", "set_logs_snapshot"]));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Issue 199: the same inputs on a database before 0036 and one after it
// ---------------------------------------------------------------------------------------------------------------------

type Outcome = { err: string | null; code: string | null; previous: string | null; row: unknown; finished: unknown };
const offsets = [-16, -15, -14, -13, -1, 0, 1, 89, 90, 91, 92];

/**
 * Everything one person can do with activate_program and finish_program around the edges of the window, written as offsets from the
 * day the database calls "today" for them, so the two databases can be compared even if they run a moment apart.
 */
async function programRun(on: PGlite, who: string, zone: string, effectiveZone: string): Promise<Record<string, Outcome>> {
  const today = (await one<{ d: string }>("SELECT (timezone($1, now()))::date::text AS d", [effectiveZone], on)).d;
  const shift = async (day: string | null, by: number) => (day === null ? null : (await one<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [day, by], on)).d);
  const offsetOf = async (day: string | null) => (day === null ? null : Number((await one<{ n: string }>("SELECT ($1::date - $2::date) AS n", [day, today], on)).n));
  const insert = async (name: string, status = "draft", starts: string | null = null, ends: string | null = null) =>
    (await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, status, starts_on, ends_on) VALUES ($1, $1, $2, $3, $4, $5) RETURNING id", [who, name, status, starts, ends], on)).id;
  const read = async (program: string) => {
    const r = await one<{ status: string; starts_on: string | null; ends_on: string | null }>("SELECT status, starts_on::text, ends_on::text FROM public.programs WHERE id = $1", [program], on);
    return { status: r.status, starts: await offsetOf(r.starts_on), ends: await offsetOf(r.ends_on) };
  };
  const out: Record<string, Outcome> = {};
  for (const by of offsets) {
    // An active program that is replaced, and a draft that is activated: the old one is finished by the new start date
    const previous = await insert(`active ${by}`, "active", await shift(today, -30));
    const draft = await insert(`draft ${by}`);
    const start = (await shift(today, by))!;
    const result = await fail(q(who, "SELECT public.activate_program($1::uuid, $2::date) AS p", [draft, start], "authenticated", on));
    let returned: string | null = null;
    if (result === null) returned = (await one<{ p: string | null }>("SELECT (SELECT p.id FROM public.programs p WHERE p.id = $1 AND p.status = 'finished') AS p", [previous], on)).p === previous ? "previous" : null;
    const finished = result === null ? await fail(q(who, "SELECT public.finish_program($1::uuid)", [draft], "authenticated", on)) : null;
    out[`activate ${by}`] = {
      err: result ? result.message.split(":")[0]! : null,
      code: result?.code ?? null,
      previous: returned,
      row: { draft: await read(draft), previous: await read(previous) },
      finished: finished === null ? await read(draft) : finished.message,
    };
    await on.query("DELETE FROM public.programs WHERE user_id = $1", [who]);
  }
  // Finishing: a draft without dates, an active one that starts in the future and one that already ended, and a program of nobody
  const dated = [
    ["draft", "draft", null, null],
    ["future", "active", await shift(today, 5), null],
    ["past", "active", await shift(today, -20), await shift(today, -3)],
  ] as const;
  for (const [name, status, starts, ends] of dated) {
    const id = await insert(name, status, starts, ends);
    const err = await fail(q(who, "SELECT public.finish_program($1::uuid)", [id], "authenticated", on));
    out[`finish ${name}`] = { err: err?.message ?? null, code: err?.code ?? null, previous: null, row: await read(id), finished: null };
    await on.query("DELETE FROM public.programs WHERE id = $1", [id]);
  }
  const missing = await fail(q(who, "SELECT public.finish_program($1::uuid)", ["00000000-0000-4000-e360-00000000beef"], "authenticated", on));
  out["finish missing"] = { err: missing?.message ?? null, code: missing?.code ?? null, previous: null, row: null, finished: null };
  return out;
}

describe("issue 199: activate_program and finish_program read today from app.profile_today", () => {
  let pre: PGlite; // every migration but 0036, shared by the cases (each uses its own person)
  let upgraded: PGlite; // a second one, migrated in place at the end to prove CREATE OR REPLACE keeps what was there
  // stored = what the profile holds, effective = the zone both expressions must use. Canonical names first, then zones read as UTC
  const cases: { stored: string; effective: string; note: string }[] = [
    { stored: "UTC", effective: "UTC", note: "utc" },
    { stored: "Pacific/Kiritimati", effective: "Pacific/Kiritimati", note: "UTC+14" },
    { stored: "Etc/GMT+12", effective: "Etc/GMT+12", note: "UTC-12" },
    { stored: "America/New_York", effective: "America/New_York", note: "dst zone" },
    { stored: "Pacific/Auckland", effective: "Pacific/Auckland", note: "southern dst zone" },
    { stored: "Asia/Kolkata", effective: "Asia/Kolkata", note: "half hour offset" },
    { stored: "Asia/Kathmandu", effective: "Asia/Kathmandu", note: "45 minute offset" },
    { stored: "CET", effective: "CET", note: "a zone file that is an abbreviation" },
    { stored: "Etc/UTC", effective: "Etc/UTC", note: "alias of utc" },
    { stored: "Mars/Olympus_Mons", effective: "UTC", note: "invalid, read as UTC" },
    { stored: "", effective: "UTC", note: "empty, read as UTC" },
    { stored: "+01:00", effective: "UTC", note: "an offset is not a name" },
    { stored: "Europe/Madrid; DROP TABLE public.programs", effective: "UTC", note: "hostile text, read as UTC" },
  ];

  beforeAll(async () => {
    pre = await createTestDb({ migrations: index });
    upgraded = await createTestDb({ migrations: index });
  });

  afterAll(async () => {
    await pre.close();
    await upgraded.close();
  });

  for (const [n, c] of cases.entries()) {
    it(`gives the same answers before and after for ${c.note} (${JSON.stringify(c.stored)})`, async () => {
      const who = uid(100 + n);
      const before = pre;
      {
        for (const on of [before, db]) {
          await on.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [who, `z${n}@x.test`]);
          // An invalid zone can only exist as data from before 0035: the trigger refuses it, so it is switched off for this one row
          await on.exec("ALTER TABLE public.profiles DISABLE TRIGGER profiles_normalize_time_zone");
          await on.query("UPDATE public.profiles SET timezone = $1 WHERE id = $2", [c.stored, who]);
          await on.exec("ALTER TABLE public.profiles ENABLE TRIGGER profiles_normalize_time_zone");
        }
        const was = await programRun(before, who, c.stored, c.effective);
        const now = await programRun(db, who, c.stored, c.effective);
        expect(now).toEqual(was);
        // And the answer is the rule itself: the window is 14 days back to 90 days ahead of today in the effective zone
        for (const by of offsets) {
          const inside = by >= -14 && by <= 90;
          expect(now[`activate ${by}`]!.err, `offset ${by}`).toBe(inside ? null : "start_out_of_window");
          expect(now[`activate ${by}`]!.code).toBe(inside ? null : "23514");
        }
      }
    });
  }

  it("differs only where it should: a zone stored in other capitalization is now read as the real zone, not as UTC", async () => {
    // Data from before 0035. The old expression compared names with = and read UTC; app.profile_today reads the zone the person meant.
    // UTC+14 and UTC-12 are 26 hours apart, so at least one of them is on another date than UTC at any moment
    const lower = [
      { who: uid(200), stored: "pacific/kiritimati", real: "Pacific/Kiritimati" },
      { who: uid(201), stored: "etc/gmt+12", real: "Etc/GMT+12" },
    ];
    const before = pre;
    {
      let differs = 0;
      for (const [n, z] of lower.entries()) {
        for (const on of [before, db]) {
          await on.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [z.who, `l${n}@x.test`]);
          await on.exec("ALTER TABLE public.profiles DISABLE TRIGGER profiles_normalize_time_zone");
          await on.query("UPDATE public.profiles SET timezone = $1 WHERE id = $2", [z.stored, z.who]);
          await on.exec("ALTER TABLE public.profiles ENABLE TRIGGER profiles_normalize_time_zone");
        }
        // After: the window is the one of the real zone
        const now = await programRun(db, z.who, z.stored, z.real);
        for (const by of offsets) expect(now[`activate ${by}`]!.err === null, `after ${by}`).toBe(by >= -14 && by <= 90);
        // Before: the window was the one of UTC
        const was = await programRun(before, z.who, z.stored, "UTC");
        for (const by of offsets) expect(was[`activate ${by}`]!.err === null, `before ${by}`).toBe(by >= -14 && by <= 90);
        const utc = (await one<{ d: string }>("SELECT (timezone('UTC', now()))::date::text AS d")).d;
        const real = (await one<{ d: string }>("SELECT (timezone($1, now()))::date::text AS d", [z.real])).d;
        if (utc !== real) differs += 1;
      }
      expect(differs).toBeGreaterThanOrEqual(1);
    }
  });

  it("pins the other known difference: a legacy posix/ name was accepted by the old expression, the new one reads UTC", async () => {
    // Data from before 0035 (the trigger refuses it now). The old expression found the exact name in pg_timezone_names; app.canonical_time_zone refuses posix/ and right/
    const who = uid(240);
    const zone = "posix/Pacific/Kiritimati";
    for (const on of [pre, db]) {
      await on.query("INSERT INTO auth.users (id, email) VALUES ($1, 'px@x.test')", [who]);
      await on.exec("ALTER TABLE public.profiles DISABLE TRIGGER profiles_normalize_time_zone");
      await on.query("UPDATE public.profiles SET timezone = $1 WHERE id = $2", [zone, who]);
      await on.exec("ALTER TABLE public.profiles ENABLE TRIGGER profiles_normalize_time_zone");
    }
    const known = await one<{ n: string }>("SELECT count(*) AS n FROM pg_catalog.pg_timezone_names WHERE name = $1", [zone], pre);
    // After: UTC, the window is the one of UTC
    const now = await programRun(db, who, zone, "UTC");
    for (const by of offsets) expect(now[`activate ${by}`]!.err === null, `after ${by}`).toBe(by >= -14 && by <= 90);
    // PGlite ships zone files without the posix/ copies (known.n is 0), so the old expression reads UTC here too and the two agree. A real
    // PostgreSQL lists posix/ names in pg_timezone_names, so there the old expression read the zone: that is the documented difference (audit D of the header)
    // and it is the only reason the case cannot be pinned as a before and after pair in this engine. What is pinned: the new answer is UTC.
    expect([0, 1]).toContain(Number(known.n));
    const was = await programRun(pre, who, zone, Number(known.n) === 1 ? zone : "UTC");
    for (const by of offsets) expect(was[`activate ${by}`]!.err === null, `before ${by}`).toBe(by >= -14 && by <= 90);
    expect(await one<{ d: string }>("SELECT app.profile_today($1)::text AS d", [who])).toEqual({ d: (await one<{ d: string }>("SELECT (timezone('UTC', now()))::date::text AS d")).d });
  });

  it("is the same date as app.profile_today for the person, in the window edge: the day after tomorrow in UTC+14 is inside, the day before the window is not", async () => {
    const who = uid(210);
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, 'e@x.test')", [who]);
    await db.query("UPDATE public.profiles SET timezone = 'Pacific/Kiritimati' WHERE id = $1", [who]);
    const today = (await asUser(db, who, () => one<{ d: string }>("SELECT app.profile_today($1)::text AS d", [who]))).d;
    const edge = async (by: number) => (await one<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [today, by])).d;
    const draft = (await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name) VALUES ($1, $1, 'edge') RETURNING id", [who])).id;
    expect(await fail(q(who, "SELECT public.activate_program($1::uuid, $2::date)", [draft, await edge(91)]))).toMatchObject({ message: expect.stringMatching(/^start_out_of_window/) });
    expect(await fail(q(who, "SELECT public.activate_program($1::uuid, $2::date)", [draft, await edge(-15)]))).toMatchObject({ message: expect.stringMatching(/^start_out_of_window/) });
    expect(await fail(q(who, "SELECT public.activate_program($1::uuid, $2::date)", [draft, await edge(90)]))).toBeNull();
    // finish_program sets ends_on to today of the person, never before the start
    await q(who, "SELECT public.finish_program($1::uuid)", [draft]);
    const end = await one<{ ends_on: string }>("SELECT ends_on::text FROM public.programs WHERE id = $1", [draft]);
    expect(end.ends_on).toBe(await edge(90));
  });

  it("keeps every check and error of 0026", async () => {
    const who = uid(220);
    const other = uid(221);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${who}', 'w@x.test'), ('${other}', 'o@x.test')`);
    const mine = (await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name) VALUES ($1, $1, 'm') RETURNING id", [who])).id;
    const theirs = (await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name) VALUES ($1, $1, 't') RETURNING id", [other])).id;
    const today = (await one<{ d: string }>("SELECT (timezone('UTC', now()))::date::text AS d")).d;
    const activate = (program: string | null, day: string | null) => fail(q(who, "SELECT public.activate_program($1::uuid, $2::date)", [program, day]));
    expect(await activate(null, today)).toMatchObject({ code: "23514", message: expect.stringMatching(/^invalid_input/) });
    expect(await activate(mine, null)).toMatchObject({ code: "23514", message: expect.stringMatching(/^invalid_input/) });
    expect(await activate(theirs, today)).toMatchObject({ code: "P0002", message: "program_not_found" });
    expect(await fail(q(who, "SELECT public.finish_program($1::uuid)", [null]))).toMatchObject({ code: "23514", message: expect.stringMatching(/^invalid_input/) });
    expect(await fail(q(who, "SELECT public.finish_program($1::uuid)", [theirs]))).toMatchObject({ code: "P0002" });
    // Not signed in
    expect(await fail(q(null, "SELECT public.activate_program($1::uuid, $2::date)", [mine, today], "authenticated"))).toMatchObject({ code: "42501" });
    expect(await fail(q(null, "SELECT public.finish_program($1::uuid)", [mine], "authenticated"))).toMatchObject({ code: "42501" });
    // A finished program cannot be activated, finishing twice changes nothing, an active one can move its start date
    await db.query("UPDATE public.programs SET status = 'finished', ends_on = $2 WHERE id = $1", [mine, today]);
    expect(await activate(mine, today)).toMatchObject({ code: "23514", message: expect.stringMatching(/^program_finished/) });
    await q(who, "SELECT public.finish_program($1::uuid)", [mine]);
    expect((await one<{ ends_on: string }>("SELECT ends_on::text FROM public.programs WHERE id = $1", [mine])).ends_on).toBe(today);
  });

  it("keeps the signature, SECURITY DEFINER since 0045, the empty search path and the grants: anon and PUBLIC no, authenticated yes", async () => {
    const rows = (
      await db.query<{ fn: string; prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean; public_can: boolean; src: string }>(
        `SELECT p.proname AS fn, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
                EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can,
                pg_get_functiondef(p.oid) AS src
           FROM pg_proc p WHERE p.oid IN ('public.activate_program(uuid, date)'::regprocedure, 'public.finish_program(uuid)'::regprocedure) ORDER BY 1`,
      )
    ).rows;
    expect(rows.map((row) => ({ fn: row.fn, prosecdef: row.prosecdef, proconfig: row.proconfig, anon: row.anon, authenticated: row.authenticated, public_can: row.public_can }))).toEqual([
      { fn: "activate_program", prosecdef: true, proconfig: ['search_path=""'], anon: false, authenticated: true, public_can: false },
      { fn: "finish_program", prosecdef: true, proconfig: ['search_path=""'], anon: false, authenticated: true, public_can: false },
    ]);
    for (const row of rows) {
      expect(row.src, row.fn).toContain("v_today := app.profile_today(v_user)");
      expect(row.src, row.fn).not.toContain("pg_timezone_names");
    }
    const anon = await fail(q(null, "SELECT public.finish_program($1::uuid)", [uid(1)], "anon"));
    expect(anon?.message).toMatch(denied);
  });

  it("gives the same behaviour on the old database after the migration is applied on top of it (CREATE OR REPLACE keeps the grants)", async () => {
    const who = uid(230);
    await upgraded.exec(`INSERT INTO auth.users (id, email) VALUES ('${who}', 'u@x.test')`);
    await upgraded.exec(`UPDATE public.profiles SET timezone = 'Asia/Kolkata' WHERE id = '${who}'`);
    const was = await programRun(upgraded, who, "Asia/Kolkata", "Asia/Kolkata");
    await upgraded.exec(readFileSync(migrationFiles()[index]!, "utf8"));
    const now = await programRun(upgraded, who, "Asia/Kolkata", "Asia/Kolkata");
    expect(now).toEqual(was);
    const grants = await upgraded.query<{ authenticated: boolean; anon: boolean }>(
      "SELECT has_function_privilege('authenticated', 'public.activate_program(uuid, date)', 'EXECUTE') AS authenticated, has_function_privilege('anon', 'public.activate_program(uuid, date)', 'EXECUTE') AS anon",
    );
    expect(grants.rows[0]).toEqual({ authenticated: true, anon: false });
  });
});
