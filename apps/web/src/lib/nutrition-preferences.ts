import { NUTRITION_UNREADABLE, resolveNutritionPreferences, type NutritionPreferences } from "@gym/shared";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * Reads the nutrition preferences of the signed in person, and FAILS CLOSED (ADR 0029, ADR 0030):
 *   * no row means nutrition off with calories, macros and water hidden
 *   * a read that fails, a person that cannot be confirmed or any odd value means "error": the same safe state, and the page says it could not read
 * It selects the four flags of the own row and nothing else, and the table is owner only under row level security. Pages call it AFTER the
 * consent gate and before any other nutrition read, and read nothing from nutrition tables unless the answer is `on`.
 * Deduplicated inside a request: the layout (for the navigation), the page and the account block read the row once.
 */
async function readNutritionPreferences(): Promise<NutritionPreferences> {
  try {
    const supabase = await createClient();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return NUTRITION_UNREADABLE;
    const result = await supabase.from("nutrition_preferences").select("nutrition_enabled, hide_calories, hide_macros, hide_water").eq("user_id", auth.user.id).maybeSingle();
    return resolveNutritionPreferences(result);
  } catch {
    return NUTRITION_UNREADABLE;
  }
}

export const loadNutritionPreferences = cache(readNutritionPreferences);
