import type { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Behaviour of the two boolean helpers of issue 152: app.phase_in_program (migration 0001) and app.log_links_ok (0014).
// Each one answers a yes or no about a pair of ids that the caller passes, and is used in a restrictive UPDATE WITH CHECK policy
// (program_weeks_refs_update and workout_logs_links_update). log_links_ok is SECURITY DEFINER, so its answer does not depend on who asks. phase_in_program is
// SECURITY INVOKER since migration 0054.
// This file describes that behaviour, with invented people and rows, and then the update that must pass and the update that must be
// refused on the tables that use them. It is the base of the invoker trial recorded in docs/backdoors.md: the same file has to pass
// if a helper is ever changed, or the change is not safe.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const alice = id(1); // owner of the programs and the logs
const bob = id(2); // stranger, no link to anyone
const carol = id(3); // coach with an accepted link to alice, scope training
const erin = id(4); // coach with an accepted link to alice, scope body_metrics only (no training)
const frank = id(5); // coach whose link to alice was revoked
const hana = id(7); // owner of a log with unlinked sets only
const ivan = id(8); // owner of a log with one unlinked and one linked set
const gina = id(6); // second owner, so each owner has one open log (index workout_logs_one_open)

const programA = id(200); // alice, her own program
const programB = id(201); // alice, a second program of her own
const programCarol = id(202); // alice, written by carol
const programErin = id(203); // alice, written by erin before the scope changed
const programFrank = id(204); // alice, written by frank before the link was revoked
const phaseA = id(210);
const phaseB = id(211);
const phaseCarol = id(212);
const phaseErin = id(213);
const phaseFrank = id(214);
const weekA = id(220);
const weekCarol = id(221);
const weekErin = id(222);
const weekFrank = id(223);
const workoutA1 = id(230);
const workoutA2 = id(231);
const sectionA = id(240);
const logLinked = id(250); // has a set linked to a line of workoutA1
const logPlain = id(251); // gina, has no linked set
const programG = id(205);
const weekG = id(224);
const workoutG1 = id(232);
const workoutG2 = id(233);
const programH = id(206);
const weekH = id(225);
const workoutH1 = id(234);
const workoutH2 = id(235);
const programI = id(207);
const weekI = id(226);
const workoutI1 = id(236);
const workoutI2 = id(237);
const sectionI = id(241);
const logUnlinked = id(252); // hana, sets with no line
const logMixed = id(253); // ivan, one set with a line and one without
const randomA = id(900);
const randomB = id(901);

let db: PGlite;
let squat = "";

const asPerson = <T extends object>(user: string, sql: string, params: unknown[] = []) => asUser(db, user, () => db.query<T>(sql, params));
const answer = async (user: string, sql: string, params: unknown[]): Promise<boolean | null> => (await asPerson<{ ok: boolean | null }>(user, sql, params)).rows[0]!.ok;
const phaseIn = (user: string, phase: string | null, program: string | null) => answer(user, "SELECT app.phase_in_program($1, $2) AS ok", [phase, program]);
const linksOk = (user: string, log: string | null, workout: string | null) => answer(user, "SELECT app.log_links_ok($1, $2) AS ok", [log, workout]);
// The policy that refuses the write is named in the error, so a test fails only when its own policy is gone
const phasePolicy = /row-level security policy "program_weeks_refs_update"/;
const phaseInsertPolicy = /row-level security policy "program_weeks_refs_insert"/;
const linksPolicy = /row-level security policy "workout_logs_links_update"/;

const PEOPLE: [string, string][] = [
  ["owner", alice],
  ["coach with training", carol],
  ["coach without training", erin],
  ["revoked coach", frank],
  ["stranger", bob],
];

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${alice}', 'alice@example.test'), ('${bob}', 'bob@example.test'), ('${carol}', 'carol@example.test'),
      ('${erin}', 'erin@example.test'), ('${frank}', 'frank@example.test'), ('${gina}', 'gina@example.test'),
      ('${hana}', 'hana@example.test'), ('${ivan}', 'ivan@example.test');
    UPDATE public.profiles SET role = 'coach' WHERE id IN ('${carol}', '${erin}', '${frank}');
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES
      ('${carol}', '${alice}', 'accepted', '{training}'),
      ('${erin}', '${alice}', 'accepted', '{body_metrics}'),
      ('${frank}', '${alice}', 'revoked', '{training}');

    INSERT INTO public.programs (id, user_id, created_by, name) VALUES
      ('${programA}', '${alice}', '${alice}', 'Own A'), ('${programB}', '${alice}', '${alice}', 'Own B'),
      ('${programCarol}', '${alice}', '${carol}', 'By carol'), ('${programErin}', '${alice}', '${erin}', 'By erin'),
      ('${programFrank}', '${alice}', '${frank}', 'By frank'), ('${programG}', '${gina}', '${gina}', 'Gina'),
      ('${programH}', '${hana}', '${hana}', 'Hana'), ('${programI}', '${ivan}', '${ivan}', 'Ivan');
    INSERT INTO public.program_phases (id, program_id, name, kind, first_week, last_week) VALUES
      ('${phaseA}', '${programA}', 'p', 'strength', 1, 1), ('${phaseB}', '${programB}', 'p', 'strength', 1, 1),
      ('${phaseCarol}', '${programCarol}', 'p', 'strength', 1, 1), ('${phaseErin}', '${programErin}', 'p', 'strength', 1, 1),
      ('${phaseFrank}', '${programFrank}', 'p', 'strength', 1, 1);
    INSERT INTO public.program_weeks (id, program_id, week_number) VALUES
      ('${weekA}', '${programA}', 1), ('${weekCarol}', '${programCarol}', 1),
      ('${weekErin}', '${programErin}', 1), ('${weekFrank}', '${programFrank}', 1), ('${weekG}', '${programG}', 1), ('${weekH}', '${programH}', 1), ('${weekI}', '${programI}', 1);
    INSERT INTO public.workouts (id, program_week_id, weekday, title) VALUES
      ('${workoutA1}', '${weekA}', 1, 'One'), ('${workoutA2}', '${weekA}', 2, 'Two'),
      ('${workoutG1}', '${weekG}', 1, 'One'), ('${workoutG2}', '${weekG}', 2, 'Two'),
      ('${workoutH1}', '${weekH}', 1, 'One'), ('${workoutH2}', '${weekH}', 2, 'Two'),
      ('${workoutI1}', '${weekI}', 1, 'One'), ('${workoutI2}', '${weekI}', 2, 'Two');
    INSERT INTO public.workout_sections (id, workout_id, position, label, kind) VALUES ('${sectionA}', '${workoutA1}', 1, 'A', 'strength'), ('${sectionI}', '${workoutI1}', 1, 'A', 'strength');
  `);
  squat = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]!.id;
  const line = (
    await db.query<{ id: string }>(
      "INSERT INTO public.workout_exercises (section_id, exercise_id, position, measure, sets, reps_min, reps_max) VALUES ($1, $2, 1, 'reps', 3, 5, 5) RETURNING id",
      [sectionA, squat],
    )
  ).rows[0]!.id;
  // The log with linked sets and the plain log are open, each of its own person (one open log per person)
  await db.exec(`
    INSERT INTO public.workout_logs (id, user_id, workout_id, performed_on, started_at) VALUES
      ('${logLinked}', '${alice}', '${workoutA1}', (timezone('UTC', now()))::date, now()),
      ('${logPlain}', '${gina}', '${workoutG1}', (timezone('UTC', now()))::date, now());
  `);
  await db.query(
    "INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, measure, set_number, reps, load_kg) VALUES ($1, $2, $3, 'reps', 1, 5, 100)",
    [logLinked, line, squat],
  );
  // Hana: sets with no line. Ivan: one set with a line of his own workout and one without
  const lineI = (
    await db.query<{ id: string }>(
      "INSERT INTO public.workout_exercises (section_id, exercise_id, position, measure, sets, reps_min, reps_max) VALUES ($1, $2, 1, 'reps', 3, 5, 5) RETURNING id",
      [sectionI, squat],
    )
  ).rows[0]!.id;
  await db.exec(`
    INSERT INTO public.workout_logs (id, user_id, workout_id, performed_on, started_at) VALUES
      ('${logUnlinked}', '${hana}', '${workoutH1}', (timezone('UTC', now()))::date, now()),
      ('${logMixed}', '${ivan}', '${workoutI1}', (timezone('UTC', now()))::date, now());
  `);
  await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, measure, set_number, reps, load_kg) VALUES ($1, $2, 'reps', 1, 5, 80), ($1, $2, 'reps', 2, 5, 80)", [logUnlinked, squat]);
  await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, measure, set_number, reps, load_kg) VALUES ($1, $2, 'reps', 1, 5, 80)", [logMixed, squat]);
  await db.query(
    "INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, measure, set_number, reps, load_kg) VALUES ($1, $2, $3, 'reps', 2, 5, 80)",
    [logMixed, lineI, squat],
  );
});

// The update tests change rows, so every test starts from the rows the setup wrote
afterEach(async () => {
  await db.exec(`
    UPDATE public.program_weeks SET phase_id = NULL;
    UPDATE public.workout_logs SET workout_id = '${workoutA1}' WHERE id = '${logLinked}';
    UPDATE public.workout_logs SET workout_id = '${workoutG1}' WHERE id = '${logPlain}';
    UPDATE public.workout_logs SET workout_id = '${workoutH1}' WHERE id = '${logUnlinked}';
    UPDATE public.workout_logs SET workout_id = '${workoutI1}' WHERE id = '${logMixed}';
  `);
});

afterAll(async () => {
  await db.close();
});

describe("app.phase_in_program answers from what the caller can read (SECURITY INVOKER, migration 0054)", () => {
  const readers = PEOPLE.filter(([name]) => name === "owner" || name === "coach with training");
  const others = PEOPLE.filter(([name]) => name !== "owner" && name !== "coach with training");

  it.each(readers)("%s: a real pair is true, a foreign pair is false", async (_name, user) => {
    expect(await phaseIn(user, phaseA, programA)).toBe(true);
    expect(await phaseIn(user, phaseCarol, programCarol)).toBe(true);
    // A phase of another program, a program of another phase, and a pair of random ids
    expect(await phaseIn(user, phaseA, programB)).toBe(false);
    expect(await phaseIn(user, phaseB, programA)).toBe(false);
    expect(await phaseIn(user, randomA, randomB)).toBe(false);
    expect(await phaseIn(user, randomA, programA)).toBe(false);
  });

  it.each(others)("%s: false for a real pair too, the phase cannot be read", async (_name, user) => {
    expect((await asPerson(user, "SELECT id FROM public.program_phases WHERE id = $1", [phaseA])).rows).toHaveLength(0);
    expect(await phaseIn(user, phaseA, programA)).toBe(false);
    expect(await phaseIn(user, phaseCarol, programCarol)).toBe(false);
  });

  it("is false for a missing id, never null", async () => {
    expect(await phaseIn(alice, null, programA)).toBe(false);
    expect(await phaseIn(alice, phaseA, null)).toBe(false);
    expect(await phaseIn(alice, null, null)).toBe(false);
  });

});

describe("app.log_links_ok answers the same for every caller", () => {
  it.each(PEOPLE)("%s: a real pair is true, a foreign pair is false", async (_name, user) => {
    // A log with a linked set stays valid with its own workout only
    expect(await linksOk(user, logLinked, workoutA1)).toBe(true);
    expect(await linksOk(user, logLinked, workoutA2)).toBe(false);
    expect(await linksOk(user, logLinked, null)).toBe(false);
    expect(await linksOk(user, logLinked, randomA)).toBe(false);
    // A log without linked sets accepts any workout, or none
    expect(await linksOk(user, logPlain, workoutG2)).toBe(true);
    expect(await linksOk(user, logPlain, null)).toBe(true);
    // A random log id has no linked set, so it is true
    expect(await linksOk(user, randomA, randomB)).toBe(true);
    expect(await linksOk(user, randomA, null)).toBe(true);
  });

  it("is true for a missing log id, never null", async () => {
    expect(await linksOk(alice, null, workoutA1)).toBe(true);
    expect(await linksOk(alice, null, null)).toBe(true);
  });

  it("is not blocked by the policies of set_logs: the stranger and the revoked coach get the answer of the owner", async () => {
    expect((await asPerson(bob, "SELECT id FROM public.set_logs WHERE workout_log_id = $1", [logLinked])).rows).toHaveLength(0);
    expect((await asPerson(frank, "SELECT id FROM public.set_logs WHERE workout_log_id = $1", [logLinked])).rows).toHaveLength(0);
    expect(await linksOk(bob, logLinked, workoutA2)).toBe(false);
    expect(await linksOk(frank, logLinked, workoutA2)).toBe(false);
  });
});

describe("program_weeks_refs_update, built on app.phase_in_program", () => {
  const phaseOf = async (week: string) => (await db.query<{ phase_id: string | null }>("SELECT phase_id FROM public.program_weeks WHERE id = $1", [week])).rows[0]!.phase_id;
  const setPhase = (user: string, week: string, phase: string | null) => asPerson(user, "UPDATE public.program_weeks SET phase_id = $2 WHERE id = $1", [week, phase]);

  it("lets the owner point a week to a phase of the same program, or to none", async () => {
    expect((await setPhase(alice, weekA, phaseA)).affectedRows).toBe(1);
    expect(await phaseOf(weekA)).toBe(phaseA);
    expect((await setPhase(alice, weekA, null)).affectedRows).toBe(1);
    expect(await phaseOf(weekA)).toBeNull();
  });

  it("refuses the owner a phase of another program, even her own", async () => {
    await expect(setPhase(alice, weekA, phaseB)).rejects.toThrow(phasePolicy);
    await expect(setPhase(alice, weekA, randomA)).rejects.toThrow(phasePolicy);
    expect(await phaseOf(weekA)).toBeNull();
  });

  it("lets a coach with training write the week of the program the coach created, and refuses a foreign phase", async () => {
    expect((await setPhase(carol, weekCarol, phaseCarol)).affectedRows).toBe(1);
    expect(await phaseOf(weekCarol)).toBe(phaseCarol);
    await expect(setPhase(carol, weekCarol, phaseA)).rejects.toThrow(phasePolicy);
    expect(await phaseOf(weekCarol)).toBe(phaseCarol);
  });

  it("does not let a coach write a week of a program the coach did not create", async () => {
    expect((await setPhase(carol, weekA, phaseA)).affectedRows).toBe(0);
    expect(await phaseOf(weekA)).toBeNull();
  });

  // These refusals come from the USING and write policies of the table, not from the helper: the row is not visible to the person,
  // so the update touches 0 rows and the helper is never asked
  it("changes nothing for a coach without the training scope, a revoked coach or a stranger, even with a real pair", async () => {
    expect((await setPhase(erin, weekErin, phaseErin)).affectedRows).toBe(0);
    expect((await setPhase(frank, weekFrank, phaseFrank)).affectedRows).toBe(0);
    expect((await setPhase(bob, weekA, phaseA)).affectedRows).toBe(0);
    expect(await phaseOf(weekErin)).toBeNull();
    expect(await phaseOf(weekFrank)).toBeNull();
    expect(await phaseOf(weekA)).toBeNull();
  });
});

describe("workout_logs_links_update, built on app.log_links_ok", () => {
  const workoutOf = async (log: string) => (await db.query<{ workout_id: string | null }>("SELECT workout_id FROM public.workout_logs WHERE id = $1", [log])).rows[0]!.workout_id;
  const setWorkout = (user: string, log: string, workout: string | null) => asPerson(user, "UPDATE public.workout_logs SET workout_id = $2 WHERE id = $1", [log, workout]);

  it("lets the owner keep the workout of a log that has linked sets", async () => {
    expect((await setWorkout(alice, logLinked, workoutA1)).affectedRows).toBe(1);
    expect(await workoutOf(logLinked)).toBe(workoutA1);
  });

  it("refuses the owner moving or clearing the workout of a log that has linked sets", async () => {
    await expect(setWorkout(alice, logLinked, workoutA2)).rejects.toThrow(linksPolicy);
    await expect(setWorkout(alice, logLinked, null)).rejects.toThrow(linksPolicy);
    expect(await workoutOf(logLinked)).toBe(workoutA1);
  });

  it("lets the owner move or clear the workout of a log without linked sets", async () => {
    expect((await setWorkout(gina, logPlain, workoutG2)).affectedRows).toBe(1);
    expect(await workoutOf(logPlain)).toBe(workoutG2);
    expect((await setWorkout(gina, logPlain, null)).affectedRows).toBe(1);
    expect(await workoutOf(logPlain)).toBeNull();
    expect((await setWorkout(gina, logPlain, workoutG1)).affectedRows).toBe(1);
    expect(await workoutOf(logPlain)).toBe(workoutG1);
  });

  // The refusal comes from the USING of workout_logs_update (the log of another person is not visible), not from the helper
  it.each(PEOPLE.filter(([, user]) => user !== alice))("changes nothing for the %s on the logs of other people", async (_name, user) => {
    expect((await setWorkout(user, logPlain, workoutG2)).affectedRows).toBe(0);
    expect((await setWorkout(user, logLinked, workoutA2)).affectedRows).toBe(0);
    expect(await workoutOf(logPlain)).toBe(workoutG1);
    expect(await workoutOf(logLinked)).toBe(workoutA1);
  });
});

describe("app.log_links_ok counts only the sets that have a line", () => {
  it("is true for a log whose sets have no line, for any workout, and the owner can move or clear the workout", async () => {
    expect(await linksOk(hana, logUnlinked, workoutH2)).toBe(true);
    expect(await linksOk(hana, logUnlinked, workoutA2)).toBe(true);
    expect(await linksOk(hana, logUnlinked, null)).toBe(true);
    const moved = await asPerson(hana, "UPDATE public.workout_logs SET workout_id = $2 WHERE id = $1", [logUnlinked, workoutH2]);
    expect(moved.affectedRows).toBe(1);
    const cleared = await asPerson(hana, "UPDATE public.workout_logs SET workout_id = NULL WHERE id = $1", [logUnlinked]);
    expect(cleared.affectedRows).toBe(1);
  });

  it("stays pinned for a log with one set without a line and one set with a line", async () => {
    expect(await linksOk(ivan, logMixed, workoutI1)).toBe(true);
    expect(await linksOk(ivan, logMixed, workoutI2)).toBe(false);
    expect(await linksOk(ivan, logMixed, null)).toBe(false);
    await expect(asPerson(ivan, "UPDATE public.workout_logs SET workout_id = $2 WHERE id = $1", [logMixed, workoutI2])).rejects.toThrow(linksPolicy);
    await expect(asPerson(ivan, "UPDATE public.workout_logs SET workout_id = NULL WHERE id = $1", [logMixed])).rejects.toThrow(linksPolicy);
  });
});

describe("the helpers are closed to anon", () => {
  it("gives permission denied for function to a signed out caller", async () => {
    await db.exec("GRANT USAGE ON SCHEMA app TO anon");
    try {
      await expect(asUser(db, null, () => db.query("SELECT app.phase_in_program($1, $2)", [phaseA, programA]), "anon")).rejects.toThrow(/permission denied for function/i);
      await expect(asUser(db, null, () => db.query("SELECT app.log_links_ok($1, $2)", [logLinked, workoutA1]), "anon")).rejects.toThrow(/permission denied for function/i);
    } finally {
      await db.exec("REVOKE USAGE ON SCHEMA app FROM anon");
    }
  });
});

describe("the INSERT path of app.phase_in_program: program_weeks_refs_insert and public.create_program", () => {
  it("lets create_program write phases and weeks that point to them", async () => {
    const plan = {
      phases: [{ name: "Base", kind: "strength", first_week: 1, last_week: 1 }, { name: "Peak", kind: "strength", first_week: 2, last_week: 2 }],
      weeks: [{ week_number: 1, phase_index: 0, workouts: [] }, { week_number: 2, phase_index: 1, workouts: [] }],
    };
    const made = await asPerson<{ id: string }>(alice, "SELECT public.create_program($1, NULL, $2::jsonb) AS id", ["Created", JSON.stringify(plan)]);
    const rows = await db.query<{ week_number: number; phase: string }>(
      "SELECT w.week_number, ph.name AS phase FROM public.program_weeks w JOIN public.program_phases ph ON ph.id = w.phase_id WHERE w.program_id = $1 ORDER BY w.week_number",
      [made.rows[0]!.id],
    );
    expect(rows.rows).toEqual([{ week_number: 1, phase: "Base" }, { week_number: 2, phase: "Peak" }]);
  });

  it("lets the owner insert a week that points to a phase of the same program", async () => {
    const added = await asPerson(alice, "INSERT INTO public.program_weeks (program_id, phase_id, week_number) VALUES ($1, $2, 7)", [programA, phaseA]);
    expect(added.affectedRows).toBe(1);
    await db.exec(`DELETE FROM public.program_weeks WHERE program_id = '${programA}' AND week_number = 7`);
  });

  it("lets a coach with training insert a week with a phase in the program the coach created", async () => {
    const added = await asPerson(carol, "INSERT INTO public.program_weeks (program_id, phase_id, week_number) VALUES ($1, $2, 9)", [programCarol, phaseCarol]);
    expect(added.affectedRows).toBe(1);
    await db.exec(`DELETE FROM public.program_weeks WHERE program_id = '${programCarol}' AND week_number = 9`);
  });

  it("refuses a week that points to a phase of another program or to an unknown phase", async () => {
    await expect(asPerson(alice, "INSERT INTO public.program_weeks (program_id, phase_id, week_number) VALUES ($1, $2, 8)", [programA, phaseB])).rejects.toThrow(phaseInsertPolicy);
    await expect(asPerson(alice, "INSERT INTO public.program_weeks (program_id, phase_id, week_number) VALUES ($1, $2, 8)", [programA, randomA])).rejects.toThrow(phaseInsertPolicy);
  });
});
