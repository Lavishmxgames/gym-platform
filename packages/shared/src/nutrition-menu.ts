import { z } from "zod";
import { shiftDay } from "./check-in";
import { isoWeekday, type TargetVisibility } from "./nutrition";
import { buildLogInsert, entryUnits, logRowSchema, MEALS, visibleEntryValueColumns, type AmountColumns, type EntryValues, type LogInsertRow, type Meal } from "./nutrition-log";
import { isCalendarDay } from "./strength";

// The menus screens (issue 212, ADR 0015, ADR 0029 and 0030). Pure functions: the pages and the actions of the web app read and write the database,
// these decide what to select, how a day is read out of a menu and which row a "copy to the log" sends. A database test (packages/db) runs the exact
// statements built here under the real roles and policies. PRESCRIBED data (meal_plans, meal_plan_items) and PERFORMED data (food_logs) never share
// a list: the only bridge is a user action that INSERTS a food_logs row with plan_item_id and leaves the menu line as it was.

export const MENU_STATUSES = ["draft", "active", "finished"] as const;
export type MenuStatus = (typeof MENU_STATUSES)[number];

/** The start date window of a menu (ADR 0015, ADR 0030). The window of a program is another rule (ADR 0034). activate_meal_plan enforces this one again */
export const MENU_START_DAYS_BACK = 14;
export const MENU_START_DAYS_AHEAD = 90;

/** The first and the last day a menu may start, today being the date in the time zone of the person */
export function menuStartWindow(today: string): { min: string; max: string } {
  return { min: shiftDay(today, -MENU_START_DAYS_BACK), max: shiftDay(today, MENU_START_DAYS_AHEAD) };
}

/** Where a start date is relative to the window of a menu */
export function menuStartProblem(day: string, today: string): "too_early" | "too_late" | null {
  const window = menuStartWindow(today);
  if (day < window.min) return "too_early";
  if (day > window.max) return "too_late";
  return null;
}

/** What the activation form sends: the menu and the day it starts. The owner never comes from the form */
export const activateMenuInputSchema = z.object({
  planId: z.uuid(),
  startsOn: z.string().refine(isCalendarDay, "not a calendar day"),
});
export type ActivateMenuInput = z.infer<typeof activateMenuInputSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------------
// Reading menus. numeric columns can arrive as numbers or as text
// ---------------------------------------------------------------------------------------------------------------------------------------

const dbNumber = z.union([z.number(), z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number)]);
const dbNullable = dbNumber.nullable().optional();

/** The columns of `meal_plans` the list and the detail select. No value of food lives here, so nothing is hidden by preference */
export const MENU_COLUMNS = "id, name, notes, status, starts_on, ends_on, source, created_at";

export const menuReadSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  notes: z.string().nullable().optional(),
  status: z.enum(MENU_STATUSES),
  starts_on: z.string().nullable(),
  ends_on: z.string().nullable(),
  source: z.enum(["manual", "import"]),
  created_at: z.string(),
});
export type MenuRead = z.infer<typeof menuReadSchema>;

/**
 * The columns of `meal_plan_items` a page selects. Only the visible value columns are named, so a hidden calorie or macro is never read, never sent
 * to the client and never drawn (ADR 0029). The owner and the plan are not selected: the page asks for one plan by id and the policy decides the rest
 */
export function visibleMenuItemColumns(visible: Pick<TargetVisibility, "kcal" | "macros">): string {
  return ["id", "weekday", "meal", "position", "name", "entered_value", "entered_unit", "portion_label", "grams", "ml", "food_id", "notes", ...visibleEntryValueColumns(visible)].join(", ");
}

/**
 * Whether the menu of the day may be read and drawn at all (health reviewer decision 6). With calories AND macros hidden the lines would show names and
 * amounts only, which is the whole menu, so the block is hidden entirely: it is not queried, not sent and not drawn, also on Today. It is the one rule
 * that the pages and the copy action share.
 */
export function menuOfTheDayVisible(visible: Pick<TargetVisibility, "kcal" | "macros">): boolean {
  return visible.kcal || visible.macros;
}

export const menuItemReadSchema = z.object({
  id: z.uuid(),
  weekday: z.number().int().min(1).max(7).nullable(),
  meal: z.enum(MEALS),
  position: z.number().int(),
  name: z.string(),
  entered_value: dbNullable,
  entered_unit: z.enum(entryUnits).nullable().optional(),
  portion_label: z.string().nullable().optional(),
  grams: dbNullable,
  ml: dbNullable,
  food_id: z.uuid().nullable().optional(),
  notes: z.string().nullable().optional(),
  // Only present when the page asked for them: a hidden value is not a column of the query
  kcal: dbNullable,
  protein_g: dbNullable,
  carbs_g: dbNullable,
  fat_g: dbNullable,
});
export type MenuItemRead = z.infer<typeof menuItemReadSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------------
// The menu of a day
// ---------------------------------------------------------------------------------------------------------------------------------------

const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

/**
 * The lines a menu prescribes for a day (ADR 0030, one rule): the lines of that weekday REPLACE the every-day lines of the SAME meal only. The other
 * meals of that weekday keep the every-day lines, and a weekday that lists no meal changes nothing. Meals come in the order of MEALS, lines in the
 * order of their position (the order of the file for a tie). A line of another weekday is never part of the day. Nothing is summed, counted or compared.
 */
export function menuLinesForDay<T extends { weekday: number | null; meal: Meal; position: number }>(items: readonly T[], day: string): { meal: Meal; lines: T[] }[] {
  const weekday = isoWeekday(day);
  const groups: { meal: Meal; lines: T[] }[] = [];
  for (const meal of MEALS) {
    const own = items.filter((item) => item.meal === meal && item.weekday === weekday).sort(byPosition);
    const lines = own.length > 0 ? own : items.filter((item) => item.meal === meal && item.weekday === null).sort(byPosition);
    if (lines.length > 0) groups.push({ meal, lines });
  }
  return groups;
}

/** The lines of a whole menu to read it by weekday: every day first, then Monday to Sunday, each with its meals in order and its lines by position */
export function menuLinesByWeekday<T extends { weekday: number | null; meal: Meal; position: number }>(items: readonly T[]): { weekday: number | null; meals: { meal: Meal; lines: T[] }[] }[] {
  const days: (number | null)[] = [null, 1, 2, 3, 4, 5, 6, 7];
  return days
    .map((weekday) => ({
      weekday,
      meals: MEALS.map((meal) => ({ meal, lines: items.filter((item) => item.weekday === weekday && item.meal === meal).sort(byPosition) })).filter((group) => group.lines.length > 0),
    }))
    .filter((day) => day.meals.length > 0);
}

/**
 * Whether an active menu already prescribes for a day: it has started (no start date counts as started, a menu from before the migration) and it has
 * not ended. A finished or draft menu prescribes nothing for any day
 */
export function menuCoversDay(menu: { status: MenuStatus; starts_on: string | null; ends_on: string | null }, day: string): boolean {
  if (menu.status !== "active") return false;
  if (menu.starts_on !== null && menu.starts_on > day) return false;
  if (menu.ends_on !== null && menu.ends_on < day) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Copying a line to the log
// ---------------------------------------------------------------------------------------------------------------------------------------

export type MenuLineForLog = Pick<MenuItemRead, "id" | "meal" | "name" | "food_id" | "entered_value" | "entered_unit" | "portion_label" | "grams" | "ml" | "kcal" | "protein_g" | "carbs_g" | "fat_g">;

export type PlanLogInsertRow = LogInsertRow & { plan_item_id: string };

/**
 * The food_logs row of "Copy to the log". It is the SAME row the add sheet builds (`buildLogInsert`, every column of the grant) plus `plan_item_id`,
 * a plain uuid with no foreign key (ADR 0030). The amount is the one of the menu line as it was written (it already satisfies the same CHECKs). The
 * values (kcal, macros) are copied ONLY when they are visible: a hidden value is not selected from the menu, so it is not here, and the log row gets
 * null for it. The menu line is never changed. Returns null when the row would not pass the rules of the log (the action then refuses, nothing is sent)
 */
export function buildPlanLogInsert(input: { userId: string; day: string; line: MenuLineForLog; visible: Pick<TargetVisibility, "kcal" | "macros"> }): PlanLogInsertRow | null {
  const { line, visible } = input;
  const amount: AmountColumns = {
    entered_value: line.entered_value ?? null,
    entered_unit: line.entered_unit ?? null,
    portion_label: line.portion_label ?? null,
    grams: line.grams ?? null,
    ml: line.ml ?? null,
  };
  const shown = visibleEntryValueColumns(visible);
  const values = { kcal: null, protein_g: null, carbs_g: null, fat_g: null } as EntryValues;
  for (const column of shown) values[column] = line[column] ?? null;
  const row = buildLogInsert({ userId: input.userId, day: input.day, meal: line.meal, name: line.name, foodId: line.food_id ?? null, amount, values });
  if (!logRowSchema.safeParse(row).success) return null;
  if (!z.uuid().safeParse(line.id).success) return null;
  return { ...row, plan_item_id: line.id };
}
