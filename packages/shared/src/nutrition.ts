import { z } from "zod";
import { shiftDay } from "./check-in";
import { isCalendarDay } from "./strength";

// Nutrition preferences and manual targets (issue 209, ADR 0029 and 0030). Everything here is pure: the pages and the actions of the web app
// read the database, these functions only decide what to show and what to accept.

/** The sanity ranges of the CHECK constraints of migration 0038 (ADR 0030). They are against typing mistakes, they are not health limits */
export const TARGET_MAX = { kcal: 10000, proteinG: 500, carbsG: 1500, fatG: 500, waterMl: 10000 } as const;

/** A new target accepts `valid_from` from today up to today plus this many days (the insert policy of migration 0038) */
export const TARGET_MAX_DAYS_AHEAD = 366;

/** One every-day row plus at most one row per weekday */
export const TARGET_GROUP_MAX_ROWS = 8;

/**
 * PILOT GATE (ADR 0029, owner decision 7): a neutral note under the targets form for a very low kcal target. The threshold and the text
 * are for the health reviewer to decide, so nothing is invented here. The slot is built and stays hidden until BOTH are decided.
 */
export const LOW_TARGET_NOTE_ENABLED = false;
export const LOW_TARGET_KCAL_THRESHOLD: number | null = null;

/** Whether the note slot may draw. It needs the switch AND a threshold the reviewer chose */
export function lowTargetNoteVisible(kcal: number | null, enabled: boolean = LOW_TARGET_NOTE_ENABLED, threshold: number | null = LOW_TARGET_KCAL_THRESHOLD): boolean {
  return enabled && threshold !== null && kcal !== null && kcal < threshold;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Preferences, fail closed
// ---------------------------------------------------------------------------------------------------------------------------------------

export const nutritionPreferencesRowSchema = z.object({
  nutrition_enabled: z.boolean(),
  hide_calories: z.boolean(),
  hide_macros: z.boolean(),
  hide_water: z.boolean(),
});

/**
 * What the screens know about the preferences:
 *   * on: the person turned nutrition on. `hideCalories`, `hideMacros` and `hideWater` are what they chose
 *   * off: no row, or a row with nutrition off. Nothing is read, nothing is drawn
 *   * error: the row could not be read (an outage, a value nobody expected). Same as off for every screen, and the page says it could not read
 * In every state except `on` the three flags are true: a number that might be hidden is never shown on a guess. This holds for a hide flag
 * because a read that fails must hide, never show (health reviewer decision 2, migration 0042).
 */
export type NutritionPreferences =
  | { status: "on"; hideCalories: boolean; hideMacros: boolean; hideWater: boolean }
  | { status: "off"; hideCalories: true; hideMacros: true; hideWater: true }
  | { status: "error"; hideCalories: true; hideMacros: true; hideWater: true };

export const NUTRITION_OFF: NutritionPreferences = { status: "off", hideCalories: true, hideMacros: true, hideWater: true };
export const NUTRITION_UNREADABLE: NutritionPreferences = { status: "error", hideCalories: true, hideMacros: true, hideWater: true };

/** Turns the answer of the database into the state. A missing row is off, any error or odd row is unreadable, never on */
export function resolveNutritionPreferences(result: { data: unknown; error: unknown }): NutritionPreferences {
  if (result.error) return NUTRITION_UNREADABLE;
  if (result.data === null || result.data === undefined) return NUTRITION_OFF;
  const parsed = nutritionPreferencesRowSchema.safeParse(result.data);
  if (!parsed.success) return NUTRITION_UNREADABLE;
  if (!parsed.data.nutrition_enabled) return NUTRITION_OFF;
  return { status: "on", hideCalories: parsed.data.hide_calories, hideMacros: parsed.data.hide_macros, hideWater: parsed.data.hide_water };
}

/** The values a screen may read and draw, from the preferences. Each of calories, macros and water has its own flag */
export type TargetVisibility = { kcal: boolean; macros: boolean; water: boolean };

export function targetVisibility(prefs: NutritionPreferences): TargetVisibility {
  return { kcal: !prefs.hideCalories, macros: !prefs.hideMacros, water: !prefs.hideWater };
}

/** Which of the five values a screen draws or accepts. A hidden value has no field, no column in the query and no key here */
export function visibleValueKeys(visible: TargetVisibility): ("kcal" | "proteinG" | "carbsG" | "fatG" | "waterMl")[] {
  return targetValueKeys.filter((key) => (key === "kcal" ? visible.kcal : key === "waterMl" ? visible.water : visible.macros));
}

/** The columns of nutrition_targets a page may select. A hidden value is never named in the query (ADR 0017) */
export function visibleTargetColumns(visible: TargetVisibility): string {
  const columns = ["id", "valid_from", "weekday"];
  if (visible.kcal) columns.push("kcal");
  if (visible.macros) columns.push("protein_g", "carbs_g", "fat_g");
  if (visible.water) columns.push("water_ml");
  return columns.join(", ");
}

/** The account form: four booleans, a checkbox sends "on" or nothing */
export const nutritionPreferencesInputSchema = z.object({
  nutritionEnabled: z.boolean(),
  hideCalories: z.boolean(),
  hideMacros: z.boolean(),
  hideWater: z.boolean(),
});
export type NutritionPreferencesInput = z.infer<typeof nutritionPreferencesInputSchema>;

/** The welcome question "Do you want to see calories?": No is the default and anything that is not exactly "yes" is a no (owner decision 2) */
export function hideCaloriesFromAnswer(answer: unknown): boolean {
  return answer !== "yes";
}

/**
 * The flags that the welcome screen writes (health reviewer decision 3). Calories follow the answer. The macros are ALWAYS hidden at activation, also after a
 * Yes: the person turns them on later in My account, on their own. Water is not written here: it keeps what the person chose, visible for a new row.
 */
export function activationFlags(answer: unknown): { hide_calories: boolean; hide_macros: true } {
  return { hide_calories: hideCaloriesFromAnswer(answer), hide_macros: true };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Targets
// ---------------------------------------------------------------------------------------------------------------------------------------

export const targetValueKeys = ["kcal", "proteinG", "carbsG", "fatG", "waterMl"] as const;
export type TargetValueKey = (typeof targetValueKeys)[number];

/** The column of each value */
export const TARGET_COLUMN: Record<TargetValueKey, string> = { kcal: "kcal", proteinG: "protein_g", carbsG: "carbs_g", fatG: "fat_g", waterMl: "water_ml" };

/**
 * A number typed in a target field. Empty is no value (null). A comma is accepted as the decimal mark. Up to two decimals, the precision of
 * the column. Anything else (letters, an exponent, a sign, a thousands separator) is NaN, which the schema refuses.
 */
export function parseTargetNumber(text: unknown): number | null {
  if (typeof text !== "string") return text === null || text === undefined ? null : Number.NaN;
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d{1,5}([.,]\d{1,2})?$/.test(trimmed)) return Number.NaN;
  return Number(trimmed.replace(",", "."));
}

const targetNumber = (max: number) => z.number().gt(0).lte(max).nullable();

/** One row of values. Each is optional, at least one is needed, and each stays in the sanity range of the CHECK constraints */
export const targetValuesSchema = z
  .object({
    kcal: targetNumber(TARGET_MAX.kcal),
    proteinG: targetNumber(TARGET_MAX.proteinG),
    carbsG: targetNumber(TARGET_MAX.carbsG),
    fatG: targetNumber(TARGET_MAX.fatG),
    waterMl: targetNumber(TARGET_MAX.waterMl),
  })
  .strict()
  .refine((values) => targetValueKeys.some((key) => values[key] !== null), { message: "empty", path: ["form"] });
export type TargetValuesInput = z.infer<typeof targetValuesSchema>;

export const weekdaySchema = z.number().int().min(1).max(7);

export const targetRowInputSchema = z.object({ weekday: weekdaySchema.nullable(), values: targetValuesSchema }).strict();
export type TargetRowInput = z.infer<typeof targetRowInputSchema>;

/** A group of rows that start on one day. At most one every-day row, one row per weekday, and at least one row */
export const targetGroupInputSchema = z
  .object({
    validFrom: z.string().refine(isCalendarDay, { message: "date" }),
    rows: z.array(targetRowInputSchema).min(1).max(TARGET_GROUP_MAX_ROWS),
  })
  .strict()
  .superRefine((group, context) => {
    const seen = new Set<number | null>();
    for (const [index, row] of group.rows.entries()) {
      if (seen.has(row.weekday)) context.addIssue({ code: "custom", message: "duplicate_weekday", path: ["rows", index, "weekday"] });
      seen.add(row.weekday);
    }
  });
export type TargetGroupInput = z.infer<typeof targetGroupInputSchema>;

/** Where a start day is against the rule of the database: not before today, not after today plus 366 days */
export function targetDateProblem(validFrom: string, today: string): "past" | "too_far" | null {
  if (validFrom < today) return "past";
  if (validFrom > shiftDay(today, TARGET_MAX_DAYS_AHEAD)) return "too_far";
  return null;
}

/** The values as the columns of the table. A null is written as null, so a row keeps only what the person typed */
export function targetValuesToColumns(values: TargetValuesInput): Record<string, number | null> {
  const columns: Record<string, number | null> = {};
  for (const key of targetValueKeys) columns[TARGET_COLUMN[key]] = values[key];
  return columns;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Reading the saved targets, the precedence rule of ADR 0030
// ---------------------------------------------------------------------------------------------------------------------------------------

const columnNumber = z
  .union([z.number(), z.string().regex(/^\d+(\.\d+)?$/).transform(Number)])
  .nullable()
  .optional();

/** A row that comes from the database. numeric columns can arrive as numbers or as text */
export const targetRowSchema = z.object({
  id: z.uuid(),
  valid_from: z.string().refine(isCalendarDay),
  weekday: z.number().int().min(1).max(7).nullable(),
  kcal: columnNumber,
  protein_g: columnNumber,
  carbs_g: columnNumber,
  fat_g: columnNumber,
  water_ml: columnNumber,
});

/** A saved row as the screens read it. A value that is hidden by preference is absent, because the query never asked for it */
export type TargetRow = z.infer<typeof targetRowSchema>;

/** Weekday of a calendar day, 1 for Monday to 7 for Sunday */
export function isoWeekday(day: string): number {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/**
 * The target of a day (ADR 0030, one rule): the group of rows with the newest `valid_from` that is not later than the day. In that group a
 * row whose weekday is the weekday of the day beats the row with no weekday. If the group has neither, there is no target that day. An older
 * group is never merged with a newer one, so a newer group with only a Saturday row leaves Monday to Friday with no target.
 */
export function targetForDay<T extends Pick<TargetRow, "valid_from" | "weekday">>(rows: readonly T[], day: string): T | null {
  let newest: string | null = null;
  for (const row of rows) {
    if (row.valid_from <= day && (newest === null || row.valid_from > newest)) newest = row.valid_from;
  }
  if (newest === null) return null;
  const group = rows.filter((row) => row.valid_from === newest);
  const weekday = isoWeekday(day);
  return group.find((row) => row.weekday === weekday) ?? group.find((row) => row.weekday === null) ?? null;
}

export type TargetGroup<T> = { validFrom: string; rows: T[] };

/** The rows as groups, the newest start first, the every-day row first and then the weekdays in order */
export function groupTargets<T extends Pick<TargetRow, "valid_from" | "weekday">>(rows: readonly T[]): TargetGroup<T>[] {
  const byDay = new Map<string, T[]>();
  for (const row of rows) byDay.set(row.valid_from, [...(byDay.get(row.valid_from) ?? []), row]);
  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([validFrom, group]) => ({ validFrom, rows: [...group].sort((a, b) => (a.weekday ?? 0) - (b.weekday ?? 0)) }));
}

/** The group that applies on a day: the one with the newest start that is not later than the day */
export function groupInForce<T>(groups: readonly TargetGroup<T>[], day: string): TargetGroup<T> | null {
  return groups.find((group) => group.validFrom <= day) ?? null;
}

/** A group can still be edited when it starts today or later (the update policy of migration 0038) */
export function targetEditable(validFrom: string, today: string): boolean {
  return validFrom >= today;
}
