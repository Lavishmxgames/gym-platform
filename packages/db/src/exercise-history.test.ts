import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Exercise history (issue 54) reads performed sets through plain selects, with no view or function of its own, so
// row level security is the only gate. These tests run the same joins the pages ask for, as different people.

const id = (n: number) => `00000000-0000-4000-c000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coachWithScope = id(3);
const coachOtherScope = id(4);
const coachPending = id(5);

let db: PGlite;
let squat = "";

const run = <T extends object>(userId: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asUser(db, userId, () => db.query<T>(sql, params), role);

// What the detail page asks for: the sets of one exercise of one person, with the day and how the line reads the load
const HISTORY = `
  SELECT s.id, l.performed_on, e.load_rule, e.per_side
  FROM public.set_logs s
  JOIN public.workout_logs l ON l.id = s.workout_log_id
  LEFT JOIN public.workout_exercises e ON e.id = s.workout_exercise_id
  WHERE s.exercise_id = $1 AND l.user_id = $2 AND s.completed = true`;
// The same without the filter on the person: what row level security alone lets through
const HISTORY_UNFILTERED = HISTORY.replace("AND l.user_id = $2 ", "AND $2::uuid IS NOT NULL ");

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coachWithScope}', 'c1@x.test'), ('${coachOtherScope}', 'c2@x.test'), ('${coachPending}', 'c3@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id IN ('${coachWithScope}', '${coachOtherScope}', '${coachPending}');
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES
      ('${coachWithScope}', '${alice}', 'accepted', '{training}'),
      ('${coachOtherScope}', '${alice}', 'accepted', '{health_samples}'),
      ('${coachPending}', '${alice}', 'pending', '{training}');
  `);
  squat = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]!.id;

  // Alice: a program with one squat line that counts per dumbbell, one log with a linked set and a free set
  const program = (await db.query<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, 'p', 'manual') RETURNING id", [alice])).rows[0]!.id;
  const week = (await db.query<{ id: string }>("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program])).rows[0]!.id;
  const workout = (await db.query<{ id: string }>("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week])).rows[0]!.id;
  const section = (await db.query<{ id: string }>("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'l', 'strength') RETURNING id", [workout])).rows[0]!.id;
  const line = (
    await db.query<{ id: string }>(
      "INSERT INTO public.workout_exercises (section_id, exercise_id, position, measure, load_rule, per_side, sets, reps_min, reps_max) VALUES ($1, $2, 1, 'reps', 'per_dumbbell', true, 3, 8, 8) RETURNING id",
      [section, squat],
    )
  ).rows[0]!.id;

  const log = (await db.query<{ id: string }>("INSERT INTO public.workout_logs (user_id, workout_id, performed_on) VALUES ($1, $2, '2026-11-01') RETURNING id", [alice, workout])).rows[0]!.id;
  await db.query("INSERT INTO public.set_logs (workout_log_id, workout_exercise_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, 1, 8, 24)", [log, line, squat]);
  // A finished workout takes no new sets (0036): each set goes in while its log is open, then the log is finished (one open log per person)
  await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
  const freeLog = (await db.query<{ id: string }>("INSERT INTO public.workout_logs (user_id, performed_on) VALUES ($1, '2026-11-08') RETURNING id", [alice])).rows[0]!.id;
  await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 5, 100)", [freeLog, squat]);

  // Bob has a set of his own on the same exercise
  const bobLog = (await db.query<{ id: string }>("INSERT INTO public.workout_logs (user_id, performed_on) VALUES ($1, '2026-11-02') RETURNING id", [bob])).rows[0]!.id;
  await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 3, 200)", [bobLog, squat]);
  await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = ANY($1)", [[freeLog, bobLog]]);
});

afterAll(async () => {
  await db.close();
});

describe("history read through row level security", () => {
  it("gives a person their own sets with the day and the way the line reads the load", async () => {
    const result = await run<{ performed_on: string; load_rule: string | null; per_side: boolean | null }>(alice, `${HISTORY} ORDER BY l.performed_on`, [squat, alice]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({ load_rule: "per_dumbbell", per_side: true });
    // A free set has no line, the app reads it as the total on the bar
    expect(result.rows[1]).toMatchObject({ load_rule: null, per_side: null });
  });

  it("does not give a person the sets of someone else, even asking for their id", async () => {
    expect((await run(bob, HISTORY, [squat, alice])).rows).toHaveLength(0);
    expect((await run(bob, HISTORY_UNFILTERED, [squat, alice])).rows).toHaveLength(1);
    expect((await run(bob, HISTORY, [squat, bob])).rows).toHaveLength(1);
  });

  it("does not leak the line of a program of someone else through the join", async () => {
    const result = await run<{ load_rule: string | null }>(bob, "SELECT e.load_rule FROM public.workout_exercises e", []);
    expect(result.rows).toHaveLength(0);
  });

  it("gives a coach with the training scope the rows by consent, but the personal history asks for the own id and gets none", async () => {
    // Row level security lets this coach read the client by design, so the app filter on the own person is what keeps the personal page personal
    expect((await run(coachWithScope, HISTORY_UNFILTERED, [squat, alice])).rows.length).toBeGreaterThan(0);
    expect((await run(coachWithScope, HISTORY, [squat, coachWithScope])).rows).toHaveLength(0);
  });

  it("gives nothing to a coach without the training scope, a pending coach or a stranger, filtered or not", async () => {
    for (const reader of [coachOtherScope, coachPending]) {
      expect((await run(reader, HISTORY_UNFILTERED, [squat, alice])).rows, reader).toHaveLength(0);
      expect((await run(reader, HISTORY, [squat, alice])).rows, reader).toHaveLength(0);
    }
  });

  it("refuses anonymous visitors", async () => {
    await expect(run(null, HISTORY, [squat, alice], "anon")).rejects.toThrow(/permission denied/i);
  });

  it("returns nothing for a signed out caller with the authenticated role", async () => {
    expect((await run(null, HISTORY_UNFILTERED, [squat, alice])).rows).toHaveLength(0);
  });

  it("has the indexes the history needs, so no migration is added for it", async () => {
    const result = await db.query<{ indexdef: string }>("SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('set_logs', 'workout_logs')");
    const defs = result.rows.map((row) => row.indexdef).join("\n");
    expect(defs).toContain("ON public.set_logs USING btree (exercise_id)");
    expect(defs).toContain("ON public.set_logs USING btree (workout_log_id)");
    expect(defs).toContain("ON public.workout_logs USING btree (user_id, performed_on)");
  });
});
