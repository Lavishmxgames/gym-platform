import { describe, expect, it } from "vitest";
import {
  activateMenuInputSchema,
  buildPlanLogInsert,
  menuCoversDay,
  menuItemReadSchema,
  menuLinesByWeekday,
  menuLinesForDay,
  menuStartProblem,
  menuStartWindow,
  visibleMenuItemColumns,
  type MenuLineForLog,
} from "./nutrition-menu";

// Fictitious data only. 2026-11-16 is a Monday (weekday 1), 2026-11-21 a Saturday (6)
const MONDAY = "2026-11-16";
const SATURDAY = "2026-11-21";
const user = "00000000-0000-4000-a000-000000000001";
const lineId = "00000000-0000-4000-a000-0000000000aa";

const item = (over: Partial<{ weekday: number | null; meal: "breakfast" | "lunch" | "dinner" | "snack"; position: number; name: string }>) => ({ weekday: null, meal: "lunch" as const, position: 0, name: "Line", ...over });

describe("menuLinesForDay: a weekday replaces the every-day lines of the same meal only (ADR 0030)", () => {
  const items = [
    item({ meal: "breakfast", name: "Oats every day" }),
    item({ meal: "lunch", name: "Rice every day", position: 0 }),
    item({ meal: "lunch", name: "Beans every day", position: 1 }),
    item({ meal: "dinner", name: "Soup every day" }),
    item({ weekday: 6, meal: "lunch", name: "Fish on Saturday" }),
    item({ weekday: 6, meal: "snack", name: "Fruit on Saturday" }),
    item({ weekday: 2, meal: "dinner", name: "Pasta on Tuesday" }),
  ];

  it("on a day with no lines of its own shows only the every-day lines, in the order of the meals", () => {
    const day = menuLinesForDay(items, MONDAY);
    expect(day.map((g) => g.meal)).toEqual(["breakfast", "lunch", "dinner"]);
    expect(day.flatMap((g) => g.lines.map((l) => l.name))).toEqual(["Oats every day", "Rice every day", "Beans every day", "Soup every day"]);
  });

  it("replaces the lunch only on Saturday, keeps breakfast and dinner, and adds the meal that has no every-day line", () => {
    const day = menuLinesForDay(items, SATURDAY);
    expect(day.map((g) => [g.meal, g.lines.map((l) => l.name)])).toEqual([
      ["breakfast", ["Oats every day"]],
      ["lunch", ["Fish on Saturday"]],
      ["dinner", ["Soup every day"]],
      ["snack", ["Fruit on Saturday"]],
    ]);
  });

  it("never shows a line of another weekday, and an empty menu or a day without lines gives nothing", () => {
    expect(menuLinesForDay(items, MONDAY).flatMap((g) => g.lines.map((l) => l.name))).not.toContain("Pasta on Tuesday");
    expect(menuLinesForDay([], MONDAY)).toEqual([]);
    expect(menuLinesForDay([item({ weekday: 3, meal: "lunch" })], MONDAY)).toEqual([]);
  });

  it("orders lines by position inside a meal whatever the order they arrive in", () => {
    const shuffled = [item({ meal: "lunch", name: "B", position: 5 }), item({ meal: "lunch", name: "A", position: 1 })];
    expect(menuLinesForDay(shuffled, MONDAY)[0]!.lines.map((l) => l.name)).toEqual(["A", "B"]);
  });
});

describe("menuLinesByWeekday: the whole menu for reading", () => {
  it("lists every day first and then Monday to Sunday, only the days and meals that have lines", () => {
    const days = menuLinesByWeekday([item({ weekday: 7, meal: "dinner" }), item({ weekday: null, meal: "snack" }), item({ weekday: 1, meal: "lunch" }), item({ weekday: 1, meal: "breakfast" })]);
    expect(days.map((d) => d.weekday)).toEqual([null, 1, 7]);
    expect(days[1]!.meals.map((m) => m.meal)).toEqual(["breakfast", "lunch"]);
    expect(menuLinesByWeekday([])).toEqual([]);
  });
});

describe("menuCoversDay", () => {
  it("is true only for an active menu that has started and not ended", () => {
    expect(menuCoversDay({ status: "active", starts_on: MONDAY, ends_on: null }, MONDAY)).toBe(true);
    expect(menuCoversDay({ status: "active", starts_on: null, ends_on: null }, MONDAY)).toBe(true);
    expect(menuCoversDay({ status: "active", starts_on: SATURDAY, ends_on: null }, MONDAY)).toBe(false);
    expect(menuCoversDay({ status: "active", starts_on: MONDAY, ends_on: "2026-11-15" }, MONDAY)).toBe(false);
    expect(menuCoversDay({ status: "draft", starts_on: MONDAY, ends_on: null }, MONDAY)).toBe(false);
    expect(menuCoversDay({ status: "finished", starts_on: MONDAY, ends_on: null }, MONDAY)).toBe(false);
  });
});

describe("the start window is the one of a program", () => {
  it("runs from 14 days back to 90 days ahead", () => {
    expect(menuStartWindow(MONDAY)).toEqual({ min: "2026-11-02", max: "2027-02-14" });
    expect(menuStartProblem("2026-11-02", MONDAY)).toBeNull();
    expect(menuStartProblem("2026-11-01", MONDAY)).toBe("too_early");
    expect(menuStartProblem("2027-02-15", MONDAY)).toBe("too_late");
  });

  it("parses what the form sends, refuses a bad id or day and drops an owner that somebody added", () => {
    expect(activateMenuInputSchema.safeParse({ planId: lineId, startsOn: MONDAY }).success).toBe(true);
    expect(activateMenuInputSchema.safeParse({ planId: "x", startsOn: MONDAY }).success).toBe(false);
    expect(activateMenuInputSchema.safeParse({ planId: lineId, startsOn: "2026-02-30" }).success).toBe(false);
    expect("userId" in activateMenuInputSchema.parse({ planId: lineId, startsOn: MONDAY, userId: user })).toBe(false);
  });
});

describe("visibleMenuItemColumns: a hidden value is never named", () => {
  it("names kcal and macros only when visible", () => {
    const all = visibleMenuItemColumns({ kcal: true, macros: true });
    expect(all).toContain("kcal");
    expect(all).toContain("protein_g");
    const none = visibleMenuItemColumns({ kcal: false, macros: false });
    for (const column of ["kcal", "protein_g", "carbs_g", "fat_g"]) expect(none, column).not.toContain(column);
    const onlyMacros = visibleMenuItemColumns({ kcal: false, macros: true });
    expect(onlyMacros).not.toContain("kcal");
    expect(onlyMacros).toContain("fat_g");
    // The owner and the plan are never selected
    expect(all).not.toContain("user_id");
    expect(all).not.toContain("meal_plan_id");
  });

  it("is read back by a schema that accepts a missing value column", () => {
    const base = { id: lineId, weekday: null, meal: "lunch", position: 0, name: "Rice" };
    expect(menuItemReadSchema.safeParse(base).success).toBe(true);
    expect(menuItemReadSchema.parse({ ...base, kcal: "120.50", grams: "100" })).toMatchObject({ kcal: 120.5, grams: 100 });
    expect(menuItemReadSchema.safeParse({ ...base, weekday: 8 }).success).toBe(false);
  });
});

describe("buildPlanLogInsert: copy a menu line to the log", () => {
  const line: MenuLineForLog = { id: lineId, meal: "lunch", name: "Rice", food_id: null, entered_value: 1.5, entered_unit: "oz", portion_label: null, grams: 42.52, ml: null, kcal: 55, protein_g: 1, carbs_g: 12, fat_g: 0.2 };

  it("builds the same row as the log plus plan_item_id, with every column of the grant and the amount as written", () => {
    const row = buildPlanLogInsert({ userId: user, day: MONDAY, line, visible: { kcal: true, macros: true } });
    expect(row).toEqual({
      user_id: user, logged_on: MONDAY, meal: "lunch", name: "Rice", food_id: null,
      entered_value: 1.5, entered_unit: "oz", portion_label: null, grams: 42.52, ml: null,
      kcal: 55, protein_g: 1, carbs_g: 12, fat_g: 0.2, plan_item_id: lineId,
    });
  });

  it("copies a value only when it is visible, and gives null for a hidden one", () => {
    const noKcal = buildPlanLogInsert({ userId: user, day: MONDAY, line, visible: { kcal: false, macros: true } });
    expect(noKcal).toMatchObject({ kcal: null, protein_g: 1, carbs_g: 12, fat_g: 0.2 });
    const none = buildPlanLogInsert({ userId: user, day: MONDAY, line, visible: { kcal: false, macros: false } });
    expect(none).toMatchObject({ kcal: null, protein_g: null, carbs_g: null, fat_g: null });
    // Even a line object that carries the values (it should not) copies nothing when they are hidden
    expect(JSON.stringify(none)).not.toContain("55");
  });

  it("takes a line with no amount and no values, and keeps the food link and a portion", () => {
    const bare = buildPlanLogInsert({ userId: user, day: MONDAY, line: { id: lineId, meal: "snack", name: "An apple" }, visible: { kcal: true, macros: true } });
    expect(bare).toMatchObject({ entered_value: null, entered_unit: null, grams: null, kcal: null, plan_item_id: lineId });
    const food = "00000000-0000-4000-a000-0000000000bb";
    const portion = buildPlanLogInsert({ userId: user, day: MONDAY, line: { id: lineId, meal: "dinner", name: "Bread", food_id: food, entered_value: 2, entered_unit: "portion", portion_label: "slice", grams: 60 }, visible: { kcal: false, macros: false } });
    expect(portion).toMatchObject({ food_id: food, entered_unit: "portion", portion_label: "slice", grams: 60 });
  });

  it("returns null for a line that would break a rule of the log, so nothing is sent", () => {
    expect(buildPlanLogInsert({ userId: user, day: MONDAY, line: { ...line, entered_unit: "g", grams: 5 }, visible: { kcal: true, macros: true } })).toBeNull();
    expect(buildPlanLogInsert({ userId: user, day: "2026-02-30", line, visible: { kcal: true, macros: true } })).toBeNull();
    expect(buildPlanLogInsert({ userId: user, day: MONDAY, line: { ...line, id: "not-a-uuid" }, visible: { kcal: true, macros: true } })).toBeNull();
  });
});
