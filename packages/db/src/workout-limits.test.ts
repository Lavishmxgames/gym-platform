import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

// Limits that live in the database, found by an independent review: the app validates input, but a person
// can call the API with their own token and skip the app.

const alice = "00000000-0000-4000-8200-000000000001";
const bob = "00000000-0000-4000-8200-000000000002";
const coach = "00000000-0000-4000-8200-000000000003";
const log = "00000000-0000-4000-8200-0000000000a1";

const check = /check constraint/i;
const unique = /unique|duplicate key/i;

let db: PGlite;
let exerciseId = "";

const insertSet = (userId: string, fields: Record<string, unknown>, database: PGlite = db, exercise = exerciseId) => {
  const row = { workout_log_id: log, exercise_id: exercise, set_number: 1, reps: 5, load_kg: 100, bar_kg: 20, ...fields };
  const columns = Object.keys(row);
  return asUser(database, userId, () =>
    database.query(
      `INSERT INTO public.set_logs (${columns.join(", ")}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(", ")}) RETURNING id`,
      columns.map((column) => (row as Record<string, unknown>)[column]),
    ),
  );
};

async function seed(database: PGlite) {
  await database.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test')`);
  await database.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}'`);
  await database.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training}')`);
  await database.exec(`INSERT INTO public.workout_logs (id, user_id, performed_on, started_at) VALUES ('${log}', '${alice}', '2026-11-04', now())`);
}

beforeAll(async () => {
  db = await createTestDb();
  await seed(db);
  exerciseId = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]?.id ?? "";
});

afterAll(async () => {
  await db.close();
});

describe("set numbers", () => {
  it("never repeat inside a workout for the same exercise", async () => {
    await insertSet(alice, { set_number: 1 });
    await insertSet(alice, { set_number: 2 });
    await expect(insertSet(alice, { set_number: 2 })).rejects.toThrow(unique);
  });

  it("can repeat for another exercise or another workout", async () => {
    const other = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'bench-press'")).rows[0]?.id ?? "";
    await insertSet(alice, { set_number: 1 }, db, other);
  });

  it("must be positive", async () => {
    await expect(insertSet(alice, { set_number: 0 })).rejects.toThrow(check);
  });

  it("leave a gap after a removal and the next number is the largest plus one", async () => {
    await insertSet(alice, { set_number: 3 });
    await asUser(db, alice, () => db.query(`DELETE FROM public.set_logs WHERE workout_log_id = '${log}' AND exercise_id = '${exerciseId}' AND set_number = 2`));
    const max = await db.query<{ next: number }>(
      `SELECT (max(set_number) + 1)::int AS next FROM public.set_logs WHERE workout_log_id = '${log}' AND exercise_id = '${exerciseId}'`,
    );
    expect(max.rows[0]?.next).toBe(4);
    // The old rule, count plus one, would give 3 here and repeat a number
    const count = await db.query<{ next: number }>(
      `SELECT (count(*) + 1)::int AS next FROM public.set_logs WHERE workout_log_id = '${log}' AND exercise_id = '${exerciseId}'`,
    );
    expect(count.rows[0]?.next).toBe(3);
  });

  it("have a creation time, so the order of the exercises in a workout is the order they were done", async () => {
    const rows = await db.query<{ created_at: string }>(`SELECT created_at FROM public.set_logs WHERE workout_log_id = '${log}' LIMIT 1`);
    expect(rows.rows[0]?.created_at).toBeDefined();
  });
});

describe("limits in the database", () => {
  it("reject values that no real set has", async () => {
    const bad: Record<string, unknown>[] = [
      { set_number: 10, reps: 0 },
      { set_number: 11, reps: 30000 },
      { set_number: 12, load_kg: -5 },
      { set_number: 13, load_kg: 2001 },
      { set_number: 14, bar_kg: -1 },
      { set_number: 15, bar_kg: 101, load_kg: 200 },
      { set_number: 16, load_kg: 15, bar_kg: 20 },
      { set_number: 17, rpe: 0 },
      { set_number: 18, rpe: 11 },
      { set_number: 19, entered_value: 0 },
      { set_number: 20, entered_value: -3 },
    ];
    for (const fields of bad) {
      await expect(insertSet(alice, fields), JSON.stringify(fields)).rejects.toThrow(check);
    }
  });

  it("accept the edges of the allowed range", async () => {
    await insertSet(alice, { set_number: 30, reps: 1, load_kg: 0, bar_kg: 0 });
    await insertSet(alice, { set_number: 31, reps: 200, load_kg: 2000, bar_kg: 100 });
    await insertSet(alice, { set_number: 32, rpe: 1 });
    await insertSet(alice, { set_number: 33, rpe: 10, entered_value: 0.5 });
  });

  it("apply to the bars of a person as well", async () => {
    for (const weight of [0, -1, 101]) {
      await expect(
        asUser(db, bob, () => db.query(`INSERT INTO public.bars (user_id, name, weight_kg) VALUES ('${bob}', 'Bad bar ${weight}', ${weight})`)),
      ).rejects.toThrow(check);
    }
    await asUser(db, bob, () => db.query(`INSERT INTO public.bars (user_id, name, weight_kg) VALUES ('${bob}', 'Heavy bar', 100)`));
  });

  it("apply to the effort and the end of a workout", async () => {
    await expect(
      asUser(db, alice, () => db.query(`UPDATE public.workout_logs SET perceived_effort = 11 WHERE id = '${log}'`)),
    ).rejects.toThrow(check);
    await expect(
      asUser(db, alice, () => db.query(`UPDATE public.workout_logs SET ended_at = started_at - interval '1 hour' WHERE id = '${log}'`)),
    ).rejects.toThrow(check);
    await asUser(db, alice, () => db.query(`UPDATE public.workout_logs SET perceived_effort = 8, ended_at = now() + interval '1 hour' WHERE id = '${log}'`));
  });
});

describe("a database before this migration", () => {
  it("accepts the rows that the migration now rejects, which is why the tests above matter", async () => {
    const before = await createTestDb({ migrations: migrationFiles().findIndex((file) => file.endsWith("workout_log_limits.sql")) });
    await seed(before);
    const squat = (await before.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]?.id ?? "";
    await insertSet(alice, { set_number: 1, load_kg: -5 }, before, squat);
    await insertSet(alice, { set_number: 2, reps: 30000 }, before, squat);
    await insertSet(alice, { set_number: 2 }, before, squat);
    await before.close();
  });
});

describe("what a coach can see", () => {
  it("includes the workouts of the client, which is allowed on purpose", async () => {
    const rows = await asUser(db, coach, () => db.query("SELECT id FROM public.workout_logs"));
    expect(rows.rows).toHaveLength(1);
  });

  it("leaves the coach with nothing when the query is limited to the own workouts, as the app does", async () => {
    const rows = await asUser(db, coach, () => db.query(`SELECT id FROM public.workout_logs WHERE user_id = '${coach}'`));
    expect(rows.rows).toHaveLength(0);
  });

  it("does not let a coach write sets for a client", async () => {
    await expect(insertSet(coach, { set_number: 40 })).rejects.toThrow(/permission denied|row-level security/i);
  });
});
