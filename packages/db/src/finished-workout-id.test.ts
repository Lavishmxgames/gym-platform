import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

// The id of a finished workout is fixed in the database (issue 342, ADR 0024 addendum, migration 0047). The same writes run on the
// database before the migration, to show what could be changed, and after it. Fictitious data only.

const TAG = "0047_finished_workout_id";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));

const id = (n: number) => `00000000-0000-4000-b470-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const other = id(900);
const frozen = { code: "55000", message: expect.stringMatching(/^id_of_finished_workout:/) };

let db: PGlite;
let before: PGlite;

const as = (who: string, sql: string, params: unknown[] = [], on: PGlite = db) => asUser(on, who, () => on.query<{ id: string }>(sql, params));
const fail = (promise: Promise<unknown>) => promise.then(() => undefined, (error: { code?: string; message: string }) => error);
const insert = async (sql: string, params: unknown[], on: PGlite) => (await on.query<{ id: string }>(`${sql} RETURNING id`, params)).rows[0]!.id;

/** A session of a routine of the person, written by the owner of the database */
const session = async (on: PGlite) => {
  const program = await insert("INSERT INTO public.programs (user_id, created_by, name) VALUES ($1, $1, 'p')", [alice], on);
  const week = await insert("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1)", [program], on);
  const workout = await insert("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't')", [week], on);
  const section = await insert("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'main', 'strength')", [workout], on);
  const exercise = (await on.query<{ id: string }>("SELECT id FROM public.exercises LIMIT 1")).rows[0]!.id;
  await on.query("INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, fixed_kg) VALUES ($1, $2, 1, 3, 5, 5, 'fixed_kg', 100)", [section, exercise]);
  return { program, workout };
};
/** A log written by the owner of the database. A set is added while it is open, and finish_workout copies the prescription of its session */
const log = async ({ finished = true, set = false, workout = null as string | null, on = db } = {}) => {
  // Only one open workout per person: the one left by an earlier case is removed
  await on.query("DELETE FROM public.workout_logs WHERE user_id = $1 AND ended_at IS NULL", [alice]);
  const logId = await insert("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, current_date, now() - interval '1 hour')", [alice, workout], on);
  if (set) {
    const exercise = (await on.query<{ id: string }>("SELECT id FROM public.exercises LIMIT 1")).rows[0]!.id;
    await on.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps) VALUES ($1, $2, 1, 5)", [logId, exercise]);
  }
  if (finished) await as(alice, "SELECT public.finish_workout($1::uuid)", [logId], on);
  return logId;
};
const exists = async (logId: string, on: PGlite = db) => (await on.query("SELECT 1 FROM public.workout_logs WHERE id = $1", [logId])).rows.length === 1;
const rename = (who: string, from: string, to: string = other, on: PGlite = db) => as(who, "UPDATE public.workout_logs SET id = $2 WHERE id = $1 RETURNING id", [from, to], on);
const freeUp = (on: PGlite) => on.query("DELETE FROM public.workout_logs WHERE id = $1", [other]);

beforeAll(async () => {
  db = await createTestDb();
  before = await createTestDb({ migrations: index });
  for (const on of [db, before]) await on.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
});

afterAll(async () => {
  await db.close();
  await before.close();
});

describe("a finished workout before the migration", () => {
  it("let its owner change the id when nothing points at it", async () => {
    await freeUp(before);
    const mine = await log({ on: before });
    expect((await rename(alice, mine, other, before)).rows).toEqual([{ id: other }]);
    expect(await exists(mine, before)).toBe(false);
  });

  it.each([
    ["sets", { set: true }],
    ["a copy of the prescription", { withSession: true }],
  ])("already kept the id when it had %s", async (_name, options: { set?: boolean; withSession?: boolean }) => {
    await freeUp(before);
    const workout = options.withSession ? (await session(before)).workout : null;
    const mine = await log({ set: options.set ?? false, workout, on: before });
    expect(await fail(rename(alice, mine, other, before))).toMatchObject({ code: "23503" });
    expect(await exists(mine, before)).toBe(true);
  });
});

describe("a finished workout after the migration", () => {
  it.each([
    ["nothing pointing at it", {}],
    ["sets", { set: true }],
    ["a copy of the prescription", { withSession: true }],
  ])("refuses a new id with %s and keeps the row", async (_name, options: { set?: boolean; withSession?: boolean }) => {
    const workout = options.withSession ? (await session(db)).workout : null;
    const mine = await log({ set: options.set ?? false, workout });
    expect(await fail(rename(alice, mine))).toMatchObject(frozen);
    expect(await exists(mine)).toBe(true);
    expect(await exists(other)).toBe(false);
  });

  it("refuses the same change through an upsert", async () => {
    const mine = await log();
    const upsert = "INSERT INTO public.workout_logs (id, user_id, performed_on) VALUES ($1, $2, current_date) ON CONFLICT (id) DO UPDATE SET id = $3";
    expect(await fail(as(alice, upsert, [mine, alice, other]))).toMatchObject(frozen);
  });

  it.each(["ended_at = NULL", "notes = 'n'"])("refuses a new id written together with %s", async (extra) => {
    const mine = await log();
    expect(await fail(as(alice, `UPDATE public.workout_logs SET id = $2, ${extra} WHERE id = $1`, [mine, other]))).toMatchObject(frozen);
    expect(await exists(mine)).toBe(true);
  });

  it("accepts the same id written again", async () => {
    const mine = await log();
    expect((await rename(alice, mine, mine)).rows).toHaveLength(1);
  });

  it("changes nothing for another person", async () => {
    const mine = await log();
    expect((await rename(bob, mine)).rows).toHaveLength(0);
    expect(await exists(mine)).toBe(true);
  });

  it("does not bind the owner of the database", async () => {
    await freeUp(db);
    const mine = await log();
    expect((await db.query("UPDATE public.workout_logs SET id = $2 WHERE id = $1 RETURNING id", [mine, other])).rows).toHaveLength(1);
    await freeUp(db);
  });

  it("leaves the id of an open workout as it was before", async () => {
    await freeUp(db);
    const mine = await log({ finished: false });
    expect((await rename(alice, mine)).rows).toHaveLength(1);
    await freeUp(db);
  });

  it("still lets a routine be deleted", async () => {
    const { program, workout } = await session(db);
    const mine = await log({ set: true, workout });
    expect((await as(alice, "DELETE FROM public.programs WHERE id = $1 RETURNING id", [program])).rows).toHaveLength(1);
    expect((await db.query("SELECT workout_id FROM public.workout_logs WHERE id = $1", [mine])).rows).toEqual([{ workout_id: null }]);
  });

  // Last: it removes the account the other cases use
  it("still lets an account with finished workouts be erased", async () => {
    const { workout } = await session(db);
    const mine = await log({ set: true, workout });
    await db.query("DELETE FROM auth.users WHERE id = $1", [alice]);
    expect(await exists(mine)).toBe(false);
  });
});

describe("the migration file", () => {
  const sql = () => readFileSync(migrationFiles()[index]!, "utf8");

  it("is in the journal right after 0046", () => {
    expect(index).toBe(47);
  });

  it("creates an invoker function closed to everybody", async () => {
    const { rows } = await db.query(
      `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated
         FROM pg_proc p WHERE p.oid = 'app.check_finished_workout_id()'::regprocedure`,
    );
    expect(rows).toEqual([{ prosecdef: false, proconfig: ['search_path=""'], anon: false, authenticated: false }]);
  });

  it("keeps the rows stored before, and its rollback opens the id again", async () => {
    const old = await createTestDb({ migrations: index });
    try {
      await old.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
      const mine = await log({ on: old });
      await old.exec(sql());
      expect(await exists(mine, old)).toBe(true);
      const lines = sql().split("\n");
      const start = lines.findIndex((line) => line.startsWith("-- ROLLBACK"));
      const end = lines.findIndex((line, i) => i > start && line.startsWith("-- DEPLOY ORDER"));
      const rollback = lines.slice(start + 1, end).filter((line) => /^--\s+DROP /.test(line)).map((line) => line.replace(/^--\s+/, ""));
      expect(rollback).toHaveLength(2);
      await old.exec(rollback.join("\n"));
      expect((await rename(alice, mine, other, old)).rows).toHaveLength(1);
    } finally {
      await old.close();
    }
  });
});
