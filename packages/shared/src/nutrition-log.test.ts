import { describe, expect, it } from "vitest";
import {
  buildAmount,
  buildFoodInsert,
  buildFoodUpdate,
  buildLogInsert,
  buildLogUpdate,
  buildFoodUpdatePayload,
  buildPortionInsert,
  buildWater,
  buildWaterInsert,
  cleanText,
  CUP_LIQUID_ML,
  dayInLogWindow,
  dayTotals,
  FL_OZ_ML,
  foodInputSchema,
  logReadSchema,
  logRowSchema,
  logWindow,
  logWindowDays,
  NO_VALUES,
  OZ_G,
  parseAmountText,
  parseOptionalNumber,
  resolveLogDay,
  round2,
  scaleFoodValues,
  toCanonical,
  unitsFor,
  visibleEntryValueColumns,
  visibleFoodColumns,
  visibleFoodValueKeys,
  visibleLogColumns,
  waterRowSchema,
  waterTotal,
  type EntryUnit,
} from "./nutrition-log";

// Fictitious data only. The conversions are the ones of the CHECK constraints of migration 0038 (ADR 0030).

const USER = "11111111-1111-4111-8111-111111111111";
const FOOD = "22222222-2222-4222-8222-222222222222";

describe("round2", () => {
  it.each([
    [1.005, 1.01],
    [2.675, 2.68],
    [0.1 + 0.2, 0.3],
    [28.349523125, 28.35],
    [0, 0],
    [0.004, 0],
    [0.005, 0.01],
    [4999.995, 5000],
    [-1.005, -1.01],
  ])("rounds %s to %s", (input, expected) => {
    expect(round2(input)).toBe(expected);
  });
});

describe("toCanonical", () => {
  it("keeps g and ml, and converts oz, fl oz and a cup of liquid with the constants of the CHECK", () => {
    expect(OZ_G).toBe(28.349523125);
    expect(FL_OZ_ML).toBe(29.5735295625);
    expect(CUP_LIQUID_ML).toBe(240);
    expect(toCanonical(180, "g")).toEqual({ grams: 180, ml: null });
    expect(toCanonical(6, "oz")).toEqual({ grams: 170.1, ml: null });
    expect(toCanonical(1, "oz")).toEqual({ grams: 28.35, ml: null });
    expect(toCanonical(250, "ml")).toEqual({ grams: null, ml: 250 });
    expect(toCanonical(8, "fl_oz")).toEqual({ grams: null, ml: 236.59 });
    expect(toCanonical(16, "fl_oz")).toEqual({ grams: null, ml: 473.18 });
    expect(toCanonical(2, "cup_liquid")).toEqual({ grams: null, ml: 480 });
    expect(toCanonical(0.5, "cup_liquid")).toEqual({ grams: null, ml: 120 });
  });

  it("multiplies the amount by the grams of the portion, and needs those grams", () => {
    expect(toCanonical(1.5, "portion", 80)).toEqual({ grams: 120, ml: null });
    expect(toCanonical(0.333, "portion", 10)).toEqual({ grams: 3.33, ml: null });
    expect(toCanonical(2, "portion", null)).toBeNull();
    expect(toCanonical(2, "portion", 0)).toBeNull();
  });

  it("never gives both a mass and a volume", () => {
    for (const unit of ["g", "oz", "ml", "fl_oz", "cup_liquid"] as EntryUnit[]) {
      const result = toCanonical(3, unit);
      expect((result?.grams === null) !== (result?.ml === null)).toBe(true);
    }
  });

  it("stays within 0.01 of the exact value, which is what the CHECK allows", () => {
    for (let n = 0.001; n < 100; n += 0.37) {
      const value = Math.round(n * 1000) / 1000;
      const oz = toCanonical(value, "oz");
      if (oz?.grams) expect(Math.abs(oz.grams - value * OZ_G)).toBeLessThanOrEqual(0.01);
      const fl = toCanonical(value, "fl_oz");
      if (fl?.ml) expect(Math.abs(fl.ml - value * FL_OZ_ML)).toBeLessThanOrEqual(0.01);
    }
  });

  it("refuses zero, negative, not finite, an amount that rounds to zero and one above 5000", () => {
    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(toCanonical(value, "g")).toBeNull();
    expect(toCanonical(0.001, "g")).toBeNull();
    expect(toCanonical(0.004, "ml")).toBeNull();
    expect(toCanonical(0.01, "g")).toEqual({ grams: 0.01, ml: null });
    expect(toCanonical(5000, "g")).toEqual({ grams: 5000, ml: null });
    expect(toCanonical(5000.01, "g")).toBeNull();
    expect(toCanonical(177, "oz")).toBeNull();
    expect(toCanonical(176, "oz")).toEqual({ grams: 4989.52, ml: null });
    expect(toCanonical(21, "cup_liquid")).toBeNull();
    expect(toCanonical(20, "cup_liquid")).toEqual({ grams: null, ml: 4800 });
    expect(toCanonical(100, "portion", 51)).toBeNull();
  });
});

describe("typed numbers", () => {
  it("reads an amount with up to three decimals and a comma", () => {
    expect(parseAmountText("180")).toBe(180);
    expect(parseAmountText(" 1,5 ")).toBe(1.5);
    expect(parseAmountText("0.333")).toBe(0.333);
    expect(parseAmountText("100000")).toBe(100000);
    expect(parseAmountText("")).toBeNull();
    expect(parseAmountText("   ")).toBeNull();
    expect(parseAmountText(null)).toBeNull();
    expect(parseAmountText(undefined)).toBeNull();
  });

  it.each(["1.2345", "abc", "1e3", "-1", "+1", "1 000", "1,000.5", "1.", ".5", "0x10", "1234567", "Infinity", "NaN", "١٢٣"])("refuses the amount %j", (text) => {
    expect(parseAmountText(text)).toBeNaN();
  });

  it("refuses a value that is not text", () => {
    expect(parseAmountText(5)).toBeNaN();
    expect(parseAmountText({})).toBeNaN();
    expect(parseOptionalNumber(5)).toBeNaN();
  });

  it("reads an optional number: empty is not given, 0 is a real zero, up to two decimals", () => {
    expect(parseOptionalNumber("")).toBeNull();
    expect(parseOptionalNumber(" ")).toBeNull();
    expect(parseOptionalNumber(null)).toBeNull();
    expect(parseOptionalNumber("0")).toBe(0);
    expect(parseOptionalNumber("0,5")).toBe(0.5);
    expect(parseOptionalNumber("12.25")).toBe(12.25);
    for (const text of ["12.255", "-1", "abc", "1e2", "123456"]) expect(parseOptionalNumber(text), text).toBeNaN();
  });
});

describe("cleanText", () => {
  it("collapses spaces and trims", () => {
    expect(cleanText("  Arroz   con\tfrijoles \n", 120)).toBe("Arroz con frijoles");
  });
  it("keeps accents and a name of exactly the maximum length", () => {
    expect(cleanText("Plátano", 120)).toBe("Plátano");
    expect(cleanText("a".repeat(120), 120)).toBe("a".repeat(120));
    expect(cleanText("a".repeat(121), 120)).toBeNull();
    expect(cleanText("\u{1F600}".repeat(120), 120)).not.toBeNull();
    expect(cleanText("\u{1F600}".repeat(121), 120)).toBeNull();
  });
  it.each([
    ["NUL", "a\u0000b"],
    ["a control character", "a\u0007b"],
    ["a line separator", "a b"],
    ["a paragraph separator", "a b"],
    ["a bidi override", "a‮b"],
    ["a bidi isolate", "a⁦b"],
    ["a zero width space", "a​b"],
    ["a lone surrogate", "a\ud800b"],
    ["empty", ""],
    ["only spaces", "   "],
    ["only a no break space and a zero width space", " ​"],
    ["only a hangul filler", "ㅤ"],
    ["only a braille blank", "⠀⠀"],
    ["only an ideographic space", "　"],
  ])("refuses %s", (_name, text) => {
    expect(cleanText(text, 120)).toBeNull();
  });
  it("refuses a value that is not text", () => {
    expect(cleanText(5, 10)).toBeNull();
    expect(cleanText(null, 10)).toBeNull();
  });
});

describe("buildAmount", () => {
  const free = { hasFood: false, portion: null };
  const food = { hasFood: true, portion: { label: "cup", grams: 80 } };

  it("is no amount when nothing was typed, whatever the unit", () => {
    expect(buildAmount({ value: null, unit: "g", ...free })).toEqual({ ok: true, amount: { entered_value: null, entered_unit: null, portion_label: null, grams: null, ml: null } });
    expect(buildAmount({ value: null, unit: "bogus", ...free })).toMatchObject({ ok: true });
  });

  it("keeps the value and the unit as typed, with the canonical value", () => {
    expect(buildAmount({ value: 6, unit: "oz", ...free })).toEqual({ ok: true, amount: { entered_value: 6, entered_unit: "oz", portion_label: null, grams: 170.1, ml: null } });
    expect(buildAmount({ value: 8, unit: "fl_oz", ...free })).toEqual({ ok: true, amount: { entered_value: 8, entered_unit: "fl_oz", portion_label: null, grams: null, ml: 236.59 } });
    expect(buildAmount({ value: 1, unit: "cup_liquid", ...free })).toEqual({ ok: true, amount: { entered_value: 1, entered_unit: "cup_liquid", portion_label: null, grams: null, ml: 240 } });
  });

  it("writes the label of the portion only for a portion, from the portion read from the database", () => {
    expect(buildAmount({ value: 1.5, unit: "portion", ...food })).toEqual({ ok: true, amount: { entered_value: 1.5, entered_unit: "portion", portion_label: "cup", grams: 120, ml: null } });
    expect(buildAmount({ value: 100, unit: "g", ...food })).toMatchObject({ ok: true, amount: { portion_label: null } });
  });

  it("refuses a portion with no food, a volume with a food, an unknown unit and a bad number", () => {
    expect(buildAmount({ value: 1, unit: "portion", ...free })).toEqual({ ok: false, problem: "portion_needs_food" });
    expect(buildAmount({ value: 1, unit: "portion", hasFood: true, portion: null })).toEqual({ ok: false, problem: "portion_needs_food" });
    for (const unit of ["ml", "fl_oz", "cup_liquid"]) expect(buildAmount({ value: 1, unit, ...food })).toEqual({ ok: false, problem: "food_unit" });
    expect(buildAmount({ value: 1, unit: "stone", ...free })).toEqual({ ok: false, problem: "unit" });
    expect(buildAmount({ value: 1, unit: undefined, ...free })).toEqual({ ok: false, problem: "unit" });
    expect(buildAmount({ value: Number.NaN, unit: "g", ...free })).toEqual({ ok: false, problem: "number" });
    expect(buildAmount({ value: 0, unit: "g", ...free })).toEqual({ ok: false, problem: "range" });
    expect(buildAmount({ value: 100001, unit: "g", ...free })).toEqual({ ok: false, problem: "range" });
    expect(buildAmount({ value: 5001, unit: "g", ...free })).toEqual({ ok: false, problem: "range" });
    expect(buildAmount({ value: 0.001, unit: "g", ...free })).toEqual({ ok: false, problem: "range" });
  });

  it("offers the units that fit: mass units with a food, the rest without", () => {
    expect(unitsFor(true)).toEqual(["g", "oz", "portion"]);
    expect(unitsFor(false)).toEqual(["g", "oz", "ml", "fl_oz", "cup_liquid"]);
    expect(unitsFor(false, true)).toContain("portion");
  });
});

describe("scaleFoodValues", () => {
  const oats = { kcal_per_100g: 389, protein_g: 17, carbs_g: 66, fat_g: 7 };

  it("copies per 100 g times the grams, rounded to two decimals", () => {
    expect(scaleFoodValues(oats, 40)).toEqual({ kcal: 155.6, protein_g: 6.8, carbs_g: 26.4, fat_g: 2.8 });
    expect(scaleFoodValues(oats, 100)).toEqual({ kcal: 389, protein_g: 17, carbs_g: 66, fat_g: 7 });
    expect(scaleFoodValues({ kcal_per_100g: 130 }, 33.33)).toEqual({ kcal: 43.33, protein_g: null, carbs_g: null, fat_g: null });
  });

  it("never invents a value: a missing one stays null, no grams is no values, 0 stays 0", () => {
    expect(scaleFoodValues({}, 100)).toEqual(NO_VALUES);
    expect(scaleFoodValues({ kcal_per_100g: null, protein_g: 0 }, 50)).toEqual({ kcal: null, protein_g: 0, carbs_g: null, fat_g: null });
    expect(scaleFoodValues(oats, null)).toEqual(NO_VALUES);
    expect(scaleFoodValues(oats, 0)).toEqual(NO_VALUES);
  });

  it("gives null for a result outside the range of the CHECK, never a cut value", () => {
    expect(scaleFoodValues({ kcal_per_100g: 1000 }, 800).kcal).toBe(8000);
    expect(scaleFoodValues({ kcal_per_100g: 1000 }, 801).kcal).toBeNull();
    expect(scaleFoodValues({ protein_g: 100 }, 5000).protein_g).toBeNull();
    expect(scaleFoodValues({ protein_g: 20 }, 5000).protein_g).toBe(1000);
  });
});

describe("the rows the actions send", () => {
  const amount = buildAmount({ value: 6, unit: "oz", hasFood: false, portion: null });
  if (!amount.ok) throw new Error("fixture");

  it("builds an insert with every column of the grant, in a fixed shape, and it passes the row schema", () => {
    const row = buildLogInsert({ userId: USER, day: "2026-11-15", meal: "lunch", name: "Grilled chicken", foodId: null, amount: amount.amount, values: { kcal: 280, protein_g: 52, carbs_g: 0, fat_g: 6 } });
    expect(Object.keys(row)).toEqual(["user_id", "logged_on", "meal", "name", "food_id", "entered_value", "entered_unit", "portion_label", "grams", "ml", "kcal", "protein_g", "carbs_g", "fat_g"]);
    expect(logRowSchema.safeParse(row).success).toBe(true);
  });

  it("builds an update with no owner, no day, no source and no food link", () => {
    const update = buildLogUpdate({ meal: "dinner", name: "Soup", amount: amount.amount, values: { kcal: 90 } });
    expect(Object.keys(update)).toEqual(["meal", "name", "entered_value", "entered_unit", "portion_label", "grams", "ml", "kcal"]);
    for (const key of ["user_id", "logged_on", "food_id", "created_at", "id", "plan_item_id"]) expect(key in update).toBe(false);
  });

  it("builds the water and food rows", () => {
    expect(buildWaterInsert({ userId: USER, day: "2026-11-15", value: 2, unit: "cup_liquid", ml: 480 })).toEqual({ user_id: USER, logged_on: "2026-11-15", entered_value: 2, entered_unit: "cup_liquid", ml: 480 });
    expect(buildFoodInsert({ userId: USER, name: "Oats", values: { kcal_per_100g: 389 } })).toEqual({ name: "Oats", kcal_per_100g: 389, created_by: USER });
    expect(buildFoodUpdate({ name: "Oats", values: {} })).toEqual({ name: "Oats" });
    expect(buildPortionInsert(FOOD, { label: "cup", grams: 80 })).toEqual({ food_id: FOOD, label: "cup", grams: 80 });
  });

  it("builds the payload of the atomic food update: visible values only, an id only for a portion that exists, the whole final list", () => {
    const payload = buildFoodUpdatePayload({ foodId: FOOD, name: "Oats", values: { kcal_per_100g: 389, protein_g: null }, portions: [{ id: "p1", label: "cup", grams: 80 }, { id: null, label: "jar", grams: 150 }] });
    expect(payload).toEqual({ food_id: FOOD, name: "Oats", kcal_per_100g: 389, protein_g: null, portions: [{ id: "p1", label: "cup", grams: 80 }, { label: "jar", grams: 150 }] });
    // A hidden value is not a key, so the function leaves it alone. No owner, no source
    expect(Object.keys(buildFoodUpdatePayload({ foodId: FOOD, name: "Oats", values: {}, portions: [] }))).toEqual(["food_id", "name", "portions"]);
    expect(JSON.stringify(payload)).not.toMatch(/created_by|user_id|source/);
  });
});

describe("logRowSchema mirrors the CHECK constraints of food_logs", () => {
  const base = { user_id: USER, logged_on: "2026-11-15", meal: "lunch", name: "Rice", food_id: null, entered_value: 180, entered_unit: "g", portion_label: null, grams: 180, ml: null, kcal: null, protein_g: null, carbs_g: null, fat_g: null };
  const ok = (patch: Record<string, unknown>) => logRowSchema.safeParse({ ...base, ...patch }).success;

  it("accepts a name only, and a full row", () => {
    expect(ok({ entered_value: null, entered_unit: null, grams: null })).toBe(true);
    expect(ok({ kcal: 234, protein_g: 4.9, carbs_g: 51, fat_g: 0.5 })).toBe(true);
    expect(ok({ food_id: FOOD, entered_unit: "portion", portion_label: "cup", entered_value: 1.5, grams: 240 })).toBe(true);
  });

  it("requires the name, one line of up to 120 characters", () => {
    expect(ok({ name: "" })).toBe(false);
    expect(ok({ name: "a".repeat(121) })).toBe(false);
    expect(ok({ name: "a\u0000b" })).toBe(false);
    expect(ok({ name: "  Rice" })).toBe(false);
    expect(ok({ name: null })).toBe(false);
  });

  it("holds the ranges of kcal and the macros", () => {
    expect(ok({ kcal: 0 })).toBe(true);
    expect(ok({ kcal: 8000 })).toBe(true);
    expect(ok({ kcal: 8000.01 })).toBe(false);
    expect(ok({ kcal: -1 })).toBe(false);
    for (const key of ["protein_g", "carbs_g", "fat_g"]) {
      expect(ok({ [key]: 1000 }), key).toBe(true);
      expect(ok({ [key]: 1001 }), key).toBe(false);
      expect(ok({ [key]: -0.01 }), key).toBe(false);
    }
  });

  it("holds the ranges of the amounts", () => {
    expect(ok({ entered_value: 0, grams: 0 })).toBe(false);
    expect(ok({ entered_value: 100000, entered_unit: "g", grams: 5000 })).toBe(false);
    expect(ok({ entered_value: 5000, grams: 5000 })).toBe(true);
    expect(ok({ entered_value: 5001, grams: 5001 })).toBe(false);
  });

  it("ties a value to a unit and a portion label to the portion unit", () => {
    expect(ok({ entered_unit: null })).toBe(false);
    expect(ok({ entered_value: null })).toBe(false);
    expect(ok({ portion_label: "cup" })).toBe(false);
    expect(ok({ food_id: FOOD, entered_unit: "portion", portion_label: null, grams: 180 })).toBe(false);
  });

  it("allows one canonical amount that matches the unit within 0.01", () => {
    expect(ok({ grams: 180, ml: 180 })).toBe(false);
    expect(ok({ grams: null, ml: 180 })).toBe(false);
    expect(ok({ grams: 180.01 })).toBe(true);
    expect(ok({ grams: 180.02 })).toBe(false);
    expect(ok({ entered_value: 6, entered_unit: "oz", grams: 170.1 })).toBe(true);
    expect(ok({ entered_value: 6, entered_unit: "oz", grams: 170.2 })).toBe(false);
    expect(ok({ entered_value: 8, entered_unit: "fl_oz", grams: null, ml: 236.59 })).toBe(true);
    expect(ok({ entered_value: 8, entered_unit: "fl_oz", grams: null, ml: 240 })).toBe(false);
    expect(ok({ entered_value: 2, entered_unit: "cup_liquid", grams: null, ml: 480 })).toBe(true);
    expect(ok({ entered_value: 2, entered_unit: "cup_liquid", grams: 480, ml: null })).toBe(false);
    expect(ok({ entered_value: 250, entered_unit: "ml", grams: 250, ml: null })).toBe(false);
  });

  it("refuses a volume with a food and accepts a mass with one", () => {
    expect(ok({ food_id: FOOD, entered_value: 250, entered_unit: "ml", grams: null, ml: 250 })).toBe(false);
    expect(ok({ food_id: FOOD })).toBe(true);
    expect(ok({ food_id: FOOD, entered_value: 6, entered_unit: "oz", grams: 170.1 })).toBe(true);
  });

  it("refuses unknown keys, so a crafted form cannot add a column", () => {
    expect(ok({ plan_item_id: FOOD })).toBe(false);
    expect(ok({ created_at: "2020-01-01" })).toBe(false);
  });
});

describe("water", () => {
  it("builds the row from ml, fl oz and a cup of liquid only", () => {
    expect(buildWater({ value: 250, unit: "ml" })).toEqual({ ok: true, value: 250, unit: "ml", ml: 250 });
    expect(buildWater({ value: 16, unit: "fl_oz" })).toEqual({ ok: true, value: 16, unit: "fl_oz", ml: 473.18 });
    expect(buildWater({ value: 2, unit: "cup_liquid" })).toEqual({ ok: true, value: 2, unit: "cup_liquid", ml: 480 });
    for (const unit of ["g", "oz", "portion", "x"]) expect(buildWater({ value: 1, unit })).toEqual({ ok: false, problem: "unit" });
  });
  it("needs an amount above 0 and up to 5000 ml in one addition", () => {
    expect(buildWater({ value: null, unit: "ml" })).toEqual({ ok: false, problem: "required" });
    expect(buildWater({ value: Number.NaN, unit: "ml" })).toEqual({ ok: false, problem: "number" });
    expect(buildWater({ value: 0, unit: "ml" })).toEqual({ ok: false, problem: "range" });
    expect(buildWater({ value: 5000, unit: "ml" })).toMatchObject({ ok: true });
    expect(buildWater({ value: 5001, unit: "ml" })).toEqual({ ok: false, problem: "range" });
    expect(buildWater({ value: 21, unit: "cup_liquid" })).toEqual({ ok: false, problem: "range" });
    expect(buildWater({ value: 0.001, unit: "ml" })).toEqual({ ok: false, problem: "range" });
  });
  it("has a row schema with the CHECK of water_logs", () => {
    const row = { user_id: USER, logged_on: "2026-11-15", entered_value: 2, entered_unit: "cup_liquid", ml: 480 };
    expect(waterRowSchema.safeParse(row).success).toBe(true);
    expect(waterRowSchema.safeParse({ ...row, ml: 481 }).success).toBe(false);
    expect(waterRowSchema.safeParse({ ...row, entered_unit: "g" }).success).toBe(false);
    expect(waterRowSchema.safeParse({ ...row, ml: 5001, entered_value: 5001, entered_unit: "ml" }).success).toBe(false);
  });
});

describe("foodInputSchema mirrors the CHECK constraints of foods and food_portions", () => {
  const base = { name: "Rolled oats", kcal_per_100g: 389, protein_g: 17, carbs_g: 66, fat_g: 7, portions: [{ label: "cup", grams: 80 }] };
  const ok = (patch: Record<string, unknown>) => foodInputSchema.safeParse({ ...base, ...patch }).success;

  it("accepts a food with no values and a full one", () => {
    expect(ok({ kcal_per_100g: null, protein_g: null, carbs_g: null, fat_g: null, portions: [] })).toBe(true);
    expect(ok({})).toBe(true);
  });
  it("holds kcal 0 to 1000 and each macro 0 to 100", () => {
    expect(ok({ kcal_per_100g: 0 })).toBe(true);
    expect(ok({ kcal_per_100g: 1000 })).toBe(true);
    expect(ok({ kcal_per_100g: 1000.01 })).toBe(false);
    expect(ok({ kcal_per_100g: -1 })).toBe(false);
    for (const key of ["protein_g", "carbs_g", "fat_g"]) {
      expect(ok({ protein_g: 0, carbs_g: 0, fat_g: 0, [key]: 100 }), key).toBe(true);
      expect(ok({ protein_g: 0, carbs_g: 0, fat_g: 0, [key]: 100.01 }), key).toBe(false);
    }
  });
  it("holds the sum of protein, carbs and fat at 105", () => {
    expect(ok({ protein_g: 35, carbs_g: 35, fat_g: 35 })).toBe(true);
    expect(ok({ protein_g: 35, carbs_g: 35, fat_g: 35.01 })).toBe(false);
    expect(ok({ protein_g: 100, carbs_g: 5, fat_g: null })).toBe(true);
    expect(ok({ protein_g: 100, carbs_g: 5.01, fat_g: null })).toBe(false);
  });
  it("needs a name of one line up to 120 characters", () => {
    expect(ok({ name: "" })).toBe(false);
    expect(ok({ name: "a".repeat(121) })).toBe(false);
    expect(ok({ name: "​" })).toBe(false);
  });
  it("holds up to 20 portions with a label up to 60 and grams above 0 up to 5000, and no repeated label ignoring case", () => {
    const portions = (count: number) => Array.from({ length: count }, (_, index) => ({ label: `p${index}`, grams: 10 }));
    expect(ok({ portions: portions(20) })).toBe(true);
    expect(ok({ portions: portions(21) })).toBe(false);
    expect(ok({ portions: [{ label: "x".repeat(60), grams: 5000 }] })).toBe(true);
    expect(ok({ portions: [{ label: "x".repeat(61), grams: 10 }] })).toBe(false);
    expect(ok({ portions: [{ label: "cup", grams: 0 }] })).toBe(false);
    expect(ok({ portions: [{ label: "cup", grams: 5000.01 }] })).toBe(false);
    expect(ok({ portions: [{ label: "", grams: 10 }] })).toBe(false);
    expect(ok({ portions: [{ label: "Cup", grams: 10 }, { label: "cup", grams: 20 }] })).toBe(false);
  });
});

describe("what a screen may read", () => {
  it("names only the visible value columns of the log, the foods and the entries", () => {
    expect(visibleLogColumns({ kcal: true, macros: true })).toContain("kcal, protein_g, carbs_g, fat_g");
    const noKcal = visibleLogColumns({ kcal: false, macros: true });
    expect(noKcal).not.toMatch(/\bkcal\b/);
    expect(noKcal).toContain("protein_g");
    const noMacros = visibleLogColumns({ kcal: true, macros: false });
    expect(noMacros).toMatch(/\bkcal\b/);
    expect(noMacros).not.toMatch(/protein_g|carbs_g|fat_g/);
    const none = visibleLogColumns({ kcal: false, macros: false });
    expect(none).not.toMatch(/kcal|protein_g|carbs_g|fat_g/);
    expect(none).toContain("name");
    expect(visibleFoodColumns({ kcal: false, macros: false })).toBe("id, name, food_portions(id, label, grams)");
    expect(visibleFoodColumns({ kcal: true, macros: false })).not.toMatch(/protein_g/);
    expect(visibleEntryValueColumns({ kcal: false, macros: false })).toEqual([]);
    expect(visibleFoodValueKeys({ kcal: true, macros: true })).toEqual(["kcal_per_100g", "protein_g", "carbs_g", "fat_g"]);
    expect(visibleFoodValueKeys({ kcal: false, macros: false })).toEqual([]);
  });

  it("parses a row with text numbers and with hidden columns absent", () => {
    const row = logReadSchema.parse({ id: FOOD, meal: "lunch", name: "Rice", entered_value: "180.000", entered_unit: "g", portion_label: null, grams: "180.00", ml: null, food_id: null });
    expect(row.grams).toBe(180);
    expect(row.kcal).toBeUndefined();
  });
});

describe("dayTotals", () => {
  it("sums only the entries that have the value, in canonical g, ml and kcal", () => {
    const totals = dayTotals([{ kcal: 155.6, protein_g: 6.8 }, { kcal: null }, { kcal: 110 }, {}]);
    expect(totals).toEqual({ kcal: 265.6, protein_g: 6.8, carbs_g: null, fat_g: null });
    // There is no total of the mass or the volume of the food
    expect(Object.keys(totals)).toEqual(["kcal", "protein_g", "carbs_g", "fat_g"]);
  });
  it("is null, never 0, when no entry has the value, and a real 0 counts", () => {
    expect(dayTotals([])).toEqual({ kcal: null, protein_g: null, carbs_g: null, fat_g: null });
    expect(dayTotals([{ kcal: 0 }]).kcal).toBe(0);
    expect(dayTotals([{ kcal: undefined }, { protein_g: 3 }]).kcal).toBeNull();
  });
  it("does not drift with many decimals", () => {
    expect(dayTotals(Array.from({ length: 10 }, () => ({ kcal: 0.1 }))).kcal).toBe(1);
    expect(dayTotals([{ kcal: 0.1 }, { kcal: 0.2 }]).kcal).toBe(0.3);
    expect(dayTotals(Array.from({ length: 100 }, () => ({ kcal: 33.33 }))).kcal).toBe(3333);
  });
  it("sums the water of a day", () => {
    expect(waterTotal([{ ml: 250 }, { ml: 480 }, { ml: 473.18 }])).toBe(1203.18);
    expect(waterTotal([])).toBeNull();
  });
});

describe("the window of days", () => {
  it("is today and the 14 days before", () => {
    expect(logWindow("2026-11-15")).toEqual({ first: "2026-11-01", last: "2026-11-15" });
    const days = logWindowDays("2026-11-15");
    expect(days).toHaveLength(15);
    expect(days[0]).toBe("2026-11-15");
    expect(days[14]).toBe("2026-11-01");
  });
  it("tells which days can be added to and edited", () => {
    expect(dayInLogWindow("2026-11-15", "2026-11-15")).toBe(true);
    expect(dayInLogWindow("2026-11-01", "2026-11-15")).toBe(true);
    expect(dayInLogWindow("2026-10-31", "2026-11-15")).toBe(false);
    expect(dayInLogWindow("2026-11-16", "2026-11-15")).toBe(false);
    expect(dayInLogWindow("2026-02-30", "2026-11-15")).toBe(false);
    expect(dayInLogWindow("junk", "2026-11-15")).toBe(false);
  });
  it("opens an older day to read, and sends junk and the future to today", () => {
    expect(resolveLogDay(undefined, "2026-11-15")).toEqual({ day: "2026-11-15", refused: false });
    expect(resolveLogDay("2026-10-30", "2026-11-15")).toEqual({ day: "2026-10-30", refused: false });
    expect(resolveLogDay("2026-11-16", "2026-11-15")).toEqual({ day: "2026-11-15", refused: true });
    expect(resolveLogDay("nope", "2026-11-15")).toEqual({ day: "2026-11-15", refused: true });
    expect(resolveLogDay(["2026-11-14"], "2026-11-15")).toEqual({ day: "2026-11-15", refused: true });
    expect(resolveLogDay("1999-01-01", "2026-11-15")).toEqual({ day: "2026-11-15", refused: true });
  });
});
