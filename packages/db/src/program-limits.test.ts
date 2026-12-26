import { buildProgramPlan, planSlugs, programPlanPayload } from "@gym/shared";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Caps and all or nothing creation of a program, found in the review of the program screens (issue 52).

const alice = "00000000-0000-4000-8600-000000000001";
const carol = "00000000-0000-4000-8600-000000000003";
const dave = "00000000-0000-4000-8600-000000000004";
const coach = "00000000-0000-4000-8600-000000000005";
const cap = /too many rows|check constraint/i;
const check = /check constraint/i;

let db: PGlite;

// These tests fill the caps with many calls of one person: the write rate limit (0050) is not what they check, so the counter starts empty each call
const q = async <T extends object>(userId: string, sql: string, params: unknown[] = []) => {
  await db.exec("DELETE FROM public.write_throttle");
  return asUser(db, userId, () => db.query<T>(sql, params));
};

async function payloadFor(template: "full_body_3" | "blank") {
  const plan = buildProgramPlan(template, "es");
  const exercises = await db.query<{ id: string; slug: string }>(
    "SELECT id, slug FROM public.exercises WHERE is_public AND slug = ANY($1)",
    [planSlugs(plan)],
  );
  return programPlanPayload(plan, new Map(exercises.rows.map((row) => [row.slug, row.id])));
}

async function createProgram(userId: string, template: "full_body_3" | "blank" = "blank") {
  const payload = await payloadFor(template);
  const created = await q<{ id: string }>(userId, "SELECT public.create_program($1, NULL, $2::jsonb) AS id", ["Plan", JSON.stringify(payload)]);
  return created.rows[0]!.id;
}

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(
    `INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${carol}', 'c@x.test'), ('${dave}', 'd@x.test'), ('${coach}', 'k@x.test')`,
  );
});

afterAll(async () => {
  await db.close();
});

describe("create_program", () => {
  it("builds the whole template for the caller", async () => {
    const id = await createProgram(alice, "full_body_3");
    const counts = await q<{ weeks: number; workouts: number }>(
      alice,
      "SELECT (SELECT count(*) FROM public.program_weeks WHERE program_id = $1)::int AS weeks, (SELECT count(*) FROM public.workouts w JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1)::int AS workouts",
      [id],
    );
    expect(counts.rows[0]).toEqual({ weeks: 4, workouts: 12 });
  });

  it("builds nothing when one line of the plan is wrong", async () => {
    const payload = await payloadFor("full_body_3");
    // The last line of the last session asks for 500 percent, the database refuses it and nothing stays
    payload.weeks.at(-1)!.workouts.at(-1)!.sections.at(-1)!.exercises.at(-1)!.percent_1rm = 500;
    await expect(q(carol, "SELECT public.create_program('Plan', NULL, $1::jsonb)", [JSON.stringify(payload)])).rejects.toThrow(check);
    const left = await db.query<{ programs: number; weeks: number }>(
      `SELECT (SELECT count(*) FROM public.programs WHERE user_id = '${carol}')::int AS programs,
              (SELECT count(*) FROM public.program_weeks w JOIN public.programs p ON p.id = w.program_id WHERE p.user_id = '${carol}')::int AS weeks`,
    );
    expect(left.rows[0]).toEqual({ programs: 0, weeks: 0 });
  });

  it("always makes the caller the owner with a manual origin", async () => {
    const id = await createProgram(carol);
    const row = await db.query<{ user_id: string; created_by: string; origin: string }>(
      "SELECT user_id, created_by, origin FROM public.programs WHERE id = $1",
      [id],
    );
    expect(row.rows[0]).toEqual({ user_id: carol, created_by: carol, origin: "manual" });
  });

  it("cannot be called without signing in", async () => {
    await expect(
      asUser(db, null, () => db.query("SELECT public.create_program('x', NULL, '{}'::jsonb)"), "anon"),
    ).rejects.toThrow(/permission denied/i);
  });

  it("refuses a plan that is not a json object", async () => {
    await expect(q(carol, "SELECT public.create_program('x', NULL, '[]'::jsonb)")).rejects.toThrow(/invalid plan/);
  });
});

describe("caps", () => {
  it("allow 20 programs for one person and refuse the 21st, with a code that is not a 5xx", async () => {
    for (let i = 1; i <= 20; i++) await createProgram(dave);
    const error = await createProgram(dave).catch((e: unknown) => e);
    expect((error as Error).message).toMatch(cap);
    expect((error as { code?: string }).code).toBe("23514");
  });

  it("limit the weeks inside a program when someone writes them directly", async () => {
    const id = await createProgram(carol);
    for (let week = 1; week <= 60; week++) {
      await q(carol, "INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, $2)", [id, week]);
    }
    await expect(q(carol, "INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 61)", [id])).rejects.toThrow(cap);
  });
});

describe("values the page could not show", () => {
  it("are refused by the database", async () => {
    const id = await createProgram(carol);
    const week = await q<{ id: string }>(carol, "INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [id]);
    const workout = await q<{ id: string }>(
      carol,
      "INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id",
      [week.rows[0]!.id],
    );
    const section = await q<{ id: string }>(
      carol,
      "INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'l', 'strength') RETURNING id",
      [workout.rows[0]!.id],
    );
    const exercise = (await db.query<{ id: string }>("SELECT id FROM public.exercises LIMIT 1")).rows[0]!.id;
    const insert = (columns: string, values: unknown[]) =>
      q(
        carol,
        `INSERT INTO public.workout_exercises (section_id, exercise_id, position, ${columns}) VALUES ($1, $2, 1, ${values.map((_, i) => `$${i + 3}`).join(", ")})`,
        [section.rows[0]!.id, exercise, ...values],
      );
    await expect(insert("load_type, percent_1rm", ["percent_1rm", 0])).rejects.toThrow(check);
    await expect(insert("load_type, percent_1rm", ["percent_1rm", 500])).rejects.toThrow(check);
    await expect(insert("reps_min, reps_max", [10, 5])).rejects.toThrow(check);
    await expect(insert("target_rpe", [11])).rejects.toThrow(check);
    await expect(insert("load_type, percent_1rm", ["percent_1rm", 75])).resolves.toBeDefined();
    await expect(
      q(carol, "INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 8, 't')", [week.rows[0]!.id]),
    ).rejects.toThrow(check);
  });
});

describe("a coach with consent", () => {
  it("can read the programs of a client, which is why the app limits its queries to the own rows", async () => {
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}'`);
    await db.exec(
      `INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training}')`,
    );
    const seen = await q<{ id: string }>(coach, "SELECT id FROM public.programs WHERE user_id = $1", [alice]);
    expect(seen.rows.length).toBeGreaterThan(0);
    const own = await q<{ id: string }>(coach, "SELECT id FROM public.programs WHERE user_id = $1", [coach]);
    expect(own.rows).toHaveLength(0);
  });
});

describe("exercises of someone else", () => {
  it("cannot be used in a plan, and nothing is left behind", async () => {
    const bob = "00000000-0000-4000-8600-000000000006";
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${bob}', 'b@x.test')`);
    const secret = await q<{ id: string }>(
      bob,
      "INSERT INTO public.exercises (slug, category, created_by) VALUES ('my-secret-lift', 'strength', $1) RETURNING id",
      [bob],
    );
    const count = async () => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.programs WHERE user_id = '${alice}'`)).rows[0]!.n;
    const before = await count();
    const payload = await payloadFor("full_body_3");
    payload.weeks[0]!.workouts[0]!.sections[1]!.exercises[0]!.exercise_id = secret.rows[0]!.id;
    await expect(q(alice, "SELECT public.create_program('Plan', NULL, $1::jsonb)", [JSON.stringify(payload)])).rejects.toThrow(
      /row-level security|violates|permission denied/i,
    );
    expect(await count()).toBe(before);
  });
});
