import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase } from "./testing/person-data";
import { asSession } from "./testing/session";

// Migration 0034: issue 181 (a set of a finished workout is not deleted), issue 182 (the prescription copy keeps the rest of the line)
// and issue 158 (discarding a workout log, proved against the real policies and roles, not a mocked client).

const TAG = "0034_finished_sets_and_prescription_rest";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const uid = (n: number) => `00000000-0000-4000-e340-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
const erin = uid(3);
const denied = /permission denied|row-level security/i;

let old: PGlite; // a database as it was right before the migration, with a finished workout
let db: PGlite; // every migration applied
let before: Record<string, string[]>;
let migrated: Record<string, string[]>;
let oldLog = "";
let squat = "";
let session: { workout: string; main: string };

const one = async <T extends object>(sql: string, params: unknown[] = [], on: PGlite = db) => (await on.query<T>(sql, params)).rows[0]!;
const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asUser(db, who, () => db.query<T>(sql, params), role);

async function newSession(on: PGlite, owner: string, name: string) {
  const program = await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, $2, 'manual') RETURNING id", [owner, name], on);
  const week = await one<{ id: string }>("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program.id], on);
  const workout = await one<{ id: string }>("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week.id], on);
  const main = await one<{ id: string }>("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'main', 'strength') RETURNING id", [workout.id], on);
  return { workout: workout.id, main: main.id };
}

async function line(on: PGlite, section: string, position: number, values: Record<string, string | number | null> = {}) {
  const all = { sets: 3, reps_min: 5, reps_max: 5, load_type: "fixed_kg", fixed_kg: 100, ...values };
  const columns = ["section_id", "exercise_id", "position", ...Object.keys(all)];
  const params = [section, squat, position, ...Object.values(all)];
  return (await one<{ id: string }>(`INSERT INTO public.workout_exercises (${columns.join(", ")}) VALUES (${params.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, params, on)).id;
}

/** A workout log of the owner. Written as the owner of the database, the policies under test come later */
async function newLog(owner: string, workout: string | null, day: string) {
  const log = await one<{ id: string }>(
    "INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, $3, now()) RETURNING id",
    [owner, workout, day],
  );
  return log.id;
}

async function addSets(log: string, count: number) {
  for (let n = 1; n <= count; n += 1) {
    await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, 5, 100)", [log, squat, n]);
  }
}

const finish = (who: string, log: string) => q(who, "SELECT public.finish_workout($1)", [log]);
const count = async (table: string, log: string, column = "workout_log_id") =>
  Number((await one<{ n: string }>(`SELECT count(*) AS n FROM public.${table} WHERE ${column} = $1`, [log])).n);

beforeAll(async () => {
  expect(index, "the migration must stay in the journal").toBe(34);
  old = await createTestDb({ migrations: index });
  await old.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
  squat = (await one<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'", [], old)).id;
  const s = await newSession(old, alice, "old");
  await line(old, s.main, 1, { rest_seconds: 120 });
  oldLog = (await one<{ id: string }>("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, '2026-10-01', now()) RETURNING id", [alice, s.workout], old)).id;
  await asUser(old, alice, () => old.query("SELECT public.finish_workout($1)", [oldLog]));
  before = await pictureOfDatabase(old);
  await old.exec(readFileSync(migrationFiles()[index]!, "utf8"));
  migrated = await pictureOfDatabase(old);

  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${erin}', 'e@x.test')`);
  squat = (await one<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).id;
  session = await newSession(db, alice, "new");
});

afterAll(async () => {
  await old.close();
  await db.close();
});

describe("the migration", () => {
  it("has a journal and a snapshot chain that fit (prevId is the id of 0033, the date is later)", () => {
    const dir = new URL("../drizzle/meta/", import.meta.url);
    const read = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { id: string; prevId: string };
    const journal = JSON.parse(readFileSync(new URL("_journal.json", dir), "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    expect(journal.entries[34]).toMatchObject({ idx: 34, tag: TAG });
    expect(journal.entries[34]!.when).toBeGreaterThan(journal.entries[33]!.when);
    expect(read("0034_snapshot.json").prevId).toBe(read("0033_snapshot.json").id);
    expect(read("0034_snapshot.json").id).not.toBe(read("0033_snapshot.json").id);
  });

  it("changes no row on a database with a finished workout, and the old copy gets null in the new column", async () => {
    expect(before.workout_log_prescriptions).toHaveLength(1);
    for (const table of Object.keys(before)) {
      const strip = (rows: string[]) =>
        rows
          .map((row) => {
            const parsed = JSON.parse(row) as Record<string, unknown>;
            if (table === "workout_log_prescriptions") delete parsed.rest_seconds;
            return JSON.stringify(parsed);
          })
          .sort();
      expect(strip(migrated[table]!), table).toEqual(strip(before[table]!));
    }
    const copy = await one<{ rest_seconds: number | null }>("SELECT rest_seconds FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [oldLog], old);
    expect(copy.rest_seconds).toBeNull();
  });

  it("does not backfill from the live line: the old copy stays null although the line has a rest", async () => {
    const live = await one<{ rest_seconds: number }>("SELECT e.rest_seconds FROM public.workout_exercises e JOIN public.workout_log_prescriptions p ON p.workout_exercise_id = e.id WHERE p.workout_log_id = $1", [oldLog], old);
    expect(live.rest_seconds).toBe(120);
    expect((await one<{ rest_seconds: number | null }>("SELECT rest_seconds FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [oldLog], old)).rest_seconds).toBeNull();
  });

  it("only adds, replaces one function and tightens one policy: nothing is dropped, deleted or rewritten", () => {
    const sql = readFileSync(migrationFiles()[index]!, "utf8").replace(/^--.*$/gm, "");
    expect(sql).not.toMatch(/\b(DROP|RENAME|TRUNCATE)\b|\bDELETE\s+FROM\b|\bUPDATE\s+\S+\s+SET\b/i);
    expect(sql.match(/^CREATE FUNCTION /gm)).toHaveLength(1);
    expect(sql.match(/^CREATE OR REPLACE FUNCTION /gm)).toHaveLength(1);
    expect(sql.match(/^ALTER POLICY /gm)).toHaveLength(1);
  });

  it("keeps both trigger functions invoker, with an empty search path, closed to anon, authenticated and PUBLIC", async () => {
    const rows = (
      await db.query<{ fn: string; prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean; public_can: boolean }>(
        `SELECT p.proname AS fn, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
                EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
           FROM pg_proc p WHERE p.oid IN ('app.refuse_finished_set_delete()'::regprocedure, 'app.fill_log_prescription()'::regprocedure) ORDER BY 1`,
      )
    ).rows;
    expect(rows).toEqual([
      { fn: "fill_log_prescription", prosecdef: false, proconfig: ['search_path=""'], anon: false, authenticated: false, public_can: false },
      { fn: "refuse_finished_set_delete", prosecdef: false, proconfig: ['search_path=""'], anon: false, authenticated: false, public_can: false },
    ]);
  });

  it("locks the log rows it reads with FOR SHARE, in id order, so finish_workout and a delete or move cannot run side by side", async () => {
    const def = (await one<{ def: string }>("SELECT pg_get_functiondef('app.refuse_finished_set_delete()'::regprocedure) AS def")).def;
    expect(def).toMatch(/ORDER BY l\.id FOR SHARE/);
  });

  it("keeps in fill_log_prescription the lock on the exercise, the second read of the line and the group columns of 0033", async () => {
    const def = (await one<{ def: string }>("SELECT pg_get_functiondef('app.fill_log_prescription()'::regprocedure) AS def")).def;
    expect(def.match(/FROM public\.exercises x WHERE x\.id = v_line\.exercise_id FOR KEY SHARE/g)).toHaveLength(1);
    expect(def.match(/FROM public\.workout_exercises e\s+JOIN public\.workout_sections s/g)).toHaveLength(2);
    for (const column of ["group_label", "group_position", "group_rounds", "group_rest_seconds", "prescription_text", "unit_text", "equipment", "bar_kg"]) {
      expect(def, column).toContain(`NEW.${column} :=`);
    }
    expect(def).toContain("NEW.rest_seconds := v_line.rest_seconds");
  });
});

describe("issue 182: the rest of the line in the prescription copy", () => {
  it("copies the rest of each line when the workout is finished, zero and missing included", async () => {
    const two = await line(db, session.main, 1, { rest_seconds: 90 });
    const none = await line(db, session.main, 2, { rest_seconds: null });
    const zero = await line(db, session.main, 3, { rest_seconds: 0 });
    const top = await line(db, session.main, 4, { rest_seconds: 7200 });
    const log = await newLog(alice, session.workout, "2026-11-02");
    await finish(alice, log);
    const rows = (await db.query<{ id: string; rest_seconds: number | null }>("SELECT workout_exercise_id AS id, rest_seconds FROM public.workout_log_prescriptions WHERE workout_log_id = $1 ORDER BY line_order", [log])).rows;
    expect(rows).toEqual([
      { id: two, rest_seconds: 90 },
      { id: none, rest_seconds: null },
      { id: zero, rest_seconds: 0 },
      { id: top, rest_seconds: 7200 },
    ]);
    await db.query("DELETE FROM public.workout_exercises WHERE id = ANY($1)", [[two, none, zero, top]]);
  });

  it("is frozen: changing or removing the line afterwards does not change the copy", async () => {
    const one90 = await line(db, session.main, 1, { rest_seconds: 90 });
    const log = await newLog(alice, session.workout, "2026-11-03");
    await finish(alice, log);
    await db.query("UPDATE public.workout_exercises SET rest_seconds = 30 WHERE id = $1", [one90]);
    expect((await one<{ rest_seconds: number }>("SELECT rest_seconds FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log])).rest_seconds).toBe(90);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [one90]);
    expect((await one<{ rest_seconds: number }>("SELECT rest_seconds FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log])).rest_seconds).toBe(90);
  });

  it("does not let a person write the column: no insert grant, no update, a forged value is refused", async () => {
    const l = await line(db, session.main, 1, { rest_seconds: 45 });
    const log = await newLog(alice, session.workout, "2026-11-04");
    await expect(q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id, rest_seconds) VALUES ($1, $2, 999)", [log, l])).rejects.toThrow(denied);
    // The permitted insert names only the line, and the trigger fills the rest from it
    await q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, l]);
    expect((await one<{ rest_seconds: number }>("SELECT rest_seconds FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log])).rest_seconds).toBe(45);
    await expect(q(alice, "UPDATE public.workout_log_prescriptions SET rest_seconds = 1 WHERE workout_log_id = $1", [log])).rejects.toThrow(denied);
    await db.query("DELETE FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log]);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [l]);
  });

  it("has a range check on the column and refuses anon", async () => {
    const check = await one<{ def: string }>("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'workout_log_prescriptions_rest_range'");
    expect(check.def).toMatch(/rest_seconds IS NULL.*rest_seconds >= 0.*rest_seconds <= 7200/);
    await expect(q(null, "SELECT rest_seconds FROM public.workout_log_prescriptions", [], "anon")).rejects.toThrow(denied);
  });

  it("is read only by the owner: the person and a coach with the training scope see only what the policies allow", async () => {
    const l = await line(db, session.main, 1, { rest_seconds: 60 });
    const log = await newLog(alice, session.workout, "2026-11-05");
    await finish(alice, log);
    expect((await q(alice, "SELECT rest_seconds FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log])).rows).toEqual([{ rest_seconds: 60 }]);
    expect((await q(bob, "SELECT rest_seconds FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log])).rows).toHaveLength(0);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [l]);
  });
});

describe("issue 181: the sets of a finished workout", () => {
  it("lets the owner delete a set of an open workout", async () => {
    const log = await newLog(alice, null, "2026-11-06");
    await addSets(log, 2);
    const removed = await q(alice, "DELETE FROM public.set_logs WHERE workout_log_id = $1 AND set_number = 1 RETURNING id", [log]);
    expect(removed.rows).toHaveLength(1);
    expect(await count("set_logs", log)).toBe(1);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
  });

  it("refuses the owner a set of a finished workout, with a fixed prefix, and the set stays", async () => {
    const log = await newLog(alice, null, "2026-11-07");
    await addSets(log, 2);
    await q(alice, "UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    const error = await q(alice, "DELETE FROM public.set_logs WHERE workout_log_id = $1 AND set_number = 1", [log]).catch((e: unknown) => e as { message: string; code?: string });
    expect(error).toMatchObject({ message: expect.stringMatching(/^set_of_finished_workout/), code: "55000" });
    // Also by id, and all at once: the whole statement fails, no set is removed
    await expect(q(alice, "DELETE FROM public.set_logs WHERE workout_log_id = $1", [log])).rejects.toThrow(/set_of_finished_workout/);
    expect(await count("set_logs", log)).toBe(2);
  });

  it("refuses a finished workout that was ended by finish_workout, with the copy of the prescription", async () => {
    const l = await line(db, session.main, 1, { rest_seconds: 60 });
    const log = await newLog(alice, session.workout, "2026-11-08");
    await addSets(log, 1);
    await finish(alice, log);
    await expect(q(alice, "DELETE FROM public.set_logs WHERE workout_log_id = $1", [log])).rejects.toThrow(/set_of_finished_workout/);
    expect(await count("set_logs", log)).toBe(1);
    expect(await count("workout_log_prescriptions", log)).toBe(1);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [l]);
  });

  it("does not let another person delete a set, open or finished: the row does not exist for them, no error and no change", async () => {
    const open = await newLog(alice, null, "2026-11-09");
    await addSets(open, 1);
    const ended = await newLog(erin, null, "2026-11-09");
    await addSets(ended, 1);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [ended]);
    for (const log of [open, ended]) {
      const removed = await q(bob, "DELETE FROM public.set_logs WHERE workout_log_id = $1 RETURNING id", [log]);
      expect(removed.rows).toHaveLength(0);
      expect(await count("set_logs", log)).toBe(1);
    }
    await db.query("DELETE FROM public.workout_logs WHERE id = ANY($1)", [[open, ended]]);
  });

  it("does not let anon delete anything", async () => {
    const log = await newLog(alice, null, "2026-11-10");
    await addSets(log, 1);
    await expect(q(null, "DELETE FROM public.set_logs WHERE workout_log_id = $1", [log], "anon")).rejects.toThrow(denied);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
  });

  it("cannot be bypassed by moving a set of the owner's own finished log to the owner's own open log", async () => {
    const ended = await newLog(alice, null, "2026-11-11");
    await addSets(ended, 2);
    await q(alice, "UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [ended]);
    const open = await newLog(alice, null, "2026-11-12");
    // The same statement as a PATCH of workout_log_id through the API, with the real roles and policies
    const error = await q(alice, "UPDATE public.set_logs SET workout_log_id = $1 WHERE workout_log_id = $2 AND set_number = 1 RETURNING id", [open, ended]).catch((e: unknown) => e as { message: string; code?: string });
    expect(error).toMatchObject({ message: expect.stringMatching(/^set_of_finished_workout/), code: "55000" });
    await expect(q(alice, "UPDATE public.set_logs SET workout_log_id = $1 WHERE workout_log_id = $2", [open, ended])).rejects.toThrow(/set_of_finished_workout/);
    expect(await count("set_logs", ended)).toBe(2);
    expect(await count("set_logs", open)).toBe(0);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [open]);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [ended]);
  });

  it("refuses moving a set INTO a finished log", async () => {
    const ended = await newLog(alice, null, "2026-11-13");
    await q(alice, "UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [ended]);
    const open = await newLog(alice, null, "2026-11-14");
    await addSets(open, 1);
    await expect(q(alice, "UPDATE public.set_logs SET workout_log_id = $1 WHERE workout_log_id = $2", [ended, open])).rejects.toThrow(/set_of_finished_workout/);
    expect(await count("set_logs", open)).toBe(1);
    expect(await count("set_logs", ended)).toBe(0);
    await db.query("DELETE FROM public.workout_logs WHERE id = ANY($1)", [[open, ended]]);
  });

  it("does not touch an update that keeps the log: the reps of a set of a finished log can still be edited (out of scope, ADR 0024)", async () => {
    const ended = await newLog(alice, null, "2026-11-15");
    await addSets(ended, 1);
    await q(alice, "UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [ended]);
    const same = await q(alice, "UPDATE public.set_logs SET reps = 6 WHERE workout_log_id = $1 RETURNING id", [ended]);
    expect(same.rows).toHaveLength(1);
    // Moving to the log it is already in is not a move
    const noop = await q(alice, "UPDATE public.set_logs SET workout_log_id = $1 WHERE workout_log_id = $1 RETURNING id", [ended]);
    expect(noop.rows).toHaveLength(1);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [ended]);
  });

  it("has no second open log to move a set to: a person has at most one open workout", async () => {
    const open = await newLog(alice, null, "2026-11-16");
    await expect(newLog(alice, null, "2026-11-17")).rejects.toThrow(/workout_logs_one_open/);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [open]);
  });

  it("does not let another person move a set, finished or open: the row does not exist for them", async () => {
    const ended = await newLog(erin, null, "2026-11-18");
    await addSets(ended, 1);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [ended]);
    const mine = await newLog(bob, null, "2026-11-18");
    const moved = await q(bob, "UPDATE public.set_logs SET workout_log_id = $1 WHERE workout_log_id = $2 RETURNING id", [mine, ended]);
    expect(moved.rows).toHaveLength(0);
    expect(await count("set_logs", ended)).toBe(1);
    await db.query("DELETE FROM public.workout_logs WHERE id = ANY($1)", [[mine, ended]]);
  });

  it("installs the two triggers and the tightened policy", async () => {
    const triggers = await db.query<{ tgname: string; tgenabled: string }>("SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'public.set_logs'::regclass AND tgname IN ('set_logs_no_delete_finished', 'set_logs_no_move_finished') ORDER BY 1");
    expect(triggers.rows).toEqual([{ tgname: "set_logs_no_delete_finished", tgenabled: "O" }, { tgname: "set_logs_no_move_finished", tgenabled: "O" }]);
    const policy = await one<{ qual: string }>("SELECT qual FROM pg_policies WHERE tablename = 'workout_logs' AND policyname = 'workout_logs_delete'");
    expect(policy.qual).toMatch(/ended_at IS NULL/);
  });
});

describe("issue 158: discarding a workout log against the real policies", () => {
  // The same statement as discardWorkoutAction: id, user_id and ended_at IS NULL, then the policy workout_logs_delete on top
  const discard = (who: string | null, log: string, role: "authenticated" | "anon" = "authenticated") =>
    q<{ id: string }>(who, "DELETE FROM public.workout_logs WHERE id = $1 AND user_id = $2 AND ended_at IS NULL RETURNING id", [log, who], role);
  // A direct API call has no such filters: only the policy is left to say no
  const direct = (who: string | null, log: string) => q<{ id: string }>(who, "DELETE FROM public.workout_logs WHERE id = $1 RETURNING id", [log]);

  it("lets the owner discard an unfinished log, and its sets and prescription rows go with it", async () => {
    const l = await line(db, session.main, 1, { rest_seconds: 60 });
    const log = await newLog(alice, session.workout, "2026-11-12");
    await addSets(log, 3);
    await q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, l]);
    expect(await count("workout_log_prescriptions", log)).toBe(1);
    expect((await discard(alice, log)).rows).toHaveLength(1);
    expect(await count("workout_logs", log, "id")).toBe(0);
    expect(await count("set_logs", log)).toBe(0);
    expect(await count("workout_log_prescriptions", log)).toBe(0);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [l]);
  });

  it("lets the owner discard an unfinished log with no sets", async () => {
    const log = await newLog(alice, null, "2026-11-12");
    expect((await direct(alice, log)).rows).toHaveLength(1);
  });

  it("does not let the owner discard a finished log, with the filters of the app or without them", async () => {
    const log = await newLog(alice, null, "2026-11-13");
    await addSets(log, 2);
    await q(alice, "UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    expect((await discard(alice, log)).rows).toHaveLength(0);
    expect((await direct(alice, log)).rows).toHaveLength(0);
    expect(await count("workout_logs", log, "id")).toBe(1);
    expect(await count("set_logs", log)).toBe(2);
  });

  it("does not let the owner discard a log finished by finish_workout, and its copy stays", async () => {
    const l = await line(db, session.main, 1);
    const log = await newLog(alice, session.workout, "2026-11-13");
    await finish(alice, log);
    expect((await direct(alice, log)).rows).toHaveLength(0);
    expect(await count("workout_logs", log, "id")).toBe(1);
    expect(await count("workout_log_prescriptions", log)).toBe(1);
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [l]);
  });

  it("does not let another person discard the open log of the owner, and nothing tells the cases apart", async () => {
    const log = await newLog(alice, null, "2026-11-14");
    await addSets(log, 1);
    expect((await direct(bob, log)).rows).toHaveLength(0);
    // Even naming the owner in the filter, as a forged call would
    expect((await q(bob, "DELETE FROM public.workout_logs WHERE id = $1 AND user_id = $2 RETURNING id", [log, alice])).rows).toHaveLength(0);
    expect(await count("workout_logs", log, "id")).toBe(1);
    expect(await count("set_logs", log)).toBe(1);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
  });

  it("does not let a coach with the training scope discard the log of a client", async () => {
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${erin}'`);
    await db.query("INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ($1, $2, 'accepted', ARRAY['training']::public.coach_scope[])", [erin, alice]);
    const log = await newLog(alice, null, "2026-11-15");
    expect((await q(erin, "SELECT id FROM public.workout_logs WHERE id = $1", [log])).rows).toHaveLength(1);
    expect((await direct(erin, log)).rows).toHaveLength(0);
    expect(await count("workout_logs", log, "id")).toBe(1);
    // The same for a FINISHED log, and a coach cannot delete or move its sets either
    await addSets(log, 1);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    expect((await direct(erin, log)).rows).toHaveLength(0);
    expect((await q(erin, "DELETE FROM public.set_logs WHERE workout_log_id = $1 RETURNING id", [log])).rows).toHaveLength(0);
    expect(await count("workout_logs", log, "id")).toBe(1);
    expect(await count("set_logs", log)).toBe(1);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
    await db.query("DELETE FROM public.coach_clients WHERE coach_id = $1", [erin]);
  });

  it("does not let anon discard anything", async () => {
    const log = await newLog(alice, null, "2026-11-16");
    await expect(discard(null, log, "anon")).rejects.toThrow(denied);
    await expect(q(null, "DELETE FROM public.workout_logs WHERE id = $1", [log], "anon")).rejects.toThrow(denied);
    expect(await count("workout_logs", log, "id")).toBe(1);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
  });

  it("refuses a forged token whose subject is not the owner", async () => {
    const log = await newLog(alice, null, "2026-11-17");
    const removed = await asSession(db, bob, () => db.query("DELETE FROM public.workout_logs WHERE id = $1 RETURNING id", [log]), { subClaim: bob });
    expect(removed.rows).toHaveLength(0);
    expect(await count("workout_logs", log, "id")).toBe(1);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
  });
});

describe("account erasure and cascades keep working", () => {
  it("erases an account that has finished and open workouts with sets and copies, and touches nobody else", async () => {
    const carol = uid(9);
    const dave = uid(10);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${carol}', 'c@x.test'), ('${dave}', 'd@x.test')`);
    const s = await newSession(db, carol, "carol");
    await line(db, s.main, 1, { rest_seconds: 75 });
    const done = await newLog(carol, s.workout, "2026-11-01");
    await addSets(done, 3);
    await finish(carol, done);
    const open = await newLog(carol, null, "2026-11-02");
    await addSets(open, 2);
    const other = await newLog(dave, null, "2026-11-02");
    await addSets(other, 1);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [other]);

    await asSession(db, carol, () => db.query("SELECT public.erase_my_account()"));
    expect(await count("workout_logs", done, "id")).toBe(0);
    expect(await count("set_logs", done)).toBe(0);
    expect(await count("workout_log_prescriptions", done)).toBe(0);
    expect(await count("set_logs", open)).toBe(0);
    // The finished workout of another person is untouched
    expect(await count("workout_logs", other, "id")).toBe(1);
    expect(await count("set_logs", other)).toBe(1);
  });

  it("lets the owner of the database cascade the sets of a finished log when the log itself is removed", async () => {
    const log = await newLog(bob, null, "2026-11-03");
    await addSets(log, 2);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
    expect(await count("set_logs", log)).toBe(0);
  });
});
