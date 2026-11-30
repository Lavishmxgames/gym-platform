import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

// The times of a finished workout are fixed in the database (issue 337, ADR 0024 addendum, migration 0046). The same writes run on the
// database before the migration, to show what could be changed, and after it. Fictitious data only.

const TAG = "0046_finished_workout_times";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));

const id = (n: number) => `00000000-0000-4000-b460-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const frozen = { code: "55000", message: expect.stringMatching(/^times_of_finished_workout:/) };
const started = "2026-03-01T10:00:00Z";
const ended = "2026-03-01T11:00:00Z";

let db: PGlite;
let before: PGlite;

const as = (who: string, sql: string, params: unknown[] = [], on: PGlite = db) => asUser(on, who, () => on.query<{ id: string }>(sql, params));
const fail = (promise: Promise<unknown>) => promise.then(() => undefined, (error: { code?: string; message: string }) => error);
/** Written by the owner of the database */
const log = async (finished: boolean, on: PGlite = db, workout: string | null = null) => {
  // Only one open workout per person: the one left by an earlier case is removed
  await on.query("DELETE FROM public.workout_logs WHERE user_id = $1 AND ended_at IS NULL", [alice]);
  return (await on.query<{ id: string }>(
    "INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at, ended_at) VALUES ($1, $2, '2026-03-01', $3, $4) RETURNING id",
    [alice, workout, started, finished ? ended : null],
  )).rows[0]!.id;
};
const row = async (logId: string, on: PGlite = db) =>
  (await on.query<{ started: boolean; ended: boolean | null; notes: string | null; effort: number | null; workout_id: string | null }>(
    "SELECT started_at = $2 AS started, ended_at = $3 AS ended, notes, perceived_effort AS effort, workout_id FROM public.workout_logs WHERE id = $1",
    [logId, started, ended],
  )).rows[0];
const update = (set: string) => `UPDATE public.workout_logs SET ${set} WHERE id = $1 RETURNING id`;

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
  it.each([
    "started_at = '2020-01-01T00:00:00Z'",
    "started_at = NULL",
    "ended_at = '2030-01-01T00:00:00Z'",
    "notes = 'n'",
    "perceived_effort = 7",
  ])("let its owner write %s", async (set) => {
    const mine = await log(true, before);
    expect((await as(alice, update(set), [mine], before)).rows).toHaveLength(1);
  });

  it("already kept the day and could not be reopened", async () => {
    const mine = await log(true, before);
    expect(await fail(as(alice, update("performed_on = '2026-02-28'"), [mine], before))).toMatchObject({ code: "55000" });
    expect(await fail(as(alice, update("ended_at = NULL"), [mine], before))).toMatchObject({ code: "55000" });
  });
});

describe("a finished workout after the migration", () => {
  it.each([
    "started_at = '2020-01-01T00:00:00Z'",
    "started_at = NULL",
    "ended_at = '2030-01-01T00:00:00Z'",
    "started_at = '2026-03-01T10:00:01Z', notes = 'n'",
  ])("refuses %s and keeps the row", async (set) => {
    const mine = await log(true);
    expect(await fail(as(alice, update(set), [mine]))).toMatchObject(frozen);
    expect(await row(mine)).toMatchObject({ started: true, ended: true, notes: null });
  });

  it("refuses the same change through an upsert", async () => {
    const mine = await log(true);
    const upsert = "INSERT INTO public.workout_logs (id, user_id, performed_on) VALUES ($1, $2, '2026-03-01') ON CONFLICT (id) DO UPDATE SET started_at = now()";
    // The insert of the upsert is judged first by the day of 0044, so the day is one it accepts
    await expect(as(alice, upsert.replace("'2026-03-01'", "current_date"), [mine, alice])).rejects.toMatchObject(frozen);
  });

  it("keeps the error of a reopening", async () => {
    const mine = await log(true);
    expect(await fail(as(alice, update("ended_at = NULL"), [mine]))).toMatchObject({ code: "55000", message: "a finished workout cannot be reopened" });
  });

  it("accepts the same times written again, notes and effort", async () => {
    const mine = await log(true);
    expect((await as(alice, update(`started_at = '${started}', ended_at = '${ended}', notes = 'n', perceived_effort = 7`), [mine])).rows).toHaveLength(1);
    expect(await row(mine)).toMatchObject({ started: true, ended: true, notes: "n", effort: 7 });
  });

  it("changes nothing for another person", async () => {
    const mine = await log(true);
    expect((await as(bob, update("started_at = now()"), [mine])).rows).toHaveLength(0);
    expect(await row(mine)).toMatchObject({ started: true });
  });

  it("does not bind the owner of the database", async () => {
    const mine = await log(true);
    expect((await db.query(update("started_at = '2020-01-01T00:00:00Z'"), [mine])).rows).toHaveLength(1);
  });

  it("keeps its times when its routine is deleted and the link is cleared", async () => {
    const program = (await as(alice, "INSERT INTO public.programs (user_id, created_by, name) VALUES ($1, $1, 'p') RETURNING id", [alice])).rows[0]!.id;
    const week = (await as(alice, "INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program])).rows[0]!.id;
    const workout = (await as(alice, "INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week])).rows[0]!.id;
    const mine = await log(true, db, workout);
    expect((await as(alice, "DELETE FROM public.programs WHERE id = $1 RETURNING id", [program])).rows).toHaveLength(1);
    expect(await row(mine)).toMatchObject({ started: true, ended: true, workout_id: null });
  });
});

describe("an open workout after the migration", () => {
  it("keeps its times writable and is finished by finish_workout", async () => {
    const mine = await log(false);
    expect((await as(alice, update("started_at = '2026-03-01T09:00:00Z'"), [mine])).rows).toHaveLength(1);
    await as(alice, "SELECT public.finish_workout($1::uuid)", [mine]);
    expect(await fail(as(alice, update("ended_at = now() + interval '1 hour'"), [mine]))).toMatchObject(frozen);
  });
});

describe("the migration file", () => {
  const sql = () => readFileSync(migrationFiles()[index]!, "utf8");

  it("is in the journal right after 0045", () => {
    expect(index).toBe(46);
  });

  it("creates an invoker function closed to everybody", async () => {
    const { rows } = await db.query(
      `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated
         FROM pg_proc p WHERE p.oid = 'app.check_finished_workout_times()'::regprocedure`,
    );
    expect(rows).toEqual([{ prosecdef: false, proconfig: ['search_path=""'], anon: false, authenticated: false }]);
  });

  it("keeps the rows stored before, and its rollback opens the times again", async () => {
    const old = await createTestDb({ migrations: index });
    try {
      await old.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
      const mine = await log(true, old);
      await old.exec(sql());
      expect(await row(mine, old)).toMatchObject({ started: true, ended: true });
      const lines = sql().split("\n");
      const start = lines.findIndex((line) => line.startsWith("-- ROLLBACK"));
      const end = lines.findIndex((line, i) => i > start && line.startsWith("-- DEPLOY ORDER"));
      const rollback = lines.slice(start + 1, end).filter((line) => /^--\s+DROP /.test(line)).map((line) => line.replace(/^--\s+/, ""));
      expect(rollback).toHaveLength(2);
      await old.exec(rollback.join("\n"));
      expect((await as(alice, update("started_at = now() - interval '9000 days'"), [mine], old)).rows).toHaveLength(1);
    } finally {
      await old.close();
    }
  });
});
