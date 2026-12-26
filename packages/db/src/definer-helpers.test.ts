import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Behaviour of the two boolean definer helpers of issue 152: app.phase_in_program (migration 0001) and app.log_links_ok (0014).
// Each one answers a yes or no about a pair of ids that the caller passes, and is used in a restrictive UPDATE WITH CHECK policy
// (program_weeks_refs_update and workout_logs_links_update). Today both are SECURITY DEFINER, so the answer does not depend on who asks.
// This file describes that behaviour, with invented people and rows, and then the update that must pass and the update that must be
// refused on the tables that use them. It is the base of the invoker trial recorded in docs/backdoors.md: the same file has to pass
// if a helper is ever changed, or the change is not safe.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const alice = id(1); // owner of the programs and the logs
const bob = id(2); // stranger, no link to anyone
const carol = id(3); // coach with an accepted link to alice, scope training
const erin = id(4); // coach with an accepted link to alice, scope body_metrics only (no training)
const frank = id(5); // coach whose link to alice was revoked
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
const randomA = id(900);
const randomB = id(901);

let db: PGlite;
let squat = "";

const asPerson = <T extends object>(user: string, sql: string, params: unknown[] = []) => asUser(db, user, () => db.query<T>(sql, params));
const answer = async (user: string, sql: string, params: unknown[]): Promise<boolean | null> => (await asPerson<{ ok: boolean | null }>(user, sql, params)).rows[0]!.ok;
const phaseIn = (user: string, phase: string | null, program: string | null) => answer(user, "SELECT app.phase_in_program($1, $2) AS ok", [phase, program]);
const linksOk = (user: string, log: string | null, workout: string | null) => answer(user, "SELECT app.log_links_ok($1, $2) AS ok", [log, workout]);
const denied = /row-level security|permission denied/i;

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
      ('${erin}', 'erin@example.test'), ('${frank}', 'frank@example.test'), ('${gina}', 'gina@example.test');
    UPDATE public.profiles SET role = 'coach' WHERE id IN ('${carol}', '${erin}', '${frank}');
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES
      ('${carol}', '${alice}', 'accepted', '{training}'),
      ('${erin}', '${alice}', 'accepted', '{body_metrics}'),
      ('${frank}', '${alice}', 'revoked', '{training}');

    INSERT INTO public.programs (id, user_id, created_by, name) VALUES
      ('${programA}', '${alice}', '${alice}', 'Own A'), ('${programB}', '${alice}', '${alice}', 'Own B'),
      ('${programCarol}', '${alice}', '${carol}', 'By carol'), ('${programErin}', '${alice}', '${erin}', 'By erin'),
      ('${programFrank}', '${alice}', '${frank}', 'By frank'), ('${programG}', '${gina}', '${gina}', 'Gina');
    INSERT INTO public.program_phases (id, program_id, name, kind, first_week, last_week) VALUES
      ('${phaseA}', '${programA}', 'p', 'strength', 1, 1), ('${phaseB}', '${programB}', 'p', 'strength', 1, 1),
      ('${phaseCarol}', '${programCarol}', 'p', 'strength', 1, 1), ('${phaseErin}', '${programErin}', 'p', 'strength', 1, 1),
      ('${phaseFrank}', '${programFrank}', 'p', 'strength', 1, 1);
    INSERT INTO public.program_weeks (id, program_id, week_number) VALUES
      ('${weekA}', '${programA}', 1), ('${weekCarol}', '${programCarol}', 1),
      ('${weekErin}', '${programErin}', 1), ('${weekFrank}', '${programFrank}', 1), ('${weekG}', '${programG}', 1);
    INSERT INTO public.workouts (id, program_week_id, weekday, title) VALUES
      ('${workoutA1}', '${weekA}', 1, 'One'), ('${workoutA2}', '${weekA}', 2, 'Two'),
      ('${workoutG1}', '${weekG}', 1, 'One'), ('${workoutG2}', '${weekG}', 2, 'Two');
    INSERT INTO public.workout_sections (id, workout_id, position, label, kind) VALUES ('${sectionA}', '${workoutA1}', 1, 'A', 'strength');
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
});

afterAll(async () => {
  await db.close();
});

describe("app.phase_in_program answers the same for every caller", () => {
  it.each(PEOPLE)("%s: a real pair is true, a foreign pair is false", async (_name, user) => {
    expect(await phaseIn(user, phaseA, programA)).toBe(true);
    expect(await phaseIn(user, phaseCarol, programCarol)).toBe(true);
    // A phase of another program, a program of another phase, and a pair of random ids
    expect(await phaseIn(user, phaseA, programB)).toBe(false);
    expect(await phaseIn(user, phaseB, programA)).toBe(false);
    expect(await phaseIn(user, randomA, randomB)).toBe(false);
    expect(await phaseIn(user, randomA, programA)).toBe(false);
  });

  it("is false for a missing id, never null", async () => {
    expect(await phaseIn(alice, null, programA)).toBe(false);
    expect(await phaseIn(alice, phaseA, null)).toBe(false);
    expect(await phaseIn(alice, null, null)).toBe(false);
  });

  it("is not blocked by the policies of program_phases: the stranger and the revoked coach get true for a real pair", async () => {
    // The stranger cannot read the phase, and still gets the answer of the owner. This is what DEFINER does today
    expect((await asPerson(bob, "SELECT id FROM public.program_phases WHERE id = $1", [phaseA])).rows).toHaveLength(0);
    expect((await asPerson(frank, "SELECT id FROM public.program_phases WHERE id = $1", [phaseA])).rows).toHaveLength(0);
    expect(await phaseIn(bob, phaseA, programA)).toBe(true);
    expect(await phaseIn(frank, phaseA, programA)).toBe(true);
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
    await expect(setPhase(alice, weekA, phaseB)).rejects.toThrow(denied);
    await expect(setPhase(alice, weekA, randomA)).rejects.toThrow(denied);
    expect(await phaseOf(weekA)).toBeNull();
  });

  it("lets a coach with training write the week of the program the coach created, and refuses a foreign phase", async () => {
    expect((await setPhase(carol, weekCarol, phaseCarol)).affectedRows).toBe(1);
    expect(await phaseOf(weekCarol)).toBe(phaseCarol);
    await expect(setPhase(carol, weekCarol, phaseA)).rejects.toThrow(denied);
    expect(await phaseOf(weekCarol)).toBe(phaseCarol);
  });

  it("does not let a coach write a week of a program the coach did not create", async () => {
    expect((await setPhase(carol, weekA, phaseA)).affectedRows).toBe(0);
    expect(await phaseOf(weekA)).toBeNull();
  });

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
    await expect(setWorkout(alice, logLinked, workoutA2)).rejects.toThrow(denied);
    await expect(setWorkout(alice, logLinked, null)).rejects.toThrow(denied);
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

  it.each(PEOPLE.filter(([, user]) => user !== alice))("changes nothing for the %s on the logs of other people", async (_name, user) => {
    expect((await setWorkout(user, logPlain, workoutG2)).affectedRows).toBe(0);
    expect((await setWorkout(user, logLinked, workoutA2)).affectedRows).toBe(0);
    expect(await workoutOf(logPlain)).toBe(workoutG1);
    expect(await workoutOf(logLinked)).toBe(workoutA1);
  });
});
