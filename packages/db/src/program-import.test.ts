import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { importProgram } from "@gym/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// The importer against the real function and policies, with the fictional example of the repository (issue 58).

const example = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "docs", "examples", "program-import.example.json"), "utf8")) as Record<string, unknown>;

const erin = "00000000-0000-4000-8700-000000000001";
const frank = "00000000-0000-4000-8700-000000000002";
const grace = "00000000-0000-4000-8700-000000000003";

let db: PGlite;

/** Runs the import the way the app would: as the signed in person. */
const importAs = (userId: string, doc: unknown = example) =>
  asUser(db, userId, () => importProgram({ query: (sql, params) => db.query(sql, params) }, doc));

const count = async (sql: string, params: unknown[] = []) => (await db.query<{ n: number }>(sql, params)).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${erin}', 'e@x.test'), ('${frank}', 'f@x.test'), ('${grace}', 'g@x.test')`);
});

afterAll(async () => {
  await db.close();
});

describe("importing the example", () => {
  it("builds 13 weeks, 39 sessions and the lines of every week in the account of the caller", async () => {
    const result = await importAs(erin);
    expect(result).toMatchObject({ weeks: 13, sessions: 39 });
    const program = await db.query<{ user_id: string; created_by: string; origin: string; status: string; name: string }>(
      "SELECT user_id, created_by, origin, status, name FROM public.programs WHERE id = $1",
      [result.programId],
    );
    expect(program.rows[0]).toEqual({ user_id: erin, created_by: erin, origin: "manual", status: "draft", name: "Example 13 week block" });
    expect(await count("SELECT count(*)::int AS n FROM public.program_weeks WHERE program_id = $1", [result.programId])).toBe(13);
    expect(await count("SELECT count(*)::int AS n FROM public.program_phases WHERE program_id = $1", [result.programId])).toBe(6);
    const lines = await count(
      `SELECT count(*)::int AS n FROM public.workout_exercises e
         JOIN public.workout_sections s ON s.id = e.section_id
         JOIN public.workouts w ON w.id = s.workout_id
         JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1`,
      [result.programId],
    );
    expect(lines).toBe(result.lines);
  });

  it("stores a long aerobic amount, up to the ceilings of a plan (ADR 0050)", async () => {
    const long = structuredClone(example) as { progressions: Record<string, ({ reps?: number } | null)[]> };
    long.progressions.plank![0]!.reps = 28800;
    long.progressions.carry![0]!.reps = 30000;
    const { programId } = await importAs(erin, long);
    const stored = await count(
      `SELECT count(*)::int AS n FROM public.workout_exercises e
         JOIN public.workout_sections s ON s.id = e.section_id
         JOIN public.workouts w ON w.id = s.workout_id
         JOIN public.program_weeks k ON k.id = w.program_week_id
        WHERE k.program_id = $1 AND ((e.measure = 'seconds' AND e.reps_max = 28800) OR (e.measure = 'meters' AND e.reps_max = 30000))`,
      [programId],
    );
    expect(stored).toBeGreaterThanOrEqual(2);
  });

  it("stores the measure, per side, load rule and core level, and the load as a percent", async () => {
    const { programId } = await importAs(frank);
    const rows = await db.query<{ slug: string; measure: string; per_side: boolean; load_rule: string; load_type: string; percent_1rm: number | null; fixed_kg: number | null }>(
      `SELECT x.slug, e.measure, e.per_side, e.load_rule, e.load_type, e.percent_1rm::float AS percent_1rm, e.fixed_kg::float AS fixed_kg
         FROM public.workout_exercises e
         JOIN public.exercises x ON x.id = e.exercise_id
         JOIN public.workout_sections s ON s.id = e.section_id
         JOIN public.workouts w ON w.id = s.workout_id
         JOIN public.program_weeks k ON k.id = w.program_week_id
        WHERE k.program_id = $1 AND k.week_number = 1 ORDER BY w.weekday, s.position, e.position`,
      [programId],
    );
    const bySlug = new Map(rows.rows.map((row) => [row.slug, row]));
    expect(bySlug.get("back-squat")).toMatchObject({ measure: "reps", per_side: false, load_rule: "total", load_type: "percent_1rm", percent_1rm: 70, fixed_kg: null });
    expect(bySlug.get("bulgarian-split-squat")).toMatchObject({ per_side: true, load_rule: "per_dumbbell", load_type: "rpe" });
    expect(bySlug.get("plank")).toMatchObject({ measure: "seconds" });
    expect(bySlug.get("farmer-walk")).toMatchObject({ measure: "meters", load_rule: "combined", load_type: "fixed_kg" });
    const levels = await db.query<{ core_level: number }>("SELECT core_level FROM public.program_weeks WHERE program_id = $1 ORDER BY week_number", [programId]);
    expect(levels.rows).toHaveLength(13);
    expect(levels.rows.every((row) => row.core_level >= 1 && row.core_level <= 10)).toBe(true);
  });

  it("starts a line the file does not say from the default of the exercise, like the app, and never replaces what the file says (ADR 0028)", async () => {
    const doc = (lines: object[]) => ({
      version: 1, name: "Defaults", weeks: 1, phases: [], progressions: { p: [{ sets: 3, reps: 30, rpe: 7 }] },
      sessions: [{ weekday: 1, title: "Day", kind: "gym", sections: [{ label: "Main", kind: "strength", exercises: lines }] }],
    });
    const heidi = "00000000-0000-4000-8700-000000000009";
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [heidi, "h@x.test"]);
    const { programId } = await importAs(heidi, doc([
      { exercise: "plank", loadType: "rpe", progression: "p" },
      { exercise: "farmer-walk", loadType: "rpe", progression: "p" },
      { exercise: "farmer-walk", loadType: "rpe", measure: "reps", loadRule: "total", progression: "p" },
    ]));
    const rows = await db.query<{ slug: string; measure: string; load_rule: string }>(
      `SELECT x.slug, e.measure, e.load_rule FROM public.workout_exercises e JOIN public.exercises x ON x.id = e.exercise_id
         JOIN public.workout_sections s ON s.id = e.section_id JOIN public.workouts w ON w.id = s.workout_id
         JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1 ORDER BY e.position`,
      [programId],
    );
    expect(rows.rows).toEqual([
      { slug: "plank", measure: "seconds", load_rule: "total" },
      { slug: "farmer-walk", measure: "meters", load_rule: "combined" },
      { slug: "farmer-walk", measure: "reps", load_rule: "total" },
    ]);
  });

  it("is invisible to someone else", async () => {
    const { programId } = await importAs(erin);
    const seen = await asUser(db, grace, () => db.query("SELECT id FROM public.programs WHERE id = $1", [programId]));
    expect(seen.rows).toHaveLength(0);
  });
});

describe("what the importer refuses", () => {
  it("an invalid file, before touching the database", async () => {
    const before = await count("SELECT count(*)::int AS n FROM public.programs");
    await expect(importAs(grace, { ...example, version: 9 })).rejects.toThrow();
    expect(await count("SELECT count(*)::int AS n FROM public.programs")).toBe(before);
  });

  it("an exercise that is not in the library, leaving nothing behind", async () => {
    const doc = structuredClone(example) as { sessions: { sections: { exercises: { exercise: string }[] }[] }[] };
    doc.sessions[0]!.sections[1]!.exercises[0]!.exercise = "not-a-real-lift";
    await expect(importAs(grace, doc)).rejects.toThrow(/not-a-real-lift/);
    expect(await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [grace])).toBe(0);
  });

  it("the exercises of someone else", async () => {
    await asUser(db, frank, () =>
      db.query("INSERT INTO public.exercises (slug, category, created_by) VALUES ('frank-secret-lift', 'strength', $1)", [frank]),
    );
    const doc = structuredClone(example) as { sessions: { sections: { exercises: { exercise: string }[] }[] }[] };
    doc.sessions[0]!.sections[1]!.exercises[0]!.exercise = "frank-secret-lift";
    await expect(importAs(grace, doc)).rejects.toThrow(/frank-secret-lift/);
    expect(await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [grace])).toBe(0);
  });

  it("picks the own exercise when a private slug equals a public one", async () => {
    const kate = "00000000-0000-4000-8700-000000000007";
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${kate}', 'k@x.test')`);
    const own = await asUser(db, kate, () =>
      db.query<{ id: string }>("INSERT INTO public.exercises (slug, category, created_by) VALUES ('back-squat', 'strength', $1) RETURNING id", [kate]),
    );
    const { programId } = await importAs(kate);
    const used = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id
         JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id
        WHERE k.program_id = $1 AND e.exercise_id = $2`,
      [programId, own.rows[0]!.id],
    );
    expect(used.rows[0]!.n).toBe(13);
  });

  it("a caller that is not signed in", async () => {
    await expect(asUser(db, null, () => importProgram({ query: (sql, params) => db.query(sql, params) }, example), "anon")).rejects.toThrow(/permission denied/i);
  });

  it("the 21st program of a person, with the cap code and nothing half built", async () => {
    const heidi = "00000000-0000-4000-8700-000000000004";
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${heidi}', 'h@x.test')`);
    // A one week file keeps the loop fast, the cap is on programs
    const small = { ...(structuredClone(example) as Record<string, unknown>), weeks: 1, phases: [], coreLevels: undefined, weekNotes: undefined };
    const progressions = Object.fromEntries(Object.entries(example.progressions as Record<string, unknown[]>).map(([name, steps]) => [name, steps.slice(0, 1)]));
    const doc = { ...small, progressions };
    for (let i = 0; i < 20; i++) await importAs(heidi, doc);
    const error = await importAs(heidi, doc).catch((e: unknown) => e);
    expect((error as { code?: string }).code).toBe("23514");
    expect(await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [heidi])).toBe(20);
  });

  it("a line the database refuses, with nothing left behind", async () => {
    // The schema stops bad values first, so the plan is broken below the importer to prove the database alone keeps all or nothing
    const ivan = "00000000-0000-4000-8700-000000000005";
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${ivan}', 'i@x.test')`);
    const failing = {
      query: async (sql: string, params?: unknown[]) => {
        if (sql.includes("create_program")) {
          const plan = JSON.parse(params![2] as string) as { weeks: { workouts: { sections: { exercises: { percent_1rm: number | null }[] }[] }[] }[] };
          const line = plan.weeks.at(-1)!.workouts[0]!.sections[1]!.exercises[0]!;
          line.percent_1rm = 500;
          params = [params![0], params![1], JSON.stringify(plan)];
        }
        return db.query(sql, params);
      },
    };
    await expect(asUser(db, ivan, () => importProgram(failing as never, example))).rejects.toThrow(/check constraint/i);
    expect(await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [ivan])).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM public.program_weeks w JOIN public.programs p ON p.id = w.program_id WHERE p.user_id = $1", [ivan])).toBe(0);
  });
});

describe("create_program without the new keys", () => {
  it("keeps the column defaults, so plans sent by the app before 0013 build the same", async () => {
    const judy = "00000000-0000-4000-8700-000000000006";
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${judy}', 'j@x.test')`);
    const exercise = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE is_public LIMIT 1")).rows[0]!.id;
    const plan = {
      phases: [],
      weeks: [{ week_number: 1, phase_index: null, notes: null, workouts: [{ weekday: 1, title: "t", kind: "gym", sections: [{ position: 1, label: "l", kind: "strength", duration_minutes: null, exercises: [{ exercise_id: exercise, position: 1, sets: 3, reps_min: 5, reps_max: 5, load_type: "percent_1rm", percent_1rm: 70, fixed_kg: null, target_rpe: null, rest_seconds: 90 }] }] }] }],
    };
    await asUser(db, judy, () => db.query("SELECT public.create_program('old', NULL, $1::jsonb)", [JSON.stringify(plan)]));
    const row = await db.query<{ measure: string; per_side: boolean; load_rule: string }>(
      "SELECT e.measure, e.per_side, e.load_rule FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = $1",
      [judy],
    );
    expect(row.rows).toEqual([{ measure: "reps", per_side: false, load_rule: "total" }]);
    const core = await db.query<{ core_level: number | null }>("SELECT k.core_level FROM public.program_weeks k JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = $1", [judy]);
    expect(core.rows[0]!.core_level).toBeNull();
  });

  it("refuses an invalid measure or core level in the plan", async () => {
    const judy = "00000000-0000-4000-8700-000000000006";
    const bad = (week: object) => asUser(db, judy, () => db.query("SELECT public.create_program('bad', NULL, $1::jsonb)", [JSON.stringify({ phases: [], weeks: [week] })]));
    await expect(bad({ week_number: 1, core_level: 11, workouts: [] })).rejects.toThrow(/check constraint/i);
    await expect(bad({ week_number: 1, workouts: [{ weekday: 1, title: "t", kind: "gym", sections: [{ position: 1, label: "l", kind: "strength", exercises: [{ exercise_id: "00000000-0000-4000-8700-0000000000ff", position: 1, measure: "parsecs" }] }] }] })).rejects.toThrow();
  });
});
