import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// The last logged weight (issue 313) is a plain select of performed sets. A coach with consent can read a client through row level
// security, so the filter on the owner is what keeps the suggestion personal. Fictitious data only.

const id = (n: number) => `00000000-0000-4000-c000-${String(n).padStart(12, "0")}`;
const client = id(1);
const coach = id(2);
const stranger = id(3);

let db: PGlite;
let squat = "";

const run = (userId: string, sql: string, params: unknown[]) => asUser(db, userId, () => db.query<{ load_kg: string }>(sql, params), "authenticated");

// What the workout screen asks for: the newest day of a log first (issue 325), then the set saved last
const LAST = `
  SELECT s.load_kg
  FROM public.set_logs s
  JOIN public.workout_logs l ON l.id = s.workout_log_id
  WHERE l.user_id = $2 AND s.exercise_id = $1 AND s.measure = 'reps' AND s.load_rule = 'total' AND s.completed AND s.load_kg > 0
  ORDER BY l.performed_on DESC, s.created_at DESC, s.set_number DESC
  LIMIT 1`;
// The workout screen also stops at the day of the log it is filling
const LAST_UP_TO = LAST.replace("AND s.completed", "AND l.performed_on <= $3 AND s.completed");
// The same without the filter on the owner: what row level security alone lets through
const LAST_UNFILTERED = LAST.replace("l.user_id = $2", "$2::uuid IS NOT NULL");

async function logSet(owner: string, load: number) {
  const log = (await db.query<{ id: string }>("INSERT INTO public.workout_logs (user_id, performed_on) VALUES ($1, '2026-11-01') RETURNING id", [owner])).rows[0]!.id;
  await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 5, $3)", [log, squat, load]);
  await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
}

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${client}', 'client@x.test'), ('${coach}', 'coach@x.test'), ('${stranger}', 's@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${client}', 'accepted', '{training}');
  `);
  squat = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]!.id;
  await logSet(coach, 40);
  // The set of the client is the newest one the coach can see
  await logSet(client, 180);
});

afterAll(async () => {
  await db.close();
});

describe("the last logged weight through row level security", () => {
  it("gives a consenting coach their own last weight, not the newer one of the client they can read", async () => {
    expect(Number((await run(coach, LAST_UNFILTERED, [squat, coach])).rows[0]!.load_kg)).toBe(180);
    expect(Number((await run(coach, LAST, [squat, coach])).rows[0]!.load_kg)).toBe(40);
  });

  it("follows the day of the log, not the moment the set was saved", async () => {
    // A past session logged afterwards: saved last, dated before the other one
    const log = (await db.query<{ id: string }>("INSERT INTO public.workout_logs (user_id, performed_on) VALUES ($1, '2026-10-20') RETURNING id", [coach])).rows[0]!.id;
    await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 5, 30)", [log, squat]);
    expect(Number((await run(coach, LAST, [squat, coach])).rows[0]!.load_kg)).toBe(40);
    const upTo = async (day: string) => (await asUser(db, coach, () => db.query<{ load_kg: string }>(LAST_UP_TO, [squat, coach, day]))).rows.map((row) => Number(row.load_kg));
    expect(await upTo("2026-11-01")).toEqual([40]);
    expect(await upTo("2026-10-31")).toEqual([30]);
    expect(await upTo("2026-10-19")).toEqual([]);
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
  });

  it("gives the client their own, and a stranger nothing even asking for the client", async () => {
    expect(Number((await run(client, LAST, [squat, client])).rows[0]!.load_kg)).toBe(180);
    expect((await run(stranger, LAST, [squat, client])).rows).toHaveLength(0);
    expect((await run(stranger, LAST_UNFILTERED, [squat, client])).rows).toHaveLength(0);
  });
});
