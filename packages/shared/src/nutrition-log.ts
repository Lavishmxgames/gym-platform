import { z } from "zod";
import { CHECK_IN_MAX_DAYS_BACK, checkInDayProblem, shiftDay } from "./check-in";
import type { TargetVisibility } from "./nutrition";
import { hasUnsafeCharacters } from "./program-import";
import { isCalendarDay } from "./strength";

// The daily food log, own foods and water (issue 210, ADR 0029 and 0030). Everything here is pure: the pages and the actions of the web app read
// and write the database, these functions decide what to accept, convert and sum. They mirror the CHECK constraints, the grants and the policies
// of migration 0038, and a database test (packages/db) runs the statements the actions send to prove they match.

// ---------------------------------------------------------------------------------------------------------------------------------------
// Units and conversion (ADR 0030, "Units and typed values")
// ---------------------------------------------------------------------------------------------------------------------------------------

/** 1 avoirdupois ounce in grams. The same number as the CHECK `food_logs_amount_matches_unit` */
export const OZ_G = 28.349523125;
/** 1 US fluid ounce in milliliters */
export const FL_OZ_ML = 29.5735295625;
/** A cup with NO food is a fixed 240 ml of liquid. A cup OF a food is an own portion with grams, never a unit */
export const CUP_LIQUID_ML = 240;

export const entryUnits = ["g", "oz", "ml", "fl_oz", "cup_liquid", "portion"] as const;
export type EntryUnit = (typeof entryUnits)[number];

/** With a food chosen the values are per 100 g, so only mass units (and a portion of that food) make sense: a volume has no density */
export const FOOD_UNITS: readonly EntryUnit[] = ["g", "oz", "portion"];
/** With no food (a name typed by the person): everything but a portion, which needs a food */
export const FREE_TEXT_UNITS: readonly EntryUnit[] = ["g", "oz", "ml", "fl_oz", "cup_liquid"];
/** Water is a volume. The CHECK `water_logs_unit` allows only these */
export const WATER_UNITS: readonly EntryUnit[] = ["ml", "fl_oz", "cup_liquid"];

export const MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type Meal = (typeof MEALS)[number];

/** The ranges of the CHECK constraints of migration 0038 (ADR 0030). Sanity ranges against typing mistakes, not health limits */
export const LOG_LIMITS = {
  enteredValueMax: 100000,
  canonicalMax: 5000,
  kcalMax: 8000,
  macroMax: 1000,
  nameMax: 120,
  portionLabelMax: 60,
  entriesPerDay: 100,
  waterPerDay: 50,
} as const;

export const FOOD_LIMITS = { kcalPer100gMax: 1000, macroPer100gMax: 100, macroSumMax: 105, nameMax: 120, portionLabelMax: 60, portionGramsMax: 5000, portionsPerFood: 20, foodsPerPerson: 500 } as const;

/** Rounds to two decimals (the precision of numeric(8,2)), half away from zero, without the float error of 1.005 * 100 */
export function round2(value: number): number {
  const sign = value < 0 ? -1 : 1;
  return (sign * Number(`${Math.round(Number(`${Math.abs(value)}e2`))}e-2`)) || 0;
}

/** Whether the unit is a volume (its canonical value is ml) */
export const isVolumeUnit = (unit: EntryUnit) => unit === "ml" || unit === "fl_oz" || unit === "cup_liquid";

/**
 * The canonical value of a typed amount, computed as the CHECK of the database expects: g stays, oz times 28.349523125, ml stays, fl oz times
 * 29.5735295625, cup of liquid times 240, a portion is the amount times the grams of that portion. Rounded to two decimals. Null when the result is
 * not above 0 or above 5000 (the range CHECKs): an amount so small that it rounds to 0 is refused, never invented as 0.01.
 */
export function toCanonical(value: number, unit: EntryUnit, portionGrams: number | null = null): { grams: number | null; ml: number | null } | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  let grams: number | null = null;
  let ml: number | null = null;
  switch (unit) {
    case "g":
      grams = round2(value);
      break;
    case "oz":
      grams = round2(value * OZ_G);
      break;
    case "ml":
      ml = round2(value);
      break;
    case "fl_oz":
      ml = round2(value * FL_OZ_ML);
      break;
    case "cup_liquid":
      ml = round2(value * CUP_LIQUID_ML);
      break;
    case "portion":
      if (portionGrams === null || !(portionGrams > 0)) return null;
      grams = round2(value * portionGrams);
      break;
  }
  const canonical = grams ?? ml;
  if (canonical === null || canonical <= 0 || canonical > LOG_LIMITS.canonicalMax) return null;
  return { grams, ml };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Typed text
// ---------------------------------------------------------------------------------------------------------------------------------------

/** An amount as typed: above 0 in the form, up to three decimals (numeric(9,3)), a comma works. Empty is no amount (null), anything else is NaN */
export function parseAmountText(text: unknown): number | null {
  if (typeof text !== "string") return text === null || text === undefined ? null : Number.NaN;
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d{1,6}([.,]\d{1,3})?$/.test(trimmed)) return Number.NaN;
  return Number(trimmed.replace(",", "."));
}

/** An optional value (kcal, a macro, per 100 g): empty is null and means "not given", 0 is a real zero. Up to two decimals, a comma works */
export function parseOptionalNumber(text: unknown): number | null {
  if (typeof text !== "string") return text === null || text === undefined ? null : Number.NaN;
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d{1,5}([.,]\d{1,2})?$/.test(trimmed)) return Number.NaN;
  return Number(trimmed.replace(",", "."));
}

/** Characters that draw nothing but are not caught by `hasUnsafeCharacters`: a name made only of them looks empty */
const INVISIBLE = /[\p{Z}\p{Cf}\p{Cc}ᅟᅠㅤﾠ⠀]/gu;

/**
 * A name or a label: one line, spaces collapsed and trimmed. Refuses control characters, line and paragraph separators, bidirectional controls,
 * lone surrogates and a text made only of invisible characters (the same rules as the import functions). Null when it cannot be used
 */
export function cleanText(text: unknown, max: number): string | null {
  if (typeof text !== "string") return null;
  if (hasUnsafeCharacters(text)) return null;
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean === "" || clean.replace(INVISIBLE, "") === "") return null;
  if ([...clean].length > max) return null;
  return clean;
}

const textSchema = (max: number) => z.string().refine((value) => cleanText(value, max) === value, { message: "text" });

// ---------------------------------------------------------------------------------------------------------------------------------------
// One amount: the typed value, its unit, the portion and the canonical value
// ---------------------------------------------------------------------------------------------------------------------------------------

export type AmountColumns = {
  entered_value: number | null;
  entered_unit: EntryUnit | null;
  portion_label: string | null;
  grams: number | null;
  ml: number | null;
};

export const NO_AMOUNT: AmountColumns = { entered_value: null, entered_unit: null, portion_label: null, grams: null, ml: null };

export type AmountProblem = "number" | "range" | "unit" | "portion_needs_food" | "food_unit";

export type AmountInput = {
  /** What was typed, parsed with `parseAmountText`. Null is "no amount", NaN is not a number */
  value: number | null;
  unit: unknown;
  /** True when the entry is linked to an own food (or keeps one): only mass units and a portion are allowed */
  hasFood: boolean;
  /** The portion chosen, as READ from the database (label and grams), never from the form */
  portion: { label: string; grams: number } | null;
};

/**
 * Turns an amount into the columns of the log (ADR 0030): the value and the unit as typed, the label of the portion only for `portion`, and the
 * canonical grams or ml, never both. No amount is all null. A unit with an empty amount is no amount (the form always has a unit selected).
 * `portion` without a portion of a food, and a volume with a food, are refused with a code that offers the way out.
 */
export function buildAmount(input: AmountInput): { ok: true; amount: AmountColumns } | { ok: false; problem: AmountProblem } {
  if (input.value === null) return { ok: true, amount: NO_AMOUNT };
  if (Number.isNaN(input.value)) return { ok: false, problem: "number" };
  if (input.value <= 0 || input.value > LOG_LIMITS.enteredValueMax) return { ok: false, problem: "range" };
  if (typeof input.unit !== "string" || !(entryUnits as readonly string[]).includes(input.unit)) return { ok: false, problem: "unit" };
  const unit = input.unit as EntryUnit;
  if (unit === "portion") {
    if (!input.hasFood || input.portion === null) return { ok: false, problem: "portion_needs_food" };
  } else if (input.hasFood && isVolumeUnit(unit)) return { ok: false, problem: "food_unit" };
  const canonical = toCanonical(input.value, unit, unit === "portion" ? (input.portion?.grams ?? null) : null);
  if (canonical === null) return { ok: false, problem: "range" };
  return {
    ok: true,
    amount: {
      entered_value: input.value,
      entered_unit: unit,
      portion_label: unit === "portion" ? (input.portion?.label ?? null) : null,
      grams: canonical.grams,
      ml: canonical.ml,
    },
  };
}

/** The units a form offers: with a food the mass ones, with no food the rest. `keepPortion` is an old entry that already is a portion */
export function unitsFor(hasFood: boolean, keepPortion = false): readonly EntryUnit[] {
  if (hasFood) return FOOD_UNITS;
  return keepPortion ? [...FREE_TEXT_UNITS, "portion"] : FREE_TEXT_UNITS;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Values of an entry, copied from a food
// ---------------------------------------------------------------------------------------------------------------------------------------

export type EntryValues = { kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null };
export const NO_VALUES: EntryValues = { kcal: null, protein_g: null, carbs_g: null, fat_g: null };

/** The per 100 g values of an own food. Any of them can be missing: a food with no values is valid */
export type FoodPer100 = { kcal_per_100g?: number | null | undefined; protein_g?: number | null | undefined; carbs_g?: number | null | undefined; fat_g?: number | null | undefined };

const copy = (per100: number | null | undefined, grams: number, max: number): number | null => {
  if (per100 === null || per100 === undefined) return null;
  const value = round2((per100 * grams) / 100);
  // A value outside the range of the CHECK is not stored, and nothing is invented to replace it
  return value >= 0 && value <= max ? value : null;
};

/**
 * The values of an entry for an amount of an own food: per 100 g times grams over 100, rounded to two decimals. A value the food does not have
 * stays null (never 0), no grams means no values, and a result outside the CHECK range is null. These are copied into the log row, so editing
 * or deleting the food later changes nothing (ADR 0030). The numbers a person types are never replaced by this
 */
export function scaleFoodValues(food: FoodPer100, grams: number | null): EntryValues {
  if (grams === null || !(grams > 0)) return NO_VALUES;
  return {
    kcal: copy(food.kcal_per_100g, grams, LOG_LIMITS.kcalMax),
    protein_g: copy(food.protein_g, grams, LOG_LIMITS.macroMax),
    carbs_g: copy(food.carbs_g, grams, LOG_LIMITS.macroMax),
    fat_g: copy(food.fat_g, grams, LOG_LIMITS.macroMax),
  };
}

/** Which value columns of an entry a screen may read, draw and write. Hidden ones are never named (ADR 0029) */
export function visibleEntryValueColumns(visible: Pick<TargetVisibility, "kcal" | "macros">): (keyof EntryValues)[] {
  const columns: (keyof EntryValues)[] = [];
  if (visible.kcal) columns.push("kcal");
  if (visible.macros) columns.push("protein_g", "carbs_g", "fat_g");
  return columns;
}

/** The columns of `food_logs` the log page selects. Only the visible value columns are named, so a hidden number is never read */
export function visibleLogColumns(visible: Pick<TargetVisibility, "kcal" | "macros">): string {
  return ["id", "meal", "name", "entered_value", "entered_unit", "portion_label", "grams", "ml", "food_id", ...visibleEntryValueColumns(visible)].join(", ");
}

/** The columns of `foods` a page selects, with the portions. A hidden per 100 g value is never named */
export function visibleFoodColumns(visible: Pick<TargetVisibility, "kcal" | "macros">): string {
  const columns = ["id", "name"];
  if (visible.kcal) columns.push("kcal_per_100g");
  if (visible.macros) columns.push("protein_g", "carbs_g", "fat_g");
  columns.push("food_portions(id, label, grams)");
  return columns.join(", ");
}

export const WATER_COLUMNS = "id, entered_value, entered_unit, ml";

// ---------------------------------------------------------------------------------------------------------------------------------------
// Rows written to the database. These are the exact shapes the actions send, and the database tests run them under the real policies
// ---------------------------------------------------------------------------------------------------------------------------------------

export type LogInsertRow = { user_id: string; logged_on: string; meal: Meal; name: string; food_id: string | null } & AmountColumns & EntryValues;

/** The row of a new log entry. The owner is the session, the day is checked against the window, and every column of the grant is present */
export function buildLogInsert(input: { userId: string; day: string; meal: Meal; name: string; foodId: string | null; amount: AmountColumns; values: EntryValues }): LogInsertRow {
  return {
    user_id: input.userId,
    logged_on: input.day,
    meal: input.meal,
    name: input.name,
    food_id: input.foodId,
    entered_value: input.amount.entered_value,
    entered_unit: input.amount.entered_unit,
    portion_label: input.amount.portion_label,
    grams: input.amount.grams,
    ml: input.amount.ml,
    kcal: input.values.kcal,
    protein_g: input.values.protein_g,
    carbs_g: input.values.carbs_g,
    fat_g: input.values.fat_g,
  };
}

/**
 * The columns of an edit. Never the owner, the day, the source or the creation time (not in the grant of the database), and never `food_id`: the
 * entry keeps the link it had. Only the value columns in `values` are present: a hidden column is left out, so it is neither read nor changed
 */
export function buildLogUpdate(input: { meal: Meal; name: string; amount: AmountColumns; values: Partial<EntryValues> }): Record<string, unknown> {
  return { meal: input.meal, name: input.name, ...input.amount, ...input.values };
}

export type WaterInsertRow = { user_id: string; logged_on: string; entered_value: number; entered_unit: EntryUnit; ml: number };

/** The row of a water addition. One row per amount, so one addition can be removed */
export function buildWaterInsert(input: { userId: string; day: string; value: number; unit: EntryUnit; ml: number }): WaterInsertRow {
  return { user_id: input.userId, logged_on: input.day, entered_value: input.value, entered_unit: input.unit, ml: input.ml };
}

/** The canonical ml of a water amount, or a problem: only ml, fl oz and a cup of liquid, above 0 and up to 5000 ml for one addition */
export function buildWater(input: { value: number | null; unit: unknown }): { ok: true; value: number; unit: EntryUnit; ml: number } | { ok: false; problem: AmountProblem | "required" } {
  if (input.value === null) return { ok: false, problem: "required" };
  if (Number.isNaN(input.value)) return { ok: false, problem: "number" };
  if (input.value <= 0 || input.value > LOG_LIMITS.enteredValueMax) return { ok: false, problem: "range" };
  if (typeof input.unit !== "string" || !(WATER_UNITS as readonly string[]).includes(input.unit)) return { ok: false, problem: "unit" };
  const unit = input.unit as EntryUnit;
  const canonical = toCanonical(input.value, unit);
  if (canonical === null || canonical.ml === null) return { ok: false, problem: "range" };
  return { ok: true, value: input.value, unit, ml: canonical.ml };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The row validator: every CHECK of food_logs, as a zod schema (the backstop of the actions, and the contract the database test proves)
// ---------------------------------------------------------------------------------------------------------------------------------------

const nullableRange = (min: number, max: number) => z.number().gte(min).lte(max).nullable();

/** Mirrors the CHECKs of `food_logs` in migration 0038: ranges, value with unit, portion label iff portion, one canonical amount, the amount that matches the unit */
export const logRowSchema = z
  .object({
    user_id: z.uuid(),
    logged_on: z.string().refine(isCalendarDay),
    meal: z.enum(MEALS),
    name: textSchema(LOG_LIMITS.nameMax),
    food_id: z.uuid().nullable(),
    entered_value: z.number().gt(0).lte(LOG_LIMITS.enteredValueMax).nullable(),
    entered_unit: z.enum(entryUnits).nullable(),
    portion_label: z.string().nullable(),
    grams: z.number().gt(0).lte(LOG_LIMITS.canonicalMax).nullable(),
    ml: z.number().gt(0).lte(LOG_LIMITS.canonicalMax).nullable(),
    kcal: nullableRange(0, LOG_LIMITS.kcalMax),
    protein_g: nullableRange(0, LOG_LIMITS.macroMax),
    carbs_g: nullableRange(0, LOG_LIMITS.macroMax),
    fat_g: nullableRange(0, LOG_LIMITS.macroMax),
  })
  .strict()
  .superRefine((row, context) => {
    const fail = (message: string, path: string) => context.addIssue({ code: "custom", message, path: [path] });
    if ((row.entered_value === null) !== (row.entered_unit === null)) fail("value_with_unit", "entered_value");
    const isPortion = row.entered_unit === "portion";
    if (isPortion !== (row.portion_label !== null)) fail("portion_label_iff_portion", "portion_label");
    if (row.portion_label !== null && cleanText(row.portion_label, LOG_LIMITS.portionLabelMax) !== row.portion_label) fail("portion_label_text", "portion_label");
    if (row.grams !== null && row.ml !== null) fail("one_canonical_amount", "grams");
    if (row.food_id !== null && row.entered_unit !== null && !FOOD_UNITS.includes(row.entered_unit)) fail("food_needs_mass_unit", "entered_unit");
    if (row.entered_unit !== null && row.entered_value !== null) {
      const unit = row.entered_unit;
      const factor = unit === "oz" ? OZ_G : unit === "fl_oz" ? FL_OZ_ML : unit === "cup_liquid" ? CUP_LIQUID_ML : 1;
      if (unit === "portion") {
        if (row.grams === null || row.ml !== null) fail("amount_matches_unit", "grams");
      } else if (isVolumeUnit(unit)) {
        if (row.ml === null || row.grams !== null || Math.abs(row.ml - row.entered_value * factor) > 0.01) fail("amount_matches_unit", "ml");
      } else if (row.grams === null || row.ml !== null || Math.abs(row.grams - row.entered_value * factor) > 0.01) fail("amount_matches_unit", "grams");
    }
  });

export const waterRowSchema = z
  .object({
    user_id: z.uuid(),
    logged_on: z.string().refine(isCalendarDay),
    entered_value: z.number().gt(0).lte(LOG_LIMITS.enteredValueMax),
    entered_unit: z.enum(["ml", "fl_oz", "cup_liquid"]),
    ml: z.number().gt(0).lte(LOG_LIMITS.canonicalMax),
  })
  .strict()
  .superRefine((row, context) => {
    const factor = row.entered_unit === "fl_oz" ? FL_OZ_ML : row.entered_unit === "cup_liquid" ? CUP_LIQUID_ML : 1;
    if (Math.abs(row.ml - row.entered_value * factor) > 0.01) context.addIssue({ code: "custom", message: "amount_matches_unit", path: ["ml"] });
  });

// ---------------------------------------------------------------------------------------------------------------------------------------
// Own foods
// ---------------------------------------------------------------------------------------------------------------------------------------

export type FoodValues = { kcal_per_100g: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null };

export const portionInputSchema = z
  .object({ label: textSchema(FOOD_LIMITS.portionLabelMax), grams: z.number().gt(0).lte(FOOD_LIMITS.portionGramsMax) })
  .strict();

/** Mirrors the CHECKs of `foods` and `food_portions`: ranges per 100 g, the macro sum at most 105, up to 20 portions and no two with the same label ignoring case */
export const foodInputSchema = z
  .object({
    name: textSchema(FOOD_LIMITS.nameMax),
    kcal_per_100g: nullableRange(0, FOOD_LIMITS.kcalPer100gMax),
    protein_g: nullableRange(0, FOOD_LIMITS.macroPer100gMax),
    carbs_g: nullableRange(0, FOOD_LIMITS.macroPer100gMax),
    fat_g: nullableRange(0, FOOD_LIMITS.macroPer100gMax),
    portions: z.array(portionInputSchema).max(FOOD_LIMITS.portionsPerFood),
  })
  .strict()
  .superRefine((food, context) => {
    if ((food.protein_g ?? 0) + (food.carbs_g ?? 0) + (food.fat_g ?? 0) > FOOD_LIMITS.macroSumMax) context.addIssue({ code: "custom", message: "macro_sum", path: ["protein_g"] });
    const seen = new Set<string>();
    for (const [index, portion] of food.portions.entries()) {
      const key = portion.label.toLowerCase();
      if (seen.has(key)) context.addIssue({ code: "custom", message: "duplicate_portion", path: ["portions", index, "label"] });
      seen.add(key);
    }
  });
export type FoodInput = z.infer<typeof foodInputSchema>;

/** The row of a new own food. The creator is the session and the source is the default `custom`. A hidden value is not a key here */
export function buildFoodInsert(input: { userId: string; name: string; values: Partial<FoodValues> }): Record<string, unknown> {
  return { name: input.name, ...input.values, created_by: input.userId };
}

/** The edit of an own food: the name and the visible values only. The creator and the source are not in the grant */
export function buildFoodUpdate(input: { name: string; values: Partial<FoodValues> }): Record<string, unknown> {
  return { name: input.name, ...input.values };
}

/**
 * The payload of `public.update_food_with_portions` (migration 0041): the id of the food, its name, the visible per 100 g values (a hidden value is NOT a key,
 * so the function leaves it as it was) and the COMPLETE final list of portions. A portion with an id keeps it, one without is new, one left out is removed
 */
export function buildFoodUpdatePayload(input: { foodId: string; name: string; values: Partial<FoodValues>; portions: { id: string | null; label: string; grams: number }[] }): Record<string, unknown> {
  return {
    food_id: input.foodId,
    name: input.name,
    ...input.values,
    portions: input.portions.map((portion) => (portion.id === null ? { label: portion.label, grams: portion.grams } : { id: portion.id, label: portion.label, grams: portion.grams })),
  };
}

export const buildPortionInsert = (foodId: string, portion: { label: string; grams: number }) => ({ food_id: foodId, label: portion.label, grams: portion.grams });

/** The visible per 100 g keys of a food form */
export function visibleFoodValueKeys(visible: Pick<TargetVisibility, "kcal" | "macros">): (keyof FoodValues)[] {
  const keys: (keyof FoodValues)[] = [];
  if (visible.kcal) keys.push("kcal_per_100g");
  if (visible.macros) keys.push("protein_g", "carbs_g", "fat_g");
  return keys;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Reading rows from the database. numeric columns can arrive as numbers or as text
// ---------------------------------------------------------------------------------------------------------------------------------------

const dbNumber = z.union([z.number(), z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number)]);
const dbNullable = dbNumber.nullable().optional();

export const logReadSchema = z.object({
  id: z.uuid(),
  meal: z.enum(MEALS),
  name: z.string().nullable(),
  entered_value: dbNullable,
  entered_unit: z.enum(entryUnits).nullable().optional(),
  portion_label: z.string().nullable().optional(),
  grams: dbNullable,
  ml: dbNullable,
  food_id: z.uuid().nullable().optional(),
  // Only present when the page asked for them: a hidden value is not a column of the query
  kcal: dbNullable,
  protein_g: dbNullable,
  carbs_g: dbNullable,
  fat_g: dbNullable,
});
export type LogRead = z.infer<typeof logReadSchema>;

export const waterReadSchema = z.object({ id: z.uuid(), entered_value: dbNumber, entered_unit: z.enum(["ml", "fl_oz", "cup_liquid"]), ml: dbNumber });
export type WaterRead = z.infer<typeof waterReadSchema>;

export const portionReadSchema = z.object({ id: z.uuid(), label: z.string(), grams: dbNumber });
export const foodReadSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kcal_per_100g: dbNullable,
  protein_g: dbNullable,
  carbs_g: dbNullable,
  fat_g: dbNullable,
  food_portions: z.array(portionReadSchema).optional().default([]),
});
export type FoodRead = z.infer<typeof foodReadSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------------
// Totals of a day: the kcal and the macros only (and the water, which is its own fact). There is NO total of the grams or the milliliters of food: the sum
// of the mass of everything eaten is a new intake number that ADR 0029 does not ask for. Only entries that have a value are summed, nothing is invented
// ---------------------------------------------------------------------------------------------------------------------------------------

export type DayTotals = { kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null };

type Summable = { kcal?: number | null | undefined; protein_g?: number | null | undefined; carbs_g?: number | null | undefined; fat_g?: number | null | undefined };

/** Hundredths as integers, so 0.1 + 0.2 is 0.3 and a long sum does not drift */
function sumOf(values: readonly (number | null | undefined)[]): number | null {
  let cents = 0;
  let any = false;
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) {
      cents += Math.round(value * 100);
      any = true;
    }
  }
  return any ? cents / 100 : null;
}

/** The sum of each value over the entries that have it. A total with no entry that has the value is null, so a screen draws no row for it, never a 0 */
export function dayTotals(entries: readonly Summable[]): DayTotals {
  return {
    kcal: sumOf(entries.map((entry) => entry.kcal)),
    protein_g: sumOf(entries.map((entry) => entry.protein_g)),
    carbs_g: sumOf(entries.map((entry) => entry.carbs_g)),
    fat_g: sumOf(entries.map((entry) => entry.fat_g)),
  };
}

/** The water of a day: the sum of the additions in ml. Null when there is none */
export function waterTotal(rows: readonly { ml: number }[]): number | null {
  return sumOf(rows.map((row) => row.ml));
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The day window
// ---------------------------------------------------------------------------------------------------------------------------------------

/** The first and last day a person can add to or edit: today and the 14 days before it (the policies use app.in_check_in_window) */
export function logWindow(today: string): { first: string; last: string } {
  return { first: shiftDay(today, -CHECK_IN_MAX_DAYS_BACK), last: today };
}

/** The window days, today first and then back */
export function logWindowDays(today: string): string[] {
  return Array.from({ length: CHECK_IN_MAX_DAYS_BACK + 1 }, (_, index) => shiftDay(today, -index));
}

/** Whether a day can be added to and edited. Outside it an entry stays readable and removable. A future day is never a day of the log */
export function dayInLogWindow(day: string, today: string): boolean {
  return isCalendarDay(day) && checkInDayProblem(day, today) === null;
}

/** The day of the address: a calendar day that is not in the future, which can be older than the window (read only). Anything else is today */
export function resolveLogDay(requested: unknown, today: string): { day: string; refused: boolean } {
  if (requested === undefined) return { day: today, refused: false };
  if (typeof requested !== "string" || !isCalendarDay(requested) || requested > today || requested < "2000-01-01") return { day: today, refused: true };
  return { day: requested, refused: false };
}
