"use server";

import { activationFlags, nutritionPreferencesInputSchema } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { assertConsent } from "@/lib/consent-gate";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { signedInUserId } from "@/lib/signed-in-user";
import { createClient } from "@/lib/supabase/server";

export type NutritionState = {
  error?: "consent_required" | "invalid_input" | "save_failed" | "unavailable" | "feature_off" | "nutrition_off";
  saved?: boolean;
};

type Flags = { nutrition_enabled?: boolean; hide_calories?: boolean; hide_macros?: boolean; hide_water?: boolean };
type Outcome = "ok" | "save_failed" | "unavailable";

function failure(error: { code?: string | undefined }): Outcome {
  return error.code === undefined || error.code.startsWith("5") ? "unavailable" : "save_failed";
}

/**
 * Writes the preferences of the person. The row is changed with an UPDATE by `user_id`, and only when there is none it is inserted: an upsert
 * would send `user_id` in the SET of the conflict, and the column grants of migration 0038 allow only the four flags (and `updated_at`) to be
 * updated. Two requests at once can both miss the row: the loser of the insert gets 23505 and updates. The owner is the session, never the form.
 */
async function writePreferences(userId: string, flags: Flags): Promise<Outcome> {
  const supabase = await createClient();
  const update = () => supabase.from("nutrition_preferences").update(flags).eq("user_id", userId).select("user_id");

  const first = await update();
  if (first.error) return failure(first.error);
  if (first.data && first.data.length === 1) return "ok";

  const inserted = await supabase.from("nutrition_preferences").insert({ user_id: userId, ...flags });
  if (!inserted.error) return "ok";
  if (inserted.error.code !== "23505") return failure(inserted.error);

  const again = await update();
  if (again.error) return failure(again.error);
  return again.data && again.data.length === 1 ? "ok" : "save_failed";
}

/**
 * The welcome screen: the person turns nutrition on and answers "do you want to see calories?". No is the default, and anything that is not
 * exactly "yes" is a no (owner decision 2, ADR 0029). The macros are ALWAYS hidden at activation, also after a Yes: they stay hidden until the person
 * turns them on in My account, each flag on its own (health reviewer decision 3). Re-activation rewrites calories from the new answer and hides the macros again.
 * The water flag is not written here. This is the ONLY action that turns nutrition on. The only input is the answer, the owner is the session.
 */
export async function activateNutritionAction(_previous: NutritionState, formData: FormData): Promise<NutritionState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  if (!nutritionFeatureEnabled()) return { error: "feature_off" };
  const userId = await signedInUserId();
  if (userId === null) return {};

  const outcome = await writePreferences(userId, { nutrition_enabled: true, ...activationFlags(formData.get("showCalories")) });
  if (outcome !== "ok") return { error: outcome };

  // The navigation lives in the layout, which a redirect alone does not draw again: refresh it so the new entry shows (issue 346)
  revalidatePath("/", "layout");
  redirect({ href: "/app/nutrition/targets?activated=1", locale: await getLocale() });
  return {};
}

/**
 * The block of My account: turn nutrition off, hide calories, hide macros, hide water. It NEVER turns nutrition on: a crafted POST that asks for it is
 * refused, unless it is already on, because turning on is a decision made on the welcome screen with the notice and the calorie question. A
 * checkbox sends "on" or nothing, and nothing is a no. Turning nutrition off keeps every flag and every row (ADR 0029). There is no redirect: the
 * block shows its own status, so the unsaved edits of the profile form are not thrown away, and the layout is refreshed for the navigation.
 */
export async function saveNutritionPreferencesAction(_previous: NutritionState, formData: FormData): Promise<NutritionState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  if (!nutritionFeatureEnabled()) return { error: "feature_off" };
  const parsed = nutritionPreferencesInputSchema.safeParse({
    nutritionEnabled: formData.get("nutritionEnabled") === "on",
    hideCalories: formData.get("hideCalories") === "on",
    hideMacros: formData.get("hideMacros") === "on",
    hideWater: formData.get("hideWater") === "on",
  });
  if (!parsed.success) return { error: "invalid_input" };
  // Only a person who has nutrition on can use this form. A state that cannot be read fails closed, and off means the welcome screen is the way in
  const current = await loadNutritionPreferences();
  if (current.status === "error") return { error: "unavailable" };
  if (current.status !== "on") {
    // It was turned off somewhere else, such as another tab: this page still shows the entry in the menu, so draw it again (issue 352)
    revalidatePath("/", "layout");
    return { error: "nutrition_off" };
  }
  const userId = await signedInUserId();
  if (userId === null) return {};

  const outcome = await writePreferences(userId, { nutrition_enabled: parsed.data.nutritionEnabled, hide_calories: parsed.data.hideCalories, hide_macros: parsed.data.hideMacros, hide_water: parsed.data.hideWater });
  if (outcome !== "ok") return { error: outcome };

  // The navigation lives in the layout: refresh it, and the page, in this same response
  revalidatePath("/", "layout");
  return { saved: true };
}
