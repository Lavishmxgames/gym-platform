import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import type { CatalogExercise, Decisions } from "@gym/shared";
import { exerciseRefs, matchExercises, parseRoutineText, prepareImport, programPlanPayload } from "@gym/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Import a routine from a file (issue 140, part A, ADR 0016) against the real function and policies, with the made up fixture.

const fixtureText = readFileSync(join(import.meta.dirname, "..", "..", "..", "docs", "examples", "routine-import.example.json"), "utf8");

const ana = "00000000-0000-4000-8800-000000000001";
const ben = "00000000-0000-4000-8800-000000000002";
const cara = "00000000-0000-4000-8800-000000000003";

let db: PGlite;

/** The library as the person sees it, read with their session like the server does. */
async function catalogOf(userId: string): Promise<CatalogExercise[]> {
  const rows = await asUser(db, userId, () =>
    db.query<{ id: string; slug: string; own: boolean; names: string[] }>(
      `SELECT e.id, e.slug, (e.created_by IS NOT NULL) AS own,
              coalesce(array_agg(t.name) FILTER (WHERE t.name IS NOT NULL), '{}') AS names
         FROM public.exercises e LEFT JOIN public.exercise_translations t ON t.exercise_id = e.id
        GROUP BY e.id`,
    ),
  );
  return rows.rows;
}

const createAll = async (userId: string, text = fixtureText) => {
  const catalog = await catalogOf(userId);
  const parsed = parseRoutineText(text, "en");
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  const { unknown } = matchExercises(exerciseRefs(parsed.doc), catalog);
  const decisions: Decisions = Object.fromEntries(unknown.map((entry) => [entry.key, { action: "create" as const }]));
  return { catalog, unknown, prepared: prepareImport(text, "en", catalog, decisions) };
};

const callCreate = (userId: string, name: string, plan: unknown) =>
  asUser(db, userId, () => db.query<{ id: string }>("SELECT public.create_program($1, NULL, $2::jsonb) AS id", [name, JSON.stringify(plan)]));

const count = async (sql: string, params: unknown[] = []) => (await db.query<{ n: number }>(sql, params)).rows[0]!.n;
const linesOf = (programId: string) =>
  count(
    `SELECT count(*)::int AS n FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id
       JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1`,
    [programId],
  );

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${ana}', 'a@x.test'), ('${ben}', 'b@x.test'), ('${cara}', 'c@x.test')`);
});

afterAll(async () => {
  await db.close();
});

describe("a full import of the fictional fixture", () => {
  let programId = "";
  let expected = { weeks: 0, sessions: 0, lines: 0, newExercises: 0 };
  let duration = 0;

  beforeAll(async () => {
    const { prepared } = await createAll(ana);
    if (!prepared.ok) throw new Error(JSON.stringify(prepared));
    expected = prepared.counts;
    const started = performance.now();
    const created = await callCreate(ana, prepared.name, prepared.payload);
    duration = performance.now() - started;
    programId = created.rows[0]!.id;
  }, 120_000);

  it("creates a draft that is manual, owned by the person who imported it", async () => {
    const program = await db.query<{ user_id: string; created_by: string; status: string; origin: string; starts_on: string | null }>(
      "SELECT user_id, created_by, status, origin, starts_on FROM public.programs WHERE id = $1",
      [programId],
    );
    expect(program.rows[0]).toEqual({ user_id: ana, created_by: ana, status: "draft", origin: "manual", starts_on: null });
  });

  it("creates every week, session and line of the preview, and no more", async () => {
    expect(expected.weeks).toBe(13);
    expect(await count("SELECT count(*)::int AS n FROM public.program_weeks WHERE program_id = $1", [programId])).toBe(expected.weeks);
    expect(
      await count(
        "SELECT count(*)::int AS n FROM public.workouts w JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1",
        [programId],
      ),
    ).toBe(expected.sessions);
    expect(await linesOf(programId)).toBe(expected.lines);
    expect(await count("SELECT count(*)::int AS n FROM public.program_phases WHERE program_id = $1", [programId])).toBe(6);
  });

  it("builds the whole block in a time that fits a request", () => {
    // About 900 lines with the cap triggers running on each one. The limit of a request is far above this
    expect(duration).toBeLessThan(30_000);
  });

  it("stores the label, the note, the running kilometers and the core level of each week", async () => {
    const week = await db.query<{ label: string; notes: string | null; target_run_km: number; core_level: number | null }>(
      "SELECT label, notes, target_run_km::float AS target_run_km, core_level FROM public.program_weeks WHERE program_id = $1 AND week_number = 1",
      [programId],
    );
    expect(week.rows[0]).toMatchObject({ label: "Jan 6-12", target_run_km: 18, core_level: 1 });
    const last = await db.query<{ core_level: number | null }>("SELECT core_level FROM public.program_weeks WHERE program_id = $1 AND week_number = 13", [programId]);
    expect(last.rows[0]!.core_level).toBeNull();
  });

  it("stores the main lifts as a percent of the 1RM that changes by week, never as kilograms", async () => {
    const rows = await db.query<{ week_number: number; sets: number; reps_min: number; percent_1rm: number; fixed_kg: number | null; bar_kg: number; equipment: string }>(
      `SELECT k.week_number, e.sets, e.reps_min, e.percent_1rm::float AS percent_1rm, e.fixed_kg::float AS fixed_kg, e.bar_kg::float AS bar_kg, e.equipment
         FROM public.workout_exercises e JOIN public.exercises x ON x.id = e.exercise_id
         JOIN public.workout_sections s ON s.id = e.section_id JOIN public.workouts w ON w.id = s.workout_id
         JOIN public.program_weeks k ON k.id = w.program_week_id
        WHERE k.program_id = $1 AND x.slug = 'back-squat' ORDER BY k.week_number`,
      [programId],
    );
    expect(rows.rows).toHaveLength(12);
    expect(rows.rows[0]).toMatchObject({ week_number: 1, sets: 5, reps_min: 5, percent_1rm: 65, fixed_kg: null, bar_kg: 20, equipment: "Barbell" });
    expect(rows.rows[11]).toMatchObject({ week_number: 12, sets: 3, reps_min: 1, percent_1rm: 87.5 });
    const hex = await db.query<{ bar_kg: number }>(
      `SELECT DISTINCT e.bar_kg::float AS bar_kg FROM public.workout_exercises e JOIN public.exercises x ON x.id = e.exercise_id WHERE x.slug = 'trap-bar-deadlift'
          AND e.section_id IN (SELECT s.id FROM public.workout_sections s JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1)`,
      [programId],
    );
    expect(hex.rows).toEqual([{ bar_kg: 27.5 }]);
  });

  it("keeps free text lines as text, with the cue, the unit and no sets, reps or invented rest", async () => {
    const rows = await db.query<{ sets: number | null; reps_min: number | null; rest_seconds: number | null; prescription_text: string; notes: string | null; unit_text: string | null }>(
      `SELECT e.sets, e.reps_min, e.rest_seconds, e.prescription_text, e.notes, e.unit_text
         FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id JOIN public.workouts w ON w.id = s.workout_id
         JOIN public.program_weeks k ON k.id = w.program_week_id
        WHERE k.program_id = $1 AND k.week_number = 1 AND e.prescription_text IS NOT NULL ORDER BY w.weekday, s.position, e.position LIMIT 3`,
      [programId],
    );
    expect(rows.rows[0]).toEqual({ sets: null, reps_min: null, rest_seconds: null, prescription_text: "10 min", notes: null, unit_text: null });
    const neck = await db.query<{ notes: string }>("SELECT e.notes FROM public.workout_exercises e JOIN public.exercises x ON x.id = e.exercise_id JOIN public.exercise_translations t ON t.exercise_id = x.id WHERE t.name = 'Neck block A' LIMIT 1");
    expect(neck.rows[0]!.notes).toMatch(/Never to failure/);
  });

  it("stores a load added to the body only in the weeks that have it", async () => {
    const rows = await db.query<{ week_number: number; load_type: string; load_rule: string; fixed_kg: number | null }>(
      `SELECT k.week_number, e.load_type, e.load_rule, e.fixed_kg::float AS fixed_kg
         FROM public.workout_exercises e JOIN public.exercise_translations t ON t.exercise_id = e.exercise_id AND t.locale = 'en'
         JOIN public.workout_sections s ON s.id = e.section_id JOIN public.workouts w ON w.id = s.workout_id
         JOIN public.program_weeks k ON k.id = w.program_week_id
        WHERE k.program_id = $1 AND t.name = 'Dips' AND k.week_number IN (1, 3) ORDER BY k.week_number`,
      [programId],
    );
    expect(rows.rows).toEqual([
      { week_number: 1, load_type: "bodyweight", load_rule: "total", fixed_kg: null },
      { week_number: 3, load_type: "fixed_kg", load_rule: "added_to_bodyweight", fixed_kg: 5 },
    ]);
  });

  it("creates the unknown exercises as private exercises of the person, in both languages", async () => {
    const created = await db.query<{ slug: string; is_public: boolean; created_by: string; names: string }>(
      `SELECT e.slug, e.is_public, e.created_by, string_agg(t.locale::text, ',' ORDER BY t.locale) AS names
         FROM public.exercises e JOIN public.exercise_translations t ON t.exercise_id = e.id WHERE e.created_by = $1 GROUP BY e.id`,
      [ana],
    );
    expect(created.rows).toHaveLength(expected.newExercises);
    expect(expected.newExercises).toBeGreaterThan(20);
    expect(created.rows[0]).toMatchObject({ is_public: false, created_by: ana, names: "es,en" });
    expect(created.rows.every((row) => !row.is_public && row.created_by === ana && row.names === "es,en")).toBe(true);
  });

  it("is invisible to other people, with its private exercises too", async () => {
    for (const other of [ben, cara]) {
      const seen = await asUser(db, other, () => db.query("SELECT id FROM public.programs WHERE id = $1", [programId]));
      expect(seen.rows).toHaveLength(0);
      const lines = await asUser(db, other, () => db.query("SELECT id FROM public.program_weeks WHERE program_id = $1", [programId]));
      expect(lines.rows).toHaveLength(0);
      const exercises = await asUser(db, other, () => db.query("SELECT id FROM public.exercises WHERE created_by = $1", [ana]));
      expect(exercises.rows).toHaveLength(0);
    }
  });
});

describe("what the import cannot do", () => {
  it("leaves the data of another person untouched", async () => {
    const before = await createAll(ben);
    if (!before.prepared.ok) throw new Error("not ready");
    const mine = await callCreate(ben, before.prepared.name, before.prepared.payload);
    const snapshot = async () => (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [ben])).rows[0]!.n;
    const benPrograms = await snapshot();
    const benExercises = await count("SELECT count(*)::int AS n FROM public.exercises WHERE created_by = $1", [ben]);
    await createAll(cara).then(async ({ prepared }) => {
      if (!prepared.ok) throw new Error("not ready");
      await callCreate(cara, prepared.name, prepared.payload);
    });
    expect(await snapshot()).toBe(benPrograms);
    expect(await count("SELECT count(*)::int AS n FROM public.exercises WHERE created_by = $1", [ben])).toBe(benExercises);
    expect(await linesOf(mine.rows[0]!.id)).toBe(before.prepared.counts.lines);
  }, 120_000);

  it("cannot use a private exercise of someone else on a line", async () => {
    const secret = await asUser(db, ben, () => db.query<{ id: string }>("SELECT id FROM public.exercises WHERE created_by = $1 LIMIT 1", [ben]));
    const stolen = secret.rows[0]!.id;
    const plan = { phases: [], weeks: [{ week_number: 1, workouts: [{ weekday: 1, title: "t", kind: "gym", sections: [{ position: 1, label: "l", kind: "strength", exercises: [{ exercise_id: stolen, position: 1, load_type: "bodyweight" }] }] }] }] };
    const before = await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [ana]);
    await expect(callCreate(ana, "stolen", plan)).rejects.toThrow();
    expect(await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [ana])).toBe(before);
  });

  it("cannot be called without a session", async () => {
    await expect(asUser(db, null, () => db.query("SELECT public.create_program('x', NULL, '{}'::jsonb)"))).rejects.toThrow();
    await expect(asUser(db, null, () => db.query("SELECT public.create_program('x', NULL, '{}'::jsonb)"), "anon")).rejects.toThrow();
  });

  it("allows a private slug equal to a public one, and the app never sends it (decision of issue 140)", async () => {
    // The database rule is the one of migration 0001: unique per owner, and unique among public exercises. A private copy of a
    // public slug is legal, the lookup of the importer prefers the own exercise, and slugFromName never produces one because
    // it avoids every slug the person can see. Nobody can create a PUBLIC exercise through the plan, see the next test
    const plan = {
      new_exercises: [{ key: "k", slug: "back-squat", category: "strength", name_es: "Mia", name_en: "Mine" }],
      phases: [],
      weeks: [{ week_number: 1, workouts: [{ weekday: 1, title: "t", kind: "gym", sections: [{ position: 1, label: "l", kind: "strength", exercises: [{ new_exercise_key: "k", position: 1, load_type: "bodyweight" }] }] }] }],
    };
    await callCreate(cara, "twin", plan);
    const rows = await db.query<{ is_public: boolean; created_by: string | null }>("SELECT is_public, created_by FROM public.exercises WHERE slug = 'back-squat' ORDER BY is_public");
    expect(rows.rows).toEqual([{ is_public: false, created_by: cara }, { is_public: true, created_by: null }]);
    // The same person cannot make the same private slug twice, and the program is not left behind
    const programs = await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [cara]);
    await expect(callCreate(cara, "twin again", plan)).rejects.toThrow(/duplicate|unique/i);
    expect(await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [cara])).toBe(programs);
  });

  it("makes new exercises private whatever the plan says", async () => {
    const plan = (slug: string) => ({
      new_exercises: [{ key: "k", slug, category: "core", name_es: "Mine", name_en: "Mine", is_public: true, created_by: ben }],
      phases: [],
      weeks: [{ week_number: 1, workouts: [{ weekday: 1, title: "t", kind: "gym", sections: [{ position: 1, label: "l", kind: "core", exercises: [{ new_exercise_key: "k", position: 1, load_type: "bodyweight" }] }] }] }],
    });
    const ok = await callCreate(ana, "private", plan("my-own-move"));
    const exercise = await db.query<{ is_public: boolean; created_by: string }>("SELECT is_public, created_by FROM public.exercises WHERE slug = 'my-own-move'");
    expect(exercise.rows).toEqual([{ is_public: false, created_by: ana }]);
    expect(ok.rows[0]!.id).toBeTruthy();
    const before = await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [cara]);
    // An exercise created for the line is refused when the slug is not valid, and the program is not left behind
    await expect(callCreate(cara, "bad slug", plan("x".repeat(81)))).rejects.toThrow();
    expect(await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [cara])).toBe(before);
    expect(await count("SELECT count(*)::int AS n FROM public.exercises WHERE created_by = $1 AND slug = $2", [cara, "x".repeat(81)])).toBe(0);
  });

  it("builds everything or nothing: a value out of range in the last line leaves no program and no new exercise", async () => {
    const { prepared } = await createAll(cara);
    if (!prepared.ok) throw new Error("not ready");
    const payload = structuredClone(prepared.payload) as { weeks: { workouts: { sections: { exercises: Record<string, unknown>[] }[] }[] }[] };
    const lastWeek = payload.weeks[payload.weeks.length - 1]!;
    const lastSection = lastWeek.workouts[lastWeek.workouts.length - 1]!.sections.at(-1)!;
    lastSection.exercises.at(-1)!.bar_kg = 500;
    const programs = await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [cara]);
    const exercises = await count("SELECT count(*)::int AS n FROM public.exercises WHERE created_by = $1", [cara]);
    await expect(callCreate(cara, prepared.name, payload)).rejects.toThrow(/bar_kg_range/);
    expect(await count("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [cara])).toBe(programs);
    expect(await count("SELECT count(*)::int AS n FROM public.exercises WHERE created_by = $1", [cara])).toBe(exercises);
  }, 120_000);

  it("refuses a line that points to no exercise and a list of new exercises that is not a list", async () => {
    const empty = { phases: [], weeks: [{ week_number: 1, workouts: [{ weekday: 1, title: "t", kind: "gym", sections: [{ position: 1, label: "l", kind: "strength", exercises: [{ position: 1, load_type: "bodyweight" }] }] }] }] };
    await expect(callCreate(ana, "none", empty)).rejects.toThrow(/invalid plan/);
    await expect(callCreate(ana, "list", { phases: [], weeks: [], new_exercises: "all" })).rejects.toThrow(/invalid plan/);
    const many = { phases: [], weeks: [], new_exercises: Array.from({ length: 201 }, (_, i) => ({ key: `k${i}`, slug: `s-${i}`, category: "core", name_es: "x" })) };
    await expect(callCreate(ana, "many", many)).rejects.toThrow(/limit_reached: too many new exercises/);
  });

  it("refuses a plan above the byte limit of the function and one with a repeated key", async () => {
    await expect(callCreate(ana, "big", { phases: [], weeks: [], padding: "x".repeat(650_000) })).rejects.toThrow(/limit_reached: plan too large/);
    const twice = { new_exercises: [{ key: "k", slug: "twin-a", category: "core", name_es: "A" }, { key: "k", slug: "twin-b", category: "core", name_es: "B" }], phases: [], weeks: [] };
    await expect(callCreate(ana, "twice", twice)).rejects.toThrow(/invalid plan/);
  });
});

describe("compatibility with the app before this change", () => {
  it("builds the same program from a plan without the new keys", async () => {
    const plan = programPlanPayload(
      { phases: [], weeks: [{ weekNumber: 1, phaseIndex: 0, notes: "note", workouts: [{ weekday: 1, title: "Old", kind: "gym", sections: [{ position: 1, label: "Main", kind: "strength", durationMinutes: 30, exercises: [{ slug: "back-squat", position: 1, sets: 3, repsMin: 5, repsMax: 5, loadType: "percent_1rm", percent1rm: 70, fixedKg: null, targetRpe: null, restSeconds: 120 }] }] }] }] },
      new Map([["back-squat", (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat' AND is_public")).rows[0]!.id]]),
    );
    expect(Object.keys(plan)).toEqual(["phases", "weeks"]);
    const created = await callCreate(ana, "Old way", plan);
    const line = await db.query<{ sets: number; notes: string | null; prescription_text: string | null; unit_text: string | null; equipment: string | null; bar_kg: number | null; label: string | null }>(
      `SELECT e.sets, e.notes, e.prescription_text, e.unit_text, e.equipment, e.bar_kg, k.label
         FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id JOIN public.workouts w ON w.id = s.workout_id
         JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1`,
      [created.rows[0]!.id],
    );
    expect(line.rows).toEqual([{ sets: 3, notes: null, prescription_text: null, unit_text: null, equipment: null, bar_kg: null, label: null }]);
  });

  it("keeps the signature and the grants of create_program", async () => {
    const info = await db.query<{ definer: boolean; config: string[]; anon: boolean; authenticated: boolean }>(
      `SELECT p.prosecdef AS definer, p.proconfig AS config, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated
         FROM pg_proc p WHERE p.oid = 'public.create_program(text, text, jsonb)'::regprocedure`,
    );
    expect(info.rows[0]).toEqual({ definer: false, config: ['search_path=""'], anon: false, authenticated: true });
  });

  it("applies on top of a database that already has programs, without changing them", async () => {
    const before = await createTestDb({ migrations: 27 });
    await before.exec(`INSERT INTO auth.users (id, email) VALUES ('${ana}', 'a@x.test')`);
    const seeded = await asUser(before, ana, () =>
      before.query<{ id: string }>(
        "SELECT public.create_program('Before', NULL, $1::jsonb) AS id",
        [JSON.stringify({ phases: [], weeks: [{ week_number: 1, notes: "kept", workouts: [] }] })],
      ),
    );
    const { migrationFiles } = await import("./testing/pglite");
    const file = migrationFiles()[27]!;
    await before.exec(readFileSync(file, "utf8"));
    const row = await before.query<{ notes: string; label: string | null }>("SELECT notes, label FROM public.program_weeks WHERE program_id = $1", [seeded.rows[0]!.id]);
    expect(row.rows).toEqual([{ notes: "kept", label: null }]);
    await before.close();
  });
});
