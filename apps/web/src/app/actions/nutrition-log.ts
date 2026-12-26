"use server";

import {
  buildAmount,
  buildLogInsert,
  buildLogUpdate,
  buildWater,
  buildWaterInsert,
  cleanText,
  dayInLogWindow,
  isCalendarDay,
  LOG_LIMITS,
  logRowSchema,
  MEALS,
  NO_VALUES,
  parseAmountText,
  round2,
  scaleFoodValues,
  visibleEntryValueColumns,
  waterRowSchema,
  type AmountColumns,
  type EntryValues,
  type FoodPer100,
  type Meal,
} from "@gym/shared";
import { getLocale } from "next-intl/server";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { assertConsent, requireConsentForAction } from "@/lib/consent-gate";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { removalHrefs, removalMode } from "@/lib/nutrition-removal";
import { failure, readOptional, todayOf, writeGate, type WriteError } from "@/lib/nutrition-write";
import { signedInUserId } from "@/lib/signed-in-user";
import { createClient } from "@/lib/supabase/server";

/** Codes that name a problem with one field of the entry or the water form. The screen turns each into a sentence of the Nutrition.errors group */
export type LogFieldError = "name_required" | "name_invalid" | "number" | "range" | "unit" | "portion_needs_food" | "food_unit" | "food_missing" | "portion_missing" | "meal" | "day_window";

export type LogState = {
  error?: "consent_required" | "feature_off" | WriteError;
  /** Keyed by the name of the field: `name`, `amount`, `unit`, `kcal`, `proteinG`, `carbsG`, `fatG`, `meal`, `day`, `food`, `portion` */
  fieldErrors?: Record<string, LogFieldError>;
  saved?: boolean;
};

const idSchema = z.uuid();
const mealSchema = z.enum(MEALS);

/** The value fields of the form, their column and their range. Only the visible ones are ever read */
const VALUE_FIELDS = { kcal: ["kcal", LOG_LIMITS.kcalMax], protein_g: ["proteinG", LOG_LIMITS.macroMax], carbs_g: ["carbsG", LOG_LIMITS.macroMax], fat_g: ["fatG", LOG_LIMITS.macroMax] } as const;

const FOOD_COLUMNS = "id, name, kcal_per_100g, protein_g, carbs_g, fat_g";
const numeric = (value: unknown): number | null => (typeof value === "number" ? value : typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : null);

/**
 * The values of the entry as typed. A column that is hidden by preference is NOT read from the form even when somebody sent it, so a hidden
 * number never becomes a stored one through this screen (ADR 0029). A typed number is kept exactly, and an empty field is null, never 0
 */
function readValues(formData: FormData, columns: readonly (keyof EntryValues)[]): { values: Partial<EntryValues>; errors: Record<string, LogFieldError> } {
  const values: Partial<EntryValues> = {};
  const errors: Record<string, LogFieldError> = {};
  for (const column of columns) {
    const [field, max] = VALUE_FIELDS[column];
    const read = readOptional(formData, field, max);
    if (read.problem) errors[field] = read.problem;
    else values[column] = read.value;
  }
  return { values, errors };
}

/** The name as typed, or the problem: empty is `name_required`, text that cannot be stored (control characters, too long) is `name_invalid` */
function readName(raw: FormDataEntryValue | null): { name: string } | { error: LogFieldError } {
  const clean = cleanText(raw, LOG_LIMITS.nameMax);
  if (clean !== null) return { name: clean };
  return { error: typeof raw === "string" && raw.trim() === "" ? "name_required" : "name_invalid" };
}

/** Which field an amount problem belongs to: a bad number sits on the amount, the rest on the unit */
const amountField = (problem: string) => (problem === "number" || problem === "range" || problem === "required" ? "amount" : "unit");

/**
 * The gate shared by every action of this file, AFTER the consent check that each action starts with (the scan test enforces it): the release switch,
 * then the person from the session, then nutrition on. Nothing touches the database before all of them pass
 */
async function enter() {
  if (!nutritionFeatureEnabled()) return { error: "feature_off" } as const;
  const userId = await signedInUserId();
  if (userId === null) return { done: true } as const;
  const gate = await writeGate();
  if ("error" in gate) return { error: gate.error } as const;
  return { userId, visible: gate.visible } as const;
}

async function readToday(userId: string): Promise<{ today: string } | { error: "save_failed" | "unavailable" | "limit_reached" | "rate_limited" }> {
  const supabase = await createClient();
  const profile = await supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle();
  if (profile.error) return { error: failure(profile.error) };
  return { today: todayOf(profile.data) };
}

/**
 * Saves a NEW entry of the food log: free text with an optional amount and numbers, or an own food with an amount. The owner is the session. The day
 * must be inside the window (today and 14 days back), and the database checks it again with the policy. With an own food the name, the grams of a
 * portion and the values per 100 g are READ here at write time and copied into the row (ADR 0030): editing or deleting the food later changes
 * nothing. A value that is visible comes from the form (prefilled, editable, never overwritten). A value that is hidden never comes from the form,
 * and is the copy of the food, stored for when the flag is turned off. One plain insert, never an upsert.
 */
export async function saveLogEntryAction(_previous: LogState, formData: FormData): Promise<LogState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const entered = await enter();
  if ("done" in entered) return { error: "unavailable" };
  if ("error" in entered) return { error: entered.error };
  const { userId, visible } = entered;

  const supabase = await createClient();
  const todayRead = await readToday(userId);
  if ("error" in todayRead) return { error: todayRead.error };

  const fieldErrors: Record<string, LogFieldError> = {};
  const day = formData.get("day");
  if (typeof day !== "string" || !dayInLogWindow(day, todayRead.today)) fieldErrors.day = "day_window";
  const meal = mealSchema.safeParse(formData.get("meal"));
  if (!meal.success) fieldErrors.meal = "meal";

  // The own food, if one was chosen: it must be the person's own (the query asks for it and the policy of the database agrees)
  const rawFood = formData.get("foodId");
  let food: ({ id: string; name: string } & FoodPer100) | null = null;
  if (typeof rawFood === "string" && rawFood !== "") {
    const foodId = idSchema.safeParse(rawFood);
    if (!foodId.success) fieldErrors.food = "food_missing";
    else {
      const found = await supabase.from("foods").select(FOOD_COLUMNS).eq("id", foodId.data).eq("created_by", userId).maybeSingle();
      if (found.error) return { error: failure(found.error) };
      const row = found.data as { id?: unknown; name?: unknown; kcal_per_100g?: unknown; protein_g?: unknown; carbs_g?: unknown; fat_g?: unknown } | null;
      if (!row || typeof row.id !== "string" || typeof row.name !== "string") fieldErrors.food = "food_missing";
      else food = { id: row.id, name: row.name, kcal_per_100g: numeric(row.kcal_per_100g), protein_g: numeric(row.protein_g), carbs_g: numeric(row.carbs_g), fat_g: numeric(row.fat_g) };
    }
  }

  // The portion comes from the database (its label and its grams), never from the form
  let portion: { label: string; grams: number } | null = null;
  if (food && formData.get("unit") === "portion" && parseAmountText(formData.get("amount")) !== null) {
    const portionId = idSchema.safeParse(formData.get("portionId"));
    if (!portionId.success) fieldErrors.portion = "portion_missing";
    else {
      const found = await supabase.from("food_portions").select("id, label, grams").eq("id", portionId.data).eq("food_id", food.id).maybeSingle();
      if (found.error) return { error: failure(found.error) };
      const row = found.data as { label?: unknown; grams?: unknown } | null;
      const grams = numeric(row?.grams);
      if (!row || typeof row.label !== "string" || grams === null) fieldErrors.portion = "portion_missing";
      else portion = { label: row.label, grams };
    }
  }

  let name = food?.name ?? "";
  if (!food) {
    const read = readName(formData.get("name"));
    if ("error" in read) fieldErrors.name = read.error;
    else name = read.name;
  }

  let amount: AmountColumns | null = null;
  const built = buildAmount({ value: parseAmountText(formData.get("amount")), unit: formData.get("unit"), hasFood: food !== null, portion });
  if (built.ok) amount = built.amount;
  else if (!fieldErrors.portion) fieldErrors[amountField(built.problem)] = built.problem;

  const typed = readValues(formData, visibleEntryValueColumns(visible));
  Object.assign(fieldErrors, typed.errors);

  if (Object.keys(fieldErrors).length > 0 || !amount || !meal.success) return { error: "invalid_input", fieldErrors };

  // A hidden value is the copy of the food (or null), never something the form sent
  const copied = food ? scaleFoodValues(food, amount.grams) : NO_VALUES;
  const values: EntryValues = { ...copied, ...typed.values };

  const row = buildLogInsert({ userId, day: day as string, meal: meal.data as Meal, name, foodId: food?.id ?? null, amount, values });
  // The backstop: the same rules as the CHECK constraints, from the one schema of packages/shared
  if (!logRowSchema.safeParse(row).success) return { error: "invalid_input" };

  const inserted = await supabase.from("food_logs").insert(row);
  if (inserted.error) {
    // 42501: the policy refused the day (the clock or the time zone moved while the form was open)
    if (inserted.error.code === "42501") return { error: "invalid_input", fieldErrors: { day: "day_window" } };
    return { error: failure(inserted.error) };
  }

  redirect({ href: `/app/nutrition/log?day=${day as string}&saved=1`, locale: await getLocale() });
  return { saved: true };
}

/**
 * Edits ONE saved entry by id, with an UPDATE (never an upsert). The entry keeps its owner, its day, its creation time and its link to the food: those
 * are not in the grant of the database. What changes is the meal, the name, the amount and the visible numbers. A hidden number is not read from the
 * form and is not in the statement, so it is left as it was. A row outside the window is refused here and by the policy, and no row back means no change
 */
export async function updateLogEntryAction(_previous: LogState, formData: FormData): Promise<LogState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const entered = await enter();
  if ("done" in entered) return { error: "unavailable" };
  if ("error" in entered) return { error: entered.error };
  const { userId, visible } = entered;
  const id = idSchema.safeParse(formData.get("entryId"));
  if (!id.success) return { error: "invalid_input" };

  const supabase = await createClient();
  const todayRead = await readToday(userId);
  if ("error" in todayRead) return { error: todayRead.error };

  // What the entry is now, to keep the rules that depend on it: its day (the window), its food link, its portion and the numbers the person sees (to know which
  // one they edited). Only the VISIBLE value columns are named, a hidden one is never selected
  const shownColumns = visibleEntryValueColumns(visible);
  const found = await supabase.from("food_logs").select(["id", "logged_on", "food_id", "entered_value", "entered_unit", "portion_label", "grams", ...shownColumns].join(", ")).eq("id", id.data).eq("user_id", userId).maybeSingle();
  if (found.error) return { error: failure(found.error) };
  const existing = found.data as { logged_on?: unknown; food_id?: unknown; entered_value?: unknown; entered_unit?: unknown; portion_label?: unknown; grams?: unknown; kcal?: unknown; protein_g?: unknown; carbs_g?: unknown; fat_g?: unknown } | null;
  if (!existing || typeof existing.logged_on !== "string" || !isCalendarDay(existing.logged_on)) return { error: "not_editable" };
  if (!dayInLogWindow(existing.logged_on, todayRead.today)) return { error: "not_editable" };

  const foodId = typeof existing.food_id === "string" ? existing.food_id : null;
  const oldValue = numeric(existing.entered_value);
  const oldGrams = numeric(existing.grams);
  const keepsPortion = existing.entered_unit === "portion" && typeof existing.portion_label === "string" && oldValue !== null && oldValue > 0 && oldGrams !== null;
  // The portion is read again from the food by its label while the food exists, so the grams of one portion do not drift with a division of rounded numbers.
  // If it is not there any more, the grams it had when it was logged are the best that is known
  let portion: { label: string; grams: number } | null = keepsPortion ? { label: existing.portion_label as string, grams: round2(oldGrams / (oldValue as number)) } : null;
  if (portion && foodId !== null) {
    const again = await supabase.from("food_portions").select("id, label, grams").eq("food_id", foodId).eq("label", portion.label).maybeSingle();
    if (again.error) return { error: failure(again.error) };
    const current = numeric((again.data as { grams?: unknown } | null)?.grams);
    if (current !== null && current > 0) portion = { label: portion.label, grams: current };
  }

  const fieldErrors: Record<string, LogFieldError> = {};
  const meal = mealSchema.safeParse(formData.get("meal"));
  if (!meal.success) fieldErrors.meal = "meal";
  const read = readName(formData.get("name"));
  if ("error" in read) fieldErrors.name = read.error;

  const built = buildAmount({ value: parseAmountText(formData.get("amount")), unit: formData.get("unit"), hasFood: foodId !== null || keepsPortion, portion });
  if (!built.ok) fieldErrors[amountField(built.problem)] = built.problem;
  const typed = readValues(formData, visibleEntryValueColumns(visible));
  Object.assign(fieldErrors, typed.errors);
  if (Object.keys(fieldErrors).length > 0 || !built.ok || !meal.success || "error" in read) return { error: "invalid_input", fieldErrors };

  let values: Partial<EntryValues> = typed.values;
  // An entry that came from a food and whose amount changed: the numbers that were copied from the food no longer match, so ALL of them are rewritten from
  // the food times the new grams (the per 100 g values may be read at write time, ADR 0029), hidden ones too. A visible column that the person edited in this
  // same save keeps what they typed. If the food is gone the derived numbers become null, an honest unknown, never a stale number. An entry of free text
  // keeps its typed numbers, and a copy outside the CHECK range stays null
  if (foodId !== null && built.amount.grams !== oldGrams) {
    const foodRead = await supabase.from("foods").select(FOOD_COLUMNS).eq("id", foodId).eq("created_by", userId).maybeSingle();
    if (foodRead.error) return { error: failure(foodRead.error) };
    const row = foodRead.data as { kcal_per_100g?: unknown; protein_g?: unknown; carbs_g?: unknown; fat_g?: unknown } | null;
    const derived = row ? scaleFoodValues({ kcal_per_100g: numeric(row.kcal_per_100g), protein_g: numeric(row.protein_g), carbs_g: numeric(row.carbs_g), fat_g: numeric(row.fat_g) }, built.amount.grams) : NO_VALUES;
    values = {};
    for (const column of Object.keys(VALUE_FIELDS) as (keyof EntryValues)[]) {
      const typedNow = typed.values[column];
      const edited = shownColumns.includes(column) && typedNow !== undefined && typedNow !== numeric(existing[column]);
      values[column] = edited ? (typedNow ?? null) : derived[column];
    }
  }
  const update = buildLogUpdate({ meal: meal.data, name: read.name, amount: built.amount, values });
  // The backstop with the whole row: what is not known (the hidden numbers) is null, which every CHECK allows
  const whole = logRowSchema.safeParse({ user_id: userId, logged_on: existing.logged_on, food_id: foodId, kcal: null, protein_g: null, carbs_g: null, fat_g: null, ...update });
  if (!whole.success) return { error: "invalid_input" };

  const updated = await supabase.from("food_logs").update(update).eq("id", id.data).eq("user_id", userId).select("id");
  if (updated.error) return { error: failure(updated.error) };
  // Row level security hides a row that is not yours or one outside the window instead of failing, so no row back means no change
  if (!updated.data || updated.data.length !== 1) return { error: "not_editable" };

  redirect({ href: `/app/nutrition/log?day=${existing.logged_on}&saved=1`, locale: await getLocale() });
  return { saved: true };
}

/** The day of a redirect after a delete: a calendar day from the form, or none (the page then shows today) */
const dayQuery = (formData: FormData) => {
  const day = formData.get("day");
  return typeof day === "string" && isCalendarDay(day) ? `day=${day}&` : "";
};

/** Removes one entry. It is allowed outside the window (the data is the person's, ADR 0030). The owner is the session, no row back is a failure */
export async function deleteLogEntryAction(formData: FormData) {
  await requireConsentForAction();
  const locale = await getLocale();
  if (!nutritionFeatureEnabled()) {
    redirect({ href: "/app", locale });
    return;
  }
  const userId = await signedInUserId();
  if (userId === null) return;
  const mode = await removalMode();
  if (mode === "unavailable") {
    redirect({ href: "/app/nutrition", locale });
    return;
  }
  const query = dayQuery(formData);
  const to = removalHrefs(mode, { ok: `/app/nutrition/log?${query}removed=1`, fail: `/app/nutrition/log?${query}error=remove` });
  const id = idSchema.safeParse(formData.get("entryId"));
  if (!id.success) {
    redirect({ href: to.fail, locale });
    return;
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("food_logs").delete().eq("id", id.data).eq("user_id", userId).select("id");
  if (error || !data || data.length !== 1) {
    redirect({ href: to.fail, locale });
    return;
  }
  redirect({ href: to.ok, locale });
}

/**
 * Adds ONE amount of water to a day: ml, fl oz or a cup of liquid, typed freely (no quick amounts; it can be hidden with its own flag, migration 0042). One row per amount so
 * one addition can be removed. The canonical ml is computed here and the database checks it again. The day total is a plain sum with no bar
 */
export async function addWaterAction(_previous: LogState, formData: FormData): Promise<LogState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const entered = await enter();
  if ("done" in entered) return { error: "unavailable" };
  if ("error" in entered) return { error: entered.error };
  const { userId } = entered;
  // A hidden water has no form: a hand made request is refused and nothing is written (health reviewer decision 2)
  if (!entered.visible.water) return { error: "invalid_input" };

  const todayRead = await readToday(userId);
  if ("error" in todayRead) return { error: todayRead.error };
  const fieldErrors: Record<string, LogFieldError> = {};
  const day = formData.get("day");
  if (typeof day !== "string" || !dayInLogWindow(day, todayRead.today)) fieldErrors.day = "day_window";
  const water = buildWater({ value: parseAmountText(formData.get("amount")), unit: formData.get("unit") });
  if (!water.ok) fieldErrors[amountField(water.problem)] = water.problem === "required" ? "number" : water.problem;
  if (Object.keys(fieldErrors).length > 0 || !water.ok) return { error: "invalid_input", fieldErrors };

  const row = buildWaterInsert({ userId, day: day as string, value: water.value, unit: water.unit, ml: water.ml });
  if (!waterRowSchema.safeParse(row).success) return { error: "invalid_input" };

  const supabase = await createClient();
  const inserted = await supabase.from("water_logs").insert(row);
  if (inserted.error) {
    if (inserted.error.code === "42501") return { error: "invalid_input", fieldErrors: { day: "day_window" } };
    return { error: failure(inserted.error) };
  }
  redirect({ href: `/app/nutrition/log?day=${day as string}&water=1`, locale: await getLocale() });
  return { saved: true };
}

/** Removes one addition of water, outside the window too. The owner is the session */
export async function deleteWaterAction(formData: FormData) {
  await requireConsentForAction();
  const locale = await getLocale();
  if (!nutritionFeatureEnabled()) {
    redirect({ href: "/app", locale });
    return;
  }
  const userId = await signedInUserId();
  if (userId === null) return;
  const mode = await removalMode();
  if (mode === "unavailable") {
    redirect({ href: "/app/nutrition", locale });
    return;
  }
  const query = dayQuery(formData);
  const to = removalHrefs(mode, { ok: `/app/nutrition/log?${query}removedWater=1`, fail: `/app/nutrition/log?${query}error=remove` });
  const id = idSchema.safeParse(formData.get("waterId"));
  if (!id.success) {
    redirect({ href: to.fail, locale });
    return;
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("water_logs").delete().eq("id", id.data).eq("user_id", userId).select("id");
  if (error || !data || data.length !== 1) {
    redirect({ href: to.fail, locale });
    return;
  }
  redirect({ href: to.ok, locale });
}
