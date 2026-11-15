import type { PGlite } from "@electric-sql/pglite";
import { buildFoodInsert, buildPortionInsert, dayInTimeZone } from "@gym/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";
import { asSession } from "./testing/session";

// Issue 210, review of PR 222: the order of the statements of updateFoodAction and createFoodAction under the real unique index of food_portions, and the
// clock of the app against the clock of the database. All data is fictitious.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const rls = /row-level security/i;

let db: PGlite;
const q = <T extends object = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) => asSession(db, user, () => db.query<T>(sql, params));
const owner = async <T extends object>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

const insert = (table: string, row: Record<string, unknown>) => {
  const keys = Object.keys(row);
  return q<{ id: string }>(alice, `INSERT INTO public.${table} (${keys.join(", ")}) VALUES (${keys.map((_, index) => `$${index + 1}`).join(", ")}) RETURNING id`, keys.map((key) => row[key]));
};
const setLabel = (rowId: string, label: string, grams?: number) =>
  grams === undefined
    ? q(alice, "UPDATE public.food_portions SET label = $1 WHERE id = $2 RETURNING id", [label, rowId])
    : q(alice, "UPDATE public.food_portions SET label = $1, grams = $2 WHERE id = $3 RETURNING id", [label, grams, rowId]);

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
});
afterAll(async () => {
  await db.close();
});

const newFood = async (name: string, portions: [string, number][]) => {
  const foodId = (await insert("foods", buildFoodInsert({ userId: alice, name, values: {} }))).rows[0]!.id;
  const ids: string[] = [];
  for (const [label, grams] of portions) ids.push((await insert("food_portions", buildPortionInsert(foodId, { label, grams }))).rows[0]!.id);
  return { foodId, ids };
};
const labelsOf = async (foodId: string) => (await owner<{ label: string; grams: string }>("SELECT label, grams FROM public.food_portions WHERE food_id = $1 ORDER BY label", [foodId])).map((row) => `${row.label}:${Number(row.grams)}`);

describe("editing the portions of a food: the order of statements of updateFoodAction under the real unique index", () => {
  it("a direct swap of two labels is refused by the unique index (a false duplicate), which is why the action goes through temporary labels", async () => {
    const { foodId, ids } = await newFood("Swap direct", [["cup", 80], ["spoon", 10]]);
    await expect(setLabel(ids[0]!, "spoon", 80)).rejects.toMatchObject({ code: "23505" });
    await expect(setLabel(ids[1]!, "cup", 10)).rejects.toMatchObject({ code: "23505" });
    expect(await labelsOf(foodId)).toEqual(["cup:80", "spoon:10"]);
  });

  it("a swap through temporary labels works, and so does a chain rename (A to B while B becomes C)", async () => {
    const { foodId, ids } = await newFood("Swap temp", [["cup", 80], ["spoon", 10]]);
    await setLabel(ids[0]!, "~a1b2c3d4-0");
    await setLabel(ids[1]!, "~a1b2c3d4-1");
    await setLabel(ids[0]!, "spoon", 80);
    await setLabel(ids[1]!, "cup", 10);
    expect(await labelsOf(foodId)).toEqual(["cup:10", "spoon:80"]);
    const chain = await newFood("Chain temp", [["a", 1], ["b", 2]]);
    await setLabel(chain.ids[0]!, "~f0f0f0f0-0");
    await setLabel(chain.ids[1]!, "~f0f0f0f0-1");
    await setLabel(chain.ids[0]!, "b", 1);
    await setLabel(chain.ids[1]!, "c", 2);
    expect(await labelsOf(chain.foodId)).toEqual(["b:1", "c:2"]);
  });

  it("a temporary label is a valid label and is unique per food, not per person", async () => {
    const one = await newFood("Temp one", [["x", 1]]);
    const two = await newFood("Temp two", [["x", 1]]);
    await setLabel(one.ids[0]!, "~aaaaaaaa-0");
    await setLabel(two.ids[0]!, "~aaaaaaaa-0");
    expect(await labelsOf(one.foodId)).toEqual(["~aaaaaaaa-0:1"]);
  });

  it("the restore after a failure puts the rows back through temporary labels, re-inserts a removed row and removes an added one", async () => {
    const { foodId, ids } = await newFood("Restore", [["cup", 80], ["spoon", 10], ["bowl", 300]]);
    // The failed save had: removed bowl, swapped cup and spoon, added piece
    await q(alice, "DELETE FROM public.food_portions WHERE id = $1 AND food_id = $2", [ids[2], foodId]);
    await setLabel(ids[0]!, "~11111111-0");
    await setLabel(ids[1]!, "~11111111-1");
    await setLabel(ids[0]!, "spoon", 80);
    await setLabel(ids[1]!, "cup", 10);
    await insert("food_portions", buildPortionInsert(foodId, { label: "piece", grams: 50 }));
    // The restore, in the order of restorePortions
    await q(alice, "DELETE FROM public.food_portions WHERE food_id = $1 AND label = $2", [foodId, "piece"]);
    await setLabel(ids[0]!, "~22222222-0");
    await setLabel(ids[1]!, "~22222222-1");
    await setLabel(ids[0]!, "cup", 80);
    await setLabel(ids[1]!, "spoon", 10);
    await insert("food_portions", buildPortionInsert(foodId, { label: "bowl", grams: 300 }));
    expect(await labelsOf(foodId)).toEqual(["bowl:300", "cup:80", "spoon:10"]);
  });

  it("the compensating delete of a new food removes it with its portions, and a retry with the same name is then not a duplicate", async () => {
    const foodId = (await insert("foods", buildFoodInsert({ userId: alice, name: "Compensate me", values: { kcal_per_100g: 100 } }))).rows[0]!.id;
    // The portions statement fails as a whole: two portions with the same label in one insert
    await expect(q(alice, "INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, 'cup', 80), ($1, 'CUP', 90)", [foodId])).rejects.toMatchObject({ code: "23505" });
    expect(await labelsOf(foodId)).toEqual([]);
    const removed = await q<{ id: string }>(alice, "DELETE FROM public.foods WHERE id = $1 AND created_by = $2 RETURNING id", [foodId, alice]);
    expect(removed.rows).toHaveLength(1);
    await insert("foods", buildFoodInsert({ userId: alice, name: "Compensate me", values: {} }));
  });

  it("when the compensating delete is lost the food stays without portions, the retry finds it by name with the lookup of createFoodAction and can complete it", async () => {
    const foodId = (await insert("foods", buildFoodInsert({ userId: alice, name: "100% Orphan_", values: {} }))).rows[0]!.id;
    await expect(insert("foods", buildFoodInsert({ userId: alice, name: "100% orphan_", values: {} }))).rejects.toMatchObject({ code: "23505" });
    // The exact lookup: ilike on the escaped name, own foods only
    const found = await q<{ id: string }>(alice, "SELECT id FROM public.foods WHERE created_by = $1 AND name ILIKE $2", [alice, "100\\% orphan\\_"]);
    expect(found.rows.map((row) => row.id)).toEqual([foodId]);
    // A name that only looks like the pattern does not match
    await insert("foods", buildFoodInsert({ userId: alice, name: "1000 orphanX", values: {} }));
    expect((await q(alice, "SELECT id FROM public.foods WHERE created_by = $1 AND name ILIKE $2", [alice, "100\\% orphan\\_"])).rows).toHaveLength(1);
    expect((await q(alice, "SELECT id FROM public.food_portions WHERE food_id = $1 LIMIT 1", [foodId])).rows).toHaveLength(0);
    await insert("food_portions", buildPortionInsert(foodId, { label: "cup", grams: 80 }));
    expect(await labelsOf(foodId)).toEqual(["cup:80"]);
  });
});

describe("today in the app and in the database are the same day", () => {
  const zones = ["Pacific/Kiritimati", "Pacific/Pago_Pago", "Pacific/Apia", "America/New_York", "America/Sao_Paulo", "Europe/Madrid", "Australia/Lord_Howe", "Asia/Kolkata", "Asia/Kathmandu", "UTC"];
  const instants = [
    "2026-11-15T23:59:59Z", "2026-11-15T00:00:00Z", "2026-11-15T10:59:59Z", "2026-11-15T11:00:00Z", "2026-11-15T09:59:59Z", "2026-11-15T13:59:59Z", "2026-11-15T14:00:00Z",
    // Daylight saving starts and ends: New York, Madrid, Lord Howe (a 30 minute shift)
    "2026-03-08T06:59:59Z", "2026-03-08T07:00:00Z", "2026-11-01T05:59:59Z", "2026-11-01T06:00:00Z",
    "2026-03-29T00:59:59Z", "2026-03-29T01:00:00Z", "2026-10-25T00:59:59Z", "2026-10-25T01:00:00Z",
    "2026-04-04T14:29:59Z", "2026-04-04T14:30:00Z", "2026-10-03T15:29:59Z", "2026-10-03T15:30:00Z",
    "2026-12-31T23:59:59Z", "2027-01-01T00:00:00Z", "2028-02-29T23:30:00Z",
  ];

  it("gives the same calendar day for every zone and moment, including the edges of midnight and of daylight saving", async () => {
    let checked = 0;
    for (const zone of zones) {
      for (const instant of instants) {
        const database = (await db.query<{ d: string }>("SELECT (timezone($1, $2::timestamptz))::date::text AS d", [zone, instant])).rows[0]!.d;
        expect(dayInTimeZone(zone, new Date(instant)), `${zone} ${instant}`).toBe(database);
        checked += 1;
      }
    }
    expect(checked).toBe(zones.length * instants.length);
  });

  it("agrees with app.profile_today for a profile with that zone, and the window follows it", async () => {
    const person = id(60);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'tz@x.test')`);
    for (const zone of zones) {
      await owner("UPDATE public.profiles SET timezone = $2 WHERE id = $1", [person, zone]);
      const database = (await owner<{ d: string }>("SELECT app.profile_today($1)::text AS d", [person]))[0]!.d;
      const app = dayInTimeZone(zone);
      // The two clocks can sit on different sides of midnight by a few milliseconds, never by more than a day
      const day = async (offset: number) => (await owner<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [app, offset]))[0]!.d;
      expect([app, await day(1), await day(-1)], zone).toContain(database);
      // An entry for today of that zone is accepted, and one for the day after it is not
      const ok = await q(person, "INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'lunch', 'Zone test') RETURNING id", [person, database]);
      expect(ok.rows).toHaveLength(1);
      const next = (await owner<{ d: string }>("SELECT ($1::date + 1)::text AS d", [database]))[0]!.d;
      await expect(q(person, "INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'lunch', 'Zone test')", [person, next])).rejects.toThrow(rls);
    }
  });
});
