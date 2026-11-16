import { loadNutritionPreferences } from "@/lib/nutrition-preferences";

// Removing nutrition data is allowed whatever the preference is (issue 226): the project rule is that data can be deleted on request, and a person
// who turned nutrition OFF has no other screen to do it from. Creating and editing stay behind writeGate (nutrition must be ON). The callers run the
// consent check, the release switch and the session BEFORE this, in that order. Nothing here reads a nutrition value, only the preference.

/** Where a person with nutrition OFF lands after a removal: the neutral page that lists names and dates only */
export const SAVED_DATA_HREF = "/app/nutrition/saved-data";

/** on and off may remove. An unreadable preference fails closed: nothing is removed when the state of the person cannot be read */
export type RemovalMode = "on" | "off" | "unavailable";

export async function removalMode(): Promise<RemovalMode> {
  const prefs = await loadNutritionPreferences();
  return prefs.status === "on" ? "on" : prefs.status === "off" ? "off" : "unavailable";
}

/** The two places a removal goes back to. With nutrition off they are the neutral page, never a screen that would send the person to the welcome */
export function removalHrefs(mode: "on" | "off", on: { ok: string; fail: string }): { ok: string; fail: string } {
  return mode === "off" ? { ok: `${SAVED_DATA_HREF}?removed=1`, fail: `${SAVED_DATA_HREF}?error=remove` } : on;
}
