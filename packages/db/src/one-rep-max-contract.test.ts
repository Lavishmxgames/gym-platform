import { buildEstimatedMaxRecord, buildOneRepMaxRecord, oneRepMaxInputSchema } from "@gym/shared";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// What the app writes when a person records a one rep max must be what the database accepts for them,
// and only for them. The app sends the owner explicitly, row level security checks it.

const alice = "00000000-0000-4000-8300-000000000001";
const bob = "00000000-0000-4000-8300-000000000002";
const coach = "00000000-0000-4000-8300-000000000003";
const denied = /permission denied|row-level security/i;
const check = /check constraint/i;

let db: PGlite;
let squat = "";
let olympic = "";
let bobBar = "";

const insert = (userId: string, ownerId: string, record: Record<string, unknown>) => {
  const row = { user_id: ownerId, ...record };
  const columns = Object.keys(row);
  return asUser(db, userId, () =>
    db.query(
      `INSERT INTO public.one_rep_maxes (${columns.join(", ")}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(", ")}) RETURNING id`,
      columns.map((column) => row[column as keyof typeof row]),
    ),
  );
};

const tested = (weight: { value: number; unit: "kg" | "lb" }, day = "2026-11-04", barId: string | null = olympic) => {
  const input = oneRepMaxInputSchema.parse({ exerciseId: squat, barId, weight, measuredOn: day, source: "test" });
  const built = buildOneRepMaxRecord(input, barId ? { weightKg: 20 } : null);
  if (!built.ok) throw new Error(built.error);
  return built.record;
};

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test')`);
  await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}'`);
  await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training}')`);
  squat = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]?.id ?? "";
  olympic = (await db.query<{ id: string }>("SELECT id FROM public.bars WHERE user_id IS NULL AND name = 'Olympic bar'")).rows[0]?.id ?? "";
  bobBar =
    (await asUser(db, bob, () => db.query<{ id: string }>(`INSERT INTO public.bars (user_id, name, weight_kg) VALUES ('${bob}', 'Bob bar', 30) RETURNING id`))).rows[0]?.id ?? "";
});

afterAll(async () => {
  await db.close();
});

describe("one rep max contract", () => {
  it("stores a tested maximum exactly as the app builds it, with what was typed", async () => {
    await insert(alice, alice, tested({ value: 225, unit: "lb" }));
    const stored = await db.query<{ value_kg: number; entered_value: number; entered_unit: string; source: string }>(
      `SELECT value_kg::float AS value_kg, entered_value::float AS entered_value, entered_unit, source FROM public.one_rep_maxes WHERE user_id = '${alice}'`,
    );
    expect(stored.rows[0]).toEqual({ value_kg: 102.058, entered_value: 225, entered_unit: "lb", source: "test" });
  });

  it("stores an estimated maximum with no typed value and no unit", async () => {
    const built = buildEstimatedMaxRecord({ exerciseId: squat, loadKg: 100, reps: 5, measuredOn: "2026-11-05" });
    if (!built.ok) throw new Error("expected a record");
    await insert(alice, alice, built.record);
    const stored = await db.query<{ value_kg: number; entered_value: number | null; entered_unit: string | null; source: string }>(
      `SELECT value_kg::float AS value_kg, entered_value, entered_unit, source FROM public.one_rep_maxes WHERE user_id = '${alice}' AND measured_on = '2026-11-05'`,
    );
    expect(stored.rows[0]).toEqual({ value_kg: 116.667, entered_value: null, entered_unit: null, source: "estimated" });
  });

  it("keeps a creation time to break ties between maximums of the same day", async () => {
    await insert(alice, alice, tested({ value: 130, unit: "kg" }, "2026-11-06"));
    await insert(alice, alice, tested({ value: 128, unit: "kg" }, "2026-11-06"));
    const rows = await db.query<{ value_kg: number }>(
      `SELECT value_kg::float AS value_kg FROM public.one_rep_maxes WHERE user_id = '${alice}' AND measured_on = '2026-11-06' ORDER BY created_at DESC, id LIMIT 1`,
    );
    expect(rows.rows).toHaveLength(1);
  });

  it("does not let a person record a maximum for someone else", async () => {
    await expect(insert(alice, bob, tested({ value: 100, unit: "kg" }))).rejects.toThrow(denied);
  });

  it("does not let a person use the private bar of someone else", async () => {
    await expect(insert(alice, alice, tested({ value: 100, unit: "kg" }, "2026-11-04", bobBar))).rejects.toThrow(denied);
  });

  it("does not let a person read, change or remove the maximums of someone else", async () => {
    const read = await asUser(db, bob, () => db.query("SELECT id FROM public.one_rep_maxes"));
    expect(read.rows).toHaveLength(0);
    const changed = await asUser(db, bob, () => db.query(`UPDATE public.one_rep_maxes SET value_kg = 1 WHERE user_id = '${alice}' RETURNING id`));
    expect(changed.rows).toHaveLength(0);
    const removed = await asUser(db, bob, () => db.query(`DELETE FROM public.one_rep_maxes WHERE user_id = '${alice}' RETURNING id`));
    expect(removed.rows).toHaveLength(0);
  });

  it("lets the owner remove a maximum", async () => {
    const id = (await insert(alice, alice, tested({ value: 90, unit: "kg" }, "2026-11-07"))).rows[0] as { id: string };
    const removed = await asUser(db, alice, () => db.query(`DELETE FROM public.one_rep_maxes WHERE id = '${id.id}' RETURNING id`));
    expect(removed.rows).toHaveLength(1);
  });
});

describe("limits in the database", () => {
  const base = () => ({ exercise_id: squat, measured_on: "2026-12-01", source: "manual", bar_id: null });

  it("reject maximums that no person has", async () => {
    for (const fields of [{ value_kg: 0 }, { value_kg: -5 }, { value_kg: 2001 }]) {
      await expect(insert(alice, alice, { ...base(), entered_value: null, entered_unit: null, ...fields }), JSON.stringify(fields)).rejects.toThrow(check);
    }
  });

  it("reject a typed value without a unit, a unit without a value and a typed value of zero", async () => {
    await expect(insert(alice, alice, { ...base(), value_kg: 100, entered_value: 100, entered_unit: null })).rejects.toThrow(check);
    await expect(insert(alice, alice, { ...base(), value_kg: 100, entered_value: null, entered_unit: "kg" })).rejects.toThrow(check);
    await expect(insert(alice, alice, { ...base(), value_kg: 100, entered_value: 0, entered_unit: "kg" })).rejects.toThrow(check);
  });

  it("accept the edges of the range", async () => {
    await insert(alice, alice, { ...base(), value_kg: 0.001, entered_value: null, entered_unit: null });
    await insert(alice, alice, { ...base(), measured_on: "2026-12-02", value_kg: 2000, entered_value: 2000, entered_unit: "kg" });
  });
});

describe("what a coach can see", () => {
  it("includes the maximums of the client through the policy, which is allowed on purpose", async () => {
    const rows = await asUser(db, coach, () => db.query("SELECT id FROM public.one_rep_maxes"));
    expect(rows.rows.length).toBeGreaterThan(0);
  });

  it("leaves the coach with nothing when the query is limited to the own maximums, as the app does", async () => {
    const rows = await asUser(db, coach, () => db.query(`SELECT id FROM public.one_rep_maxes WHERE user_id = '${coach}'`));
    expect(rows.rows).toHaveLength(0);
  });

  it("does not let a coach record a maximum for a client", async () => {
    await expect(insert(coach, alice, tested({ value: 100, unit: "kg" }))).rejects.toThrow(denied);
  });
});
