import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase, seedPerson, type PersonIds } from "./testing/person-data";
import { asSession } from "./testing/session";

// public.delete_own_exercise and public.merge_own_exercise, migration 0033 (issues 162 and 163, ADR 0023). The tests try to delete
// or merge what is not the caller's, to lose a row, to rewrite a performed set, to slip past the use check through a row the caller
// cannot read, to call without a session and to repeat a call. The lock itself needs two connections: PGlite has one, so the race is
// checked on a real PostgreSQL by scripts/exercise-concurrency.mjs (see the README of this package).

const uid = (n: number) => `00000000-0000-4000-d000-${String(n).padStart(12, "0")}`;
const TAG = "0033_exercise_delete_and_merge";
const [alice, bob, carol, coach, admin, dave] = [1, 2, 3, 4, 5, 6].map(uid) as [string, string, string, string, string, string];
const NOBODY = uid(99);

let db: PGlite;
let squat = "";
let bench = "";

type Err = { code?: string; message: string };
const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asSession(db, who, () => db.query<T>(sql, params), { role });

/** The SQLSTATE and the message of a call that must fail */
const failure = async (who: string | null, sql: string, params: unknown[] = []): Promise<Err> => {
  try {
    await q(who, sql, params);
  } catch (error) {
    return error as Err;
  }
  throw new Error(`expected ${sql} to fail`);
};

const del = (who: string | null, exercise: string | null) => q<{ ok: boolean }>(who, "SELECT public.delete_own_exercise($1) AS ok", [exercise]);
const merge = async (who: string | null, own: string | null, target: string | null) =>
  (await q<{ r: Record<string, number> }>(who, "SELECT public.merge_own_exercise($1, $2) AS r", [own, target])).rows[0]!.r;
const mergeFails = (who: string | null, own: string | null, target: string | null) => failure(who, "SELECT public.merge_own_exercise($1, $2)", [own, target]);
const deleteFails = (who: string | null, exercise: string | null) => failure(who, "SELECT public.delete_own_exercise($1)", [exercise]);

const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0]!.id;
const count = async (sql: string, params: unknown[] = []) => Number((await db.query<{ n: string }>(sql, params)).rows[0]!.n);
const exists = async (id: string) => (await count("SELECT count(*) AS n FROM public.exercises WHERE id = $1", [id])) === 1;

const newUser = (id: string, tag: string) => db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [id, `${tag}@x.test`]);
const privateExercise = async (owner: string, slug: string) => {
  const id = await one("INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ($1, 'strength', false, $2) RETURNING id", [slug, owner]);
  await db.query("INSERT INTO public.exercise_translations (exercise_id, locale, name, description) VALUES ($1, 'es', $2, 'desc'), ($1, 'en', $3, 'desc')", [id, `Nombre ${slug}`, `Name ${slug}`]);
  return id;
};

/** A program with one workout and one section for a person; lines are added by the tests */
const emptyProgram = async (user: string, name: string) => {
  const program = await one("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, $2, 'manual') RETURNING id", [user, name]);
  const week = await one("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program]);
  const workout = await one("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 'Day') RETURNING id", [week]);
  const section = await one("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'main', 'strength') RETURNING id", [workout]);
  return { program, workout, section };
};
const addLine = (section: string, exercise: string, position = 1) =>
  one("INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max) VALUES ($1, $2, $3, 3, 5, 5) RETURNING id", [section, exercise, position]);

/** Everything a person owns that mentions an exercise, as json, in a stable order: the picture compared before and after */
type Rows = Record<"exercises" | "translations" | "lines" | "maxes" | "sets" | "prescriptions", string[]>;
async function rowsOf(user: string): Promise<Rows> {
  const pick = async (sql: string) => (await db.query<{ r: string }>(sql, [user])).rows.map((row) => row.r).sort();
  return {
    exercises: await pick("SELECT to_jsonb(t)::text AS r FROM public.exercises t WHERE t.created_by = $1"),
    translations: await pick("SELECT to_jsonb(t)::text AS r FROM public.exercise_translations t JOIN public.exercises e ON e.id = t.exercise_id WHERE e.created_by = $1"),
    lines: await pick(
      "SELECT to_jsonb(w)::text AS r FROM public.workout_exercises w JOIN public.workout_sections s ON s.id = w.section_id JOIN public.workouts wo ON wo.id = s.workout_id JOIN public.program_weeks pw ON pw.id = wo.program_week_id JOIN public.programs p ON p.id = pw.program_id WHERE p.user_id = $1",
    ),
    maxes: await pick("SELECT to_jsonb(t)::text AS r FROM public.one_rep_maxes t WHERE t.user_id = $1"),
    sets: await pick("SELECT to_jsonb(s)::text AS r FROM public.set_logs s JOIN public.workout_logs l ON l.id = s.workout_log_id WHERE l.user_id = $1"),
    prescriptions: await pick("SELECT to_jsonb(p)::text AS r FROM public.workout_log_prescriptions p JOIN public.workout_logs l ON l.id = p.workout_log_id WHERE l.user_id = $1"),
  };
}

/** The same rows with the exercise_id taken out, to prove only that one column moved */
const withoutExercise = (rows: string[]) =>
  rows.map((row) => {
    const parsed = JSON.parse(row) as Record<string, unknown>;
    delete parsed.exercise_id;
    return JSON.stringify(parsed);
  }).sort();

beforeAll(async () => {
  db = await createTestDb();
  for (const [id, tag] of [[alice, "alice"], [bob, "bob"], [carol, "carol"], [coach, "coach"], [admin, "admin"], [dave, "dave"]] as const) await newUser(id, tag);
  await db.query("UPDATE public.profiles SET role = 'coach' WHERE id = $1", [coach]);
  await db.query("UPDATE public.profiles SET role = 'admin' WHERE id = $1", [admin]);
  squat = await one("SELECT id FROM public.exercises WHERE slug = 'back-squat'");
  bench = await one("SELECT id FROM public.exercises WHERE slug = 'bench-press'");
});

afterAll(async () => {
  await db.close();
});

describe("the migration", () => {
  it("is additive: four new functions and one replaced trigger function", () => {
    const file = migrationFiles().find((f) => f.endsWith(`${TAG}.sql`));
    expect(file).toBeDefined();
    const sql = readFileSync(file!, "utf8").split("\n").filter((line) => !line.startsWith("--")).join("\n");
    expect(sql.match(/^CREATE FUNCTION /gm)).toHaveLength(4);
    expect(sql).not.toMatch(/\b(ALTER TABLE|DROP |CREATE TABLE|CREATE POLICY|CREATE TRIGGER|GRANT (SELECT|INSERT|UPDATE|DELETE))\b/);
    // Fully qualified names and an empty search_path on all four
    expect(sql.match(/SET search_path = ''/g)).toHaveLength(5);
  });

  it("has a journal and a snapshot chain that fit (prevId is the id of 0032, the date is later)", () => {
    const dir = new URL("../drizzle/meta/", import.meta.url);
    const read = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { id: string; prevId: string };
    const journal = JSON.parse(readFileSync(new URL("_journal.json", dir), "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    const last = journal.entries[33]!;
    const before = journal.entries[32]!;
    expect(last).toMatchObject({ idx: 33, tag: TAG });
    expect(last.when).toBeGreaterThan(before.when);
    expect(read("0033_snapshot.json").prevId).toBe(read("0032_snapshot.json").id);
    expect(read("0033_snapshot.json").id).not.toBe(read("0032_snapshot.json").id);
  });

  it("makes the two public functions INVOKER and the two helpers DEFINER, all closed to anon and PUBLIC", async () => {
    const rows = (
      await db.query<{ fn: string; definer: boolean; config: string[]; anon: boolean; auth: boolean; pub: boolean }>(
        `SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS fn, p.prosecdef AS definer, p.proconfig AS config,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.proname IN ('delete_own_exercise', 'merge_own_exercise', 'own_exercise_use', 'repoint_log_prescriptions') ORDER BY 1`,
      )
    ).rows;
    expect(rows.map((r) => [r.fn, r.definer])).toEqual([
      ["app.own_exercise_use(p_exercise uuid)", true],
      ["app.repoint_log_prescriptions(p_own uuid, p_public uuid)", true],
      ["public.delete_own_exercise(p_exercise uuid)", false],
      ["public.merge_own_exercise(p_own uuid, p_public uuid)", false],
    ]);
    for (const row of rows) {
      expect(row.config, row.fn).toEqual(["search_path=\"\""]);
      expect([row.anon, row.pub, row.auth], row.fn).toEqual([false, false, true]);
    }
  });

  it("opens no update on the prescription copy to the API (the reason for the definer helper)", async () => {
    const result = await db.query<{ can: boolean }>("SELECT has_table_privilege('authenticated', 'public.workout_log_prescriptions', 'UPDATE') AS can");
    expect(result.rows[0]!.can).toBe(false);
  });

  it("locks the row of the exercise before it counts the use", async () => {
    const source = (await db.query<{ src: string }>("SELECT prosrc AS src FROM pg_proc WHERE proname = 'delete_own_exercise'")).rows[0]!.src;
    expect(source.indexOf("FOR UPDATE")).toBeGreaterThan(0);
    expect(source.indexOf("FOR UPDATE")).toBeLessThan(source.indexOf("app.own_exercise_use"));
    expect(source.indexOf("app.own_exercise_use")).toBeLessThan(source.indexOf("DELETE FROM"));
  });
});

describe("delete_own_exercise: who can call it", () => {
  it("is denied to anon", async () => {
    expect((await failure(null, "SELECT public.delete_own_exercise($1)", [squat])).message).toBe("not signed in");
    await expect(q(null, "SELECT public.delete_own_exercise($1)", [squat], "anon")).rejects.toThrow(/permission denied for (function|schema app)/i);
    await expect(q(null, "SELECT public.merge_own_exercise($1, $2)", [squat, bench], "anon")).rejects.toThrow(/permission denied for (function|schema app)/i);
    await expect(q(null, "SELECT app.own_exercise_use($1)", [squat], "anon")).rejects.toThrow(/permission denied for (function|schema app)/i);
    await expect(q(null, "SELECT app.repoint_log_prescriptions($1, $2)", [squat, bench], "anon")).rejects.toThrow(/permission denied for (function|schema app)/i);
    expect(await exists(squat)).toBe(true);
  });

  it("answers 42501 with no session, and 22023 for a null id", async () => {
    expect(await deleteFails(NOBODY, null)).toMatchObject({ code: "22023", message: "invalid_exercise" });
    // A token whose person does not exist sees no private exercise
    expect(await deleteFails(NOBODY, "00000000-0000-4000-d000-0000000000ff")).toMatchObject({ code: "P0002" });
  });
});

describe("delete_own_exercise: what can be deleted", () => {
  it("deletes an own exercise that nothing uses, with its names", async () => {
    const mine = await privateExercise(alice, "unused-alice");
    expect((await del(alice, mine)).rows[0]!.ok).toBe(true);
    expect(await exists(mine)).toBe(false);
    expect(await count("SELECT count(*) AS n FROM public.exercise_translations WHERE exercise_id = $1", [mine])).toBe(0);
  });

  it("repeated, answers exercise_not_found (P0002) and changes nothing", async () => {
    const mine = await privateExercise(alice, "twice-alice");
    await del(alice, mine);
    expect(await deleteFails(alice, mine)).toMatchObject({ code: "P0002", message: "exercise_not_found" });
  });

  it("answers exercise_not_found for an id that does not exist", async () => {
    expect(await deleteFails(alice, "00000000-0000-4000-d000-0000000000ff")).toMatchObject({ code: "P0002", message: "exercise_not_found" });
  });

  it("never deletes the exercise of another person, and cannot tell it from a missing one", async () => {
    const bobs = await privateExercise(bob, "bobs-private");
    const before = await rowsOf(bob);
    expect(await deleteFails(alice, bobs)).toMatchObject({ code: "P0002", message: "exercise_not_found" });
    expect(await rowsOf(bob)).toEqual(before);
    // Neither an admin nor a coach with every scope can delete it: the library tools of an admin never read private exercises
    expect(await deleteFails(admin, bobs)).toMatchObject({ code: "P0002" });
    expect(await deleteFails(coach, bobs)).toMatchObject({ code: "P0002" });
    expect(await exists(bobs)).toBe(true);
  });

  it("never deletes a public exercise, not even for an admin", async () => {
    const error = await deleteFails(alice, squat);
    expect(error.code).toBe("42501");
    expect(error.message).toMatch(/^exercise_public/);
    expect((await deleteFails(admin, squat)).message).toMatch(/^exercise_public/);
    expect(await exists(squat)).toBe(true);
    expect(await count("SELECT count(*) AS n FROM public.exercise_translations WHERE exercise_id = $1", [squat])).toBe(2);
  });
});

describe("delete_own_exercise: the exercise is in use", () => {
  const inUse = (error: Err) => {
    expect(error.code).toBe("23503");
    expect(error.message).toMatch(/^exercise_in_use/);
  };

  it("refuses when a routine line uses it, and the line stays", async () => {
    const mine = await privateExercise(alice, "used-by-line");
    const { section } = await emptyProgram(alice, "P line");
    const line = await addLine(section, mine);
    inUse(await deleteFails(alice, mine));
    expect(await exists(mine)).toBe(true);
    expect(await count("SELECT count(*) AS n FROM public.workout_exercises WHERE id = $1 AND exercise_id = $2", [line, mine])).toBe(1);
  });

  it("refuses when a max uses it, and the max stays", async () => {
    const mine = await privateExercise(alice, "used-by-max");
    await db.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1, $2, 100, '2026-10-01')", [alice, mine]);
    inUse(await deleteFails(alice, mine));
    expect(await count("SELECT count(*) AS n FROM public.one_rep_maxes WHERE exercise_id = $1", [mine])).toBe(1);
  });

  it("refuses when a logged set uses it, and the set stays", async () => {
    const mine = await privateExercise(alice, "used-by-set");
    const log = await one("INSERT INTO public.workout_logs (user_id, performed_on) VALUES ($1, '2026-11-01') RETURNING id", [alice]);
    await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 5, 80)", [log, mine]);
    inUse(await deleteFails(alice, mine));
    expect(await count("SELECT count(*) AS n FROM public.set_logs WHERE exercise_id = $1", [mine])).toBe(1);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
  });

  it("refuses when only a workout prescription copy uses it (it has no foreign key, the database alone would let it go)", async () => {
    const mine = await privateExercise(alice, "used-by-prescription");
    const { section, workout } = await emptyProgram(alice, "P prescription");
    const line = await addLine(section, mine);
    const log = await one("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, '2026-11-02', now()) RETURNING id", [alice, workout]);
    await db.query("INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, line]);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    // The line goes away (a routine edit), the copy stays by design: it is the only use left
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [line]);
    expect(await count("SELECT count(*) AS n FROM public.workout_log_prescriptions WHERE exercise_id = $1", [mine])).toBe(1);
    inUse(await deleteFails(alice, mine));
    expect(await exists(mine)).toBe(true);
  });

  it("counts a line in the program of ANOTHER person that the caller can no longer read (the reason for the definer count)", async () => {
    // A coach writes a program for a client with the coach's own exercise, then the link is revoked
    const coachs = await privateExercise(coach, "coach-private");
    await db.query("INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ($1, $2, 'accepted', '{training}')", [coach, dave]);
    const program = (await q<{ id: string }>(coach, "INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $2, 'Coach plan', 'coach') RETURNING id", [dave, coach])).rows[0]!.id;
    const week = (await q<{ id: string }>(coach, "INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program])).rows[0]!.id;
    const workout = (await q<{ id: string }>(coach, "INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 'D') RETURNING id", [week])).rows[0]!.id;
    const section = (await q<{ id: string }>(coach, "INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'm', 'strength') RETURNING id", [workout])).rows[0]!.id;
    const line = (await q<{ id: string }>(coach, "INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets) VALUES ($1, $2, 1, 3) RETURNING id", [section, coachs])).rows[0]!.id;
    await db.query("UPDATE public.coach_clients SET status = 'revoked' WHERE coach_id = $1 AND client_id = $2", [coach, dave]);

    // What an INVOKER count would see: nothing. The client still has the line, the cascade would remove it
    const visible = await q(coach, "SELECT id FROM public.workout_exercises WHERE exercise_id = $1", [coachs]);
    expect(visible.rows).toHaveLength(0);
    inUse(await deleteFails(coach, coachs));
    expect(await exists(coachs)).toBe(true);
    expect(await count("SELECT count(*) AS n FROM public.workout_exercises WHERE id = $1", [line])).toBe(1);
  });

  it("deletes once the use is gone", async () => {
    const mine = await privateExercise(carol, "freed-carol");
    const { section } = await emptyProgram(carol, "P freed");
    const line = await addLine(section, mine);
    inUse(await deleteFails(carol, mine));
    await db.query("DELETE FROM public.workout_exercises WHERE id = $1", [line]);
    expect((await del(carol, mine)).rows[0]!.ok).toBe(true);
  });

  it("leaves the data of other people alone", async () => {
    const mine = await privateExercise(alice, "alone-alice");
    const bobBefore = await rowsOf(bob);
    const carolBefore = await rowsOf(carol);
    await del(alice, mine);
    expect(await rowsOf(bob)).toEqual(bobBefore);
    expect(await rowsOf(carol)).toEqual(carolBefore);
  });
});

describe("merge_own_exercise: refusals", () => {
  let mine = "";
  beforeAll(async () => {
    mine = await privateExercise(alice, "merge-refusals");
  });

  it("refuses a missing, equal or null id", async () => {
    expect(await mergeFails(alice, null, squat)).toMatchObject({ code: "22023", message: "invalid_exercise" });
    expect(await mergeFails(alice, mine, null)).toMatchObject({ code: "22023", message: "invalid_exercise" });
    expect(await mergeFails(alice, mine, mine)).toMatchObject({ code: "22023", message: "invalid_exercise" });
    expect(await mergeFails(alice, "00000000-0000-4000-d000-0000000000ff", squat)).toMatchObject({ code: "P0002", message: "exercise_not_found" });
    expect(await mergeFails(alice, mine, "00000000-0000-4000-d000-0000000000ff")).toMatchObject({ code: "P0002", message: "target_not_found" });
    expect(await mergeFails(null, mine, squat)).toMatchObject({ code: "42501", message: "not signed in" });
    expect(await exists(mine)).toBe(true);
  });

  it("never merges the exercise of another person, whoever asks", async () => {
    const bobs = await privateExercise(bob, "bobs-merge");
    const before = await rowsOf(bob);
    for (const who of [alice, admin, coach]) expect(await mergeFails(who, bobs, squat)).toMatchObject({ code: "P0002", message: "exercise_not_found" });
    expect(await rowsOf(bob)).toEqual(before);
  });

  it("never merges a public exercise, as the one to remove", async () => {
    expect((await mergeFails(alice, squat, bench)).message).toMatch(/^exercise_public/);
    expect((await mergeFails(admin, squat, bench)).message).toMatch(/^exercise_public/);
    expect(await exists(squat)).toBe(true);
  });

  it("does not take a private exercise as the one to keep: an own one, or somebody else's", async () => {
    const other = await privateExercise(alice, "merge-other-own");
    expect(await mergeFails(alice, mine, other)).toMatchObject({ code: "22023" });
    const bobs = await privateExercise(bob, "bobs-target");
    // Somebody else's private exercise is invisible, so it is as missing as a missing one
    expect(await mergeFails(alice, mine, bobs)).toMatchObject({ code: "P0002", message: "target_not_found" });
    expect(await exists(mine)).toBe(true);
    expect(await exists(other)).toBe(true);
  });
});

describe("merge_own_exercise: a full merge", () => {
  let a: PersonIds;
  let b: PersonIds;
  let report: Record<string, number> = {};
  let aliceBefore: Rows;
  let bobBefore: Rows;
  let publicBefore = "";
  let extraSet = "";

  const publicRow = async () =>
    JSON.stringify((await db.query("SELECT to_jsonb(e) AS r FROM public.exercises e WHERE e.id = $1", [squat])).rows.concat((await db.query("SELECT to_jsonb(t) AS r FROM public.exercise_translations t WHERE t.exercise_id = $1 ORDER BY locale", [squat])).rows));

  beforeAll(async () => {
    // Two people with everything: private exercise, a line, a correction chain of two maxes, two sets and a finished prescription copy
    a = await seedPerson(db, carol, "merge-a");
    b = await seedPerson(db, dave, "merge-b");
    // Carol already used the public squat before: a max newer than her own chain, and a set in another workout
    await db.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on, source) VALUES ($1, $2, 120, '2026-10-20', 'manual')", [carol, squat]);
    const other = await one("INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ($1, '2026-11-05', now()) RETURNING id", [carol]);
    extraSet = await one("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 3, 130) RETURNING id", [other, squat]);
    // A finished workout takes no new sets (0036): the set went in while the log was open
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [other]);
    // Dave has sets and lines on the public squat too, which must not move
    await db.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1, $2, 90, '2026-10-02')", [dave, squat]);
    aliceBefore = await rowsOf(carol);
    bobBefore = await rowsOf(dave);
    publicBefore = await publicRow();
    report = await merge(carol, a.exercise, squat);
  });

  it("reports how many rows moved", () => {
    expect(report).toEqual({ lines: 1, sets: 2, maxes: 2, prescriptions: 1 });
  });

  it("removes the own exercise and its names, and nothing else of the library", async () => {
    expect(await exists(a.exercise)).toBe(false);
    expect(await count("SELECT count(*) AS n FROM public.exercise_translations WHERE exercise_id = $1", [a.exercise])).toBe(0);
    expect(await publicRow()).toBe(publicBefore);
  });

  it("moves the prescribed line and changes only its exercise", async () => {
    const after = (await rowsOf(carol)).lines;
    expect(await count("SELECT count(*) AS n FROM public.workout_exercises WHERE id = $1 AND exercise_id = $2", [a.line, squat])).toBe(1);
    expect(withoutExercise(after)).toEqual(withoutExercise(aliceBefore.lines));
  });

  it("keeps every performed set as it was, only pointing to the public exercise", async () => {
    const after = (await rowsOf(carol)).sets;
    expect(after).toHaveLength(aliceBefore.sets.length);
    expect(withoutExercise(after)).toEqual(withoutExercise(aliceBefore.sets));
    const rows = await db.query<{ exercise_id: string }>("SELECT s.exercise_id FROM public.set_logs s JOIN public.workout_logs l ON l.id = s.workout_log_id WHERE l.user_id = $1", [carol]);
    expect(rows.rows.every((row) => row.exercise_id === squat)).toBe(true);
    // The values a person logged are the same ones
    const values = await db.query<{ reps: number; load_kg: string }>("SELECT reps, load_kg FROM public.set_logs WHERE workout_log_id = $1 ORDER BY set_number", [a.log]);
    expect(values.rows.map((row) => [row.reps, Number(row.load_kg)])).toEqual([[5, 90], [5, 90]]);
    expect(await count("SELECT count(*) AS n FROM public.set_logs WHERE id = $1 AND exercise_id = $2", [extraSet, squat])).toBe(1);
  });

  it("keeps the whole history of maxes, corrections included, under the public exercise", async () => {
    const after = (await rowsOf(carol)).maxes;
    expect(after).toHaveLength(3);
    expect(withoutExercise(after.filter((row) => (JSON.parse(row) as { value_kg: string }).value_kg !== "120"))).toEqual(withoutExercise(aliceBefore.maxes));
    const chain = await db.query<{ id: string; corrects_id: string | null }>("SELECT id, corrects_id FROM public.one_rep_maxes WHERE user_id = $1 AND exercise_id = $2", [carol, squat]);
    expect(chain.rows.find((row) => row.id === a.maxCorrection)?.corrects_id).toBe(a.maxFirst);
    // The current max is the usual rule: the latest day among rows no correction replaced. Her newer public max wins
    const current = await db.query<{ value_kg: string }>(
      "SELECT m.value_kg FROM public.one_rep_maxes m WHERE m.user_id = $1 AND m.exercise_id = $2 AND NOT EXISTS (SELECT 1 FROM public.one_rep_maxes c WHERE c.corrects_id = m.id) ORDER BY m.measured_on DESC, m.created_at DESC LIMIT 1",
      [carol, squat],
    );
    expect(Number(current.rows[0]!.value_kg)).toBe(120);
  });

  it("moves the frozen prescription copy of a finished workout and changes only its exercise", async () => {
    const after = (await rowsOf(carol)).prescriptions;
    expect(after).toHaveLength(1);
    expect((JSON.parse(after[0]!) as { exercise_id: string }).exercise_id).toBe(squat);
    expect(withoutExercise(after)).toEqual(withoutExercise(aliceBefore.prescriptions));
    const log = await db.query<{ ended_at: string | null }>("SELECT ended_at FROM public.workout_logs WHERE id = $1", [a.log]);
    expect(log.rows[0]!.ended_at).not.toBeNull();
  });

  it("leaves everything of another person exactly as it was", async () => {
    expect(await rowsOf(dave)).toEqual(bobBefore);
    expect(await exists(b.exercise)).toBe(true);
  });

  it("is not repeatable on purpose: the second call answers exercise_not_found and changes nothing", async () => {
    const before = await pictureOfDatabase(db);
    expect(await mergeFails(carol, a.exercise, squat)).toMatchObject({ code: "P0002", message: "exercise_not_found" });
    expect(await pictureOfDatabase(db)).toEqual(before);
  });
});

describe("merge_own_exercise: conflicts and a merge that cannot be completed", () => {
  it("refuses a workout with a set of the same number on both exercises, and changes nothing at all", async () => {
    const mine = await privateExercise(alice, "conflict-alice");
    const { section, workout } = await emptyProgram(alice, "P conflict");
    const line = await addLine(section, mine);
    await db.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1, $2, 100, '2026-10-01')", [alice, mine]);
    const log = await one("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, '2026-11-03', now()) RETURNING id", [alice, workout]);
    await db.query("INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, 1, 5, 80), ($1, NULL, $4, 1, 5, 82)", [log, line, mine, squat]);
    const before = await pictureOfDatabase(db);
    const error = await mergeFails(alice, mine, squat);
    expect(error.code).toBe("23505");
    expect(error.message).toMatch(/^merge_conflict/);
    expect(await pictureOfDatabase(db)).toEqual(before);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
  });

  it("merges when both exercises are in one workout with different set numbers, renumbering nothing", async () => {
    const mine = await privateExercise(bob, "fits-bob");
    const log = await one("INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ($1, '2026-11-04', now()) RETURNING id", [bob]);
    await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 5, 60), ($1, $2, 2, 5, 60), ($1, $3, 3, 5, 70)", [log, mine, squat]);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    expect(await merge(bob, mine, squat)).toEqual({ lines: 0, sets: 2, maxes: 0, prescriptions: 0 });
    const numbers = await db.query<{ set_number: number; exercise_id: string }>("SELECT set_number, exercise_id FROM public.set_logs WHERE workout_log_id = $1 ORDER BY set_number", [log]);
    expect(numbers.rows).toEqual([{ set_number: 1, exercise_id: squat }, { set_number: 2, exercise_id: squat }, { set_number: 3, exercise_id: squat }]);
  });

  it("rolls back the whole merge when a line of somebody else's program still uses the exercise", async () => {
    // The coach case: the coach uses their private exercise in a client program, and the client link is gone
    const coachs = await privateExercise(coach, "coach-merge");
    const { section } = await emptyProgram(coach, "Coach own program");
    const ownLine = await addLine(section, coachs);
    await db.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1, $2, 100, '2026-10-01')", [coach, coachs]);
    const clientProgram = await emptyProgram(dave, "Client plan");
    await db.query("UPDATE public.programs SET created_by = $2, origin = 'coach' WHERE id = $1", [clientProgram.program, coach]);
    const foreignLine = await addLine(clientProgram.section, coachs);

    const before = await pictureOfDatabase(db);
    const error = await mergeFails(coach, coachs, squat);
    expect(error.code).toBe("23503");
    expect(error.message).toMatch(/^merge_blocked/);
    // The own line, the max and everything else went back, and the client's line was never touched
    expect(await pictureOfDatabase(db)).toEqual(before);
    expect(await count("SELECT count(*) AS n FROM public.workout_exercises WHERE id = $1 AND exercise_id = $2", [ownLine, coachs])).toBe(1);
    expect(await count("SELECT count(*) AS n FROM public.workout_exercises WHERE id = $1 AND exercise_id = $2", [foreignLine, coachs])).toBe(1);
  });
});

describe("the helpers in app, called by hand", () => {
  const ghost = "00000000-0000-4000-d000-0000000000ee";

  it("count nothing for an exercise that is not an own private one: someone else's, a public one, a missing one", async () => {
    const bobs = await privateExercise(bob, "helper-bobs");
    for (const exercise of [bobs, squat, ghost]) {
      expect(await failure(alice, "SELECT app.own_exercise_use($1)", [exercise])).toMatchObject({ code: "P0002", message: "exercise_not_found" });
    }
    expect(await failure(null, "SELECT app.own_exercise_use($1)", [bobs])).toMatchObject({ code: "42501", message: "not signed in" });
  });

  it("reports only counts for an own exercise", async () => {
    const mine = await privateExercise(alice, "helper-own");
    const row = (await q<{ r: Record<string, number> }>(alice, "SELECT app.own_exercise_use($1) AS r", [mine])).rows[0]!.r;
    expect(row).toEqual({ lines: 0, sets: 0, maxes: 0, prescriptions: 0 });
  });

  it("repoint nothing of someone else: another person's exercise, a public id as the own one, a private id as the target, the same id twice", async () => {
    const bobs = await privateExercise(bob, "repoint-bobs");
    const mine = await privateExercise(alice, "repoint-own");
    const other = await privateExercise(alice, "repoint-other");
    const before = await pictureOfDatabase(db);
    for (const [own, target] of [[bobs, squat], [squat, bench], [mine, other], [mine, bobs], [mine, mine], [ghost, squat], [mine, ghost]] as const) {
      expect(await failure(alice, "SELECT app.repoint_log_prescriptions($1, $2)", [own, target]), `${own} ${target}`).toMatchObject({ code: "22023", message: "invalid_exercise" });
    }
    expect(await failure(null, "SELECT app.repoint_log_prescriptions($1, $2)", [mine, squat])).toMatchObject({ code: "42501", message: "not signed in" });
    expect(await pictureOfDatabase(db)).toEqual(before);
  });

  it("repoint only the copies of the caller's own workouts, even when another person's copy names the same exercise", async () => {
    // A copy of a workout of Bob that names Alice's exercise cannot exist through the app; it is forced here as the owner of the database
    const mine = await privateExercise(alice, "repoint-scope");
    const { section: bobSection, workout: bobWorkout } = await emptyProgram(bob, "Bob scope");
    const bobLine = await addLine(bobSection, squat);
    const bobLog = await one("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at, ended_at) VALUES ($1, $2, '2026-11-06', now(), now()) RETURNING id", [bob, bobWorkout]);
    await db.query("INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [bobLog, bobLine]);
    await db.query("UPDATE public.workout_log_prescriptions SET exercise_id = $2 WHERE workout_log_id = $1", [bobLog, mine]);
    const bobBefore = await rowsOf(bob);
    const moved = await q<{ n: number }>(alice, "SELECT app.repoint_log_prescriptions($1, $2) AS n", [mine, squat]);
    expect(moved.rows[0]!.n).toBe(0);
    expect(await rowsOf(bob)).toEqual(bobBefore);
    // and the delete of Alice's exercise is refused, because that copy of Bob still names it
    expect((await deleteFails(alice, mine)).message).toMatch(/^exercise_in_use/);
    await db.query("DELETE FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [bobLog]);
    await del(alice, mine);
  });
});

describe("merge: the cases a review asked for", () => {
  it("keeps a set linked to a moved line by planned_line_id and keeps the finished workout copy in step with the line", async () => {
    await newUser(uid(7), "review-s8");
    const e = await seedPerson(db, uid(7), "review-s8");
    type SetRow = { planned_line_id: string | null; workout_exercise_id: string | null; load_rule: string | null; exercise_id: string };
    const read = async () =>
      (await db.query<SetRow>("SELECT planned_line_id, workout_exercise_id, load_rule, exercise_id FROM public.set_logs WHERE workout_log_id = $1 ORDER BY set_number", [e.log])).rows;
    const before = await read();
    expect(before.every((row) => row.planned_line_id === e.line)).toBe(true);
    await merge(uid(7), e.exercise, squat);
    const after = await read();
    expect(after.map((row) => [row.planned_line_id, row.workout_exercise_id, row.load_rule])).toEqual(before.map((row) => [row.planned_line_id, row.workout_exercise_id, row.load_rule]));
    expect(after.every((row) => row.exercise_id === squat)).toBe(true);
    const line = await db.query<{ exercise_id: string }>("SELECT exercise_id FROM public.workout_exercises WHERE id = $1", [e.line]);
    expect(line.rows[0]!.exercise_id).toBe(squat);
    const copy = await db.query<{ exercise_id: string; workout_exercise_id: string }>("SELECT exercise_id, workout_exercise_id FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [e.log]);
    expect(copy.rows).toEqual([{ exercise_id: squat, workout_exercise_id: e.line }]);
    expect(await count("SELECT count(*) AS n FROM public.workout_log_prescriptions c WHERE NOT EXISTS (SELECT 1 FROM public.exercises x WHERE x.id = c.exercise_id)")).toBe(0);
  });

  it("blocks when a client's sets or maxes use the coach's own exercise, and changes nothing", async () => {
    const coachs = await privateExercise(coach, "coach-client-data");
    const mineLine = await emptyProgram(coach, "Coach program for s9");
    await addLine(mineLine.section, coachs);
    // Rows of a client that name the coach's exercise cannot be made through the app; they are forced as the owner of the database
    const log = await one("INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ($1, '2026-11-07', now()) RETURNING id", [dave]);
    await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 5, 50)", [log, coachs]);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    await db.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1, $2, 90, '2026-10-02')", [dave, coachs]);
    const before = await pictureOfDatabase(db);
    const error = await mergeFails(coach, coachs, squat);
    expect(error.code).toBe("23503");
    expect(error.message).toMatch(/^merge_blocked/);
    expect(await pictureOfDatabase(db)).toEqual(before);
    expect((await deleteFails(coach, coachs)).message).toMatch(/^exercise_in_use/);
  });

  it("answers anon and a request with no session, for the merge and for the delete", async () => {
    const mine = await privateExercise(alice, "review-s7");
    await expect(q(null, "SELECT public.merge_own_exercise($1, $2)", [mine, squat], "anon")).rejects.toThrow(/permission denied/i);
    await expect(q(null, "SELECT public.delete_own_exercise($1)", [mine], "anon")).rejects.toThrow(/permission denied/i);
    expect(await mergeFails(null, mine, squat)).toMatchObject({ code: "42501", message: "not signed in" });
    expect(await deleteFails(null, mine)).toMatchObject({ code: "42501", message: "not signed in" });
    expect(await exists(mine)).toBe(true);
  });
});

describe("finishing a workout takes a key share lock on the exercise (the race with a merge is proven on a real PostgreSQL)", () => {
  it("keeps finishing a workout whose line uses an own exercise and one that uses a public exercise", async () => {
    const mine = await privateExercise(alice, "finish-own");
    const { section, workout } = await emptyProgram(alice, "Finish program");
    const ownLine = await addLine(section, mine, 1);
    const publicLine = await addLine(section, squat, 2);
    const log = await one("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, '2026-11-08', now()) RETURNING id", [alice, workout]);
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    const copies = await db.query<{ workout_exercise_id: string; exercise_id: string }>("SELECT workout_exercise_id, exercise_id FROM public.workout_log_prescriptions WHERE workout_log_id = $1 ORDER BY line_order", [log]);
    expect(copies.rows).toEqual([{ workout_exercise_id: ownLine, exercise_id: mine }, { workout_exercise_id: publicLine, exercise_id: squat }]);
    // and the merge that follows moves the finished copy with the line
    expect(await merge(alice, mine, squat)).toEqual({ lines: 1, sets: 0, maxes: 0, prescriptions: 1 });
    expect((await db.query<{ exercise_id: string }>("SELECT exercise_id FROM public.workout_log_prescriptions WHERE workout_exercise_id = $1", [ownLine])).rows[0]!.exercise_id).toBe(squat);
  });

  it("has the lock before the second read of the line in the trigger function", async () => {
    const source = (await db.query<{ src: string }>("SELECT prosrc AS src FROM pg_proc WHERE proname = 'fill_log_prescription'")).rows[0]!.src;
    const lock = source.indexOf("FOR KEY SHARE");
    expect(lock).toBeGreaterThan(0);
    expect(source.indexOf("INTO v_line", lock)).toBeGreaterThan(lock);
    expect(source.indexOf("NEW.exercise_id := v_line.exercise_id")).toBeGreaterThan(source.indexOf("INTO v_line", lock));
  });
});

describe("a client finishes a workout whose line uses another person's private exercise", () => {
  it("finishes, keeps the right exercise on each copy, and the key share lock gives no row and no error", async () => {
    // The coach wrote the program for the client with the coach's own private exercise and a public one (as the coach case of the header)
    const coachs = await privateExercise(coach, "client-finish-coach-private");
    const { section, workout } = await emptyProgram(dave, "Coach plan for the client");
    await db.query("UPDATE public.programs SET created_by = $2, origin = 'coach' WHERE user_id = $1 AND name = 'Coach plan for the client'", [dave, coach]);
    const coachLine = await addLine(section, coachs, 1);
    const publicLine = await addLine(section, squat, 2);
    const log = await one("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, '2026-11-08', now()) RETURNING id", [dave, workout]);

    await q(dave, "SELECT public.finish_workout($1)", [log]);
    const copies = await db.query<{ workout_exercise_id: string; exercise_id: string }>("SELECT workout_exercise_id, exercise_id FROM public.workout_log_prescriptions WHERE workout_log_id = $1 ORDER BY line_order", [log]);
    expect(copies.rows).toEqual([{ workout_exercise_id: coachLine, exercise_id: coachs }, { workout_exercise_id: publicLine, exercise_id: squat }]);

    // What the trigger does: the client cannot see the coach's private exercise, so the lock finds nothing and raises nothing. Same for a public one
    const onCoachs = await q(dave, "SELECT id FROM public.exercises WHERE id = $1 FOR KEY SHARE", [coachs]);
    expect(onCoachs.rows).toHaveLength(0);
    const onPublic = await q(dave, "SELECT id FROM public.exercises WHERE id = $1 FOR KEY SHARE", [squat]);
    expect(onPublic.rows).toHaveLength(0);
  });
});
