import { z } from "zod";
import { FOOD_LIMITS, toCanonical, type EntryUnit } from "./nutrition-log";
import { targetGroupInputSchema, targetValuesToColumns, type TargetValueKey, type TargetVisibility } from "./nutrition";
import { normalizeFoodName, type NutritionImport, type NutritionImportCode, type NutritionImportFood, type NutritionImportItem, type NutritionImportTarget } from "./nutrition-import";

// From a parsed file to what is written (issue 211, ADR 0029 and 0030). Pure functions: the actions of the web app read the database and call the
// database, these decide. They produce (1) the preview the person sees, with every hidden number left out, (2) the exact payload of
// public.create_meal_plan(jsonb), and (3) the rows of the separate targets step. The database tests run the same payloads under the real roles.

// ---------------------------------------------------------------------------------------------------------------------------------------
// The foods of the file and the own foods of the person
// ---------------------------------------------------------------------------------------------------------------------------------------

/** An own food as the import reads it: the id, the name and the portions. Never a kcal or a macro value (those are never needed here) */
export type OwnFood = { id: string; name: string; portions: { label: string; grams: number }[] };

/** What the person decided for a food name of the file. The key is the name normalized (case, accents, spaces) */
export type FoodDecision = { action: "use"; foodId: string } | { action: "create" } | { action: "text" };
export type FoodDecisions = ReadonlyMap<string, FoodDecision>;

export const MAX_FOOD_DECISIONS = 400;
const decisionSchema = z.discriminatedUnion("action", [z.strictObject({ action: z.literal("use"), foodId: z.uuid() }), z.strictObject({ action: z.literal("create") }), z.strictObject({ action: z.literal("text") })]);

/** The decisions as the form sends them (JSON text). A malformed one is null. Keys like `__proto__` are harmless because the result is a Map */
export function parseFoodDecisions(json: unknown): FoodDecisions | null {
  if (typeof json !== "string" || json.length > 100_000) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  // Read the entries of the parsed object itself: a record schema would build a new object and drop an own key called `__proto__` (a food may be named that way)
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_FOOD_DECISIONS) return null;
  const decisions = new Map<string, FoodDecision>();
  for (const [key, answer] of entries) {
    const parsed = decisionSchema.safeParse(answer);
    if (key.length > 140 || !parsed.success) return null;
    decisions.set(key, parsed.data);
  }
  return decisions;
}

/**
 * How a food name of the file relates to the own foods:
 *   own        one own food has that name (ignoring case, accents and spaces): it is used, and nothing is created
 *   new        the file defines the food and no own food has that name: it will be created, and listed
 *   unknown    the file names it but neither defines it nor is there an own food: the person chooses an own food or keeps the text
 *   ambiguous  more than one own food answers to the name: the person chooses
 */
export type FoodRefStatus = "own" | "new" | "unknown" | "ambiguous";

export type FoodRef = {
  key: string;
  /** The name as the file writes it: the definition if there is one, otherwise the first line that names it */
  name: string;
  status: FoodRefStatus;
  defined: NutritionImportFood | null;
  matches: OwnFood[];
  /** Lines of the menu that name this food */
  uses: number;
  /** An own food that has the name but not a portion that a line asks for. The person keeps the text of those lines or adds the portion to the food */
  portionProblem: boolean;
};

function* itemsOf(doc: NutritionImport) {
  for (const [dayIndex, day] of (doc.menu ?? []).entries()) {
    for (const [mealIndex, meal] of day.meals.entries()) {
      for (const [itemIndex, item] of meal.items.entries()) yield { dayIndex, mealIndex, itemIndex, day, meal, item };
    }
  }
}

const sameLabel = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function analyseFoods(doc: NutritionImport, ownFoods: readonly OwnFood[]): FoodRef[] {
  const byName = new Map<string, OwnFood[]>();
  for (const food of ownFoods) {
    const key = normalizeFoodName(food.name);
    byName.set(key, [...(byName.get(key) ?? []), food]);
  }
  const refs = new Map<string, FoodRef>();
  const add = (name: string, defined: NutritionImportFood | null) => {
    const key = normalizeFoodName(name);
    const known = refs.get(key);
    if (known) {
      if (defined && !known.defined) known.defined = defined;
      return known;
    }
    const matches = byName.get(key) ?? [];
    const status: FoodRefStatus = matches.length === 1 ? "own" : matches.length > 1 ? "ambiguous" : defined ? "new" : "unknown";
    const ref: FoodRef = { key, name, status, defined, matches, uses: 0, portionProblem: false };
    refs.set(key, ref);
    return ref;
  };
  for (const food of doc.foods ?? []) add(food.name, food);
  for (const { item } of itemsOf(doc)) {
    if (item.food === undefined) continue;
    const ref = add(item.food, null);
    ref.uses += 1;
    const own = ref.status === "own" ? ref.matches[0] : undefined;
    if (own && item.unit === "portion" && item.portion !== undefined && !own.portions.some((portion) => sameLabel(portion.label, item.portion ?? ""))) ref.portionProblem = true;
  }
  return [...refs.values()];
}

/** What will happen with a food: use an own food, create the one of the file, keep the lines as text, or nothing yet (the person has to answer) */
export type FoodAction = { kind: "use"; food: OwnFood } | { kind: "create"; food: NutritionImportFood } | { kind: "text" } | { kind: "unresolved" };

export function foodAction(ref: FoodRef, decisions: FoodDecisions, ownFoods: readonly OwnFood[]): FoodAction {
  const decision = decisions.get(ref.key);
  if (decision?.action === "text") return { kind: "text" };
  if (decision?.action === "create" && ref.defined && ref.matches.length === 0) return { kind: "create", food: ref.defined };
  if (decision?.action === "use") {
    const food = ownFoods.find((own) => own.id === decision.foodId);
    if (food) return { kind: "use", food };
  }
  // No usable answer: what the relation allows by itself
  if (ref.status === "own" && !ref.portionProblem) return { kind: "use", food: ref.matches[0] as OwnFood };
  if (ref.status === "new" && ref.defined) return { kind: "create", food: ref.defined };
  return { kind: "unresolved" };
}

/** The foods that still need an answer, by key. The menu cannot be saved while there is one */
export function unresolvedFoods(refs: readonly FoodRef[], decisions: FoodDecisions, ownFoods: readonly OwnFood[]): string[] {
  return refs.filter((ref) => foodAction(ref, decisions, ownFoods).kind === "unresolved").map((ref) => ref.key);
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The payload of public.create_meal_plan(jsonb), migration 0039
// ---------------------------------------------------------------------------------------------------------------------------------------

export type MealPlanFoodPayload = {
  key: string;
  name: string;
  kcal_per_100g?: number;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
  portions?: { label: string; grams: number }[];
};

export type MealPlanItemPayload = {
  weekday?: number;
  meal: string;
  position: number;
  food_id?: string;
  food_key?: string;
  name: string;
  entered_value?: number;
  entered_unit?: EntryUnit;
  portion_label?: string;
  grams?: number;
  ml?: number;
  kcal?: number;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
  notes?: string;
};

export type MealPlanPayload = { name: string; notes?: string; source: "import"; foods: MealPlanFoodPayload[]; items: MealPlanItemPayload[] };

export type ResolveProblem = { code: NutritionImportCode; path: (string | number)[] };

export type ResolveOutcome =
  | { ok: true; payload: MealPlanPayload; summary: { created: number; linked: number; asText: number; items: number } }
  | { ok: false; reason: "unresolved"; foods: string[] }
  | { ok: false; reason: "invalid"; problems: ResolveProblem[] };

const OWN_FOODS_CAP = FOOD_LIMITS.foodsPerPerson;
const ITEM_NOTES_MAX = 200;

/** `1.5 cup`: the amount of a portion line that is kept as text, written the way the file wrote it */
const typedPortion = (item: NutritionImportItem) => `${item.amount} ${item.portion}`;

/**
 * Builds the payload of create_meal_plan from the parsed file, the own foods and the decisions of the person. The same document gives the same payload
 * whatever format it came from. Canonical grams and ml are computed exactly like the CHECKs (toCanonical). Every food the file mentions has an answer or
 * the result is `unresolved`. The keys of the payload follow a fixed order and absent values are left out, never sent as null.
 */
export function resolveMealPlan(doc: NutritionImport, ownFoods: readonly OwnFood[], decisions: FoodDecisions): ResolveOutcome {
  const refs = analyseFoods(doc, ownFoods);
  const open = unresolvedFoods(refs, decisions, ownFoods);
  if (open.length > 0) return { ok: false, reason: "unresolved", foods: open };

  const actions = new Map<string, FoodAction>(refs.map((ref) => [ref.key, foodAction(ref, decisions, ownFoods)]));
  const problems: ResolveProblem[] = [];

  const foods: MealPlanFoodPayload[] = [];
  const keyOfFood = new Map<string, string>();
  for (const ref of refs) {
    const action = actions.get(ref.key);
    if (action?.kind !== "create") continue;
    const key = `f${foods.length + 1}`;
    keyOfFood.set(ref.key, key);
    const food = action.food;
    const entry: MealPlanFoodPayload = { key, name: food.name };
    if (food.kcalPer100g !== undefined) entry.kcal_per_100g = food.kcalPer100g;
    if (food.proteinPer100g !== undefined) entry.protein_g = food.proteinPer100g;
    if (food.carbsPer100g !== undefined) entry.carbs_g = food.carbsPer100g;
    if (food.fatPer100g !== undefined) entry.fat_g = food.fatPer100g;
    if (food.portions && food.portions.length > 0) entry.portions = food.portions.map((portion) => ({ label: portion.label, grams: portion.grams }));
    foods.push(entry);
  }
  if (ownFoods.length + foods.length > OWN_FOODS_CAP) problems.push({ code: "foods_cap", path: ["foods"] });

  const slots = new Map<string, number>();
  const items: MealPlanItemPayload[] = [];
  let linked = 0;
  let asText = 0;
  for (const { dayIndex, mealIndex, itemIndex, day, meal, item } of itemsOf(doc)) {
    const path: (string | number)[] = ["menu", dayIndex, "meals", mealIndex, "items", itemIndex];
    const slot = `${day.weekday ?? 0}:${meal.meal}`;
    const position = slots.get(slot) ?? 0;
    slots.set(slot, position + 1);

    // Keys in a fixed order and absent values left out, so the same line gives the same JSON text in both formats
    const ordered = {} as MealPlanItemPayload;
    if (day.weekday !== undefined) ordered.weekday = day.weekday;
    ordered.meal = meal.meal;
    ordered.position = position;

    const action = item.food === undefined ? null : (actions.get(normalizeFoodName(item.food)) ?? { kind: "unresolved" as const });
    ordered.name = item.text ?? item.food ?? "";
    let notes = item.notes;
    let portionGrams: number | null = null;
    let portionLabel: string | null = null;
    let withAmount = item.amount !== undefined && item.unit !== undefined;

    if (action?.kind === "use") {
      linked += 1;
      ordered.food_id = action.food.id;
      if (item.unit === "portion") {
        const portion = action.food.portions.find((entry) => sameLabel(entry.label, item.portion ?? ""));
        if (!portion) {
          problems.push({ code: "portion_not_in_food", path: [...path, "portion"] });
          continue;
        }
        portionGrams = portion.grams;
        portionLabel = portion.label;
      }
    } else if (action?.kind === "create") {
      linked += 1;
      ordered.food_key = keyOfFood.get(normalizeFoodName(item.food ?? "")) ?? "";
      if (item.unit === "portion") {
        const portion = action.food.portions?.find((entry) => sameLabel(entry.label, item.portion ?? ""));
        if (!portion) {
          problems.push({ code: "portion_unknown", path: [...path, "portion"] });
          continue;
        }
        portionGrams = portion.grams;
        portionLabel = portion.label;
      }
    } else if (action?.kind === "text") {
      asText += 1;
      // A portion needs a food. The line keeps its words and its amount as the person wrote it, in the note, never as a number that means something else
      if (item.unit === "portion") {
        withAmount = false;
        notes = notes === undefined ? typedPortion(item) : `${typedPortion(item)}. ${notes}`;
        if ([...notes].length > ITEM_NOTES_MAX) {
          problems.push({ code: "text_too_long", path: [...path, "notes"] });
          continue;
        }
      }
    }

    if (withAmount && item.amount !== undefined && item.unit !== undefined) {
      const canonical = toCanonical(item.amount, item.unit as EntryUnit, portionGrams);
      if (canonical === null) {
        problems.push({ code: "amount_range", path: [...path, "amount"] });
        continue;
      }
      ordered.entered_value = item.amount;
      ordered.entered_unit = item.unit as EntryUnit;
      if (item.unit === "portion" && portionLabel !== null) ordered.portion_label = portionLabel;
      if (canonical.grams !== null) ordered.grams = canonical.grams;
      if (canonical.ml !== null) ordered.ml = canonical.ml;
    }
    if (item.kcal !== undefined) ordered.kcal = item.kcal;
    if (item.proteinG !== undefined) ordered.protein_g = item.proteinG;
    if (item.carbsG !== undefined) ordered.carbs_g = item.carbsG;
    if (item.fatG !== undefined) ordered.fat_g = item.fatG;
    if (notes !== undefined) ordered.notes = notes;
    items.push(ordered);
  }
  if (problems.length > 0) return { ok: false, reason: "invalid", problems };

  const payload: MealPlanPayload = { name: doc.name, source: "import", foods, items };
  if (doc.notes !== undefined) payload.notes = doc.notes;
  return { ok: true, payload, summary: { created: foods.length, linked, asText, items: items.length } };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The targets, a separate explicit step
// ---------------------------------------------------------------------------------------------------------------------------------------

/**
 * The rows of the targets step: one group that starts on `validFrom`, inserted in one statement, `source = 'import'`. The values are the ones of the
 * file, hidden ones included: hiding is a display preference and storage works as before (ADR 0029). Null when the group is not valid
 * (it validates with the same schema as a typed group: one row per weekday, at most one every-day row, at least one value per row).
 */
export function buildImportedTargetRows(userId: string, validFrom: string, targets: readonly NutritionImportTarget[]): Record<string, unknown>[] | null {
  const group = targetGroupInputSchema.safeParse({
    validFrom,
    rows: targets.map((target) => ({
      weekday: target.weekday ?? null,
      values: { kcal: target.kcal ?? null, proteinG: target.proteinG ?? null, carbsG: target.carbsG ?? null, fatG: target.fatG ?? null, waterMl: target.waterMl ?? null },
    })),
  });
  if (!group.success) return null;
  return group.data.rows.map((row) => ({ user_id: userId, valid_from: group.data.validFrom, weekday: row.weekday, source: "import", ...targetValuesToColumns(row.values) }));
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The preview. It draws what the file says, with the numbers the person hides left out BEFORE they leave the server (ADR 0029)
// ---------------------------------------------------------------------------------------------------------------------------------------

export type PreviewValues = Partial<Record<"kcal" | "proteinG" | "carbsG" | "fatG", number>>;

export type PreviewItem = {
  name: string;
  /** The key of the food it names, or null for a line made of text only */
  foodKey: string | null;
  amount: { value: number; unit: EntryUnit; portion: string | null } | null;
  values: PreviewValues;
  notes: string | null;
};

export type PreviewFood = {
  key: string;
  name: string;
  status: FoodRefStatus;
  uses: number;
  portionProblem: boolean;
  /** The name of the own food that matches, for `own` */
  matchedName: string | null;
  /** Portions the file defines for it (a label and grams are not calories) */
  portions: { label: string; grams: number }[];
  /** Per 100 g values of the file, only the visible ones */
  values: PreviewValues;
  /** The row needs an answer from the person (unknown, ambiguous, or an own food that lacks a portion). The own foods to choose from are listed ONCE in `ownChoices` of the preview */
  needsAnswer: boolean;
  /** The file defines this food and an own food has the same name: the values of the OWN food are used, the ones of the file are not saved */
  usesOwnValues: boolean;
};

export type PreviewTarget = { weekday: number | null; values: Partial<Record<TargetValueKey, number>>; /** The row has numbers and every one of them is hidden */ allHidden: boolean };

export type NutritionImportPreview = {
  name: string;
  notes: string | null;
  /** The file holds numbers that the person hides. They are not in this object: the screen says so in words */
  hidden: { kcal: boolean; macros: boolean; water: boolean };
  /** At least one row of targets has numbers and every one of them is hidden. The targets cannot be used until the matching flags are turned off (health reviewer decision 4) */
  targetsBlocked: boolean;
  targets: PreviewTarget[];
  foods: PreviewFood[];
  /** The own foods a person can pick, sent ONCE for the whole preview (never once per row), and empty when no row needs an answer */
  ownChoices: { id: string; name: string }[];
  days: { weekday: number | null; meals: { meal: string; items: PreviewItem[] }[] }[];
  counts: { items: number; itemsWithoutAmount: number; foodsToCreate: number };
};

const VALUE_FIELDS = ["kcal", "proteinG", "carbsG", "fatG"] as const;
const FOOD_FIELDS: Record<(typeof VALUE_FIELDS)[number], keyof NutritionImportFood> = { kcal: "kcalPer100g", proteinG: "proteinPer100g", carbsG: "carbsPer100g", fatG: "fatPer100g" };

/** Whether a value key is drawn, from the preferences: kcal by `hide_calories`, the three macros by `hide_macros`, water by `hide_water` */
const shown = (key: TargetValueKey | (typeof VALUE_FIELDS)[number], visible: Pick<TargetVisibility, "kcal" | "macros" | "water">) => (key === "waterMl" ? visible.water : key === "kcal" ? visible.kcal : visible.macros);

/**
 * Whether a file of targets has a row that the person could not see at all: the row has numbers and every one of them is hidden (health reviewer
 * decision 4). Such a row cannot be turned into targets, the screen says so and the server action checks it again. Rows with no number at all do not exist
 * (the format refuses them), so they never count.
 */
export function targetRowsHidden(targets: readonly NutritionImportTarget[], visible: Pick<TargetVisibility, "kcal" | "macros" | "water">): boolean {
  return targets.some((target) => {
    const keys = (["kcal", "proteinG", "carbsG", "fatG", "waterMl"] as const).filter((key) => target[key] !== undefined);
    return keys.length > 0 && keys.every((key) => !shown(key, visible));
  });
}

export function buildNutritionImportPreview(doc: NutritionImport, ownFoods: readonly OwnFood[], visible: Pick<TargetVisibility, "kcal" | "macros" | "water">): NutritionImportPreview {
  const refs = analyseFoods(doc, ownFoods);
  let fileHasKcal = false;
  let fileHasMacros = false;
  let fileHasWater = false;
  const note = (key: TargetValueKey | (typeof VALUE_FIELDS)[number]) => {
    if (key === "kcal") fileHasKcal = true;
    else if (key === "waterMl") fileHasWater = true;
    else fileHasMacros = true;
  };

  const targets: PreviewTarget[] = (doc.targets ?? []).map((target) => {
    const values: Partial<Record<TargetValueKey, number>> = {};
    let any = false;
    for (const key of ["kcal", "proteinG", "carbsG", "fatG", "waterMl"] as const) {
      const value = target[key];
      if (value === undefined) continue;
      any = true;
      note(key);
      if (shown(key, visible)) values[key] = value;
    }
    return { weekday: target.weekday ?? null, values, allHidden: any && Object.keys(values).length === 0 };
  });

  const previewFoods: PreviewFood[] = refs.map((ref) => {
    const values: PreviewValues = {};
    for (const key of VALUE_FIELDS) {
      const value = ref.defined?.[FOOD_FIELDS[key]];
      if (typeof value !== "number") continue;
      note(key);
      if (shown(key, visible)) values[key] = value;
    }
    const answers = ref.status === "unknown" || ref.status === "ambiguous" || ref.portionProblem;
    return {
      key: ref.key,
      name: ref.name,
      status: ref.status,
      uses: ref.uses,
      portionProblem: ref.portionProblem,
      matchedName: ref.status === "own" ? (ref.matches[0]?.name ?? null) : null,
      portions: (ref.defined?.portions ?? []).map((portion) => ({ label: portion.label, grams: portion.grams })),
      values,
      needsAnswer: answers,
      usesOwnValues: ref.status === "own" && ref.defined !== null,
    };
  });

  let items = 0;
  let withoutAmount = 0;
  const days = (doc.menu ?? []).map((day) => ({
    weekday: day.weekday ?? null,
    meals: day.meals.map((meal) => ({
      meal: meal.meal,
      items: meal.items.map((item): PreviewItem => {
        items += 1;
        if (item.amount === undefined) withoutAmount += 1;
        const values: PreviewValues = {};
        for (const key of VALUE_FIELDS) {
          const value = item[key];
          if (value === undefined) continue;
          note(key);
          if (shown(key, visible)) values[key] = value;
        }
        return {
          name: item.text ?? item.food ?? "",
          foodKey: item.food === undefined ? null : normalizeFoodName(item.food),
          amount: item.amount !== undefined && item.unit !== undefined ? { value: item.amount, unit: item.unit as EntryUnit, portion: item.portion ?? null } : null,
          values,
          notes: item.notes ?? null,
        };
      }),
    })),
  }));

  return {
    name: doc.name,
    notes: doc.notes ?? null,
    hidden: { kcal: fileHasKcal && !visible.kcal, macros: fileHasMacros && !visible.macros, water: fileHasWater && !visible.water },
    targetsBlocked: targetRowsHidden(doc.targets ?? [], visible),
    targets,
    foods: previewFoods,
    ownChoices: previewFoods.some((food) => food.needsAnswer) ? ownFoods.map((food) => ({ id: food.id, name: food.name })) : [],
    days,
    counts: { items, itemsWithoutAmount: withoutAmount, foodsToCreate: previewFoods.filter((food) => food.status === "new").length },
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Errors of the database, mapped to fixed codes. The message, the detail and the where of the driver are NEVER passed on
// ---------------------------------------------------------------------------------------------------------------------------------------

export type ImportFailure = "limit_menus" | "limit_foods" | "limit_targets" | "limit_reached" | "rejected" | "save_failed" | "session_expired" | "unavailable";

/**
 * The caps that the migrations raise with a FIXED text (0038 and 0039). The message is only COMPARED with these exact texts to tell which cap was reached, so
 * the person is told what exists today to do about it. The text itself is never returned, stored or logged
 */
const KNOWN_CAPS: readonly [string, ImportFailure][] = [
  ["limit_reached: at most 20 menus per person", "limit_menus"],
  ["limit_reached: at most 500 own foods per person", "limit_foods"],
  ["limit_reached: at most 20 portions per food", "limit_foods"],
  ["limit_reached: at most 500 target rows per person", "limit_targets"],
];

/**
 * A failure of create_meal_plan or of the targets insert, as one of a few fixed codes. A JSON parse error (a NUL character, a bad escape) happens at the cast to
 * jsonb BEFORE the function, and real PostgreSQL may attach a CONTEXT with a fragment of the payload to it, so the text of an error is never returned, stored
 * or logged. The message is only INSPECTED: for the prefix `limit_reached:` and for the exact texts of the known caps. Class 22 (data exception) and PostgREST
 * body errors are a `rejected`; 42501 and an expired token (PGRST301) are `session_expired`; no code or a 5xx or a connection class is `unavailable`.
 */
export function nutritionImportFailure(error: { code?: string | undefined; message?: string | undefined } | null | undefined): ImportFailure {
  const code = error?.code;
  if (code === undefined || code === "" || code.startsWith("5") || code.startsWith("08") || code === "PGRST000" || code === "PGRST001" || code === "PGRST002" || code === "PGRST003") return "unavailable";
  if (code === "42501" || code === "PGRST301") return "session_expired";
  if (code === "23514") {
    const message = typeof error?.message === "string" ? error.message : "";
    if (!message.startsWith("limit_reached:")) return "rejected";
    return KNOWN_CAPS.find(([text]) => message === text)?.[1] ?? "limit_reached";
  }
  if (code.startsWith("22") || code === "23505" || code === "23502" || code === "23503" || code === "PGRST102" || code === "PGRST100") return "rejected";
  return "save_failed";
}
