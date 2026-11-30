import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pictureOfDatabase, seedPerson } from "./testing/person-data";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

// Migration 0044 (issue 325, ADR 0035): the database limits the day of a workout log. Never after today in the time zone of the person,
// back to the start of the routine for a session of a routine that has started, else today or yesterday. A finished log keeps its day.

const TAG = "0044_workout_log_day_window";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const uid = (n: number) => `00000000-0000-4000-e440-${String(n).padStart(12, "0")}`;

let db: PGlite; // every migration applied
let squat = "";

const one = async <T extends object>(sql: string, params: unknown[] = [], on: PGlite = db) => (await on.query<T>(sql, params)).rows[0]!;
const fail = (promise: Promise<unknown>) => promise.then(() => null, (e: unknown) => e as { message: string; code?: string });
const today = async (zone = "UTC") => (await one<{ d: string }>("SELECT (timezone($1, now()))::date::text AS d", [zone])).d;
const shift = async (day: string, days: number) => (await one<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [day, days])).d;
const ago = async (days: number) => shift(await today(), -days);
const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asUser(db, who, () => db.query<T>(sql, params), role);

const outside = { code: "23514", message: expect.stringMatching(/^performed_on_out_of_window:/) };
const frozen = { code: "55000", message: expect.stringMatching(/^date_of_finished_workout:/) };
const rls = { message: expect.stringMatching(/row-level security|permission denied/i) };

let people = 0;
async function person(zone = "UTC"): Promise<string> {
  const id = uid(++people);
  await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [id, `d${people}@x.test`]);
  await db.query("UPDATE public.profiles SET timezone = $1 WHERE id = $2", [zone, id]);
  return id;
}

type Routine = { program: string; workout: string; line: string };
/** A program of the owner with one gym session of one line, 80 percent of the 1RM */
async function routine(owner: string, startsOn: string | null, status: "draft" | "active" | "finished" = "active"): Promise<Routine> {
  const program = (await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, status, starts_on) VALUES ($1, $1, 'p', $2, $3) RETURNING id", [owner, status, startsOn])).id;
  const week = (await one<{ id: string }>("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program])).id;
  const workout = (await one<{ id: string }>("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week])).id;
  const section = (await one<{ id: string }>("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'main', 'strength') RETURNING id", [workout])).id;
  const line = (await one<{ id: string }>(
    "INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, percent_1rm) VALUES ($1, $2, 1, 3, 5, 5, 'percent_1rm', 80) RETURNING id",
    [section, squat],
  )).id;
  return { program, workout, line };
}

/** What the person sends through the API */
const insert = async (who: string, workout: string | null, day: string, open = true) =>
  (await q<{ id: string }>(
    who,
    `INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at, ended_at) VALUES ($1, $2, $3, now(), ${open ? "NULL" : "now()"}) RETURNING id`,
    [who, workout, day],
  )).rows[0]!.id;

/** Written by the owner of the database, the way a row older than the rule looks */
const stored = async (owner: string, workout: string | null, day: string, on: PGlite = db) =>
  (await one<{ id: string }>("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, $3, now()) RETURNING id", [owner, workout, day], on)).id;

const row = (id: string) => one<{ performed_on: string; workout_id: string | null; ended: boolean; notes: string | null }>(
  "SELECT performed_on::text, workout_id, ended_at IS NOT NULL AS ended, notes FROM public.workout_logs WHERE id = $1",
  [id],
);
const finish = (who: string, log: string) => q(who, "SELECT public.finish_workout($1)", [log]);
const remove = (log: string) => db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
const setDay = (who: string, log: string, day: string) => q(who, "UPDATE public.workout_logs SET performed_on = $2 WHERE id = $1 RETURNING id", [log, day]);
const relink = (who: string, log: string, workout: string | null) => q(who, "UPDATE public.workout_logs SET workout_id = $2 WHERE id = $1 RETURNING id", [log, workout]);

beforeAll(async () => {
  expect(index, "the migration must stay in the journal").toBe(44);
  db = await createTestDb();
  squat = (await one<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).id;
});

afterAll(async () => {
  await db.close();
});

describe("a new log of a session of a routine", () => {
  it("accepts every day from the start of the routine to today, and refuses the day before and tomorrow", async () => {
    const who = await person();
    const r = await routine(who, await ago(30));
    for (const day of [await ago(30), await ago(12), await ago(1), await ago(0)]) {
      const log = await insert(who, r.workout, day);
      expect((await row(log)).performed_on).toBe(day);
      await remove(log);
    }
    expect(await fail(insert(who, r.workout, await ago(31)))).toMatchObject(outside);
    expect(await fail(insert(who, r.workout, await ago(-1)))).toMatchObject(outside);
    expect(await fail(insert(who, r.workout, "2000-01-01", false))).toMatchObject(outside);
    expect((await db.query("SELECT 1 FROM public.workout_logs WHERE user_id = $1", [who])).rows).toHaveLength(0);
  });

  it("allows the past days of a finished routine too", async () => {
    const who = await person();
    const r = await routine(who, await ago(40), "finished");
    await expect(insert(who, r.workout, await ago(35))).resolves.toBeTruthy();
  });

  it("gives only today and yesterday to a draft, a routine without a start and a routine that has not started", async () => {
    const cases: [string | null, "draft" | "active"][] = [
      [await ago(30), "draft"],
      [null, "active"],
      [null, "draft"],
      [await ago(-7), "active"],
      [await ago(0), "active"],
    ];
    for (const [startsOn, status] of cases) {
      const who = await person();
      const r = await routine(who, startsOn, status);
      for (const day of [await ago(0), await ago(1)]) await remove(await insert(who, r.workout, day));
      expect(await fail(insert(who, r.workout, await ago(2))), `${startsOn} ${status}`).toMatchObject(outside);
      expect(await fail(insert(who, r.workout, await ago(-1))), `${startsOn} ${status}`).toMatchObject(outside);
    }
  });
});

describe("a new free log", () => {
  it("is today or yesterday, never the future or further back", async () => {
    const who = await person();
    for (const day of [await ago(0), await ago(1)]) await remove(await insert(who, null, day));
    expect(await fail(insert(who, null, await ago(2)))).toMatchObject(outside);
    expect(await fail(insert(who, null, await ago(-1)))).toMatchObject(outside);
  });
});

describe("today is the day in the time zone of the profile", () => {
  for (const zone of ["Pacific/Kiritimati", "Etc/GMT+12", "Europe/Madrid"]) {
    it(`${zone}: today is accepted and tomorrow is refused, whatever the date of the database`, async () => {
      const who = await person(zone);
      const local = await today(zone);
      await remove(await insert(who, null, local));
      expect(await fail(insert(who, null, await shift(local, 1)))).toMatchObject(outside);
      expect(await fail(insert(who, null, await shift(local, -2)))).toMatchObject(outside);
    });
  }
});

describe("changing a log through the API", () => {
  it("keeps the day of an open log inside the same limits", async () => {
    const who = await person();
    const r = await routine(who, await ago(10));
    const log = await insert(who, r.workout, await ago(0));
    expect((await setDay(who, log, await ago(10))).rows).toHaveLength(1);
    expect(await fail(setDay(who, log, await ago(11)))).toMatchObject(outside);
    expect(await fail(setDay(who, log, await ago(-1)))).toMatchObject(outside);
    expect((await row(log)).performed_on).toBe(await ago(10));
  });

  it("checks the day again when an open log moves to another session, and a free log that gets a session", async () => {
    const who = await person();
    const old = await routine(who, await ago(30), "finished");
    const recent = await routine(who, await ago(3));
    const log = await insert(who, old.workout, await ago(20));
    expect(await fail(relink(who, log, recent.workout))).toMatchObject(outside);
    expect((await row(log)).workout_id).toBe(old.workout);
    // Unlinking keeps the day that was already accepted
    expect((await relink(who, log, null)).rows).toHaveLength(1);
    expect((await row(log)).performed_on).toBe(await ago(20));
    expect(await fail(relink(who, log, recent.workout))).toMatchObject(outside);
    // As a free log its day cannot move further back or ahead
    expect(await fail(setDay(who, log, await ago(25)))).toMatchObject(outside);
    expect((await relink(who, log, old.workout)).rows).toHaveLength(1);
  });

  it("never changes the day of a finished log, nor the session it belongs to", async () => {
    const who = await person();
    const r = await routine(who, await ago(10));
    const other = await routine(who, await ago(20), "finished");
    const log = await insert(who, r.workout, await ago(5));
    await finish(who, log);
    for (const day of [await ago(4), await ago(0), await ago(-1)]) expect(await fail(setDay(who, log, day))).toMatchObject(frozen);
    expect(await fail(q(who, "UPDATE public.workout_logs SET performed_on = $2, ended_at = NULL WHERE id = $1", [log, await ago(4)]))).toBeTruthy();
    expect(await fail(relink(who, log, other.workout))).toMatchObject(frozen);
    expect(await row(log)).toMatchObject({ performed_on: await ago(5), workout_id: r.workout, ended: true });
    // An update that leaves the day as it is stays possible
    expect((await setDay(who, log, await ago(5))).rows).toHaveLength(1);
  });

  it("refuses a date change sent together with the end of an open log when the day is out of the limits", async () => {
    const who = await person();
    const log = await insert(who, null, await ago(0));
    expect(await fail(q(who, "UPDATE public.workout_logs SET performed_on = $2, ended_at = now() WHERE id = $1", [log, await ago(9)]))).toMatchObject(outside);
  });
});

describe("rows that already exist", () => {
  it("are not checked again: a log older than the rule can still get sets, be annotated and be finished", async () => {
    const who = await person();
    const log = await stored(who, null, "2020-01-01");
    await q(who, "INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 5, 100)", [log, squat]);
    await q(who, "UPDATE public.workout_logs SET notes = 'n' WHERE id = $1", [log]);
    await finish(who, log);
    expect(await row(log)).toMatchObject({ performed_on: "2020-01-01", ended: true, notes: "n" });
  });

  it("stay as they are when the start of the program moves later, and the open one can still be finished", async () => {
    const who = await person();
    const r = await routine(who, await ago(20));
    const done = await insert(who, r.workout, await ago(18));
    await finish(who, done);
    const open = await insert(who, r.workout, await ago(15));
    // Written as the owner of the database: a person moves a start only through activate_program (0045)
    await db.query("UPDATE public.programs SET starts_on = $2 WHERE id = $1", [r.program, await ago(0)]);
    await finish(who, open);
    expect((await row(done)).performed_on).toBe(await ago(18));
    expect(await row(open)).toMatchObject({ performed_on: await ago(15), ended: true });
    expect(await fail(insert(who, r.workout, await ago(15)))).toMatchObject(outside);
  });

  it("keep their day when the routine is deleted and the link is cleared by the foreign key", async () => {
    const who = await person();
    const r = await routine(who, await ago(20));
    const log = await insert(who, r.workout, await ago(18));
    await finish(who, log);
    expect((await q(who, "DELETE FROM public.programs WHERE id = $1 RETURNING id", [r.program])).rows).toHaveLength(1);
    expect(await row(log)).toMatchObject({ performed_on: await ago(18), workout_id: null, ended: true });
  });

  it("can be written by the owner of the database, who is not bound by the policies either", async () => {
    const who = await person();
    await expect(stored(who, null, "2001-02-03")).resolves.toBeTruthy();
  });
});

describe("row level security stays in charge of who writes", () => {
  it("does not let a person log for somebody else, nor borrow the start of another routine", async () => {
    const owner = await person();
    const stranger = await person();
    const r = await routine(owner, await ago(30));
    const forOwner = async (day: string) => fail(q(stranger, "INSERT INTO public.workout_logs (user_id, workout_id, performed_on) VALUES ($1, $2, $3)", [owner, r.workout, day]));
    expect(await forOwner(await ago(0))).toMatchObject(rls);
    expect(await forOwner(await ago(20))).toBeTruthy();
    expect(await fail(insert(stranger, r.workout, await ago(0)))).toMatchObject(rls);
    expect(await fail(insert(stranger, r.workout, await ago(20)))).toMatchObject(outside);
    const log = await insert(owner, r.workout, await ago(20));
    expect((await setDay(stranger, log, await ago(19))).rows).toHaveLength(0);
    expect(await fail(q(null, "INSERT INTO public.workout_logs (user_id, performed_on) VALUES ($1, $2)", [owner, await ago(0)], "anon"))).toMatchObject(rls);
    expect((await db.query("SELECT 1 FROM public.workout_logs WHERE user_id = $1", [owner])).rows).toHaveLength(1);
  });
});

describe("the one rep max of a past log", () => {
  it("is the one of the day of the log, not a later one", async () => {
    const who = await person();
    const r = await routine(who, await ago(30));
    for (const [value, day] of [[100, await ago(25)], [140, await ago(2)]] as const) {
      await q(who, "INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on, source) VALUES ($1, $2, $3, $4, 'test')", [who, squat, value, day]);
    }
    const log = await insert(who, r.workout, await ago(10));
    await finish(who, log);
    const copy = await one<{ max: string; load: string }>("SELECT one_rep_max_kg AS max, prescribed_load_kg AS load FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log]);
    expect({ max: Number(copy.max), load: Number(copy.load) }).toEqual({ max: 100, load: 80 });
  });
});

describe("code that the trigger does not bind", () => {
  // Inside a SECURITY DEFINER function of the owner of the database row level security is not active, so the trigger lets everything
  // through. This reads every function of the database: a new one that writes workout_logs must come here and be looked at. It reads the
  // source text, so a statement put together at run time (dynamic SQL) would not be seen.
  const WRITES = String.raw`(insert\s+into|update|merge\s+into)\s+(only\s+)?("?public"?\.)?"?workout_logs"?\y`;

  it("has one function that writes workout logs: finish_workout, an invoker that writes the end only", async () => {
    const { rows } = await db.query<{ fn: string; definer: boolean; body: string }>(
      `SELECT n.nspname || '.' || p.proname AS fn, p.prosecdef AS definer, pg_get_functiondef(p.oid) AS body
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND p.prokind IN ('f', 'p') AND pg_get_functiondef(p.oid) ~* $1 ORDER BY 1`,
      [WRITES],
    );
    expect(rows.map(({ fn, definer }) => ({ fn, definer }))).toEqual([{ fn: "public.finish_workout", definer: false }]);
    const writes = [...rows[0]!.body.matchAll(/UPDATE\s+public\.workout_logs\s+SET\s+([\s\S]*?)\s+WHERE/gi)].map((match) => match[1]!);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatch(/^ended_at = /);
    expect(writes[0]).not.toMatch(/performed_on|workout_id/);
  });

  it("would see a definer function that writes the day", async () => {
    await db.exec("CREATE FUNCTION app.probe_day() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ UPDATE public.workout_logs SET performed_on = performed_on $$");
    try {
      const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM pg_proc p WHERE p.proname = 'probe_day' AND pg_get_functiondef(p.oid) ~* $1", [WRITES]);
      expect(rows[0]!.n).toBe(1);
    } finally {
      await db.exec("DROP FUNCTION app.probe_day()");
    }
  });
});

describe("the migration file", () => {
  const sql = () => readFileSync(migrationFiles()[index]!, "utf8");
  /** The statements written as comments under a title of the header, with the comment marks removed */
  const block = (from: string, to: string) => {
    const lines = sql().split("\n");
    const start = lines.findIndex((line) => line.startsWith(`-- ${from}`));
    const end = lines.findIndex((line, i) => i > start && line.startsWith(`-- ${to}`));
    expect(start, from).toBeGreaterThanOrEqual(0);
    expect(end, to).toBeGreaterThan(start);
    return lines.slice(start + 1, end);
  };

  it("has a journal and a snapshot chain that fit (prevId is the id of 0043, the date is later)", () => {
    const dir = new URL("../drizzle/meta/", import.meta.url);
    const read = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { id: string; prevId: string };
    const journal = JSON.parse(readFileSync(new URL("_journal.json", dir), "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    expect(journal.entries[44]).toMatchObject({ idx: 44, tag: TAG });
    expect(journal.entries[44]!.when).toBeGreaterThan(journal.entries[43]!.when);
    expect(read("0044_snapshot.json").prevId).toBe(read("0043_snapshot.json").id);
  });

  it("changes no row on a database with logs that break the new rule, and every audit query and the rollback of the header run", async () => {
    const old = await createTestDb({ migrations: index });
    try {
      const who = uid(900);
      await old.query("INSERT INTO auth.users (id, email) VALUES ($1, 'old@x.test')", [who]);
      await seedPerson(old, who, "upgrade");
      const program = (await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, status, starts_on) VALUES ($1, $1, 'late', 'finished', '2026-06-01') RETURNING id", [who], old)).id;
      const week = (await one<{ id: string }>("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program], old)).id;
      const workout = (await one<{ id: string }>("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week], old)).id;
      await old.query("UPDATE public.workout_logs SET ended_at = now() WHERE ended_at IS NULL");
      // One before the start of its routine and one in the future
      await old.query("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, ended_at) VALUES ($1, $2, '2026-05-01', now())", [who, workout]);
      await old.query("INSERT INTO public.workout_logs (user_id, performed_on) VALUES ($1, '2099-01-01')", [who]);

      const audits = async (lines: string[]) => {
        const text = lines.map((line) => line.replace(/^--\s*/, "")).filter((line) => !line.startsWith("--")).join("\n");
        const queries = text.split(";").map((query) => query.trim()).filter((query) => query.startsWith("SELECT"));
        const results = [];
        for (const query of queries) results.push((await old.query<Record<string, unknown>>(query)).rows);
        return results;
      };
      const picture = await pictureOfDatabase(old);
      const was = await audits(block("AUDIT BEFORE APPLYING", "AUDIT AFTER APPLYING"));
      expect(was).toHaveLength(4);
      expect(was[0]).toEqual([{ triggers: 0, functions: 0 }]);
      expect(was[1]).toEqual([{ after_today: 1 }]);
      expect(was[2]).toEqual([{ open_before_start: 0, finished_before_start: 1 }]);

      await old.exec(sql());
      expect(await pictureOfDatabase(old)).toEqual(picture);
      const now = await audits(block("AUDIT AFTER APPLYING", "REHEARSAL"));
      expect(now).toHaveLength(5);
      expect(now[0]).toEqual([{ tgenabled: "O" }]);
      expect(now[1]).toEqual([{ definer: false, proconfig: ['search_path=""'], anon_can: false, authenticated_can: false, public_can: false }]);
      expect(now.slice(2)).toEqual(was.slice(1));

      const rollback = block("ROLLBACK", "DEPLOY ORDER").map((line) => line.replace(/^--\s*/, "")).filter((line) => line.startsWith("DROP"));
      expect(rollback).toHaveLength(2);
      await old.exec(rollback.join("\n"));
      expect((await old.query("SELECT 1 FROM pg_proc WHERE proname = 'check_workout_log_day'")).rows).toHaveLength(0);
    } finally {
      await old.close();
    }
  });
});
