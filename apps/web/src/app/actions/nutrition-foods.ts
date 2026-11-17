"use server";

import {
  buildFoodInsert,
  buildFoodUpdate,
  buildFoodUpdatePayload,
  buildPortionInsert,
  cleanText,
  FOOD_LIMITS,
  foodInputSchema,
  parseOptionalNumber,
  visibleFoodValueKeys,
  type FoodValues,
} from "@gym/shared";
import { getLocale } from "next-intl/server";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { assertConsent, requireConsentForAction } from "@/lib/consent-gate";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { removalHrefs, removalMode } from "@/lib/nutrition-removal";
import { failure, writeGate, type WriteError } from "@/lib/nutrition-write";
import { signedInUserId } from "@/lib/signed-in-user";
import { createClient } from "@/lib/supabase/server";

/** Codes that name a problem with one field of the food form. The screen turns each into a sentence of the Nutrition.errors group */
export type FoodFieldError = "name_required" | "name_invalid" | "duplicate_name" | "number" | "range" | "macro_sum" | "portion_label" | "portion_grams" | "duplicate_portion" | "portion_unknown";

export type FoodState = {
  /** `created_without_portions`: the food was saved and its portions were not (creating is still two statements). An edit is atomic, so it never has a half state */
  error?: "consent_required" | "feature_off" | WriteError | "created_without_portions";
  /** Keyed by the name of the field: `name`, `kcal`, `proteinG`, `carbsG`, `fatG`, `portion_0_label`, `portion_0_grams`, `macros` */
  fieldErrors?: Record<string, FoodFieldError>;
  saved?: boolean;
};

const idSchema = z.uuid();

/** The per 100 g fields of the form, their column and their range. Only the visible ones are ever read */
const FIELDS: Record<keyof FoodValues, [string, number]> = {
  kcal_per_100g: ["kcal", FOOD_LIMITS.kcalPer100gMax],
  protein_g: ["proteinG", FOOD_LIMITS.macroPer100gMax],
  carbs_g: ["carbsG", FOOD_LIMITS.macroPer100gMax],
  fat_g: ["fatG", FOOD_LIMITS.macroPer100gMax],
};

/** The portion rows of the form use keys 0 to 19, as many as a food can have */
const PORTION_KEYS = Array.from({ length: FOOD_LIMITS.portionsPerFood }, (_, index) => index);

type PortionRead = { key: number; id: string | null; label: string; grams: number };

/**
 * Reads the portions of the form. A row with nothing typed is an unused row. A hidden value is not involved: portions are grams of a portion, not
 * a nutrient. Each problem is reported on its field, with the same rules as the CHECKs (a label up to 60, grams above 0 up to 5000, two decimals)
 */
function readPortions(formData: FormData): { portions: PortionRead[]; errors: Record<string, FoodFieldError> } {
  const portions: PortionRead[] = [];
  const errors: Record<string, FoodFieldError> = {};
  for (const key of PORTION_KEYS) {
    const rawLabel = formData.get(`portion_${key}_label`);
    const rawGrams = formData.get(`portion_${key}_grams`);
    const rawId = formData.get(`portion_${key}_id`);
    const emptyLabel = typeof rawLabel !== "string" || rawLabel.trim() === "";
    const emptyGrams = typeof rawGrams !== "string" || rawGrams.trim() === "";
    if (emptyLabel && emptyGrams) continue;
    const id = typeof rawId === "string" && rawId !== "" ? idSchema.safeParse(rawId) : null;
    if (id && !id.success) {
      errors[`portion_${key}_label`] = "portion_unknown";
      continue;
    }
    const label = cleanText(rawLabel, FOOD_LIMITS.portionLabelMax);
    if (label === null) errors[`portion_${key}_label`] = "portion_label";
    const grams = parseOptionalNumber(rawGrams);
    if (grams === null || Number.isNaN(grams) || grams <= 0 || grams > FOOD_LIMITS.portionGramsMax) errors[`portion_${key}_grams`] = "portion_grams";
    if (label !== null && grams !== null && !Number.isNaN(grams) && grams > 0 && grams <= FOOD_LIMITS.portionGramsMax) portions.push({ key, id: id?.data ?? null, label, grams });
  }
  return { portions, errors };
}

/**
 * The part that both the create and the edit share, AFTER the consent check that each action starts with: the release switch, the person, the gate, the name, the visible per 100 g values and the portions, all checked against the same
 * schema as the CHECKs. A value hidden by preference is NOT read from the form even when somebody sent it, and is not in the statement, so a hidden
 * number is neither read nor changed
 */
async function readFood(formData: FormData) {
  if (!nutritionFeatureEnabled()) return { error: "feature_off" } as const;
  const userId = await signedInUserId();
  if (userId === null) return { done: true } as const;
  const gate = await writeGate();
  if ("error" in gate) return { error: gate.error } as const;

  const fieldErrors: Record<string, FoodFieldError> = {};
  const name = cleanText(formData.get("name"), FOOD_LIMITS.nameMax);
  if (name === null) fieldErrors.name = typeof formData.get("name") === "string" && (formData.get("name") as string).trim() === "" ? "name_required" : "name_invalid";

  const values: Partial<FoodValues> = {};
  for (const column of visibleFoodValueKeys(gate.visible)) {
    const [field, max] = FIELDS[column];
    const number = parseOptionalNumber(formData.get(field));
    if (number === null) values[column] = null;
    else if (Number.isNaN(number)) fieldErrors[field] = "number";
    else if (number < 0 || number > max) fieldErrors[field] = "range";
    else values[column] = number;
  }

  const read = readPortions(formData);
  Object.assign(fieldErrors, read.errors);
  const labels = new Set<string>();
  for (const portion of read.portions) {
    if (labels.has(portion.label.toLowerCase())) fieldErrors[`portion_${portion.key}_label`] = "duplicate_portion";
    labels.add(portion.label.toLowerCase());
  }
  if (read.portions.length > FOOD_LIMITS.portionsPerFood) return { error: "invalid_input", fieldErrors } as const;

  if (Object.keys(fieldErrors).length === 0 && name !== null) {
    // The backstop: the same rules as the database, from the one schema of packages/shared. The values that are not visible are null here, which is valid
    const parsed = foodInputSchema.safeParse({ name, kcal_per_100g: null, protein_g: null, carbs_g: null, fat_g: null, ...values, portions: read.portions.map(({ label, grams }) => ({ label, grams })) });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) if (issue.message === "macro_sum") fieldErrors.macros = "macro_sum";
      if (Object.keys(fieldErrors).length === 0) return { error: "invalid_input" } as const;
    }
  }
  if (Object.keys(fieldErrors).length > 0 || name === null) return { error: "invalid_input", fieldErrors } as const;
  return { userId, name, values, portions: read.portions } as const;
}

/** Escapes the wildcards of a LIKE pattern, so a name with a percent sign or an underscore is compared as text */
const likeText = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/**
 * Saves a NEW own food: its name, its values per 100 g (only the visible ones) and its portions. The creator is the session. The food is one insert,
 * and its portions are a second one: if the second fails the food is removed again. If that removal fails too, the food stays without its portions and
 * the answer says exactly that (`created_without_portions`). A retry with the same name then finds that food, sees it has no portions and COMPLETES it
 * with the portions of the form, instead of a confusing duplicate error. A name that already exists with portions (ignoring case) is a problem of the
 * name field. There is no external database and no search: the food is only for the person who made it
 */
export async function createFoodAction(_previous: FoodState, formData: FormData): Promise<FoodState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const food = await readFood(formData);
  if ("done" in food) return { error: "unavailable" };
  if ("error" in food) return food.fieldErrors ? { error: food.error, fieldErrors: food.fieldErrors } : { error: food.error };

  const supabase = await createClient();
  let foodId: string | null = null;
  let completed = false;
  const inserted = await supabase.from("foods").insert(buildFoodInsert({ userId: food.userId, name: food.name, values: food.values })).select("id");
  if (inserted.error) {
    if (inserted.error.code !== "23505") return { error: failure(inserted.error) };
    // The name exists. It is only a duplicate if that food has portions (or the form has none): a food without portions that the form fills is the leftover of a
    // save that failed half way, and the person is finishing it
    const same = await supabase.from("foods").select("id").eq("created_by", food.userId).ilike("name", likeText(food.name));
    const existing = ((same.data ?? []) as { id?: unknown }[]).map((row) => row.id).filter((value): value is string => typeof value === "string");
    if (same.error || existing.length !== 1 || food.portions.length === 0) return { error: "invalid_input", fieldErrors: { name: "duplicate_name" } };
    const have = await supabase.from("food_portions").select("id").eq("food_id", existing[0] as string).limit(1);
    if (have.error || (have.data ?? []).length > 0) return { error: "invalid_input", fieldErrors: { name: "duplicate_name" } };
    const filled = await supabase.from("foods").update(buildFoodUpdate({ name: food.name, values: food.values })).eq("id", existing[0] as string).eq("created_by", food.userId).select("id");
    if (filled.error || !filled.data || filled.data.length !== 1) return { error: "invalid_input", fieldErrors: { name: "duplicate_name" } };
    foodId = existing[0] as string;
    completed = true;
  } else {
    const id = (inserted.data as { id?: unknown }[] | null)?.[0]?.id;
    if (typeof id !== "string") return { error: "save_failed" };
    foodId = id;
  }

  if (food.portions.length > 0) {
    const portions = await supabase.from("food_portions").insert(food.portions.map((portion) => buildPortionInsert(foodId, portion)));
    if (portions.error) {
      // Do not leave a food without the portions the person typed: take it back. If that fails the food stays, and the answer says so
      const removed = completed ? { error: true } : await supabase.from("foods").delete().eq("id", foodId).eq("created_by", food.userId);
      if (removed.error) return { error: "created_without_portions" };
      if (portions.error.code === "23505") return { error: "invalid_input", fieldErrors: { portion_0_label: "duplicate_portion" } };
      return { error: failure(portions.error) };
    }
  }
  redirect({ href: "/app/nutrition/foods?saved=1", locale: await getLocale() });
  return { saved: true };
}

/**
 * Maps the answer of `public.update_food_with_portions` (migration 0041) to a state of the form. The database raises 23514 with a fixed prefix, and P0002
 * for a food that is not the person's (also a missing one, the same answer). The message is only INSPECTED for the prefix and the name of a constraint,
 * it is never returned. The function is atomic: whatever the answer is, the food is either fully saved or exactly as it was
 */
function updateFailure(error: { code?: string | undefined; message?: string | undefined }, portions: PortionRead[]): FoodState {
  const message = typeof error.message === "string" ? error.message : "";
  if (error.code === "P0002") return { error: "not_editable" };
  if (error.code === "23514") {
    if (message.startsWith("limit_reached:")) return { error: "limit_reached" };
    if (message.startsWith("duplicate_food_name:")) return { error: "invalid_input", fieldErrors: { name: "duplicate_name" } };
    // The form was checked for repeated labels before the call, so these two can only come from a change made at the same time elsewhere. The database does
    // not say WHICH portion, so a field is highlighted only when it can be known (exactly one portion has an id) and never a guess
    if (message.startsWith("duplicate_portion_label:")) return { error: "invalid_input" };
    if (message.startsWith("portion_unknown:")) {
      const known = portions.filter((portion) => portion.id !== null);
      return known.length === 1 && known[0] ? { error: "invalid_input", fieldErrors: { [`portion_${known[0].key}_label`]: "portion_unknown" } } : { error: "invalid_input" };
    }
    if (message.includes("(foods_macro_sum)")) return { error: "invalid_input", fieldErrors: { macros: "macro_sum" } };
    return { error: "invalid_input" };
  }
  return { error: failure(error) };
}

/**
 * Edits ONE own food by id, with ALL its portions, in ONE database transaction: `public.update_food_with_portions` (migration 0041, issue 223, ADR 0030
 * addendum). The whole form is validated first (by `readFood`), then one call sends the food id, the name, the visible values and the complete final list of
 * portions. A portion with an id keeps its id and changes its label and grams, a portion without one is new, and a portion of the food that is not in the list
 * is removed. The function checks the labels on their final text, so a swap or a chain of renames is not a duplicate, and any failure leaves the food and its
 * portions exactly as they were: there is no half saved state, no temporary label and nothing to restore. A value hidden by preference is not in the payload,
 * so the function leaves it as it was. The owner is the session (the function takes no owner), a food of somebody else answers the same as a missing one.
 * Entries of the log that were made from this food keep the values they copied (ADR 0030), nothing here touches `food_logs`
 */
export async function updateFoodAction(_previous: FoodState, formData: FormData): Promise<FoodState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const food = await readFood(formData);
  if ("done" in food) return { error: "unavailable" };
  if ("error" in food) return food.fieldErrors ? { error: food.error, fieldErrors: food.fieldErrors } : { error: food.error };
  const id = idSchema.safeParse(formData.get("foodId"));
  if (!id.success) return { error: "invalid_input" };

  const supabase = await createClient();
  try {
    const { error } = await supabase.rpc("update_food_with_portions", { p_food: buildFoodUpdatePayload({ foodId: id.data, name: food.name, values: food.values, portions: food.portions }) });
    if (error) return updateFailure(error, food.portions);
  } catch {
    // No answer: the call is atomic, so the food is saved or untouched. The person is told it could not be reached and can look again
    return { error: "unavailable" };
  }
  redirect({ href: "/app/nutrition/foods?saved=1", locale: await getLocale() });
  return { saved: true };
}

/**
 * Removes one own food. The entries of the log that came from it keep their copied values: the database sets their `food_id` to NULL, and the name,
 * the amount and the numbers stay (ADR 0030). The owner is the session. Allowed whatever the preferences are (on or off, issue 226), the data is the person's
 */
export async function deleteFoodAction(formData: FormData) {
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
  const to = removalHrefs(mode, { ok: "/app/nutrition/foods?removed=1", fail: "/app/nutrition/foods?error=remove" });
  const id = idSchema.safeParse(formData.get("foodId"));
  if (!id.success) {
    redirect({ href: to.fail, locale });
    return;
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("foods").delete().eq("id", id.data).eq("created_by", userId).select("id");
  if (error || !data || data.length !== 1) {
    redirect({ href: to.fail, locale });
    return;
  }
  redirect({ href: to.ok, locale });
}
