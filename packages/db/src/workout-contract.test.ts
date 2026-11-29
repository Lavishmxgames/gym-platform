import { buildSetRecord, setInputSchema } from "@gym/shared";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// What the app sends when a person logs a workout must be what the database accepts for them,
// and only for them.

const alice = "00000000-0000-4000-8100-000000000001";
const bob = "00000000-0000-4000-8100-000000000002";
const log = "00000000-0000-4000-8100-0000000000a1";
const denied = /permission denied|row-level security/i;

let db: PGlite;
let exerciseId = "";
let barId = "";
let bobBarId = "";

const record = (weight: { value: number; unit: "kg" | "lb" }, bar: { id: string; weightKg: number } | null, number = 1) => {
  const input = setInputSchema.parse({
    workoutLogId: log,
    exerciseId,
    barId: bar?.id ?? null,
    reps: 5,
    weight,
    rpe: 8,
  });
  const built = buildSetRecord(input, bar, number);
  if (!built.ok) throw new Error(built.error);
  return built.record;
};

const insertSet = (userId: string, row: Record<string, unknown>) => {
  const columns = Object.keys(row);
  return asUser(db, userId, () =>
    db.query(
      `INSERT INTO public.set_logs (${columns.join(", ")}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(", ")}) RETURNING id`,
      columns.map((column) => row[column]),
    ),
  );
};

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
  exerciseId = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]?.id ?? "";
  barId = (await db.query<{ id: string }>("SELECT id FROM public.bars WHERE user_id IS NULL AND name = 'Olympic bar'")).rows[0]?.id ?? "";
  bobBarId =
    (
      await asUser(db, bob, () =>
        db.query<{ id: string }>(`INSERT INTO public.bars (user_id, name, weight_kg) VALUES ('${bob}', 'Bob bar', 30) RETURNING id`),
      )
    ).rows[0]?.id ?? "";
  await asUser(db, alice, () =>
    db.query(`INSERT INTO public.workout_logs (id, user_id, performed_on, started_at) VALUES ('${log}', '${alice}', (timezone('UTC', now()))::date, now())`),
  );
});

afterAll(async () => {
  await db.close();
});

describe("workout log contract", () => {
  it("starts from the seeded library", () => {
    expect(exerciseId).not.toBe("");
    expect(barId).not.toBe("");
  });

  it("stores a set in kilograms exactly as the app builds it", async () => {
    await insertSet(alice, record({ value: 100, unit: "kg" }, { id: barId, weightKg: 20 }));
    const stored = await db.query<{ load_kg: number; bar_kg: number; entered_value: number; entered_unit: string }>(
      `SELECT load_kg::float AS load_kg, bar_kg::float AS bar_kg, entered_value::float AS entered_value, entered_unit FROM public.set_logs WHERE workout_log_id = '${log}' AND set_number = 1`,
    );
    expect(stored.rows[0]).toEqual({ load_kg: 100, bar_kg: 20, entered_value: 100, entered_unit: "kg" });
  });

  it("keeps what was typed in pounds next to the kilograms", async () => {
    await insertSet(alice, record({ value: 135, unit: "lb" }, { id: barId, weightKg: 20 }, 2));
    const stored = await db.query<{ load_kg: number; entered_value: number; entered_unit: string }>(
      `SELECT load_kg::float AS load_kg, entered_value::float AS entered_value, entered_unit FROM public.set_logs WHERE workout_log_id = '${log}' AND set_number = 2`,
    );
    expect(stored.rows[0]).toEqual({ load_kg: 61.235, entered_value: 135, entered_unit: "lb" });
  });

  it("stores a set without a bar", async () => {
    await insertSet(alice, record({ value: 24, unit: "kg" }, null, 3));
    const stored = await db.query<{ bar_id: string | null; bar_kg: number }>(
      `SELECT bar_id, bar_kg::float AS bar_kg FROM public.set_logs WHERE workout_log_id = '${log}' AND set_number = 3`,
    );
    expect(stored.rows[0]).toEqual({ bar_id: null, bar_kg: 0 });
  });

  it("does not let someone else add a set to the workout of another person", async () => {
    await expect(insertSet(bob, record({ value: 60, unit: "kg" }, { id: barId, weightKg: 20 }, 9))).rejects.toThrow(denied);
  });

  it("does not let a person use the private bar of someone else", async () => {
    await expect(insertSet(alice, record({ value: 60, unit: "kg" }, { id: bobBarId, weightKg: 30 }, 9))).rejects.toThrow(denied);
  });

  it("does not let a person read or remove the sets of someone else", async () => {
    const read = await asUser(db, bob, () => db.query(`SELECT id FROM public.set_logs WHERE workout_log_id = '${log}'`));
    expect(read.rows).toHaveLength(0);
    const removed = await asUser(db, bob, () => db.query(`DELETE FROM public.set_logs WHERE workout_log_id = '${log}' RETURNING id`));
    expect(removed.rows).toHaveLength(0);
  });

  it("lets the owner remove a set of an open workout, finish it, and then refuses to remove one (migration 0034)", async () => {
    const removed = await asUser(db, alice, () =>
      db.query(`DELETE FROM public.set_logs WHERE workout_log_id = '${log}' AND set_number = 3 RETURNING id`),
    );
    expect(removed.rows).toHaveLength(1);
    const finished = await asUser(db, alice, () => db.query(`UPDATE public.workout_logs SET ended_at = now() WHERE id = '${log}' RETURNING id`));
    expect(finished.rows).toHaveLength(1);
    await expect(
      asUser(db, alice, () => db.query(`DELETE FROM public.set_logs WHERE workout_log_id = '${log}' AND set_number = 2 RETURNING id`)),
    ).rejects.toThrow(/set_of_finished_workout/);
  });

  it("does not let a person start a workout for someone else", async () => {
    await expect(
      asUser(db, alice, () => db.query(`INSERT INTO public.workout_logs (user_id, performed_on) VALUES ('${bob}', (timezone('UTC', now()))::date)`)),
    ).rejects.toThrow(denied);
  });
});
