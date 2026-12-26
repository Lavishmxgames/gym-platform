import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";
import { asSession } from "./testing/session";

// The rate limit of the writes of a signed in person, migration 0050 (issue 100, ADR 0045). The limit lives in triggers, so the tests write
// the way the API does: as the role authenticated with a session, one statement per call, through row level security.

const alice = "00000000-0000-4000-8000-0000000000a1";
const bob = "00000000-0000-4000-8000-0000000000b2";

let db: PGlite;
let exercise: string;
let aliceLog: string;
let bobLog: string;

const as = <T>(user: string | null, fn: () => Promise<T>) => asUser(db, user, fn);
const water = (user: string, n = 1) => as(user, () => db.query("INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, current_date, $2, 'ml', $2)", [user, 100 + (n % 50)]));
const food = (user: string) =>
  as(user, () => db.query("INSERT INTO public.food_logs (user_id, logged_on, meal, name, entered_value, entered_unit, grams, kcal) VALUES ($1, current_date, 'lunch', 'Rice', 100, 'g', 100, 130)", [user]));
const profile = (user: string, n: number) => as(user, () => db.query("UPDATE public.profiles SET display_name = $2 WHERE id = $1", [user, `Name ${n}`]));
let setNumber = 0;
const set = (user: string, log: string) =>
  as(user, () => db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, 5, 60)", [log, exercise, ++setNumber]));
const counter = async (user: string, bucket: string) =>
  (await db.query<{ writes: number }>("SELECT writes FROM public.write_throttle WHERE user_id = $1 AND bucket = $2", [user, bucket])).rows[0]?.writes ?? null;
const count = async (table: string, user: string) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.${table} WHERE user_id = $1`, [user])).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'alice@x.test'), ('${bob}', 'bob@x.test')`);
  exercise = (await db.query<{ id: string }>("INSERT INTO public.exercises (slug, category, is_public) VALUES ('squat-test', 'strength', true) RETURNING id")).rows[0]!.id;
  const log = async (user: string) =>
    (await db.query<{ id: string }>("INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ($1, current_date, now()) RETURNING id", [user])).rows[0]!.id;
  aliceLog = await log(alice);
  bobLog = await log(bob);
});
beforeEach(async () => {
  await db.exec("DELETE FROM public.write_throttle; DELETE FROM public.water_logs; DELETE FROM public.food_logs; DELETE FROM public.set_logs");
  setNumber = 0;
});
afterAll(async () => {
  await db.close();
});

describe("a person who repeats a write", () => {
  it("is refused after 200 sets in 10 minutes, with a fixed message, and nothing is stored over the limit", async () => {
    for (let i = 1; i <= 200; i++) await set(alice, aliceLog);
    const error = await set(alice, aliceLog).then(
      () => null,
      (e: { code?: string; message: string }) => e,
    );
    expect(error?.code).toBe("GY429");
    expect(error?.message).toBe("write_rate_limited: too many writes, try again in a few minutes");
    expect((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.set_logs")).rows[0]!.n).toBe(200);
    // The refusal rolled back with the write: the counter did not move
    expect(await counter(alice, "workout_sets")).toBe(200);
  });

  it("is refused for edits and not only for new rows", async () => {
    await set(alice, aliceLog);
    for (let i = 1; i < 200; i++) await as(alice, () => db.query("UPDATE public.set_logs SET reps = 6 WHERE workout_log_id = $1", [aliceLog]));
    await expect(as(alice, () => db.query("UPDATE public.set_logs SET reps = 7 WHERE workout_log_id = $1", [aliceLog]))).rejects.toMatchObject({ code: "GY429" });
  });

  it("is refused after 30 changes of the profile settings in 10 minutes", async () => {
    for (let i = 1; i <= 30; i++) await profile(alice, i);
    await expect(profile(alice, 31)).rejects.toMatchObject({ code: "GY429" });
  });

  it("can write again when the window of 10 minutes ended, and the count starts over", async () => {
    for (let i = 1; i <= 30; i++) await profile(alice, i);
    await expect(profile(alice, 31)).rejects.toMatchObject({ code: "GY429" });
    await db.query("UPDATE public.write_throttle SET window_started_at = clock_timestamp() - interval '10 minutes 1 second' WHERE user_id = $1", [alice]);
    await profile(alice, 32);
    expect(await counter(alice, "profile")).toBe(1);
  });
});

describe("other people and other actions", () => {
  it("leave everyone else untouched: one person at the limit does not slow another", async () => {
    for (let i = 1; i <= 30; i++) await profile(alice, i);
    await expect(profile(alice, 31)).rejects.toMatchObject({ code: "GY429" });
    await profile(bob, 1);
    await water(bob);
    await set(bob, bobLog);
    expect(await counter(bob, "profile")).toBe(1);
  });

  it("keep the buckets apart: the profile at the limit does not stop food, sets or water of the same person", async () => {
    for (let i = 1; i <= 30; i++) await profile(alice, i);
    await expect(profile(alice, 31)).rejects.toMatchObject({ code: "GY429" });
    await food(alice);
    await set(alice, aliceLog);
    await water(alice);
    expect(await counter(alice, "food_log")).toBe(1);
    expect(await counter(alice, "workout_sets")).toBe(1);
    expect(await counter(alice, "water")).toBe(1);
  });

  it("cannot count writes on the counter of another person: it follows the session, never a value from the row", async () => {
    await expect(as(alice, () => db.query("INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, current_date, 100, 'ml', 100)", [bob]))).rejects.toThrow();
    expect(await counter(bob, "water")).toBeNull();
  });
});

describe("normal use passes", () => {
  it("lets a whole day of logging through: 30 foods, 12 glasses of water and a workout of 100 sets", async () => {
    for (let i = 0; i < 30; i++) await food(alice);
    for (let i = 1; i <= 12; i++) await water(alice, i);
    for (let i = 0; i < 100; i++) await set(alice, aliceLog);
    expect(await counter(alice, "food_log")).toBe(30);
    expect(await counter(alice, "water")).toBe(12);
    expect(await counter(alice, "workout_sets")).toBe(100);
  });

  it("counts one write for a transaction with many statements, and for one statement with many rows", async () => {
    await as(alice, () => db.exec(`BEGIN;
      INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ('${alice}', current_date, 100, 'ml', 100);
      INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ('${alice}', current_date, 200, 'ml', 200);
      INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ('${alice}', current_date, 300, 'ml', 300), ('${alice}', current_date, 400, 'ml', 400);
      COMMIT;`));
    expect(await count("water_logs", alice)).toBe(4);
    expect(await counter(alice, "water")).toBe(1);
  });

  it("does not count a write the database refuses for another reason", async () => {
    await expect(as(alice, () => db.query("INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, current_date, 100, 'ml', -5)", [alice]))).rejects.toThrow();
    expect(await counter(alice, "water")).toBeNull();
  });
});

describe("who is counted", () => {
  it("does not count the owner of the database, a restore or a seed, even with a session claim left over", async () => {
    await water(alice);
    await db.exec("DELETE FROM public.write_throttle");
    for (let i = 1; i <= 250; i++) await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, 5, 60)", [aliceLog, exercise, ++setNumber]);
    expect((await db.query("SELECT 1 FROM public.write_throttle")).rows).toHaveLength(0);
  });

  it("does not count the consent, only the own settings of the profile", async () => {
    await as(alice, () => db.query("SELECT public.record_privacy_consent('2026-12-01')"));
    expect(await counter(alice, "profile")).toBeNull();
  });
});

describe("the counter itself", () => {
  it("cannot be read, changed or emptied by a person, so nobody can reset or raise their own limit", async () => {
    await water(alice);
    for (const sql of ["SELECT * FROM public.write_throttle", "UPDATE public.write_throttle SET writes = 0", "DELETE FROM public.write_throttle", "INSERT INTO public.write_throttle (user_id, bucket) VALUES ('" + alice + "', 'water')"]) {
      await expect(as(alice, () => db.query(sql)), sql).rejects.toThrow(/permission denied/);
    }
    await expect(asUser(db, null, () => db.query("SELECT * FROM public.write_throttle"), "anon")).rejects.toThrow(/permission denied/);
    expect(await counter(alice, "water")).toBe(1);
  });

  it("cannot be called as a function by an API role", async () => {
    for (const role of ["authenticated", "anon"] as const) {
      await expect(asUser(db, alice, () => db.query("SELECT app.limit_write_rate()"), role), role).rejects.toThrow(/permission denied|trigger functions can only be called as triggers/);
    }
  });

  it("holds only the id of the person, a bucket from a closed list and numbers: no email, no address and no health value", async () => {
    const columns = (await db.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_name = 'write_throttle' ORDER BY ordinal_position")).rows.map((r) => r.column_name);
    expect(columns).toEqual(["user_id", "bucket", "writes", "window_started_at", "last_xid"]);
    await expect(db.query("INSERT INTO public.write_throttle (user_id, bucket) VALUES ($1, 'anything')", [alice])).rejects.toThrow(/write_throttle_bucket_known/);
    await expect(db.query("INSERT INTO public.write_throttle (user_id, bucket, writes) VALUES ($1, 'water', 1000000)", [alice])).rejects.toThrow(/write_throttle_writes_range/);
  });

  it("is removed with the account, nothing stays behind", async () => {
    const carol = "00000000-0000-4000-8000-0000000000c3";
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${carol}', 'carol@x.test')`);
    await water(carol);
    expect(await counter(carol, "water")).toBe(1);
    await db.exec(`DELETE FROM auth.users WHERE id = '${carol}'`);
    expect((await db.query("SELECT 1 FROM public.write_throttle WHERE user_id = $1", [carol])).rows).toHaveLength(0);
  });

});

describe("every table a person can write", () => {
  // Tables that a person may INSERT or UPDATE through the API (a grant on the whole table or on any column) and that have no trigger, each with the reason. Empty on purpose: add a trigger instead
  const UNLIMITED: Record<string, string> = {};

  it("has the write limit trigger, or a written exception here", async () => {
    const result = await db.query<{ table_name: string }>(`
      SELECT DISTINCT g.table_name FROM (
        SELECT table_name, table_schema, grantee, privilege_type FROM information_schema.role_table_grants
        UNION
        SELECT table_name, table_schema, grantee, privilege_type FROM information_schema.column_privileges
      ) g
      JOIN pg_class c ON c.relname = g.table_name AND c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
      WHERE g.table_schema = 'public' AND g.grantee = 'authenticated' AND g.privilege_type IN ('INSERT', 'UPDATE')
        AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal AND t.tgfoid = 'app.limit_write_rate'::regproc)
      ORDER BY 1`);
    const missing = result.rows.map((r) => r.table_name).filter((name) => !(name in UNLIMITED));
    expect(missing, "add a trigger app.limit_write_rate(bucket) in a migration, or an exception with a reason in UNLIMITED").toEqual([]);
    for (const [name, reason] of Object.entries(UNLIMITED)) expect(reason.length, name).toBeGreaterThan(20);
  });

  it("counts a function that writes many tables as the person (create_program) once", async () => {
    const plan = {
      phases: [],
      weeks: [{ week_number: 1, phase_index: null, notes: null, workouts: [{ weekday: 1, title: "t", kind: "gym", sections: [{ position: 1, label: "l", kind: "strength", duration_minutes: null, exercises: [{ exercise_id: exercise, position: 1, sets: 3, reps_min: 5, reps_max: 5, load_type: "percent_1rm", percent_1rm: 70, fixed_kg: null, target_rpe: null, rest_seconds: 90 }] }] }] }],
    };
    await as(alice, () => db.query("SELECT public.create_program('Counted once', NULL, $1::jsonb)", [JSON.stringify(plan)]));
    expect(await counter(alice, "library")).toBe(1);
    expect((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.workout_exercises")).rows[0]!.n).toBeGreaterThan(0);
  });

  it("limits the health samples a person writes, 200 per 10 minutes", async () => {
    const sample = (n: number) =>
      as(alice, () => db.query("INSERT INTO public.health_samples (user_id, type, value, unit, start_at, source, external_id) VALUES ($1, 'hr', 55, 'bpm', now(), 'apple_health', $2)", [alice, `ext-${n}`]));
    for (let i = 1; i <= 200; i++) await sample(i);
    await expect(sample(201)).rejects.toMatchObject({ code: "GY429" });
  });

  it("keeps the export and the erasure working when every counter is at its limit", async () => {
    const dan = "00000000-0000-4000-8000-0000000000d4";
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${dan}', 'dan@x.test')`);
    await profile(dan, 1);
    await db.exec(`INSERT INTO public.write_throttle (user_id, bucket, writes) SELECT '${dan}', b, 100000 FROM unnest(ARRAY['workout_sets', 'workout_logs', 'check_ins', 'maxes', 'food_log', 'water', 'nutrition_setup', 'profile', 'library', 'health_samples', 'coach_links']) AS b ON CONFLICT (user_id, bucket) DO UPDATE SET writes = 100000, window_started_at = now()`);
    await expect(profile(dan, 2)).rejects.toMatchObject({ code: "GY429" });
    const doc = await asSession(db, dan, () => db.query<{ doc: unknown }>("SELECT public.export_my_data() AS doc"));
    expect(doc.rows[0]?.doc).toBeTruthy();
    await asSession(db, dan, () => db.query("SELECT public.erase_my_account()"));
    expect((await db.query("SELECT 1 FROM auth.users WHERE id = $1", [dan])).rows).toHaveLength(0);
    expect((await db.query("SELECT 1 FROM public.write_throttle WHERE user_id = $1", [dan])).rows).toHaveLength(0);
  });
});
