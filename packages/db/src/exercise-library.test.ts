import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";
import { seedPerson, type PersonIds } from "./testing/person-data";

// The exercise library screen (issue 143) against the real policies. Row level security is the protection for who can change an
// exercise. For what happens to the data that uses an exercise, the foreign keys are what the database does: the tests below
// document it, and it is the reason the app refuses to delete an exercise that is in use (the database would not).

const ana = "00000000-0000-4000-8900-000000000001";
const ben = "00000000-0000-4000-8900-000000000002";

let db: PGlite;
let a: PersonIds;
let publicExercise: string;

const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0]!.id;
const count = async (sql: string, params: unknown[] = []) => (await db.query<{ n: number }>(sql, params)).rows[0]!.n;

/** A private exercise of Ana, with its two names, written as the owner of the database */
const makeExercise = async (slug: string, owner = ana) => {
  const id = await one("INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ($1, 'strength', false, $2) RETURNING id", [slug, owner]);
  await db.query("INSERT INTO public.exercise_translations (exercise_id, locale, name) VALUES ($1, 'es', 'Nombre'), ($1, 'en', 'Name')", [id]);
  return id;
};

/** The same statements the app sends, as the person: the owner and the private origin in the filter, on top of the policies */
const updateAs = (user: string, id: string) =>
  asUser(db, user, () => db.query("UPDATE public.exercises SET category = 'core' WHERE id = $1 RETURNING id", [id]));
const deleteAs = (user: string, id: string) => asUser(db, user, () => db.query("DELETE FROM public.exercises WHERE id = $1 RETURNING id", [id]));
const renameAs = (user: string, id: string) =>
  asUser(db, user, () => db.query("UPDATE public.exercise_translations SET name = 'Changed' WHERE exercise_id = $1 RETURNING exercise_id", [id]));

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${ana}', 'a@x.test'), ('${ben}', 'b@x.test')`);
  a = await seedPerson(db, ana, "ana");
  publicExercise = await one("SELECT id FROM public.exercises WHERE is_public = true ORDER BY slug LIMIT 1");
});

afterAll(async () => {
  await db.close();
});

describe("who can change an exercise", () => {
  it("lets the owner rename, edit and delete a private exercise of their own", async () => {
    const id = await makeExercise("mine-to-change");
    expect((await updateAs(ana, id)).rows).toHaveLength(1);
    expect((await renameAs(ana, id)).rows).toHaveLength(2);
    expect((await deleteAs(ana, id)).rows).toHaveLength(1);
    expect(await count("SELECT count(*)::int AS n FROM public.exercise_translations WHERE exercise_id = $1", [id])).toBe(0);
  });

  it("does not let another person see, update, rename or delete a private exercise: no row matches and nothing changes", async () => {
    const id = await makeExercise("only-ana");
    expect((await asUser(db, ben, () => db.query("SELECT id FROM public.exercises WHERE id = $1", [id]))).rows).toHaveLength(0);
    expect((await updateAs(ben, id)).rows).toHaveLength(0);
    expect((await renameAs(ben, id)).rows).toHaveLength(0);
    expect((await deleteAs(ben, id)).rows).toHaveLength(0);
    expect(await count("SELECT count(*)::int AS n FROM public.exercises WHERE id = $1 AND category = 'strength'", [id])).toBe(1);
    expect(await count("SELECT count(*)::int AS n FROM public.exercise_translations WHERE exercise_id = $1 AND name <> 'Changed'", [id])).toBe(2);
  });

  it("does not let another person write names onto it either", async () => {
    const id = await makeExercise("no-names-for-ben");
    await expect(asUser(db, ben, () => db.query("INSERT INTO public.exercise_translations (exercise_id, locale, name) VALUES ($1, 'es', 'x') ON CONFLICT (exercise_id, locale) DO UPDATE SET name = 'x'", [id]))).rejects.toThrow();
  });

  it("does not let a person who is not an admin update, rename or delete a public exercise", async () => {
    for (const user of [ana, ben]) {
      expect((await updateAs(user, publicExercise)).rows).toHaveLength(0);
      expect((await renameAs(user, publicExercise)).rows).toHaveLength(0);
      expect((await deleteAs(user, publicExercise)).rows).toHaveLength(0);
    }
    expect(await count("SELECT count(*)::int AS n FROM public.exercises WHERE id = $1", [publicExercise])).toBe(1);
    expect(await count("SELECT count(*)::int AS n FROM public.exercise_translations WHERE exercise_id = $1 AND name = 'Changed'", [publicExercise])).toBe(0);
  });

  it("does not let a person turn their own exercise into a public one or hand it to someone else", async () => {
    const id = await makeExercise("stays-private");
    await expect(asUser(db, ana, () => db.query("UPDATE public.exercises SET is_public = true WHERE id = $1", [id]))).rejects.toThrow();
    await expect(asUser(db, ana, () => db.query("UPDATE public.exercises SET created_by = $2 WHERE id = $1", [id, ben]))).rejects.toThrow();
    await expect(asUser(db, ana, () => db.query("INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ('forged', 'core', false, $1)", [ben]))).rejects.toThrow();
  });

  it("keeps a private slug unique per owner and lets two people use the same one", async () => {
    await makeExercise("shared-slug", ana);
    await makeExercise("shared-slug", ben);
    await expect(makeExercise("shared-slug", ana)).rejects.toThrow();
  });
});

describe("what deleting an exercise does to the data that uses it (why the app checks first)", () => {
  it("removes the routine lines that use it: the foreign key cascades, the database does not block", async () => {
    const id = await makeExercise("used-by-a-line");
    await db.query("INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, percent_1rm) VALUES ($1, $2, 9, 3, 5, 5, 'percent_1rm', 80)", [a.section, id]);
    expect((await deleteAs(ana, id)).rows).toHaveLength(1);
    expect(await count("SELECT count(*)::int AS n FROM public.workout_exercises WHERE exercise_id = $1", [id])).toBe(0);
  });

  it("removes the maxes of it: the foreign key cascades, the database does not block", async () => {
    const id = await makeExercise("used-by-a-max");
    await db.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on, source) VALUES ($1, $2, 100, '2026-10-02', 'manual')", [ana, id]);
    expect((await deleteAs(ana, id)).rows).toHaveLength(1);
    expect(await count("SELECT count(*)::int AS n FROM public.one_rep_maxes WHERE exercise_id = $1", [id])).toBe(0);
  });

  it("blocks the delete when a set was logged with it: the foreign key has no action", async () => {
    const id = await makeExercise("used-by-a-set");
    const log = await one("INSERT INTO public.workout_logs (user_id, performed_on) VALUES ($1, '2026-11-05') RETURNING id", [ana]);
    await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 5, 80)", [log, id]);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    await expect(deleteAs(ana, id)).rejects.toThrow(/foreign key|violates/i);
    expect(await count("SELECT count(*)::int AS n FROM public.exercises WHERE id = $1", [id])).toBe(1);
  });

  it("does not block the delete for a prescription a workout kept: its exercise_id has no foreign key and stays pointing at nothing", async () => {
    const id = await makeExercise("used-by-a-prescription");
    const line = await one("INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, percent_1rm) VALUES ($1, $2, 10, 3, 5, 5, 'percent_1rm', 80) RETURNING id", [a.section, id]);
    const log = await one("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, '2026-11-06', now()) RETURNING id", [ana, a.workout]);
    await db.query("INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, line]);
    expect(await count("SELECT count(*)::int AS n FROM public.workout_log_prescriptions WHERE exercise_id = $1", [id])).toBe(1);
    expect((await deleteAs(ana, id)).rows).toHaveLength(1);
    expect(await count("SELECT count(*)::int AS n FROM public.workout_log_prescriptions WHERE exercise_id = $1", [id])).toBe(1);
  });

  it("is what the usage count of the app reads: the four tables, each scoped to the person through their own rows", async () => {
    const counts = await asUser(db, ana, () =>
      db.query<{ lines: number; sets: number; maxes: number; prescriptions: number }>(
        `SELECT
           (SELECT count(*)::int FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id
              JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id
              JOIN public.programs p ON p.id = k.program_id WHERE e.exercise_id = $1 AND p.user_id = $2) AS lines,
           (SELECT count(*)::int FROM public.set_logs s JOIN public.workout_logs l ON l.id = s.workout_log_id WHERE s.exercise_id = $1 AND l.user_id = $2) AS sets,
           (SELECT count(*)::int FROM public.one_rep_maxes m WHERE m.exercise_id = $1 AND m.user_id = $2) AS maxes,
           (SELECT count(*)::int FROM public.workout_log_prescriptions r JOIN public.workout_logs l ON l.id = r.workout_log_id WHERE r.exercise_id = $1 AND l.user_id = $2) AS prescriptions`,
        [a.exercise, ana],
      ),
    );
    expect(counts.rows[0]).toEqual({ lines: 1, sets: 2, maxes: 2, prescriptions: 1 });
    // Another person sees none of it
    const none = await asUser(db, ben, () => db.query("SELECT count(*)::int AS n FROM public.workout_log_prescriptions WHERE exercise_id = $1", [a.exercise]));
    expect(none.rows[0]).toEqual({ n: 0 });
  });
});
