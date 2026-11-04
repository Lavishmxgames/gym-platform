import { buildProgramPlan, planSlugs, programPlanPayload } from "@gym/shared";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// The program the app builds from the template must be what the database accepts for its owner, written level
// by level, and nobody else can read or change it.

const alice = "00000000-0000-4000-8500-000000000001";
const bob = "00000000-0000-4000-8500-000000000002";
const denied = /permission denied|row-level security|violates/i;

let db: PGlite;
let programId = "";

const q = <T extends object>(userId: string, sql: string, params: unknown[] = []) =>
  asUser(db, userId, () => db.query<T>(sql, params));

/** The same call as createProgramAction: the plan with the ids of the library exercises, built in one transaction. */
async function createFromTemplate(userId: string, template: "full_body_3" | "blank") {
  const plan = buildProgramPlan(template, "es");
  const exercises = await db.query<{ id: string; slug: string }>("SELECT id, slug FROM public.exercises WHERE is_public AND slug = ANY($1)", [planSlugs(plan)]);
  const payload = programPlanPayload(plan, new Map(exercises.rows.map((row) => [row.slug, row.id])));
  const created = await q<{ id: string }>(userId, "SELECT public.create_program($1, NULL, $2::jsonb) AS id", ["Plan", JSON.stringify(payload)]);
  return created.rows[0]!.id;
}

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
  programId = await createFromTemplate(alice, "full_body_3");
});

afterAll(async () => {
  await db.close();
});

describe("a program built from the template", () => {
  it("is accepted for its owner, level by level", async () => {
    const counts = await q<{ weeks: number; workouts: number; lines: number }>(
      alice,
      `SELECT (SELECT count(*) FROM public.program_weeks)::int AS weeks,
              (SELECT count(*) FROM public.workouts)::int AS workouts,
              (SELECT count(*) FROM public.workout_exercises)::int AS lines`,
    );
    expect(counts.rows[0]).toMatchObject({ weeks: 4, workouts: 12 });
    expect(counts.rows[0]!.lines).toBeGreaterThan(40);
  });

  it("accepts an empty program", async () => {
    await expect(createFromTemplate(alice, "blank")).resolves.toEqual(expect.any(String));
  });

  it("is invisible to someone else at every level", async () => {
    for (const table of ["programs", "program_phases", "program_weeks", "workouts", "workout_sections", "workout_exercises"]) {
      const rows = await q(bob, `SELECT 1 FROM public.${table}`);
      expect(rows.rows, table).toHaveLength(0);
    }
  });

  it("cannot be extended or changed by someone else", async () => {
    await expect(q(bob, "INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 9)", [programId])).rejects.toThrow(denied);
    const changed = await q(bob, "UPDATE public.programs SET name = 'mine' WHERE id = $1 RETURNING id", [programId]);
    expect(changed.rows).toHaveLength(0);
    const removed = await q(bob, "DELETE FROM public.programs WHERE id = $1 RETURNING id", [programId]);
    expect(removed.rows).toHaveLength(0);
  });

  it("cannot be created in the name of someone else or with a coach origin", async () => {
    await expect(
      q(bob, "INSERT INTO public.programs (user_id, created_by, origin, name) VALUES ($1, $2, 'manual', 'x')", [alice, bob]),
    ).rejects.toThrow(denied);
    await expect(
      q(bob, "INSERT INTO public.programs (user_id, created_by, origin, name) VALUES ($1, $1, 'coach', 'x')", [bob]),
    ).rejects.toThrow(denied);
  });

  it("goes away with everything under it when the owner removes it", async () => {
    const id = await createFromTemplate(bob, "full_body_3");
    const removed = await q(bob, "DELETE FROM public.programs WHERE id = $1 RETURNING id", [id]);
    expect(removed.rows).toHaveLength(1);
    const left = await db.query<{ n: number }>(
      "SELECT (SELECT count(*) FROM public.program_weeks WHERE program_id = $1)::int AS n",
      [id],
    );
    expect(left.rows[0]?.n).toBe(0);
  });
});
