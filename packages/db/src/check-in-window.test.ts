import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// The day of a check-in is limited in the database, not only in the app (issue 82): today in the time zone of the
// person and up to 14 days back, never later. The rule is the insert policy of daily_check_ins, and the function
// save_check_in repeats it with a clear error. A CHECK cannot do it because it cannot use now().

const id = (n: number) => `00000000-0000-4000-b300-${String(n).padStart(12, "0")}`;
const utc = id(1);
const ahead = id(2); // UTC+14, the furthest ahead of UTC
const behind = id(3); // UTC-12, the furthest behind
const unknown = id(4); // a time zone PostgreSQL does not know
const other = id(5);
const denied = /row-level security/i;

let db: PGlite;

/** Today in a time zone, computed by the database clock the way the policy does */
async function localToday(zone: string): Promise<string> {
  return (await db.query<{ d: string }>("SELECT (timezone($1, now()))::date::text AS d", [zone])).rows[0]?.d ?? "";
}
async function shift(day: string, days: number): Promise<string> {
  return (await db.query<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [day, days])).rows[0]?.d ?? "";
}
const insert = (user: string, day: string) =>
  asUser(db, user, () => db.query("INSERT INTO public.daily_check_ins (user_id, checked_on) VALUES ($1, $2) RETURNING id", [user, day]));
const viaFunction = (user: string, day: string) =>
  asUser(db, user, () => db.query("SELECT public.save_check_in($1::date, 7::numeric, 3::smallint, 5::smallint, NULL, '[]'::jsonb, 3::smallint) AS id", [day]));

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${utc}', 'u@x.test'), ('${ahead}', 'a@x.test'), ('${behind}', 'b@x.test'), ('${unknown}', 'k@x.test'), ('${other}', 'o@x.test');
    UPDATE public.profiles SET timezone = 'Pacific/Kiritimati' WHERE id = '${ahead}';
    UPDATE public.profiles SET timezone = 'Etc/GMT+12' WHERE id = '${behind}';
    -- A zone PostgreSQL does not know can only exist as data from before migration 0035: the trigger refuses it now, so it is switched off for this one row
    ALTER TABLE public.profiles DISABLE TRIGGER profiles_normalize_time_zone;
    UPDATE public.profiles SET timezone = 'Mars/Olympus_Mons' WHERE id = '${unknown}';
    ALTER TABLE public.profiles ENABLE TRIGGER profiles_normalize_time_zone;
  `);
});

afterAll(async () => {
  await db.close();
});

describe("the window of the day in the database", () => {
  it("accepts today and 14 days back, refuses 15 days back and tomorrow (UTC profile)", async () => {
    const today = await localToday("UTC");
    await insert(utc, today);
    await insert(utc, await shift(today, -14));
    await expect(insert(utc, await shift(today, -15))).rejects.toThrow(denied);
    await expect(insert(utc, await shift(today, 1))).rejects.toThrow(denied);
  });

  it("uses the time zone of the profile at the edge of the day", async () => {
    // UTC+14 and UTC-12 are 26 hours apart, so their dates always differ by at least one day
    const dateAhead = await localToday("Pacific/Kiritimati");
    const dateBehind = await localToday("Etc/GMT+12");
    expect(dateAhead > dateBehind).toBe(true);
    for (const [user, today] of [[ahead, dateAhead], [behind, dateBehind]] as const) {
      await insert(user, today);
      await insert(user, await shift(today, -14));
      await expect(insert(user, await shift(today, -15)), `${user} -15`).rejects.toThrow(denied);
      await expect(insert(user, await shift(today, 1)), `${user} +1`).rejects.toThrow(denied);
    }
    // The day of the person ahead is a future day for the person behind and for UTC
    await expect(insert(behind, await shift(dateBehind, 1))).rejects.toThrow(denied);
  });

  it("falls back to UTC when the profile has a time zone PostgreSQL does not know", async () => {
    const today = await localToday("UTC");
    await insert(unknown, today);
    await expect(insert(unknown, await shift(today, 1))).rejects.toThrow(denied);
    await expect(insert(unknown, await shift(today, -15))).rejects.toThrow(denied);
  });

  it("keeps a day older than the window readable and removable, and does not allow moving a day", async () => {
    const old = await shift(await localToday("UTC"), -40);
    await db.query("INSERT INTO public.daily_check_ins (user_id, checked_on, notes) VALUES ($1, $2, 'old')", [other, old]);
    const read = await asUser(db, other, () => db.query("SELECT notes FROM public.daily_check_ins WHERE checked_on = $1", [old]));
    expect(read.rows).toEqual([{ notes: "old" }]);
    await expect(asUser(db, other, () => db.query("UPDATE public.daily_check_ins SET checked_on = CURRENT_DATE WHERE user_id = $1", [other]))).rejects.toThrow(/permission denied/i);
    const removed = await asUser(db, other, () => db.query("DELETE FROM public.daily_check_ins WHERE checked_on = $1 RETURNING id", [old]));
    expect(removed.rows).toHaveLength(1);
  });

  it("does not let a day outside the window be written again through the upsert of the function", async () => {
    const old = await shift(await localToday("UTC"), -40);
    await db.query("INSERT INTO public.daily_check_ins (user_id, checked_on, notes) VALUES ($1, $2, 'old')", [other, old]);
    await expect(viaFunction(other, old)).rejects.toThrow(/up to 14 days back/);
    expect((await db.query("SELECT notes FROM public.daily_check_ins WHERE user_id = $1 AND checked_on = $2", [other, old])).rows).toEqual([{ notes: "old" }]);
  });
});

describe("save_check_in and the window", () => {
  it("accepts today and 14 days back, refuses 15 days back and tomorrow with a clear error", async () => {
    const today = await localToday("UTC");
    await viaFunction(other, today);
    await viaFunction(other, await shift(today, -14));
    await expect(viaFunction(other, await shift(today, -15))).rejects.toThrow(/up to 14 days back/);
    await expect(viaFunction(other, await shift(today, 1))).rejects.toThrow(/up to 14 days back/);
  });

  it("uses the time zone of the profile at the edge of the day", async () => {
    for (const [user, zone] of [[ahead, "Pacific/Kiritimati"], [behind, "Etc/GMT+12"]] as const) {
      const today = await localToday(zone);
      await viaFunction(user, today);
      await viaFunction(user, await shift(today, -14));
      await expect(viaFunction(user, await shift(today, -15))).rejects.toThrow(/up to 14 days back/);
      await expect(viaFunction(user, await shift(today, 1))).rejects.toThrow(/up to 14 days back/);
    }
  });

  it("edits a day that already has a check-in instead of duplicating it", async () => {
    const day = await shift(await localToday("UTC"), -3);
    const first = await viaFunction(other, day);
    const second = await asUser(db, other, () => db.query("SELECT public.save_check_in($1::date, 6::numeric, 2::smallint, 4::smallint, 'late', '[]'::jsonb, 5::smallint) AS id", [day]));
    expect(second.rows[0]).toEqual(first.rows[0]);
    const rows = await asUser(db, other, () => db.query("SELECT digestive_tolerance, notes FROM public.daily_check_ins WHERE checked_on = $1", [day]));
    expect(rows.rows).toEqual([{ digestive_tolerance: 5, notes: "late" }]);
  });
});
