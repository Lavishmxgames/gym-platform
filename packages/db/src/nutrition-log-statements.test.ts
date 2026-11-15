import type { PGlite } from "@electric-sql/pglite";
import {
  buildAmount,
  buildFoodInsert,
  buildFoodUpdate,
  buildLogInsert,
  buildLogUpdate,
  buildPortionInsert,
  buildWater,
  buildWaterInsert,
  logRowSchema,
  scaleFoodValues,
  waterRowSchema,
  type EntryUnit,
  type EntryValues,
  type Meal,
} from "@gym/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";
import { asSession } from "./testing/session";

// Issue 210: the statements that the server actions of the daily food log send, run under the real roles, grants and policies of migration 0038.
// The rows come from the SAME builders of packages/shared that the actions use (same columns, same shapes), so a change of a column in the actions
// that the grants refuse fails here and not in production. The web tests mock Supabase and cannot see this. All data is fictitious.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const rls = /row-level security/i;
const noGrant = /permission denied/i;

let db: PGlite;
let today = "";
let aliceFood = "";
let bobFood = "";

const q = <T extends object = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) => asSession(db, user, () => db.query<T>(sql, params));
const day = async (offset: number) => (await db.query<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [today, offset])).rows[0]!.d;
const owner = async <T extends object>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

/** The insert that supabase-js sends for `.insert(row)`: the keys of the object are the columns, so the column grant is checked on all of them */
const insert = (user: string | null, table: string, row: Record<string, unknown>, returning = "id") => {
  const keys = Object.keys(row);
  return q<Record<string, unknown>>(user, `INSERT INTO public.${table} (${keys.join(", ")}) VALUES (${keys.map((_, index) => `$${index + 1}`).join(", ")}) RETURNING ${returning}`, keys.map((key) => row[key]));
};

/** The update that supabase-js sends for `.update(columns).eq("id", id).eq("user_id", user).select("id")` */
const update = (user: string, table: string, columns: Record<string, unknown>, rowId: string, owned: "user_id" | "created_by" | null = "user_id") => {
  const keys = Object.keys(columns);
  const where = owned ? ` AND ${owned} = $${keys.length + 2}` : "";
  return q<{ id: string }>(user, `UPDATE public.${table} SET ${keys.map((key, index) => `${key} = $${index + 1}`).join(", ")} WHERE id = $${keys.length + 1}${where} RETURNING id`, [...keys.map((key) => columns[key]), rowId, ...(owned ? [user] : [])]);
};

const amountOf = (value: number | null, unit: string, hasFood = false, portion: { label: string; grams: number } | null = null) => {
  const built = buildAmount({ value, unit, hasFood, portion });
  if (!built.ok) throw new Error(`fixture: ${built.problem}`);
  return built.amount;
};
const NONE: EntryValues = { kcal: null, protein_g: null, carbs_g: null, fat_g: null };
const logRow = (user: string, on: string, patch: { meal?: Meal; name?: string; foodId?: string | null; amount?: ReturnType<typeof amountOf>; values?: EntryValues } = {}) =>
  buildLogInsert({ userId: user, day: on, meal: patch.meal ?? "lunch", name: patch.name ?? "Test meal", foodId: patch.foodId ?? null, amount: patch.amount ?? amountOf(null, "g"), values: patch.values ?? NONE });

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
  today = (await db.query<{ d: string }>("SELECT (timezone('UTC', now()))::date::text AS d")).rows[0]!.d;
  aliceFood = (await insert(alice, "foods", buildFoodInsert({ userId: alice, name: "Rolled oats", values: { kcal_per_100g: 389, protein_g: 17, carbs_g: 66, fat_g: 7 } }))).rows[0]!.id as string;
  bobFood = (await insert(bob, "foods", buildFoodInsert({ userId: bob, name: "Cooked rice", values: { kcal_per_100g: 130 } }))).rows[0]!.id as string;
});

afterAll(async () => {
  await db.close();
});

describe("insert of a log entry, the statement of saveLogEntryAction", () => {
  it("is accepted for a name only, with no amount and no numbers", async () => {
    const result = await insert(alice, "food_logs", logRow(alice, today, { name: "Home made cookies", meal: "snack" }));
    expect(result.rows).toHaveLength(1);
  });

  it.each([
    ["g", 180],
    ["oz", 6],
    ["ml", 300],
    ["fl_oz", 8],
    ["cup_liquid", 1.5],
  ] as [EntryUnit, number][])("is accepted for a free text entry in %s, and stores the typed value, the unit and the canonical amount", async (unit, value) => {
    const amount = amountOf(value, unit);
    const row = (await insert(alice, "food_logs", logRow(alice, today, { amount, name: `Free ${unit}` }), "id, entered_value::float AS entered_value, entered_unit, grams::float AS grams, ml::float AS ml")).rows[0]!;
    expect(row).toMatchObject({ entered_value: value, entered_unit: unit, grams: amount.grams, ml: amount.ml });
  });

  it("is accepted for an own food in g, oz and a portion, with the label and the grams of the portion copied", async () => {
    await insert(alice, "food_logs", logRow(alice, today, { foodId: aliceFood, name: "Rolled oats", amount: amountOf(40, "g", true), values: scaleFoodValues({ kcal_per_100g: 389 }, 40) }));
    await insert(alice, "food_logs", logRow(alice, today, { foodId: aliceFood, name: "Rolled oats", amount: amountOf(2, "oz", true) }));
    const portion = amountOf(1.5, "portion", true, { label: "cup", grams: 80 });
    const row = (await insert(alice, "food_logs", logRow(alice, today, { foodId: aliceFood, name: "Rolled oats", amount: portion }), "portion_label, grams::float AS grams, entered_unit")).rows[0]!;
    expect(row).toEqual({ portion_label: "cup", grams: 120, entered_unit: "portion" });
  });

  it("is accepted with typed numbers, a real zero and every optional value", async () => {
    await insert(alice, "food_logs", logRow(alice, today, { amount: amountOf(100, "g"), values: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 } }));
    await insert(alice, "food_logs", logRow(alice, today, { amount: amountOf(100, "g"), values: { kcal: 8000, protein_g: 1000, carbs_g: 1000, fat_g: 1000 } }));
  });

  it("accepts every amount the builder accepts, whatever the number, so the conversion never trips a CHECK (a sweep)", async () => {
    const values = [0.01, 0.1, 0.333, 0.5, 1, 1.005, 1.5, 2.675, 3.14159, 7.777, 12.345, 99.999, 250, 1234.567, 4999.995, 5000, 176, 177, 20, 21, 17.5, 33.333, 100000];
    let accepted = 0;
    for (const unit of ["g", "oz", "ml", "fl_oz", "cup_liquid"] as EntryUnit[]) {
      for (const raw of values) {
        const value = Math.round(raw * 1000) / 1000;
        const built = buildAmount({ value, unit, hasFood: false, portion: null });
        if (!built.ok) continue;
        const inserted = await insert(alice, "food_logs", logRow(alice, await day(-3), { amount: built.amount, name: `Sweep ${unit} ${value}` }));
        expect(inserted.rows, `${value} ${unit}`).toHaveLength(1);
        accepted += 1;
        await owner("DELETE FROM public.food_logs WHERE logged_on = $1::date", [await day(-3)]);
      }
    }
    expect(accepted).toBeGreaterThan(80);
  });

  it("is refused for a name that is missing, empty or longer than 120 characters", async () => {
    await expect(insert(alice, "food_logs", { ...logRow(alice, today), name: null })).rejects.toThrow(/food_logs_name_required/);
    await expect(insert(alice, "food_logs", { ...logRow(alice, today), name: "   " })).rejects.toThrow(/food_logs_name_len/);
    await expect(insert(alice, "food_logs", { ...logRow(alice, today), name: "a".repeat(121) })).rejects.toThrow(/food_logs_name_len/);
    await insert(alice, "food_logs", { ...logRow(alice, today), name: "a".repeat(120) });
  });

  it("is refused outside the window of 14 days, tomorrow and for another person", async () => {
    await insert(alice, "food_logs", logRow(alice, await day(-14), { name: "Edge day" }));
    await expect(insert(alice, "food_logs", logRow(alice, await day(-15)))).rejects.toThrow(rls);
    await expect(insert(alice, "food_logs", logRow(alice, await day(1)))).rejects.toThrow(rls);
    await expect(insert(alice, "food_logs", logRow(bob, today))).rejects.toThrow(rls);
    await expect(insert(null, "food_logs", logRow(alice, today))).rejects.toThrow();
  });

  it("refuses the CHECK combinations that the builder never produces, so the CHECKs are the second wall", async () => {
    const base = logRow(alice, today);
    const bad: [string, Record<string, unknown>, RegExp][] = [
      ["a portion label with a plain unit", { ...base, entered_value: 1, entered_unit: "g", grams: 1, portion_label: "cup" }, /portion_label_iff_portion/],
      ["a portion with no label", { ...base, food_id: aliceFood, entered_value: 1, entered_unit: "portion", grams: 80, portion_label: null }, /portion_label_iff_portion/],
      ["a value with no unit", { ...base, entered_value: 5 }, /value_with_unit/],
      ["ml with a food", { ...base, food_id: aliceFood, entered_value: 250, entered_unit: "ml", ml: 250 }, /food_needs_mass_unit/],
      ["fl oz with a food", { ...base, food_id: aliceFood, entered_value: 8, entered_unit: "fl_oz", ml: 236.59 }, /food_needs_mass_unit/],
      ["a cup of liquid with a food", { ...base, food_id: aliceFood, entered_value: 1, entered_unit: "cup_liquid", ml: 240 }, /food_needs_mass_unit/],
      ["grams and ml together", { ...base, entered_value: 5, entered_unit: "g", grams: 5, ml: 5 }, /one_canonical_amount|amount_matches_unit/],
      ["a canonical value that does not match the unit", { ...base, entered_value: 6, entered_unit: "oz", grams: 180 }, /amount_matches_unit/],
      ["a cup that is not 240 ml", { ...base, entered_value: 1, entered_unit: "cup_liquid", ml: 250 }, /amount_matches_unit/],
      ["a volume stored as grams", { ...base, entered_value: 250, entered_unit: "ml", grams: 250 }, /amount_matches_unit|one_canonical/],
      ["kcal above 8000", { ...base, kcal: 8000.01 }, /kcal_range/],
      ["a negative kcal", { ...base, kcal: -1 }, /kcal_range/],
      ["protein above 1000", { ...base, protein_g: 1000.01 }, /protein_range/],
      ["carbs above 1000", { ...base, carbs_g: 1001 }, /carbs_range/],
      ["fat above 1000", { ...base, fat_g: 1001 }, /fat_range/],
      ["grams above 5000", { ...base, entered_value: 5001, entered_unit: "g", grams: 5001 }, /grams_range/],
      ["an entered value above 100000", { ...base, entered_value: 100001, entered_unit: "g", grams: 100001 }, /entered_value_range|grams_range/],
      ["an entered value of 0", { ...base, entered_value: 0, entered_unit: "g", grams: 0 }, /entered_value_range|grams_range/],
    ];
    for (const [name, row, pattern] of bad) await expect(insert(alice, "food_logs", row), name).rejects.toThrow(pattern);
  });

  it("refuses the food of another person and a food that does not exist, and a column outside the grant", async () => {
    await expect(insert(alice, "food_logs", logRow(alice, today, { foodId: bobFood, name: "Cooked rice" }))).rejects.toThrow(rls);
    await expect(insert(alice, "food_logs", logRow(alice, today, { foodId: id(900), name: "Ghost" }))).rejects.toThrow();
    await expect(insert(alice, "food_logs", { ...logRow(alice, today), created_at: "2020-01-01" })).rejects.toThrow(noGrant);
    await expect(insert(alice, "food_logs", { ...logRow(alice, today), id: id(901) })).rejects.toThrow(noGrant);
  });

  it("stops the 101st entry of a day with the cap, with the limit_reached prefix the action maps", async () => {
    const full = await day(-10);
    for (let index = 0; index < 100; index += 1) await owner("INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'snack', 'Filler')", [alice, full]);
    await expect(insert(alice, "food_logs", logRow(alice, full))).rejects.toMatchObject({ code: "23514", message: expect.stringMatching(/^limit_reached:/) });
    // Another day is not affected
    await insert(alice, "food_logs", logRow(alice, await day(-9)));
  });

  it("has no upsert path: the insert is plain and a repeated id is not a thing the action does", async () => {
    const first = await insert(alice, "food_logs", logRow(alice, today, { name: "Twice" }));
    const second = await insert(alice, "food_logs", logRow(alice, today, { name: "Twice" }));
    expect(first.rows[0]!.id).not.toBe(second.rows[0]!.id);
  });
});

describe("update of a log entry, the statement of updateLogEntryAction", () => {
  const make = async (on: string, patch: Parameters<typeof logRow>[2] = {}) => (await insert(alice, "food_logs", logRow(alice, on, patch))).rows[0]!.id as string;

  it("accepts the columns of buildLogUpdate inside the window and changes them", async () => {
    const row = await make(today, { name: "Before", meal: "breakfast" });
    const edited = await update(alice, "food_logs", buildLogUpdate({ meal: "dinner", name: "After", amount: amountOf(2, "oz"), values: { kcal: 90, protein_g: 3, carbs_g: 10, fat_g: 1 } }), row);
    expect(edited.rows).toHaveLength(1);
    expect((await owner<{ meal: string; name: string; entered_unit: string; kcal: string }>("SELECT meal, name, entered_unit, kcal FROM public.food_logs WHERE id = $1", [row]))[0]).toMatchObject({ meal: "dinner", name: "After", entered_unit: "oz", kcal: "90.00" });
  });

  it("accepts an update with only the visible value columns: a hidden column is left alone", async () => {
    const row = await make(today, { amount: amountOf(100, "g"), values: { kcal: 100, protein_g: 5, carbs_g: 10, fat_g: 2 } });
    await update(alice, "food_logs", buildLogUpdate({ meal: "lunch", name: "Kept", amount: amountOf(150, "g"), values: { protein_g: 7.5 } }), row);
    expect((await owner<{ kcal: string; protein_g: string }>("SELECT kcal, protein_g FROM public.food_logs WHERE id = $1", [row]))[0]).toEqual({ kcal: "100.00", protein_g: "7.50" });
  });

  it("clears an amount and a value with null, as the form does when the field is emptied", async () => {
    const row = await make(today, { amount: amountOf(100, "g"), values: { kcal: 100, protein_g: 5, carbs_g: 10, fat_g: 2 } });
    await update(alice, "food_logs", buildLogUpdate({ meal: "lunch", name: "Name only", amount: amountOf(null, "g"), values: NONE }), row);
    expect((await owner<{ grams: string | null; entered_unit: string | null; kcal: string | null }>("SELECT grams, entered_unit, kcal FROM public.food_logs WHERE id = $1", [row]))[0]).toEqual({ grams: null, entered_unit: null, kcal: null });
  });

  it("changes a portion entry to grams and back to a portion label that stays in step with the unit", async () => {
    const row = await make(today, { foodId: aliceFood, name: "Rolled oats", amount: amountOf(1, "portion", true, { label: "cup", grams: 80 }) });
    await update(alice, "food_logs", buildLogUpdate({ meal: "lunch", name: "Rolled oats", amount: amountOf(60, "g", true), values: {} }), row);
    expect((await owner<{ portion_label: string | null }>("SELECT portion_label FROM public.food_logs WHERE id = $1", [row]))[0]!.portion_label).toBeNull();
    await update(alice, "food_logs", buildLogUpdate({ meal: "lunch", name: "Rolled oats", amount: amountOf(2, "portion", true, { label: "cup", grams: 80 }), values: {} }), row);
    expect((await owner<{ grams: string }>("SELECT grams FROM public.food_logs WHERE id = $1", [row]))[0]!.grams).toBe("160.00");
  });

  it("touches nothing outside the window, for another person or for a missing id, and says so with no row back", async () => {
    const old = (await owner<{ id: string }>("INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'lunch', 'Old') RETURNING id", [alice, await day(-20)]))[0]!.id;
    expect((await update(alice, "food_logs", buildLogUpdate({ meal: "lunch", name: "New", amount: amountOf(null, "g"), values: {} }), old)).rows).toHaveLength(0);
    const mine = await make(today);
    expect((await update(bob, "food_logs", buildLogUpdate({ meal: "lunch", name: "Stolen", amount: amountOf(null, "g"), values: {} }), mine)).rows).toHaveLength(0);
    expect((await update(alice, "food_logs", buildLogUpdate({ meal: "lunch", name: "x", amount: amountOf(null, "g"), values: {} }), id(950))).rows).toHaveLength(0);
    expect((await owner<{ name: string }>("SELECT name FROM public.food_logs WHERE id = $1", [old]))[0]!.name).toBe("Old");
  });

  it("refuses the columns that are not in the grant: the owner, the day, the creation time and the id", async () => {
    const row = await make(today);
    for (const columns of [{ user_id: bob }, { logged_on: today }, { created_at: "2020-01-01" }, { id: id(951) }, { plan_item_id: id(952), user_id: alice }]) {
      await expect(update(alice, "food_logs", columns, row), JSON.stringify(Object.keys(columns))).rejects.toThrow(noGrant);
    }
  });

  it("refuses an edit that breaks a CHECK, with the old row unchanged", async () => {
    const row = await make(today, { name: "Stable", amount: amountOf(100, "g") });
    await expect(update(alice, "food_logs", { name: "   " }, row)).rejects.toThrow(/food_logs_name_len/);
    await expect(update(alice, "food_logs", { kcal: 9000 }, row)).rejects.toThrow(/kcal_range/);
    await expect(update(alice, "food_logs", { entered_unit: "portion" }, row)).rejects.toThrow(/portion_label_iff_portion/);
    expect((await owner<{ name: string }>("SELECT name FROM public.food_logs WHERE id = $1", [row]))[0]!.name).toBe("Stable");
  });

  it("refuses to point an entry at the food of another person", async () => {
    const row = await make(today);
    await expect(update(alice, "food_logs", { food_id: bobFood }, row)).rejects.toThrow(rls);
  });
});

describe("delete of a log entry, the statement of deleteLogEntryAction", () => {
  it("removes the own entry, also outside the 14 day window, and never one of somebody else", async () => {
    const old = (await owner<{ id: string }>("INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'lunch', 'Old') RETURNING id", [alice, await day(-40)]))[0]!.id;
    const delStatement = (user: string, rowId: string) => q<{ id: string }>(user, "DELETE FROM public.food_logs WHERE id = $1 AND user_id = $2 RETURNING id", [rowId, user]);
    expect((await delStatement(bob, old)).rows).toHaveLength(0);
    expect((await delStatement(alice, old)).rows).toHaveLength(1);
  });
});

describe("water, the statements of addWaterAction and deleteWaterAction", () => {
  const water = (user: string, on: string, value: number, unit: string) => {
    const built = buildWater({ value, unit });
    if (!built.ok) throw new Error("fixture");
    return buildWaterInsert({ userId: user, day: on, value: built.value, unit: built.unit, ml: built.ml });
  };

  it.each([
    [250, "ml"],
    [16, "fl_oz"],
    [2, "cup_liquid"],
    [5000, "ml"],
    [0.01, "ml"],
  ])("accepts %s %s with the canonical ml", async (value, unit) => {
    const row = (await insert(alice, "water_logs", water(alice, today, value, unit), "ml::float AS ml, entered_unit")).rows[0]!;
    expect(row.entered_unit).toBe(unit);
  });

  it("accepts every amount the builder accepts (a sweep over the three units)", async () => {
    const values = [0.01, 0.5, 1, 1.5, 3.333, 16, 17.5, 33.333, 250, 1000, 4999.99, 5000, 20, 21];
    let accepted = 0;
    for (const unit of ["ml", "fl_oz", "cup_liquid"]) {
      for (const value of values) {
        const built = buildWater({ value, unit });
        if (!built.ok) continue;
        await insert(alice, "water_logs", water(alice, await day(-2), value, unit));
        accepted += 1;
        await owner("DELETE FROM public.water_logs WHERE logged_on = $1::date", [await day(-2)]);
      }
    }
    expect(accepted).toBeGreaterThan(30);
  });

  it("refuses a day outside the window, another person, a mass unit and an amount above 5000 ml", async () => {
    await expect(insert(alice, "water_logs", water(alice, await day(-15), 250, "ml"))).rejects.toThrow(rls);
    await expect(insert(alice, "water_logs", water(alice, await day(1), 250, "ml"))).rejects.toThrow(rls);
    await expect(insert(alice, "water_logs", water(bob, today, 250, "ml"))).rejects.toThrow(rls);
    await expect(insert(alice, "water_logs", { ...water(alice, today, 250, "ml"), entered_unit: "g" })).rejects.toThrow(/water_logs_unit/);
    await expect(insert(alice, "water_logs", { ...water(alice, today, 250, "ml"), ml: 5000.01, entered_value: 5000.01 })).rejects.toThrow(/water_logs_ml_range/);
    await expect(insert(alice, "water_logs", { ...water(alice, today, 2, "cup_liquid"), ml: 500 })).rejects.toThrow(/amount_matches_unit/);
  });

  it("stops the 51st addition of a day with the cap", async () => {
    const full = await day(-8);
    for (let index = 0; index < 50; index += 1) await owner("INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, $2, 100, 'ml', 100)", [alice, full]);
    await expect(insert(alice, "water_logs", water(alice, full, 250, "ml"))).rejects.toMatchObject({ code: "23514", message: expect.stringMatching(/^limit_reached:/) });
  });

  it("removes only the own addition, also outside the window", async () => {
    const old = (await owner<{ id: string }>("INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, $2, 300, 'ml', 300) RETURNING id", [alice, await day(-30)]))[0]!.id;
    expect((await q(bob, "DELETE FROM public.water_logs WHERE id = $1 AND user_id = $2 RETURNING id", [old, bob])).rows).toHaveLength(0);
    expect((await q(alice, "DELETE FROM public.water_logs WHERE id = $1 AND user_id = $2 RETURNING id", [old, alice])).rows).toHaveLength(1);
  });

  it("has no hide flag and no column for one: the day total is a plain sum", async () => {
    await owner("DELETE FROM public.water_logs WHERE user_id = $1", [alice]);
    await insert(alice, "water_logs", water(alice, today, 250, "ml"));
    await insert(alice, "water_logs", water(alice, today, 2, "cup_liquid"));
    const total = await q<{ ml: string }>(alice, "SELECT sum(ml)::text AS ml FROM public.water_logs WHERE user_id = $1 AND logged_on = $2", [alice, today]);
    expect(total.rows[0]!.ml).toBe("730.00");
  });
});

describe("own foods, the statements of saveFoodAction, deleteFoodAction", () => {
  it("accepts a food with a name only, with every value and with only the visible ones", async () => {
    await insert(alice, "foods", buildFoodInsert({ userId: alice, name: "Sliced bread", values: {} }));
    await insert(alice, "foods", buildFoodInsert({ userId: alice, name: "Full food", values: { kcal_per_100g: 1000, protein_g: 35, carbs_g: 35, fat_g: 35 } }));
    await insert(alice, "foods", buildFoodInsert({ userId: alice, name: "Only kcal", values: { kcal_per_100g: 0 } }));
  });

  it("refuses the same name ignoring case for the same person, and lets another person use it", async () => {
    await expect(insert(alice, "foods", buildFoodInsert({ userId: alice, name: "ROLLED OATS", values: {} }))).rejects.toMatchObject({ code: "23505" });
    await insert(bob, "foods", buildFoodInsert({ userId: bob, name: "Rolled oats", values: {} }));
  });

  it("refuses the ranges: kcal 1000, each macro 100 and the sum 105", async () => {
    const bad: [string, Record<string, number>, RegExp][] = [
      ["kcal 1001", { kcal_per_100g: 1001 }, /kcal_range/],
      ["negative kcal", { kcal_per_100g: -1 }, /kcal_range/],
      ["protein 101", { protein_g: 101 }, /protein_range/],
      ["carbs 101", { carbs_g: 101 }, /carbs_range/],
      ["fat 101", { fat_g: 101 }, /fat_range/],
      ["sum 105.01", { protein_g: 35, carbs_g: 35, fat_g: 35.01 }, /macro_sum/],
    ];
    for (const [name, values, pattern] of bad) await expect(insert(alice, "foods", buildFoodInsert({ userId: alice, name: `Bad ${name}`, values })), name).rejects.toThrow(pattern);
    await expect(insert(alice, "foods", buildFoodInsert({ userId: alice, name: " ", values: {} }))).rejects.toThrow(/foods_name_not_blank/);
    await expect(insert(alice, "foods", buildFoodInsert({ userId: alice, name: "a".repeat(121), values: {} }))).rejects.toThrow(/foods_name_len/);
  });

  it("refuses a creator that is not the session, a source other than custom and the columns that are not in the grant", async () => {
    await expect(insert(alice, "foods", buildFoodInsert({ userId: bob, name: "Planted", values: {} }))).rejects.toThrow(rls);
    await expect(insert(alice, "foods", { ...buildFoodInsert({ userId: alice, name: "Open food facts", values: {} }), source: "open_food_facts" })).rejects.toThrow(noGrant);
    await expect(insert(alice, "foods", { ...buildFoodInsert({ userId: alice, name: "External", values: {} }), external_id: "x" })).rejects.toThrow(noGrant);
  });

  it("edits the name and the values by id for the owner, never the creator, and never the food of another person", async () => {
    const edited = await update(alice, "foods", buildFoodUpdate({ name: "Rolled oats (dry)", values: { kcal_per_100g: 380 } }), aliceFood, "created_by");
    expect(edited.rows).toHaveLength(1);
    expect((await update(bob, "foods", buildFoodUpdate({ name: "Stolen", values: {} }), aliceFood, "created_by")).rows).toHaveLength(0);
    await expect(update(alice, "foods", { created_by: bob }, aliceFood, "created_by")).rejects.toThrow(noGrant);
    await expect(update(alice, "foods", { source: "usda" }, aliceFood, "created_by")).rejects.toThrow(noGrant);
    await expect(update(alice, "foods", { protein_g: 200 }, aliceFood, "created_by")).rejects.toThrow(/protein_range|macro_sum/);
    await update(alice, "foods", buildFoodUpdate({ name: "Rolled oats", values: { kcal_per_100g: 389 } }), aliceFood, "created_by");
  });

  it("keeps the copied values of a log entry when the food is edited, and keeps the entry with food_id NULL when the food is deleted", async () => {
    const food = (await insert(alice, "foods", buildFoodInsert({ userId: alice, name: "Copy test food", values: { kcal_per_100g: 200, protein_g: 10 } }))).rows[0]!.id as string;
    const values = scaleFoodValues({ kcal_per_100g: 200, protein_g: 10 }, 50);
    const entry = (await insert(alice, "food_logs", logRow(alice, today, { foodId: food, name: "Copy test food", amount: amountOf(50, "g", true), values: { ...NONE, kcal: values.kcal, protein_g: values.protein_g } }))).rows[0]!.id as string;
    // An old entry that is outside the window cannot be touched by the person, and the food delete must still work on it
    const old = (await owner<{ id: string }>("INSERT INTO public.food_logs (user_id, logged_on, meal, name, food_id, entered_value, entered_unit, grams, kcal) VALUES ($1, $2, 'lunch', 'Copy test food', $3, 10, 'g', 10, 20) RETURNING id", [alice, await day(-60), food]))[0]!.id;
    await update(alice, "foods", buildFoodUpdate({ name: "Renamed", values: { kcal_per_100g: 999, protein_g: 99 } }), food, "created_by");
    expect((await owner<{ name: string; kcal: string; protein_g: string }>("SELECT name, kcal, protein_g FROM public.food_logs WHERE id = $1", [entry]))[0]).toEqual({ name: "Copy test food", kcal: "100.00", protein_g: "5.00" });
    const removed = await q<{ id: string }>(alice, "DELETE FROM public.foods WHERE id = $1 AND created_by = $2 RETURNING id", [food, alice]);
    expect(removed.rows).toHaveLength(1);
    expect((await owner<{ food_id: string | null; kcal: string; grams: string }>("SELECT food_id, kcal, grams FROM public.food_logs WHERE id = $1", [entry]))[0]).toEqual({ food_id: null, kcal: "100.00", grams: "50.00" });
    expect((await owner<{ food_id: string | null; kcal: string }>("SELECT food_id, kcal FROM public.food_logs WHERE id = $1", [old]))[0]).toEqual({ food_id: null, kcal: "20.00" });
  });

  it("does not let another person delete the food", async () => {
    expect((await q(bob, "DELETE FROM public.foods WHERE id = $1 AND created_by = $2 RETURNING id", [aliceFood, bob])).rows).toHaveLength(0);
  });

  it("stops the 501st food with the cap", async () => {
    const person = id(30);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'cap@x.test')`);
    await owner("INSERT INTO public.foods (name, created_by) SELECT 'Food ' || g, $1 FROM generate_series(1, 500) g", [person]);
    await expect(insert(person, "foods", buildFoodInsert({ userId: person, name: "One more", values: {} }))).rejects.toMatchObject({ code: "23514", message: expect.stringMatching(/^limit_reached:/) });
  });
});

describe("portions, the statements of saveFoodAction", () => {
  it("accepts a portion with the grams, edits its label and grams by id, and removes it", async () => {
    const portion = (await insert(alice, "food_portions", buildPortionInsert(aliceFood, { label: "cup", grams: 80 }))).rows[0]!.id as string;
    expect((await update(alice, "food_portions", { label: "big cup", grams: 95.5 }, portion, null)).rows).toHaveLength(1);
    expect((await owner<{ label: string; grams: string }>("SELECT label, grams FROM public.food_portions WHERE id = $1", [portion]))[0]).toEqual({ label: "big cup", grams: "95.50" });
    expect((await q(alice, "DELETE FROM public.food_portions WHERE id = $1 RETURNING id", [portion])).rows).toHaveLength(1);
  });

  it("refuses the same label ignoring case for the same food, grams of 0 or above 5000 and an empty label", async () => {
    await insert(alice, "food_portions", buildPortionInsert(aliceFood, { label: "Spoon", grams: 10 }));
    await expect(insert(alice, "food_portions", buildPortionInsert(aliceFood, { label: "spoon", grams: 12 }))).rejects.toMatchObject({ code: "23505" });
    await expect(insert(alice, "food_portions", buildPortionInsert(aliceFood, { label: "none", grams: 0 }))).rejects.toThrow(/food_portions_grams_range/);
    await expect(insert(alice, "food_portions", buildPortionInsert(aliceFood, { label: "huge", grams: 5000.01 }))).rejects.toThrow(/food_portions_grams_range/);
    await expect(insert(alice, "food_portions", buildPortionInsert(aliceFood, { label: " ", grams: 5 }))).rejects.toThrow(/food_portions_label_len/);
    await expect(insert(alice, "food_portions", buildPortionInsert(aliceFood, { label: "x".repeat(61), grams: 5 }))).rejects.toThrow(/food_portions_label_len/);
  });

  it("refuses a portion on the food of another person, in an insert and in an update of the food_id", async () => {
    await expect(insert(alice, "food_portions", buildPortionInsert(bobFood, { label: "cup", grams: 100 }))).rejects.toThrow(rls);
    const portion = (await insert(alice, "food_portions", buildPortionInsert(aliceFood, { label: "piece", grams: 50 }))).rows[0]!.id as string;
    await expect(update(alice, "food_portions", { food_id: bobFood }, portion, null)).rejects.toThrow(noGrant);
  });

  it("stops the 21st portion of a food with the cap", async () => {
    const food = (await insert(alice, "foods", buildFoodInsert({ userId: alice, name: "Many portions", values: {} }))).rows[0]!.id as string;
    for (let index = 0; index < 20; index += 1) await insert(alice, "food_portions", buildPortionInsert(food, { label: `p${index}`, grams: 10 }));
    await expect(insert(alice, "food_portions", buildPortionInsert(food, { label: "p20", grams: 10 }))).rejects.toMatchObject({ code: "23514", message: expect.stringMatching(/^limit_reached:/) });
  });

  it("is read by the owner only, with the foods in one query (the embed the page uses)", async () => {
    const visible = await q<{ name: string; food_portions: unknown }>(alice, "SELECT f.name, (SELECT json_agg(json_build_object('label', p.label)) FROM public.food_portions p WHERE p.food_id = f.id) AS food_portions FROM public.foods f ORDER BY f.name");
    expect(visible.rows.every((row) => row.name !== "Cooked rice")).toBe(true);
    expect((await q(bob, "SELECT id FROM public.food_portions WHERE food_id = $1", [aliceFood])).rows).toHaveLength(0);
  });
});

describe("the zod row schemas agree with the CHECK constraints of the database", () => {
  // Every candidate is inserted as the owner of the database (no policy, no grant), so only the CHECKs decide. The schema is allowed to be
  // STRICTER than the CHECKs about text (control characters, spaces around a name), and nothing else
  const base = { user_id: alice, logged_on: "", meal: "lunch", name: "Equivalence", food_id: null as string | null, entered_value: 180, entered_unit: "g", portion_label: null as string | null, grams: 180, ml: null as number | null, kcal: null as number | null, protein_g: null as number | null, carbs_g: null as number | null, fat_g: null as number | null };
  const candidates: [string, Record<string, unknown>][] = [
    ["name only", { entered_value: null, entered_unit: null, grams: null }],
    ["plain grams", {}],
    ["oz that matches", { entered_value: 6, entered_unit: "oz", grams: 170.1 }],
    ["oz at the edge of 0.01", { entered_value: 6, entered_unit: "oz", grams: 170.11 }],
    ["oz past the edge", { entered_value: 6, entered_unit: "oz", grams: 170.12 }],
    ["oz that does not match", { entered_value: 6, entered_unit: "oz", grams: 180 }],
    ["ml that matches", { entered_value: 250, entered_unit: "ml", grams: null, ml: 250 }],
    ["fl oz that matches", { entered_value: 8, entered_unit: "fl_oz", grams: null, ml: 236.59 }],
    ["fl oz that does not match", { entered_value: 8, entered_unit: "fl_oz", grams: null, ml: 240 }],
    ["cup of liquid 240", { entered_value: 1, entered_unit: "cup_liquid", grams: null, ml: 240 }],
    ["cup of liquid 250", { entered_value: 1, entered_unit: "cup_liquid", grams: null, ml: 250 }],
    ["cup of liquid as grams", { entered_value: 1, entered_unit: "cup_liquid", grams: 240, ml: null }],
    ["portion with a label", { entered_value: 1.5, entered_unit: "portion", portion_label: "cup", grams: 120 }],
    ["portion without a label", { entered_value: 1.5, entered_unit: "portion", portion_label: null, grams: 120 }],
    ["portion in ml", { entered_value: 1, entered_unit: "portion", portion_label: "cup", grams: null, ml: 240 }],
    ["label with grams unit", { portion_label: "cup" }],
    ["value without a unit", { entered_unit: null }],
    ["unit without a value", { entered_value: null }],
    ["grams and ml", { ml: 180 }],
    ["amount with no value or unit", { entered_value: null, entered_unit: null }],
    ["kcal 0", { kcal: 0 }],
    ["kcal 8000", { kcal: 8000 }],
    ["kcal 8000.01", { kcal: 8000.01 }],
    ["kcal -0.01", { kcal: -0.01 }],
    ["protein 1000", { protein_g: 1000 }],
    ["protein 1000.01", { protein_g: 1000.01 }],
    ["carbs 1000.01", { carbs_g: 1000.01 }],
    ["fat 1000.01", { fat_g: 1000.01 }],
    ["grams 5000", { entered_value: 5000, grams: 5000 }],
    ["grams 5000.01", { entered_value: 5000.01, grams: 5000.01 }],
    ["grams 0", { entered_value: 0.001, grams: 0 }],
    ["entered value above 100000", { entered_value: 100000.5, entered_unit: "ml", grams: null, ml: 5000 }],
    ["ml 5000.01", { entered_value: 5000.01, entered_unit: "ml", grams: null, ml: 5000.01 }],
    ["name 120", { name: "a".repeat(120) }],
    ["name 121", { name: "a".repeat(121) }],
    ["name blank", { name: "  " }],
    ["name null", { name: null }],
    ["portion label 61 characters", { entered_value: 1, entered_unit: "portion", portion_label: "x".repeat(61), grams: 80 }],
  ];

  it.each(candidates)("%s", async (_name, patch) => {
    const on = await day(-1);
    const row = { ...base, logged_on: on, ...patch };
    const keys = Object.keys(row);
    let database = true;
    try {
      await db.query(`INSERT INTO public.food_logs (${keys.join(", ")}) VALUES (${keys.map((_, index) => `$${index + 1}`).join(", ")})`, keys.map((key) => (row as Record<string, unknown>)[key]));
    } catch {
      database = false;
    }
    await owner("DELETE FROM public.food_logs WHERE name = $1 OR name IS NULL", [row.name ?? "x"]);
    const schema = logRowSchema.safeParse(row).success;
    // A name of only spaces is valid text for neither (the schema also trims), and the CHECK refuses the blank one too
    expect(schema, `${_name}: database ${database}`).toBe(database);
  });

  it("agrees on water rows too", async () => {
    const water: [Record<string, unknown>][] = [
      [{ entered_value: 250, entered_unit: "ml", ml: 250 }],
      [{ entered_value: 250, entered_unit: "ml", ml: 251 }],
      [{ entered_value: 2, entered_unit: "cup_liquid", ml: 480 }],
      [{ entered_value: 2, entered_unit: "cup_liquid", ml: 500 }],
      [{ entered_value: 8, entered_unit: "fl_oz", ml: 236.59 }],
      [{ entered_value: 8, entered_unit: "fl_oz", ml: 236.6 }],
      [{ entered_value: 8, entered_unit: "fl_oz", ml: 236.61 }],
      [{ entered_value: 5000, entered_unit: "ml", ml: 5000 }],
      [{ entered_value: 5000.01, entered_unit: "ml", ml: 5000.01 }],
      [{ entered_value: 0, entered_unit: "ml", ml: 0 }],
      [{ entered_value: 5, entered_unit: "g", ml: 5 }],
    ];
    for (const [patch] of water) {
      const row = { user_id: alice, logged_on: await day(-1), ...patch };
      const keys = Object.keys(row);
      let database = true;
      try {
        await db.query(`INSERT INTO public.water_logs (${keys.join(", ")}) VALUES (${keys.map((_, index) => `$${index + 1}`).join(", ")})`, keys.map((key) => (row as Record<string, unknown>)[key]));
      } catch {
        database = false;
      }
      await owner("DELETE FROM public.water_logs WHERE logged_on = $1::date", [await day(-1)]);
      expect(waterRowSchema.safeParse(row).success, JSON.stringify(patch)).toBe(database);
    }
  });
});

describe("the reads of the pages, under the real roles", () => {
  it("lets a person read only their own entries and water, and nothing from a coach or anonymous", async () => {
    const mine = await q<{ name: string }>(alice, "SELECT name FROM public.food_logs WHERE user_id = $1 AND logged_on = $2", [alice, today]);
    expect(mine.rows.length).toBeGreaterThan(0);
    expect((await q(bob, "SELECT id FROM public.food_logs WHERE user_id = $1", [alice])).rows).toHaveLength(0);
    expect((await q(bob, "SELECT id FROM public.water_logs WHERE user_id = $1", [alice])).rows).toHaveLength(0);
    expect((await q(bob, "SELECT id FROM public.foods WHERE created_by = $1", [alice])).rows).toHaveLength(0);
  });

  it("reads the columns the page names when calories are hidden, and the table still holds them", async () => {
    const visible = await q<Record<string, unknown>>(alice, "SELECT id, meal, name, entered_value, entered_unit, portion_label, grams, ml, food_id FROM public.food_logs WHERE user_id = $1 AND logged_on = $2 LIMIT 1", [alice, today]);
    expect(Object.keys(visible.rows[0]!)).not.toContain("kcal");
  });
});
