import { describe, expect, it } from "vitest";
import {
  groupInForce,
  groupTargets,
  activationFlags,
  hideCaloriesFromAnswer,
  isoWeekday,
  LOW_TARGET_KCAL_THRESHOLD,
  LOW_TARGET_NOTE_ENABLED,
  lowTargetNoteVisible,
  NUTRITION_OFF,
  NUTRITION_UNREADABLE,
  parseTargetNumber,
  resolveNutritionPreferences,
  targetDateProblem,
  targetEditable,
  targetForDay,
  targetGroupInputSchema,
  targetRowSchema,
  targetValuesSchema,
  targetValuesToColumns,
  targetVisibility,
  visibleTargetColumns,
  visibleValueKeys,
} from "./nutrition";

const row = (valid_from: string, weekday: number | null, kcal = 2000) => ({ id: `${valid_from}-${weekday ?? "all"}`, valid_from, weekday, kcal });
const empty = { kcal: null, proteinG: null, carbsG: null, fatG: null, waterMl: null };

describe("resolveNutritionPreferences fails closed", () => {
  it("treats a missing row as nutrition off with everything hidden", () => {
    expect(resolveNutritionPreferences({ data: null, error: null })).toEqual(NUTRITION_OFF);
    expect(resolveNutritionPreferences({ data: undefined, error: null })).toEqual(NUTRITION_OFF);
    expect(NUTRITION_OFF).toMatchObject({ hideCalories: true, hideMacros: true, hideWater: true });
    expect(NUTRITION_UNREADABLE).toMatchObject({ hideCalories: true, hideMacros: true, hideWater: true });
  });

  it("treats a read error as unreadable with everything hidden, even when a row came with it", () => {
    expect(resolveNutritionPreferences({ data: null, error: { code: "57014" } })).toEqual(NUTRITION_UNREADABLE);
    expect(resolveNutritionPreferences({ data: { nutrition_enabled: true, hide_calories: false, hide_macros: false, hide_water: false }, error: new Error("x") })).toEqual(NUTRITION_UNREADABLE);
  });

  it("treats a row that is not what the table promises as unreadable, never as on", () => {
    // A row without hide_water (the column is missing) or with an odd value is unreadable: for a hide flag, not knowing must hide
    const flags = { nutrition_enabled: true, hide_calories: false, hide_macros: false, hide_water: false };
    for (const data of [{}, { ...flags, nutrition_enabled: "true" }, { nutrition_enabled: true }, { nutrition_enabled: true, hide_calories: false, hide_macros: false }, { ...flags, hide_water: null }, { ...flags, hide_water: "false" }, "yes", 1, []]) {
      expect(resolveNutritionPreferences({ data, error: null }).status).toBe("error");
    }
  });

  it("is off with a row that has nutrition off, and keeps nothing visible", () => {
    expect(resolveNutritionPreferences({ data: { nutrition_enabled: false, hide_calories: false, hide_macros: false, hide_water: false }, error: null })).toEqual(NUTRITION_OFF);
  });

  it("is on only with an explicit true, and carries the three flags as they are", () => {
    expect(resolveNutritionPreferences({ data: { nutrition_enabled: true, hide_calories: true, hide_macros: false, hide_water: false }, error: null })).toEqual({ status: "on", hideCalories: true, hideMacros: false, hideWater: false });
    expect(resolveNutritionPreferences({ data: { nutrition_enabled: true, hide_calories: false, hide_macros: true, hide_water: false }, error: null })).toEqual({ status: "on", hideCalories: false, hideMacros: true, hideWater: false });
    expect(resolveNutritionPreferences({ data: { nutrition_enabled: true, hide_calories: false, hide_macros: false, hide_water: true }, error: null })).toEqual({ status: "on", hideCalories: false, hideMacros: false, hideWater: true });
  });
});

describe("what a screen may read", () => {
  it("names a hidden column in no query", () => {
    const on = (hideCalories: boolean, hideMacros: boolean, hideWater = false) => ({ status: "on", hideCalories, hideMacros, hideWater }) as const;
    expect(visibleTargetColumns(targetVisibility(on(false, false)))).toBe("id, valid_from, weekday, kcal, protein_g, carbs_g, fat_g, water_ml");
    expect(visibleTargetColumns(targetVisibility(on(true, false)))).toBe("id, valid_from, weekday, protein_g, carbs_g, fat_g, water_ml");
    expect(visibleTargetColumns(targetVisibility(on(false, true)))).toBe("id, valid_from, weekday, kcal, water_ml");
    expect(visibleTargetColumns(targetVisibility(on(true, true)))).toBe("id, valid_from, weekday, water_ml");
    // A hidden water is not named either
    expect(visibleTargetColumns(targetVisibility(on(false, false, true)))).toBe("id, valid_from, weekday, kcal, protein_g, carbs_g, fat_g");
    expect(visibleTargetColumns(targetVisibility(on(true, true, true)))).toBe("id, valid_from, weekday");
  });

  it("lists only the visible values", () => {
    expect(visibleValueKeys({ kcal: true, macros: true, water: true })).toEqual(["kcal", "proteinG", "carbsG", "fatG", "waterMl"]);
    expect(visibleValueKeys({ kcal: false, macros: true, water: true })).toEqual(["proteinG", "carbsG", "fatG", "waterMl"]);
    expect(visibleValueKeys({ kcal: true, macros: false, water: true })).toEqual(["kcal", "waterMl"]);
    expect(visibleValueKeys({ kcal: false, macros: false, water: true })).toEqual(["waterMl"]);
    expect(visibleValueKeys({ kcal: true, macros: true, water: false })).toEqual(["kcal", "proteinG", "carbsG", "fatG"]);
    expect(visibleValueKeys({ kcal: false, macros: false, water: false })).toEqual([]);
  });

  it("shows the water unless the person hides it, and hides everything when the state is off or unreadable", () => {
    expect(targetVisibility({ status: "on", hideCalories: false, hideMacros: false, hideWater: false }).water).toBe(true);
    expect(targetVisibility({ status: "on", hideCalories: false, hideMacros: false, hideWater: true }).water).toBe(false);
    expect(targetVisibility(NUTRITION_OFF)).toEqual({ kcal: false, macros: false, water: false });
    expect(targetVisibility(NUTRITION_UNREADABLE)).toEqual({ kcal: false, macros: false, water: false });
  });
});

describe("the welcome question about calories", () => {
  it("hides calories unless the answer is exactly yes", () => {
    expect(hideCaloriesFromAnswer("yes")).toBe(false);
    for (const answer of ["no", "", null, undefined, "YES", "true", "on", 1, "yes "]) expect(hideCaloriesFromAnswer(answer)).toBe(true);
  });
});

describe("what the welcome screen writes (reviewer decision 3)", () => {
  it("hides the macros whatever the answer, and calories unless the answer is exactly yes", () => {
    expect(activationFlags("yes")).toEqual({ hide_calories: false, hide_macros: true });
    for (const answer of ["no", "", null, undefined, "YES", "on", 1]) expect(activationFlags(answer)).toEqual({ hide_calories: true, hide_macros: true });
  });

  it("does not write the water flag", () => {
    expect(Object.keys(activationFlags("yes"))).not.toContain("hide_water");
  });
});

describe("parseTargetNumber", () => {
  it("reads empty as no value and numbers with up to two decimals", () => {
    expect(parseTargetNumber("")).toBeNull();
    expect(parseTargetNumber("   ")).toBeNull();
    expect(parseTargetNumber(null)).toBeNull();
    expect(parseTargetNumber("2200")).toBe(2200);
    expect(parseTargetNumber(" 1,5 ")).toBe(1.5);
    expect(parseTargetNumber("0.25")).toBe(0.25);
  });

  it("refuses anything that is not a plain number", () => {
    for (const text of ["abc", "1e3", "-5", "+5", "1.234", "1,000,0", "1 000", "123456", "NaN", "Infinity", "0x10", "1.", ".5"]) expect(parseTargetNumber(text), text).toBeNaN();
    expect(parseTargetNumber(new File([], "x"))).toBeNaN();
    expect(parseTargetNumber(5)).toBeNaN();
  });
});

describe("targetValuesSchema matches the CHECK ranges of migration 0038", () => {
  it("accepts each value at its maximum and refuses one more", () => {
    const limits = { kcal: 10000, proteinG: 500, carbsG: 1500, fatG: 500, waterMl: 10000 } as const;
    for (const [key, max] of Object.entries(limits)) {
      expect(targetValuesSchema.safeParse({ ...empty, [key]: max }).success, key).toBe(true);
      expect(targetValuesSchema.safeParse({ ...empty, [key]: max + 0.01 }).success, key).toBe(false);
      expect(targetValuesSchema.safeParse({ ...empty, [key]: 0 }).success, key).toBe(false);
      expect(targetValuesSchema.safeParse({ ...empty, [key]: -1 }).success, key).toBe(false);
      expect(targetValuesSchema.safeParse({ ...empty, [key]: 0.01 }).success, key).toBe(true);
    }
  });

  it("needs at least one value, and any subset is fine", () => {
    expect(targetValuesSchema.safeParse(empty).success).toBe(false);
    expect(targetValuesSchema.safeParse({ ...empty, waterMl: 2000 }).success).toBe(true);
    expect(targetValuesSchema.safeParse({ ...empty, proteinG: 100, fatG: 60 }).success).toBe(true);
  });

  it("refuses NaN, Infinity, text and unknown keys", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, "5", true]) expect(targetValuesSchema.safeParse({ ...empty, kcal: bad }).success).toBe(false);
    expect(targetValuesSchema.safeParse({ ...empty, kcal: 2000, source: "coach" }).success).toBe(false);
  });

  it("turns values into columns, null for what was left empty", () => {
    expect(targetValuesToColumns({ ...empty, kcal: 2000, waterMl: 1800 })).toEqual({ kcal: 2000, protein_g: null, carbs_g: null, fat_g: null, water_ml: 1800 });
  });
});

describe("targetGroupInputSchema", () => {
  const values = { ...empty, kcal: 2000 };
  it("accepts an every-day row, weekday rows, and a group with only a weekday row", () => {
    expect(targetGroupInputSchema.safeParse({ validFrom: "2026-11-15", rows: [{ weekday: null, values }, { weekday: 6, values }] }).success).toBe(true);
    expect(targetGroupInputSchema.safeParse({ validFrom: "2026-11-15", rows: [{ weekday: 6, values }] }).success).toBe(true);
  });

  it("refuses a repeated weekday, two every-day rows, a bad weekday, no rows and a bad date", () => {
    const bad = (rows: unknown[], validFrom = "2026-11-15") => targetGroupInputSchema.safeParse({ validFrom, rows }).success;
    expect(bad([{ weekday: 6, values }, { weekday: 6, values }])).toBe(false);
    expect(bad([{ weekday: null, values }, { weekday: null, values }])).toBe(false);
    expect(bad([{ weekday: 0, values }])).toBe(false);
    expect(bad([{ weekday: 8, values }])).toBe(false);
    expect(bad([{ weekday: 1.5, values }])).toBe(false);
    expect(bad([])).toBe(false);
    expect(bad([{ weekday: null, values }], "2026-02-30")).toBe(false);
    expect(bad([{ weekday: null, values }], "15/11/2026")).toBe(false);
    expect(bad([{ weekday: null, values: empty }])).toBe(false);
  });

  it("refuses more rows than a week can need", () => {
    const rows = Array.from({ length: 9 }, (_, index) => ({ weekday: index === 0 ? null : index, values }));
    expect(targetGroupInputSchema.safeParse({ validFrom: "2026-11-15", rows }).success).toBe(false);
  });
});

describe("targetDateProblem follows the insert policy of migration 0038", () => {
  it("accepts today and up to today plus 366 days, refuses a day before and a day after", () => {
    expect(targetDateProblem("2026-11-15", "2026-11-15")).toBeNull();
    expect(targetDateProblem("2026-11-14", "2026-11-15")).toBe("past");
    expect(targetDateProblem("2027-11-16", "2026-11-15")).toBeNull();
    expect(targetDateProblem("2027-11-17", "2026-11-15")).toBe("too_far");
  });

  it("counts 366 days across a leap day", () => {
    expect(targetDateProblem("2029-02-27", "2028-02-27")).toBeNull();
    expect(targetDateProblem("2029-02-28", "2028-02-27")).toBe("too_far");
  });

  it("knows what can still be edited", () => {
    expect(targetEditable("2026-11-15", "2026-11-15")).toBe(true);
    expect(targetEditable("2026-12-01", "2026-11-15")).toBe(true);
    expect(targetEditable("2026-11-14", "2026-11-15")).toBe(false);
  });
});

describe("isoWeekday", () => {
  it("numbers Monday as 1 and Sunday as 7", () => {
    expect(isoWeekday("2026-11-16")).toBe(1);
    expect(isoWeekday("2026-11-21")).toBe(6);
    expect(isoWeekday("2026-11-22")).toBe(7);
    expect(isoWeekday("2026-11-15")).toBe(7);
  });
});

describe("targetForDay, the precedence rule of ADR 0030", () => {
  it("finds nothing without rows, or when every group starts later than the day", () => {
    expect(targetForDay([], "2026-11-15")).toBeNull();
    expect(targetForDay([row("2026-11-16", null)], "2026-11-15")).toBeNull();
  });

  it("uses the group that starts on the day itself", () => {
    expect(targetForDay([row("2026-11-15", null, 1800)], "2026-11-15")?.kcal).toBe(1800);
  });

  it("uses the newest start that is not later than the day", () => {
    const rows = [row("2026-10-01", null, 1000), row("2026-11-01", null, 2000), row("2026-12-01", null, 3000)];
    expect(targetForDay(rows, "2026-10-31")?.kcal).toBe(1000);
    expect(targetForDay(rows, "2026-11-01")?.kcal).toBe(2000);
    expect(targetForDay(rows, "2026-11-30")?.kcal).toBe(2000);
    expect(targetForDay(rows, "2026-12-01")?.kcal).toBe(3000);
    expect(targetForDay(rows, "2027-06-01")?.kcal).toBe(3000);
    expect(targetForDay(rows, "2026-09-30")).toBeNull();
  });

  it("does not depend on the order of the rows", () => {
    const rows = [row("2026-12-01", null, 3000), row("2026-10-01", null, 1000), row("2026-11-01", null, 2000)];
    expect(targetForDay(rows, "2026-11-20")?.kcal).toBe(2000);
    expect(targetForDay([...rows].reverse(), "2026-11-20")?.kcal).toBe(2000);
  });

  it("lets a weekday row beat the every-day row of the same group", () => {
    const rows = [row("2026-11-01", null, 2000), row("2026-11-01", 6, 2500)];
    expect(targetForDay(rows, "2026-11-21")?.kcal).toBe(2500);
    expect(targetForDay(rows, "2026-11-20")?.kcal).toBe(2000);
    expect(targetForDay([...rows].reverse(), "2026-11-21")?.kcal).toBe(2500);
  });

  it("never lets a weekday row of an older group beat the every-day row of the newest group", () => {
    const rows = [row("2026-10-01", 6, 2500), row("2026-11-01", null, 2000)];
    expect(targetForDay(rows, "2026-11-21")?.kcal).toBe(2000);
  });

  it("never merges: a newer group with only a Saturday row leaves the other days with no target", () => {
    const rows = [row("2026-10-01", null, 2000), row("2026-11-01", 6, 2500)];
    expect(targetForDay(rows, "2026-11-21")?.kcal).toBe(2500);
    expect(targetForDay(rows, "2026-11-20")).toBeNull();
    expect(targetForDay(rows, "2026-10-30")?.kcal).toBe(2000);
  });

  it("finds nothing when the group has neither the weekday nor an every-day row", () => {
    expect(targetForDay([row("2026-11-01", 2, 2000), row("2026-11-01", 3, 2100)], "2026-11-21")).toBeNull();
  });

  it("treats every row with the same start day as ONE group: a Saturday row, an every-day row and a Monday row together", () => {
    // 2026-11-16 is a Monday, 2026-11-21 a Saturday. If a second save added a Monday row to a group of that day, the day would change silently:
    // this is why the action refuses a start day that already has rows (the unique indexes only collide on the same weekday)
    const rows = [row("2026-11-14", null, 1500), row("2026-11-16", 6, 2500), row("2026-11-16", null, 2000), row("2026-11-16", 1, 1800)];
    expect(targetForDay(rows, "2026-11-16")?.kcal).toBe(1800);
    expect(targetForDay(rows, "2026-11-21")?.kcal).toBe(2500);
    expect(targetForDay(rows, "2026-11-17")?.kcal).toBe(2000);
    expect(targetForDay(rows, "2026-11-15")?.kcal).toBe(1500);
    expect(groupTargets(rows).map((group) => [group.validFrom, group.rows.length])).toEqual([["2026-11-16", 3], ["2026-11-14", 1]]);
    // The same rows without the every-day row leave the other weekdays with no target that day, they do not fall back to the older group
    const without = [row("2026-11-14", null, 1500), row("2026-11-16", 6, 2500), row("2026-11-16", 1, 1800)];
    expect(targetForDay(without, "2026-11-17")).toBeNull();
  });

  it("works on a Sunday as weekday 7", () => {
    expect(targetForDay([row("2026-11-01", null, 2000), row("2026-11-01", 7, 1500)], "2026-11-22")?.kcal).toBe(1500);
  });
});

describe("groupTargets and groupInForce", () => {
  const rows = [row("2026-10-01", null), row("2026-11-15", 6), row("2026-11-15", null), row("2026-11-15", 2)];

  it("groups by start day, newest first, with the every-day row first and weekdays in order", () => {
    const groups = groupTargets(rows);
    expect(groups.map((group) => group.validFrom)).toEqual(["2026-11-15", "2026-10-01"]);
    expect(groups[0]?.rows.map((r) => r.weekday)).toEqual([null, 2, 6]);
  });

  it("gives no groups for no rows", () => {
    expect(groupTargets([])).toEqual([]);
  });

  it("finds the group in force on a day", () => {
    const groups = groupTargets(rows);
    expect(groupInForce(groups, "2026-11-15")?.validFrom).toBe("2026-11-15");
    expect(groupInForce(groups, "2026-11-14")?.validFrom).toBe("2026-10-01");
    expect(groupInForce(groups, "2026-09-01")).toBeNull();
  });
});

describe("targetRowSchema", () => {
  it("reads numeric columns that arrive as numbers or as text, and rows without the hidden columns", () => {
    const parsed = targetRowSchema.parse({ id: "6f1b6a0e-3c1f-4c43-8d0a-0a7d0f0b8c11", valid_from: "2026-11-15", weekday: null, kcal: "2200.00", water_ml: 2000 });
    expect(parsed.kcal).toBe(2200);
    expect(parsed.water_ml).toBe(2000);
    expect(parsed.protein_g).toBeUndefined();
  });

  it("refuses a row that is not what the table promises", () => {
    expect(targetRowSchema.safeParse({ id: "x", valid_from: "2026-11-15", weekday: null }).success).toBe(false);
    expect(targetRowSchema.safeParse({ id: "6f1b6a0e-3c1f-4c43-8d0a-0a7d0f0b8c11", valid_from: "soon", weekday: null }).success).toBe(false);
    expect(targetRowSchema.safeParse({ id: "6f1b6a0e-3c1f-4c43-8d0a-0a7d0f0b8c11", valid_from: "2026-11-15", weekday: 9 }).success).toBe(false);
  });
});

describe("the low target note is a pilot gate", () => {
  it("is off and has no threshold until the health reviewer decides", () => {
    expect(LOW_TARGET_NOTE_ENABLED).toBe(false);
    expect(LOW_TARGET_KCAL_THRESHOLD).toBeNull();
    expect(lowTargetNoteVisible(1)).toBe(false);
    expect(lowTargetNoteVisible(null)).toBe(false);
  });

  it("needs both the switch and a threshold, and a kcal value", () => {
    expect(lowTargetNoteVisible(500, true, null)).toBe(false);
    expect(lowTargetNoteVisible(500, false, 1000)).toBe(false);
    expect(lowTargetNoteVisible(null, true, 1000)).toBe(false);
    expect(lowTargetNoteVisible(500, true, 1000)).toBe(true);
    expect(lowTargetNoteVisible(1000, true, 1000)).toBe(false);
  });
});
