import { dayInTimeZone, isValidTimeZone, parseOptionalNumber, targetVisibility, type TargetVisibility } from "@gym/shared";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { isRateLimited } from "@/lib/write-limit";

// Helpers of the server actions of the food log, the own foods and the water (issue 210). Nothing here reads a form field that is hidden by
// preference, and nothing returns text of the database: every failure is a fixed code that the screen turns into a translated sentence.

export type WriteError = "invalid_input" | "save_failed" | "rate_limited" | "unavailable" | "limit_reached" | "not_editable" | "nutrition_off";

/**
 * Maps a failure of the database to a fixed code. 23514 with the prefix `limit_reached:` is the cap trigger (ADR 0030). No code, or a 5xx, is an
 * outage. Anything else is a refusal. The message is only INSPECTED for the prefix, it is never returned, logged or stored
 */
export function failure(error: { code?: string | undefined; message?: string | undefined }): "limit_reached" | "rate_limited" | "save_failed" | "unavailable" {
  if (isRateLimited(error)) return "rate_limited";
  if (error.code === "23514" && typeof error.message === "string" && error.message.startsWith("limit_reached:")) return "limit_reached";
  return error.code === undefined || error.code.startsWith("5") ? "unavailable" : "save_failed";
}

/** "Today" is the one of the time zone of the profile (the same as app.profile_today), UTC when it is missing or not known */
export function todayOf(profile: { timezone?: unknown } | null): string {
  return dayInTimeZone(typeof profile?.timezone === "string" && isValidTimeZone(profile.timezone) ? profile.timezone : "UTC");
}

/**
 * The gate of every write of nutrition, after the consent check and the release switch: the person must have nutrition ON. Off is its own answer
 * (the welcome screen is the way in) and an unreadable state is an outage: fail closed, nothing is written. What comes back is the visibility,
 * which says which value fields exist for this person
 */
export async function writeGate(): Promise<{ visible: TargetVisibility } | { error: "nutrition_off" | "unavailable" }> {
  const prefs = await loadNutritionPreferences();
  if (prefs.status === "off") return { error: "nutrition_off" };
  if (prefs.status === "error") return { error: "unavailable" };
  return { visible: targetVisibility(prefs) };
}

export type OptionalRead = { value: number | null; problem: "number" | "range" | null };

/** One optional number of the form, in the range of its CHECK. Empty is not given, a bad one is a problem of that field */
export function readOptional(formData: FormData, name: string, max: number): OptionalRead {
  const number = parseOptionalNumber(formData.get(name));
  if (number === null) return { value: null, problem: null };
  if (Number.isNaN(number)) return { value: null, problem: "number" };
  if (number < 0 || number > max) return { value: null, problem: "range" };
  return { value: number, problem: null };
}
