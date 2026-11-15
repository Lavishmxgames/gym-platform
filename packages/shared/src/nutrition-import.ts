import { z } from "zod";
import { FOOD_LIMITS, LOG_LIMITS, MEALS, toCanonical, type EntryUnit } from "./nutrition-log";
import { TARGET_MAX } from "./nutrition";
import { hasUnsafeCharacters } from "./program-import";

// The import format of targets and a menu (issue 211, ADR 0030 "Import format"). One strict zod schema judges the canonical JSON and the object that the
// markdown reader builds, so the two formats cannot disagree about what is valid. Nothing from the file is evaluated, executed, fetched or rendered.
// Every problem is a LINE and a stable CODE: the text of the file is never part of an error, because it is health data and an error is shown and may be
// logged. The screen turns a code into a fixed Spanish or English sentence. The rules mirror migration 0039 (public.create_meal_plan) and the CHECKs
// of 0038, and packages/db/src/nutrition-import-statements.test.ts runs the exact payloads under the real roles to prove it.

export const NUTRITION_IMPORT_VERSION = 1;

/** The hard limits of ADR 0030, all checked before the work grows (size and lines first, then depth, then the schema) */
export const NUTRITION_IMPORT_LIMITS = {
  maxBytes: 100_000,
  maxLines: 10_000,
  maxDepth: 8,
  lineMax: 4000,
  tableRows: 60,
  targets: 14,
  foods: 200,
  portionsPerFood: 10,
  menuDays: 8,
  mealsPerDay: 8,
  itemsPerMeal: 30,
  items: 600,
  nameMax: 120,
  notesMax: 500,
  itemNotesMax: 200,
  portionLabelMax: 60,
} as const;

/** Every stable code of an import problem. The Spanish and English sentences live in the `Nutrition.import.errors` messages of the web app */
export const NUTRITION_IMPORT_CODES = [
  // The file as a whole
  "file_too_large", "file_empty", "too_many_lines", "line_too_long", "json_syntax", "json_not_object", "json_too_deep", "reserved_key", "duplicate_key",
  // The shape
  "wrong_type", "unknown_key", "bad_value", "bad_version", "too_many", "too_few", "text_empty", "text_too_long", "text_unsafe", "text_blank", "number_range", "number_decimals",
  // The content
  "target_empty", "target_day_repeated", "day_repeated", "food_repeated", "portion_repeated", "macro_sum", "item_needs_name", "amount_with_unit", "portion_label_mismatch",
  "portion_needs_food", "food_unit", "amount_range", "portion_unknown", "too_many_items",
  // Found when the foods of the file meet the own foods of the person
  "portion_not_in_food", "foods_cap",
  // The markdown reader
  "md_missing_title", "md_heading_deep", "md_section_unknown", "md_meal_unknown", "md_item_outside_meal", "md_key_unknown", "md_key_misplaced", "md_key_repeated",
  "md_line_unexpected", "md_list_nested", "md_table_unexpected", "md_column_unknown", "md_column_repeated", "md_column_missing", "md_row_cells",
  "md_table_too_long", "md_number_format", "md_number_ambiguous", "md_day_unknown", "md_part_unknown", "md_part_empty", "md_amount_repeated", "md_cup_with_food",
  "md_portions_format", "md_item_empty", "md_second_title",
] as const;
export type NutritionImportCode = (typeof NUTRITION_IMPORT_CODES)[number];

/** One problem of the file. `line` is 1 based, null when it cannot be told. `path` is made of field names of the format and list positions only, never of the file text */
export type NutritionImportIssue = { line: number | null; code: NutritionImportCode; path: string };

// ---------------------------------------------------------------------------------------------------------------------------------------
// Text hygiene, exactly the rules of create_meal_plan (migration 0039) and a little stricter where the app can be
// ---------------------------------------------------------------------------------------------------------------------------------------

/**
 * A text with a character the function refuses. The function refuses U+0001 to U+001F (a note may keep tab, line feed and carriage return), U+007F to U+009F,
 * U+2028 and U+2029, the bidirectional controls U+202A to U+202E and U+2066 to U+2069. `hasUnsafeCharacters` refuses all of those and also the zero width
 * characters, the direction marks, the word joiner, the byte order mark and lone surrogates, so the app is never looser than the database.
 */
export function importTextIsUnsafe(raw: string, kind: "name" | "note"): boolean {
  if (hasUnsafeCharacters(raw)) return true;
  // A name is one line: the function refuses tab, line feed and carriage return in it
  return kind === "name" && /[\t\n\r]/.test(raw);
}

/** The `c_blank` class of the function: whitespace and the characters that draw nothing (nbsp, soft hyphen, fillers, zero width, braille blank). A name made of them only is empty */
// eslint-disable-next-line no-misleading-character-class -- U+034F is a combining mark on purpose: the function lists it as an invisible character
const BLANK = /^[\s\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u180E\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFEFF]*$/;
export const importTextIsBlank = (raw: string): boolean => BLANK.test(raw);

/** Lower case with accents, case and repeated spaces taken off: the way a food in the file is matched with an own food (ADR 0030) */
export function normalizeFoodName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const custom = (ctx: z.RefinementCtx, code: NutritionImportCode) => ctx.addIssue({ code: "custom", message: code, params: { code } });

/** A one line name: refuses unsafe characters before trimming, then a blank text, then the length in characters (as the CHECK counts them) */
const nameField = (max: number) =>
  z
    .string()
    .superRefine((raw, ctx) => {
      if (importTextIsUnsafe(raw, "name")) return custom(ctx, "text_unsafe");
      const trimmed = raw.trim();
      if (trimmed === "") return custom(ctx, "text_empty");
      if (importTextIsBlank(trimmed)) return custom(ctx, "text_blank");
      if ([...trimmed].length > max) return custom(ctx, "text_too_long");
    })
    .transform((raw) => raw.trim());

/** A note: it may hold line breaks and tabs. Empty is the same as absent */
const noteField = (max: number) =>
  z
    .string()
    .superRefine((raw, ctx) => {
      if (importTextIsUnsafe(raw, "note")) return custom(ctx, "text_unsafe");
      if ([...raw.trim()].length > max) return custom(ctx, "text_too_long");
    })
    .transform((raw) => (raw.trim() === "" ? undefined : raw.trim()));

type NumberRule = { min: number; max: number; minExclusive?: boolean; decimals: 2 | 3 };

/** A finite number in a range, with at most `decimals` decimals (the column rounds, and a silent rounding changes what the person wrote) */
const numberField = ({ min, max, minExclusive = false, decimals }: NumberRule) =>
  z.number().superRefine((value, ctx) => {
    if (value < min || value > max || (minExclusive && value === min)) return custom(ctx, "number_range");
    const scale = 10 ** decimals;
    if (Math.round(value * scale) / scale !== value) return custom(ctx, "number_decimals");
  });

export const IMPORT_UNITS = ["g", "oz", "ml", "fl_oz", "cup_liquid", "portion"] as const;
const weekdayField = z.number().int().min(1).max(7);

const kcalValue = numberField({ min: 0, max: LOG_LIMITS.kcalMax, decimals: 2 });
const macroValue = numberField({ min: 0, max: LOG_LIMITS.macroMax, decimals: 2 });

// ---------------------------------------------------------------------------------------------------------------------------------------
// The schema
// ---------------------------------------------------------------------------------------------------------------------------------------

const targetSchema = z
  .object({
    weekday: weekdayField.optional(),
    kcal: numberField({ min: 0, max: TARGET_MAX.kcal, minExclusive: true, decimals: 2 }).optional(),
    proteinG: numberField({ min: 0, max: TARGET_MAX.proteinG, minExclusive: true, decimals: 2 }).optional(),
    carbsG: numberField({ min: 0, max: TARGET_MAX.carbsG, minExclusive: true, decimals: 2 }).optional(),
    fatG: numberField({ min: 0, max: TARGET_MAX.fatG, minExclusive: true, decimals: 2 }).optional(),
    waterMl: numberField({ min: 0, max: TARGET_MAX.waterMl, minExclusive: true, decimals: 2 }).optional(),
  })
  .strict()
  .superRefine((target, ctx) => {
    if (target.kcal === undefined && target.proteinG === undefined && target.carbsG === undefined && target.fatG === undefined && target.waterMl === undefined) custom(ctx, "target_empty");
  });

const portionSchema = z
  .object({
    label: nameField(NUTRITION_IMPORT_LIMITS.portionLabelMax),
    grams: numberField({ min: 0, max: FOOD_LIMITS.portionGramsMax, minExclusive: true, decimals: 2 }),
  })
  .strict();

const foodSchema = z
  .object({
    name: nameField(NUTRITION_IMPORT_LIMITS.nameMax),
    kcalPer100g: numberField({ min: 0, max: FOOD_LIMITS.kcalPer100gMax, decimals: 2 }).optional(),
    proteinPer100g: numberField({ min: 0, max: FOOD_LIMITS.macroPer100gMax, decimals: 2 }).optional(),
    carbsPer100g: numberField({ min: 0, max: FOOD_LIMITS.macroPer100gMax, decimals: 2 }).optional(),
    fatPer100g: numberField({ min: 0, max: FOOD_LIMITS.macroPer100gMax, decimals: 2 }).optional(),
    portions: z.array(portionSchema).max(NUTRITION_IMPORT_LIMITS.portionsPerFood).optional(),
  })
  .strict()
  .superRefine((food, ctx) => {
    // protein + carbs + fat per 100 g at most 105, a CHECK of foods (a small tolerance for rounding)
    if ((food.proteinPer100g ?? 0) + (food.carbsPer100g ?? 0) + (food.fatPer100g ?? 0) > FOOD_LIMITS.macroSumMax) custom(ctx, "macro_sum");
    const seen = new Set<string>();
    for (const [index, portion] of (food.portions ?? []).entries()) {
      const key = portion.label.toLowerCase();
      if (seen.has(key)) ctx.addIssue({ code: "custom", message: "portion_repeated", params: { code: "portion_repeated" }, path: ["portions", index, "label"] });
      seen.add(key);
    }
  });

const itemSchema = z
  .object({
    food: nameField(NUTRITION_IMPORT_LIMITS.nameMax).optional(),
    text: nameField(NUTRITION_IMPORT_LIMITS.nameMax).optional(),
    amount: numberField({ min: 0, max: LOG_LIMITS.enteredValueMax, minExclusive: true, decimals: 3 }).optional(),
    unit: z.enum(IMPORT_UNITS).optional(),
    portion: nameField(NUTRITION_IMPORT_LIMITS.portionLabelMax).optional(),
    kcal: kcalValue.optional(),
    proteinG: macroValue.optional(),
    carbsG: macroValue.optional(),
    fatG: macroValue.optional(),
    notes: noteField(NUTRITION_IMPORT_LIMITS.itemNotesMax).optional(),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (item.food === undefined && item.text === undefined) custom(ctx, "item_needs_name");
    if ((item.amount === undefined) !== (item.unit === undefined)) custom(ctx, "amount_with_unit");
    if ((item.unit === "portion") !== (item.portion !== undefined)) custom(ctx, "portion_label_mismatch");
    if (item.unit === "portion" && item.food === undefined) custom(ctx, "portion_needs_food");
    // With a food the values are per 100 g, so a volume has no meaning (ADR 0030): g, oz or a portion of that food
    if (item.food !== undefined && item.unit !== undefined && !["g", "oz", "portion"].includes(item.unit)) custom(ctx, "food_unit");
    // The canonical amount must fit the CHECK of the column (above 0 and up to 5000), a portion is checked once its grams are known
    if (item.amount !== undefined && item.unit !== undefined && item.unit !== "portion" && toCanonical(item.amount, item.unit as EntryUnit) === null) custom(ctx, "amount_range");
  });

const mealSchema = z.object({ meal: z.enum(MEALS), items: z.array(itemSchema).max(NUTRITION_IMPORT_LIMITS.itemsPerMeal) }).strict();
const daySchema = z.object({ weekday: weekdayField.optional(), meals: z.array(mealSchema).max(NUTRITION_IMPORT_LIMITS.mealsPerDay) }).strict();

export const nutritionImportSchema = z
  .object({
    version: z.literal(NUTRITION_IMPORT_VERSION),
    name: nameField(NUTRITION_IMPORT_LIMITS.nameMax),
    notes: noteField(NUTRITION_IMPORT_LIMITS.notesMax).optional(),
    targets: z.array(targetSchema).max(NUTRITION_IMPORT_LIMITS.targets).optional(),
    foods: z.array(foodSchema).max(NUTRITION_IMPORT_LIMITS.foods).optional(),
    menu: z.array(daySchema).max(NUTRITION_IMPORT_LIMITS.menuDays).optional(),
  })
  .strict()
  .superRefine((doc, ctx) => {
    const repeat = (code: NutritionImportCode, path: (string | number)[]) => ctx.addIssue({ code: "custom", message: code, params: { code }, path });

    const targetDays = new Set<number | null>();
    for (const [index, target] of (doc.targets ?? []).entries()) {
      const day = target.weekday ?? null;
      if (targetDays.has(day)) repeat("target_day_repeated", ["targets", index, "weekday"]);
      targetDays.add(day);
    }

    const foods = new Map<string, NonNullable<typeof doc.foods>[number]>();
    for (const [index, food] of (doc.foods ?? []).entries()) {
      const key = normalizeFoodName(food.name);
      if (foods.has(key)) repeat("food_repeated", ["foods", index, "name"]);
      else foods.set(key, food);
    }

    const days = new Set<number | null>();
    let items = 0;
    for (const [dayIndex, day] of (doc.menu ?? []).entries()) {
      const key = day.weekday ?? null;
      if (days.has(key)) repeat("day_repeated", ["menu", dayIndex, "weekday"]);
      days.add(key);
      for (const [mealIndex, meal] of day.meals.entries()) {
        items += meal.items.length;
        for (const [itemIndex, item] of meal.items.entries()) {
          if (item.unit !== "portion" || item.food === undefined || item.portion === undefined) continue;
          // A food defined in the file must have the portion the item names. A food that is not in the file is checked against the own foods later
          const defined = foods.get(normalizeFoodName(item.food));
          if (defined && !(defined.portions ?? []).some((portion) => portion.label.toLowerCase() === item.portion?.toLowerCase())) {
            repeat("portion_unknown", ["menu", dayIndex, "meals", mealIndex, "items", itemIndex, "portion"]);
          }
          // The grams of the portion have to fit the range of the column once multiplied by the amount
          const portion = defined?.portions?.find((entry) => entry.label.toLowerCase() === item.portion?.toLowerCase());
          if (portion && item.amount !== undefined && toCanonical(item.amount, "portion", portion.grams) === null) repeat("amount_range", ["menu", dayIndex, "meals", mealIndex, "items", itemIndex, "amount"]);
        }
      }
    }
    if (items > NUTRITION_IMPORT_LIMITS.items) repeat("too_many_items", ["menu"]);
  });

export type NutritionImport = z.output<typeof nutritionImportSchema>;
export type NutritionImportTarget = NonNullable<NutritionImport["targets"]>[number];
export type NutritionImportFood = NonNullable<NutritionImport["foods"]>[number];
export type NutritionImportItem = NonNullable<NutritionImport["menu"]>[number]["meals"][number]["items"][number];

// ---------------------------------------------------------------------------------------------------------------------------------------
// From zod issues to codes
// ---------------------------------------------------------------------------------------------------------------------------------------

type ZodLikeIssue = { code: string; path: readonly (string | number | symbol)[]; origin?: string; keys?: readonly string[]; params?: Record<string, unknown> };

const isCode = (value: unknown): value is NutritionImportCode => typeof value === "string" && (NUTRITION_IMPORT_CODES as readonly string[]).includes(value);

/** The stable code of a zod issue. The message of zod is never used, it can quote the value */
export function codeOfIssue(issue: ZodLikeIssue): NutritionImportCode {
  switch (issue.code) {
    case "invalid_type":
      return "wrong_type";
    case "too_big":
      return issue.origin === "array" ? "too_many" : issue.origin === "string" ? "text_too_long" : "number_range";
    case "too_small":
      return issue.origin === "array" ? "too_few" : issue.origin === "string" ? "text_empty" : "number_range";
    case "invalid_value":
      return issue.path[0] === "version" && issue.path.length === 1 ? "bad_version" : "bad_value";
    case "unrecognized_keys":
      return "unknown_key";
    case "custom":
      return isCode(issue.params?.code) ? issue.params.code : "wrong_type";
    default:
      return "wrong_type";
  }
}

const KNOWN_FIELDS = new Set([
  "version", "name", "notes", "targets", "foods", "menu", "weekday", "kcal", "proteinG", "carbsG", "fatG", "waterMl", "label", "grams", "kcalPer100g",
  "proteinPer100g", "carbsPer100g", "fatPer100g", "portions", "food", "text", "amount", "unit", "portion", "meals", "meal", "items",
]);

/** A readable place made only of the names the format defines and list positions. Any other key is shown as ?, so no text of the file leaks into an error */
export function pathOfIssue(path: readonly (string | number | symbol)[]): string {
  return path.map((part) => (typeof part === "number" ? String(part) : typeof part === "string" && KNOWN_FIELDS.has(part) ? part : "?")).join(".");
}
