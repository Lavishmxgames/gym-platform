import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Free text and json have a size limit in the database, issue 33. The app validates input too, but a person
// can call the API with their own token and skip the app.

const alice = "00000000-0000-4000-8400-000000000001";
const check = /check constraint/i;

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
});

afterAll(async () => {
  await db.close();
});

const own = <T>(fn: () => Promise<T>) => asUser(db, alice, fn);

describe("text limits", () => {
  it("reject a very long display name and accept a normal one", async () => {
    await expect(own(() => db.query("UPDATE public.profiles SET display_name = $1", ["x".repeat(81)]))).rejects.toThrow(check);
    await expect(own(() => db.query("UPDATE public.profiles SET display_name = $1", ["x".repeat(80)]))).resolves.toBeDefined();
  });

  it("count characters, not bytes, so accents and emoji are not penalized twice", async () => {
    await expect(own(() => db.query("UPDATE public.profiles SET display_name = $1", ["é".repeat(80)]))).resolves.toBeDefined();
  });

  it("reject long notes on a private bar", async () => {
    await expect(
      own(() => db.query("INSERT INTO public.bars (user_id, name, weight_kg, notes) VALUES ($1, 'Bar', 20, $2)", [alice, "n".repeat(501)])),
    ).rejects.toThrow(check);
  });

  it("reject a private exercise with too many muscles or a long slug", async () => {
    await expect(
      own(() =>
        db.query("INSERT INTO public.exercises (slug, category, primary_muscles, created_by) VALUES ('a', 'strength', $1, $2)", [
          Array.from({ length: 11 }, (_, i) => `m${i}`),
          alice,
        ]),
      ),
    ).rejects.toThrow(check);
    await expect(
      own(() => db.query("INSERT INTO public.exercises (slug, category, created_by) VALUES ($1, 'strength', $2)", ["s".repeat(81), alice])),
    ).rejects.toThrow(check);
  });

  it("reject long free text in a workout log", async () => {
    await expect(
      own(() =>
        db.query("INSERT INTO public.workout_logs (user_id, performed_on, notes) VALUES ($1, (timezone('UTC', now()))::date, $2)", [alice, "n".repeat(1001)]),
      ),
    ).rejects.toThrow(check);
  });

  it("reject long metric names in goals and test results", async () => {
    await expect(
      own(() => db.query("INSERT INTO public.goals (user_id, metric, target, unit) VALUES ($1, $2, 1, 'kg')", [alice, "m".repeat(61)])),
    ).rejects.toThrow(check);
    await expect(
      own(() =>
        db.query("INSERT INTO public.test_results (user_id, metric, value, unit, measured_on) VALUES ($1, 'm', 1, $2, '2026-11-04')", [
          alice,
          "u".repeat(21),
        ]),
      ),
    ).rejects.toThrow(check);
  });

  it("limit the size of the json of a plan revision", async () => {
    const program = (
      await db.query<{ id: string }>(
        "INSERT INTO public.programs (user_id, name) VALUES ($1, 'P') RETURNING id",
        [alice],
      )
    ).rows[0]!.id;
    const big = JSON.stringify({ text: "x".repeat(70_000) });
    await expect(
      db.query("INSERT INTO public.plan_revisions (program_id, input_summary) VALUES ($1, $2::jsonb)", [program, big]),
    ).rejects.toThrow(check);
    await expect(
      db.query("INSERT INTO public.plan_revisions (program_id, input_summary) VALUES ($1, $2::jsonb)", [program, '{"ok":true}']),
    ).resolves.toBeDefined();
  });
});

describe("array limits", () => {
  it("reject muscle lists that are too long in total", async () => {
    await expect(
      own(() =>
        db.query("INSERT INTO public.exercises (slug, category, primary_muscles, created_by) VALUES ('big', 'strength', $1, $2)", [
          ["m".repeat(500)],
          alice,
        ]),
      ),
    ).rejects.toThrow(check);
  });
});
