import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// The weekly weight is a row of body_metrics (issue 82). Owner writes, a coach reads only with the body_metrics scope,
// and a weight nobody could have is refused by the database (20 to 500 kg).

const id = (n: number) => `00000000-0000-4000-b400-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coachNutrition = id(3);
const coachBody = id(4);
const denied = /permission denied|row-level security/i;
const checkViolation = /check constraint|violates check/i;

let db: PGlite;
const run = (user: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asUser(db, user, () => db.query(sql, params), role);
const add = (user: string, kg: number | null, day = "2026-11-02") =>
  run(user, "INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ($1, $2, $3) RETURNING id", [user, day, kg]);

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coachNutrition}', 'n@x.test'), ('${coachBody}', 'c@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id IN ('${coachNutrition}', '${coachBody}');
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES
      ('${coachNutrition}', '${alice}', 'accepted', '{training,health_samples}'),
      ('${coachBody}', '${alice}', 'accepted', '{body_metrics}');
  `);
});

afterAll(async () => {
  await db.close();
});

describe("the range of the weight", () => {
  it("accepts 20 and 500 kg and no weight at all", async () => {
    await add(alice, 20, "2026-10-01");
    await add(alice, 500, "2026-10-02");
    await add(alice, 72.345, "2026-10-03");
    await add(alice, null, "2026-10-04");
  });

  it("refuses zero, negative, below 20 and above 500 kg", async () => {
    for (const kg of [0, -5, 19.999, 500.001, 2000]) {
      await expect(add(alice, kg), String(kg)).rejects.toThrow(checkViolation);
    }
  });

  it("holds on update too", async () => {
    const created = await add(alice, 70, "2026-10-05");
    const rowId = (created.rows[0] as { id: string }).id;
    await expect(run(alice, "UPDATE public.body_metrics SET weight_kg = 5 WHERE id = $1", [rowId])).rejects.toThrow(checkViolation);
    await run(alice, "UPDATE public.body_metrics SET weight_kg = 71 WHERE id = $1", [rowId]);
  });

  it("is a NOT VALID constraint, so rows that existed before the migration are not refused", async () => {
    const info = await db.query<{ convalidated: boolean }>("SELECT convalidated FROM pg_constraint WHERE conname = 'body_metrics_weight_kg_range'");
    expect(info.rows).toEqual([{ convalidated: false }]);
  });
});

describe("who sees the weight", () => {
  it("another person cannot read, write, move or remove the weights of someone else", async () => {
    const created = await add(alice, 80, "2026-10-10");
    const rowId = (created.rows[0] as { id: string }).id;
    expect((await run(bob, "SELECT id FROM public.body_metrics")).rows).toEqual([]);
    await expect(run(bob, "INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ($1, '2026-10-11', 70)", [alice])).rejects.toThrow(denied);
    expect((await run(bob, "UPDATE public.body_metrics SET weight_kg = 30 WHERE id = $1 RETURNING id", [rowId])).rows).toEqual([]);
    expect((await run(bob, "DELETE FROM public.body_metrics WHERE id = $1 RETURNING id", [rowId])).rows).toEqual([]);
  });

  it("anonymous visitors have no privilege", async () => {
    await expect(run(null, "SELECT * FROM public.body_metrics", [], "anon")).rejects.toThrow(/permission denied/i);
    await expect(run(null, `INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ('${alice}', '2026-10-12', 70)`, [], "anon")).rejects.toThrow(/permission denied/i);
  });

  it("a coach reads the weight only with the body_metrics scope, and never writes it", async () => {
    expect((await run(coachNutrition, "SELECT id FROM public.body_metrics")).rows).toEqual([]);
    expect((await run(coachBody, "SELECT id FROM public.body_metrics")).rows.length).toBeGreaterThan(0);
    await expect(run(coachBody, `INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ('${alice}', '2026-10-13', 70)`)).rejects.toThrow(denied);
  });
});
