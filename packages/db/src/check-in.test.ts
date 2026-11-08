import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Daily check-ins are subjective health data. Only the owner reads or writes them, a coach with every
// scope that exists still sees nothing, and the limits hold when someone skips the app.

const id = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coach = id(3); // accepted link with every scope there is
const admin = id(4);
// Days stay a day or two inside the window so a run that crosses midnight UTC cannot fail (the edges are in check-in-window.test.ts). The insert policy only accepts today and the 14 days before it (issue 82)
const ymd = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
const denied = /permission denied|row-level security/i;
const checkViolation = /check constraint/i;

let db: PGlite;
let aliceCheckIn = "";

const run = (userId: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asUser(db, userId, () => db.query(sql, params), role);
const rows = async (userId: string, sql: string) => (await run(userId, sql)).rows;
const today = async () => (await db.query<{ d: string }>("SELECT (timezone('UTC', now()))::date::text AS d")).rows[0]?.d ?? "";
const addDays = async (days: number) =>
  (await db.query<{ d: string }>(`SELECT ((timezone('UTC', now()))::date + ${days})::text AS d`)).rows[0]?.d ?? "";

const insertCheckIn = (userId: string, ownerId: string, day: string) =>
  run(userId, "INSERT INTO public.daily_check_ins (user_id, checked_on) VALUES ($1, $2) RETURNING id", [ownerId, day]);

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test'), ('${admin}', 'ad@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes)
      VALUES ('${coach}', '${alice}', 'accepted', '{training,nutrition,body_metrics,health_samples}');
  `);
  const created = await run(alice, "INSERT INTO public.daily_check_ins (user_id, checked_on, sleep_hours, sleep_quality, session_effort, notes) VALUES ($1, $2, 7.5, 4, 8, 'tired legs') RETURNING id", [alice, ymd(13)]);
  aliceCheckIn = (created.rows[0] as { id: string }).id;
  await run(alice, "INSERT INTO public.check_in_discomforts (check_in_id, zone, intensity) VALUES ($1, 'knee', 3)", [aliceCheckIn]);
});

afterAll(async () => {
  await db.close();
});

describe("the owner", () => {
  it("reads the own check-in and its discomforts", async () => {
    const own = await rows(alice, "SELECT sleep_hours::float AS h, session_effort FROM public.daily_check_ins");
    expect(own).toEqual([{ h: 7.5, session_effort: 8 }]);
    expect(await rows(alice, "SELECT zone, intensity FROM public.check_in_discomforts")).toEqual([{ zone: "knee", intensity: 3 }]);
  });

  it("edits the answers but not the owner, the day or the creation time", async () => {
    await run(alice, "UPDATE public.daily_check_ins SET sleep_hours = 6, notes = 'ok' WHERE id = $1", [aliceCheckIn]);
    for (const column of ["user_id = '" + bob + "'", "checked_on = '2025-12-03'", "created_at = now()", "id = gen_random_uuid()"]) {
      await expect(run(alice, `UPDATE public.daily_check_ins SET ${column} WHERE id = $1`, [aliceCheckIn]), column).rejects.toThrow(denied);
    }
    await run(alice, "UPDATE public.check_in_discomforts SET intensity = 5 WHERE check_in_id = $1", [aliceCheckIn]);
    await expect(run(alice, "UPDATE public.check_in_discomforts SET zone = 'hip' WHERE check_in_id = $1", [aliceCheckIn])).rejects.toThrow(denied);
    await expect(run(alice, "UPDATE public.check_in_discomforts SET check_in_id = gen_random_uuid() WHERE check_in_id = $1", [aliceCheckIn])).rejects.toThrow(denied);
  });
});

describe("one row per person per day", () => {
  it("refuses a second check-in for the same person and day", async () => {
    await expect(insertCheckIn(alice, alice, ymd(13))).rejects.toThrow(/duplicate key|unique/i);
  });

  it("lets another person have the same day", async () => {
    await insertCheckIn(bob, bob, ymd(13));
    expect(await rows(bob, "SELECT id FROM public.daily_check_ins")).toHaveLength(1);
  });

  it("refuses the same zone twice in one check-in", async () => {
    await expect(run(alice, "INSERT INTO public.check_in_discomforts (check_in_id, zone, intensity) VALUES ($1, 'knee', 2)", [aliceCheckIn])).rejects.toThrow(/duplicate key|unique/i);
  });
});

describe("another person", () => {
  it("cannot read the check-in or the discomforts of someone else", async () => {
    expect(await rows(bob, `SELECT id FROM public.daily_check_ins WHERE user_id = '${alice}'`)).toEqual([]);
    expect(await rows(bob, "SELECT zone FROM public.check_in_discomforts")).toEqual([]);
  });

  it("cannot write for someone else or forge the owner", async () => {
    await expect(insertCheckIn(bob, alice, ymd(5))).rejects.toThrow(denied);
  });

  it("cannot change or remove what belongs to someone else, no row matches", async () => {
    const update = await run(bob, "UPDATE public.daily_check_ins SET sleep_hours = 1 WHERE id = $1 RETURNING id", [aliceCheckIn]);
    expect(update.rows).toEqual([]);
    const removed = await run(bob, "DELETE FROM public.daily_check_ins WHERE id = $1 RETURNING id", [aliceCheckIn]);
    expect(removed.rows).toEqual([]);
    const changed = await run(bob, "UPDATE public.check_in_discomforts SET intensity = 9 WHERE check_in_id = $1 RETURNING zone", [aliceCheckIn]);
    expect(changed.rows).toEqual([]);
    const gone = await run(bob, "DELETE FROM public.check_in_discomforts WHERE check_in_id = $1 RETURNING zone", [aliceCheckIn]);
    expect(gone.rows).toEqual([]);
    expect(await db.query("SELECT 1 FROM public.check_in_discomforts WHERE check_in_id = $1 AND intensity = 5", [aliceCheckIn])).toHaveProperty("rows.length", 1);
  });

  it("cannot attach a discomfort to the check-in of someone else", async () => {
    await expect(run(bob, "INSERT INTO public.check_in_discomforts (check_in_id, zone, intensity) VALUES ($1, 'hip', 4)", [aliceCheckIn])).rejects.toThrow(denied);
  });

  it("cannot read or write the digestive tolerance of someone else (issue 82)", async () => {
    await run(alice, "UPDATE public.daily_check_ins SET digestive_tolerance = 2 WHERE id = $1", [aliceCheckIn]);
    expect(await rows(bob, "SELECT digestive_tolerance FROM public.daily_check_ins WHERE id = '" + aliceCheckIn + "'")).toEqual([]);
    const update = await run(bob, "UPDATE public.daily_check_ins SET digestive_tolerance = 5 WHERE id = $1 RETURNING id", [aliceCheckIn]);
    expect(update.rows).toEqual([]);
    await expect(run(bob, "INSERT INTO public.daily_check_ins (user_id, checked_on, digestive_tolerance) VALUES ($1, $2, 3)", [alice, ymd(7)])).rejects.toThrow(denied);
    expect(await rows(coach, "SELECT digestive_tolerance FROM public.daily_check_ins WHERE user_id = '" + alice + "'")).toEqual([]);
    await expect(run(null, "SELECT digestive_tolerance FROM public.daily_check_ins", [], "anon")).rejects.toThrow(/permission denied/i);
    await expect(run(null, "UPDATE public.daily_check_ins SET digestive_tolerance = 1", [], "anon")).rejects.toThrow(/permission denied/i);
    expect(await rows(alice, "SELECT digestive_tolerance FROM public.daily_check_ins WHERE id = '" + aliceCheckIn + "'")).toEqual([{ digestive_tolerance: 2 }]);
  });

  it("cannot hand its own row to someone else by changing the owner", async () => {
    await expect(run(bob, `UPDATE public.daily_check_ins SET user_id = '${alice}' WHERE user_id = '${bob}'`)).rejects.toThrow(denied);
  });
});

describe("a coach and an admin", () => {
  it("a coach with every existing scope reads nothing, writes nothing and removes nothing", async () => {
    expect(await rows(coach, "SELECT id FROM public.daily_check_ins")).toEqual([]);
    expect(await rows(coach, "SELECT zone FROM public.check_in_discomforts")).toEqual([]);
    await expect(insertCheckIn(coach, alice, ymd(5))).rejects.toThrow(denied);
    await expect(run(coach, "INSERT INTO public.check_in_discomforts (check_in_id, zone, intensity) VALUES ($1, 'hip', 4)", [aliceCheckIn])).rejects.toThrow(denied);
    expect((await run(coach, "DELETE FROM public.daily_check_ins RETURNING id")).rows).toEqual([]);
    expect((await run(coach, "UPDATE public.daily_check_ins SET notes = 'x' RETURNING id")).rows).toEqual([]);
  });

  it("an admin reads nothing either", async () => {
    expect(await rows(admin, "SELECT id FROM public.daily_check_ins")).toEqual([]);
    expect(await rows(admin, "SELECT zone FROM public.check_in_discomforts")).toEqual([]);
  });

  it("a coach who is also a client keeps the own check-ins private from other coaches", async () => {
    await insertCheckIn(coach, coach, ymd(13));
    expect(await rows(coach, "SELECT user_id FROM public.daily_check_ins")).toEqual([{ user_id: coach }]);
    expect(await rows(alice, "SELECT user_id FROM public.daily_check_ins")).toEqual([{ user_id: alice }]);
  });
});

describe("anonymous visitors", () => {
  it("have no privilege at all", async () => {
    for (const sql of [
      "SELECT * FROM public.daily_check_ins",
      "SELECT * FROM public.check_in_discomforts",
      `INSERT INTO public.daily_check_ins (user_id, checked_on) VALUES ('${alice}', '${ymd(6)}')`,
      "DELETE FROM public.daily_check_ins",
      "UPDATE public.daily_check_ins SET notes = 'x'",
    ]) {
      await expect(run(null, sql, [], "anon"), sql).rejects.toThrow(/permission denied/i);
    }
  });

  it("a signed in role without a subject cannot write", async () => {
    await expect(run(null, `INSERT INTO public.daily_check_ins (user_id, checked_on) VALUES ('${alice}', '${ymd(6)}')`)).rejects.toThrow(denied);
    expect(await rows(alice, `SELECT 1 AS n FROM public.daily_check_ins WHERE checked_on = '${ymd(6)}'`)).toEqual([]);
  });
});

describe("limits in the database", () => {
  const withDay = async (n: number) => ymd(n);
  const tryRow = async (n: number, column: string, value: string | number | null) => {
    const day = await withDay(n);
    return run(alice, `INSERT INTO public.daily_check_ins (user_id, checked_on, ${column}) VALUES ($1, $2, $3)`, [alice, day, value]);
  };

  it("keeps sleep, quality and effort inside their ranges", async () => {
    await expect(tryRow(1, "sleep_hours", -1)).rejects.toThrow(checkViolation);
    await expect(tryRow(2, "sleep_hours", 24.1)).rejects.toThrow();
    await expect(tryRow(3, "sleep_quality", 0)).rejects.toThrow(checkViolation);
    await expect(tryRow(4, "sleep_quality", 6)).rejects.toThrow(checkViolation);
    await expect(tryRow(5, "session_effort", 0)).rejects.toThrow(checkViolation);
    await expect(tryRow(6, "session_effort", 11)).rejects.toThrow(checkViolation);
    await tryRow(7, "sleep_hours", 0);
    await tryRow(8, "sleep_hours", 24);
    await tryRow(9, "session_effort", 10);
    await tryRow(10, "sleep_quality", null);
  });

  it("keeps the digestive tolerance between 1 and 5, or empty (issue 82)", async () => {
    for (const [index, value] of [0, 6, -1, 10].entries()) {
      await expect(tryRow(4 + (index % 3), "digestive_tolerance", value), String(value)).rejects.toThrow(checkViolation);
    }
    await tryRow(1, "digestive_tolerance", 1);
    await tryRow(2, "digestive_tolerance", 5);
    await tryRow(3, "digestive_tolerance", null);
  });

  it("keeps the notes within 500 characters, counted as characters", async () => {
    await tryRow(11, "notes", "ñ".repeat(500));
    await expect(tryRow(12, "notes", "a".repeat(501))).rejects.toThrow(checkViolation);
  });

  it("refuses a discomfort intensity outside 1 to 10 and an unknown zone", async () => {
    for (const intensity of [0, 11, -3]) {
      await expect(run(alice, "INSERT INTO public.check_in_discomforts (check_in_id, zone, intensity) VALUES ($1, 'hip', $2)", [aliceCheckIn, intensity])).rejects.toThrow(checkViolation);
    }
    await expect(run(alice, "INSERT INTO public.check_in_discomforts (check_in_id, zone, intensity) VALUES ($1, 'heart', 3)", [aliceCheckIn])).rejects.toThrow(/invalid input value for enum/i);
  });

  it("bounds the discomforts of a day by the number of zones", async () => {
    const created = await insertCheckIn(alice, alice, ymd(12));
    const checkInId = (created.rows[0] as { id: string }).id;
    const zones = ["neck", "shoulder", "elbow", "wrist", "upper_back", "lower_back", "hip", "knee", "ankle", "foot", "other"];
    for (const zone of zones) {
      await run(alice, "INSERT INTO public.check_in_discomforts (check_in_id, zone, intensity) VALUES ($1, $2, 2)", [checkInId, zone]);
    }
    expect(await rows(alice, `SELECT zone FROM public.check_in_discomforts WHERE check_in_id = '${checkInId}'`)).toHaveLength(zones.length);
    await expect(run(alice, "INSERT INTO public.check_in_discomforts (check_in_id, zone, intensity) VALUES ($1, 'knee', 2)", [checkInId])).rejects.toThrow(/duplicate key|unique/i);
  });

  it("refuses a day before 2020 and, in UTC, tomorrow or 15 days back (the window has its own tests)", async () => {
    await expect(insertCheckIn(alice, alice, "2019-12-31")).rejects.toThrow(/check constraint|row-level security/i);
    await expect(insertCheckIn(alice, alice, await addDays(1))).rejects.toThrow(denied);
    await expect(insertCheckIn(alice, alice, await addDays(-15))).rejects.toThrow(denied);
    await insertCheckIn(alice, alice, await today());
  });

  it("refuses a day moved to the future by an update, because the day cannot be updated at all", async () => {
    await expect(run(alice, "UPDATE public.daily_check_ins SET checked_on = '2030-01-01' WHERE user_id = $1", [alice])).rejects.toThrow(denied);
  });
});

describe("deleting", () => {
  it("removes the discomforts with their check-in", async () => {
    await run(alice, "DELETE FROM public.daily_check_ins WHERE id = $1", [aliceCheckIn]);
    const left = await db.query("SELECT 1 FROM public.check_in_discomforts WHERE check_in_id = $1", [aliceCheckIn]);
    expect(left.rows).toHaveLength(0);
  });

  it("removes every check-in with the account", async () => {
    await db.exec(`DELETE FROM auth.users WHERE id IN ('${alice}', '${bob}')`);
    const left = await db.query<{ n: number }>("SELECT (SELECT count(*) FROM public.daily_check_ins WHERE user_id IN ($1, $2))::int + (SELECT count(*) FROM public.check_in_discomforts)::int AS n", [alice, bob]);
    expect(left.rows[0]?.n).toBe(0);
  });
});

describe("the tables", () => {
  it("have row level security and no privilege for anon", async () => {
    const result = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('daily_check_ins', 'check_in_discomforts') ORDER BY relname",
    );
    expect(result.rows).toEqual([
      { relname: "check_in_discomforts", relrowsecurity: true },
      { relname: "daily_check_ins", relrowsecurity: true },
    ]);
    const grants = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM information_schema.role_table_grants WHERE table_name IN ('daily_check_ins', 'check_in_discomforts') AND grantee IN ('anon', 'PUBLIC')",
    );
    expect(grants.rows[0]?.n).toBe(0);
  });
});
