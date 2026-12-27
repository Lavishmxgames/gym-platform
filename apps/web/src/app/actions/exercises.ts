"use server";

import { EXERCISE_LIBRARY, mergeExerciseInputSchema, ownExerciseInputSchema, uniqueExerciseSlug } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { deleteFailure, mergeFailure } from "@/lib/exercise-library";
import { assertConsent, requireConsentForAction } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { isConfirmed } from "@/lib/confirmed";

export type ExerciseFormState = {
  error?: "consent_required" | "invalid_input" | "limit_reached" | "not_found" | "save_failed" | "unavailable";
};

const idSchema = z.uuid();
const LIBRARY_PATH = "/app/programs/exercises";

/** A text field of a form, or an empty text when it is missing or is a file */
const field = (formData: FormData, key: string): string => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

const readInput = (formData: FormData) =>
  ownExerciseInputSchema.safeParse({
    nameEs: field(formData, "nameEs"),
    nameEn: field(formData, "nameEn"),
    descriptionEs: field(formData, "descriptionEs"),
    descriptionEn: field(formData, "descriptionEn"),
    category: field(formData, "category"),
    equipment: field(formData, "equipment"),
    defaultMeasure: field(formData, "defaultMeasure"),
    defaultLoadRule: field(formData, "defaultLoadRule"),
  });

const failure = (error: { code?: string | undefined }): NonNullable<ExerciseFormState["error"]> => (error.code === "23514" || error.code === "22001" ? "invalid_input" : "save_failed");

function refresh(locale: string, id?: string) {
  revalidatePath(`/${locale}${LIBRARY_PATH}`);
  if (id) revalidatePath(`/${locale}${LIBRARY_PATH}/${id}`);
}

/**
 * Creates an own exercise: private, created by the signed in person. The owner, the origin and the slug are never read from the
 * form. The slug comes from the name with the rule of the importer and avoids every slug the person can see (a public slug is
 * unique among public ones and a private one per owner, so both are avoided). A race that takes the slug first makes the insert
 * fail with 23505 and the next free one is tried. Row level security (exercises_insert) only lets the person insert a private row
 * of their own. The two names are saved right after, and if that fails the exercise is removed again so none is left without names.
 */
export async function createExerciseAction(_previous: ExerciseFormState, formData: FormData): Promise<ExerciseFormState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const parsed = readInput(formData);
  if (!parsed.success) return { error: "invalid_input" };
  const input = parsed.data;
  const locale = await getLocale();

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale });
    return {};
  }
  const userId = auth.user.id;

  let createdId: string;
  try {
    const visible = await supabase.from("exercises").select("slug").limit(EXERCISE_LIBRARY.readLimit);
    if (visible.error) return { error: failure(visible.error) };
    const rows = z.array(z.object({ slug: z.string() })).safeParse(visible.data ?? []);
    if (!rows.success) return { error: "save_failed" };
    // A read that stops at its limit may miss a slug, so no more exercises are made
    if (rows.data.length >= EXERCISE_LIBRARY.readLimit - 1) return { error: "limit_reached" };
    const taken = new Set(rows.data.map((row) => row.slug));

    let id: string | null = null;
    for (let attempt = 0; attempt < 3 && id === null; attempt++) {
      const slug = uniqueExerciseSlug(input.nameEs, taken);
      const inserted = await supabase
        .from("exercises")
        .insert({ slug, category: input.category, equipment: input.equipment, default_measure: input.defaultMeasure, default_load_rule: input.defaultLoadRule, is_public: false, created_by: userId })
        .select("id")
        .single();
      if (inserted.error) {
        if (inserted.error.code === "23505") {
          taken.add(slug);
          continue;
        }
        return { error: failure(inserted.error) };
      }
      const created = idSchema.safeParse((inserted.data as { id?: unknown } | null)?.id);
      if (!created.success) return { error: "save_failed" };
      id = created.data;
    }
    if (id === null) return { error: "save_failed" };
    createdId = id;

    const names = await supabase.from("exercise_translations").insert([
      { exercise_id: createdId, locale: "es", name: input.nameEs, description: input.descriptionEs },
      { exercise_id: createdId, locale: "en", name: input.nameEn, description: input.descriptionEn },
    ]);
    if (names.error) {
      await supabase.from("exercises").delete().eq("id", createdId).eq("created_by", userId).eq("is_public", false);
      return { error: failure(names.error) };
    }
  } catch {
    // The request never got an answer: the list shows the truth
    return { error: "unavailable" };
  }

  refresh(locale);
  redirect({ href: `${LIBRARY_PATH}/${createdId}?saved=1`, locale });
  return {};
}

/**
 * Edits an own exercise: both names, both descriptions, the category, the equipment and the default measure and load rule. The slug never changes, so a routine
 * file that names it keeps matching. The update names the owner and the private origin on top of row level security
 * (exercises_update), so another person's exercise or a public one matches no row and nothing changes: the answer is not_found.
 */
export async function updateExerciseAction(_previous: ExerciseFormState, formData: FormData): Promise<ExerciseFormState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const exerciseId = idSchema.safeParse(field(formData, "exerciseId"));
  const parsed = readInput(formData);
  if (!exerciseId.success || !parsed.success) return { error: "invalid_input" };
  const input = parsed.data;
  const locale = await getLocale();

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale });
    return {};
  }
  const userId = auth.user.id;

  try {
    // First the owner check, so another person's or a public exercise answers not_found and nothing is written
    const owned = await supabase.from("exercises").select("id").eq("id", exerciseId.data).eq("created_by", userId).eq("is_public", false).maybeSingle();
    if (owned.error) return { error: failure(owned.error) };
    if (!owned.data) return { error: "not_found" };

    // The names go first and the columns last. The names are what the person sees and the ones that can fail on their limits, the
    // category and the equipment are whitelisted values, so a failure does not leave a half edited exercise with new columns only
    const names = await supabase.from("exercise_translations").upsert(
      [
        { exercise_id: exerciseId.data, locale: "es", name: input.nameEs, description: input.descriptionEs },
        { exercise_id: exerciseId.data, locale: "en", name: input.nameEn, description: input.descriptionEn },
      ],
      { onConflict: "exercise_id,locale" },
    );
    if (names.error) return { error: failure(names.error) };

    const updated = await supabase
      .from("exercises")
      .update({
        category: input.category,
        equipment: input.equipment,
        // A form that does not carry the field at all (a page loaded before the deploy) means "do not change". An empty value clears it
        ...(formData.has("defaultMeasure") ? { default_measure: input.defaultMeasure } : {}),
        ...(formData.has("defaultLoadRule") ? { default_load_rule: input.defaultLoadRule } : {}),
      })
      .eq("id", exerciseId.data)
      .eq("created_by", userId)
      .eq("is_public", false)
      .select("id");
    if (updated.error) return { error: failure(updated.error) };
    if (!Array.isArray(updated.data) || updated.data.length !== 1) return { error: "not_found" };
  } catch {
    return { error: "unavailable" };
  }

  refresh(locale, exerciseId.data);
  redirect({ href: `${LIBRARY_PATH}/${exerciseId.data}?saved=1`, locale });
  return {};
}

/**
 * Deletes an own exercise that nothing uses. The delete is confirmed with `confirm=yes` (a native `details` in the page, no client
 * JavaScript) and the work is ONE call to `public.delete_own_exercise` (migration 0033, issue 162): the database locks the exercise,
 * counts the use (routine lines, logged sets, maxes and the prescriptions workouts kept, of anybody) and deletes in one transaction,
 * so a line added in another tab can no longer go with the exercise through a cascade. The function is SECURITY INVOKER: row level
 * security (exercises_delete) lets a person delete their own private exercise only, and a public one or another person's answers
 * with a fixed error. The action reads nothing but the id and the confirmation, never an owner.
 */
export async function deleteExerciseAction(formData: FormData): Promise<void> {
  await requireConsentForAction();
  const exerciseId = idSchema.safeParse(field(formData, "exerciseId"));
  if (!exerciseId.success) return;
  const locale = await getLocale();
  const back = (error: string) => redirect({ href: `${LIBRARY_PATH}/${exerciseId.data}?error=${error}`, locale });

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale });
    return;
  }
  if (!isConfirmed(formData)) {
    back("confirm_needed");
    return;
  }

  // The redirects stay outside the try: in Next a redirect is an exception and must not be caught here
  let outcome: "deleted" | "in_use" | "delete_failed" = "delete_failed";
  try {
    const { data, error } = await supabase.rpc("delete_own_exercise", { p_exercise: exerciseId.data });
    if (error) outcome = deleteFailure(error);
    else if (data === true) outcome = "deleted";
  } catch {
    outcome = "delete_failed";
  }
  if (outcome !== "deleted") {
    back(outcome);
    return;
  }

  refresh(locale, exerciseId.data);
  redirect({ href: `${LIBRARY_PATH}?deleted=1`, locale });
}

/**
 * Merges an own exercise into a public one (issue 163, ADR 0023): the routine lines, the maxes, the logged sets and the prescriptions
 * of the person are moved to the public exercise and the own one is removed, in ONE call to `public.merge_own_exercise`. The
 * database does all of it with the rights of the person (SECURITY INVOKER) and only in their own rows, the action sends two ids and
 * the confirmation, never an owner. Nothing performed is rewritten, only the exercise it points to. A workout that holds sets of
 * both exercises with the same number, or a line of somebody else's program that still uses the exercise, refuses the whole merge and
 * changes nothing. Success opens the public exercise.
 */
export async function mergeExerciseAction(formData: FormData): Promise<void> {
  await requireConsentForAction();
  const exerciseId = idSchema.safeParse(field(formData, "exerciseId"));
  if (!exerciseId.success) return;
  const locale = await getLocale();
  const back = (error: string) => redirect({ href: `${LIBRARY_PATH}/${exerciseId.data}?error=${error}`, locale });

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale });
    return;
  }
  const parsed = mergeExerciseInputSchema.safeParse({ exerciseId: exerciseId.data, targetId: field(formData, "targetId"), confirm: field(formData, "confirm") });
  if (!parsed.success) {
    // Which part was wrong: the confirmation, or the choice of the public exercise
    back(field(formData, "confirm") !== "yes" ? "confirm_needed" : "target_invalid");
    return;
  }

  let outcome: "merged" | ReturnType<typeof mergeFailure> = "merge_failed";
  try {
    const { data, error } = await supabase.rpc("merge_own_exercise", { p_own: parsed.data.exerciseId, p_public: parsed.data.targetId });
    if (error) outcome = mergeFailure(error);
    else if (data !== null && typeof data === "object") outcome = "merged";
  } catch {
    // The request never got an answer. The function is atomic, so the exercise is either merged or untouched and the page shows which
    outcome = "merge_failed";
  }
  if (outcome !== "merged") {
    back(outcome);
    return;
  }

  refresh(locale, parsed.data.exerciseId);
  refresh(locale, parsed.data.targetId);
  redirect({ href: `${LIBRARY_PATH}/${parsed.data.targetId}?merged=1`, locale });
}
