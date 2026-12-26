"use server";

import {
  dayInTimeZone,
  isCalendarDay,
  isValidTimeZone,
  parseTargetNumber,
  TARGET_COLUMN,
  TARGET_MAX,
  targetDateProblem,
  targetGroupInputSchema,
  targetValueKeys,
  targetValuesSchema,
  targetValuesToColumns,
  targetVisibility,
  visibleValueKeys,
  type TargetValueKey,
} from "@gym/shared";
import { getLocale } from "next-intl/server";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { assertConsent, requireConsentForAction } from "@/lib/consent-gate";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { removalHrefs, removalMode } from "@/lib/nutrition-removal";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { signedInUserId } from "@/lib/signed-in-user";
import { createClient } from "@/lib/supabase/server";
import { isRateLimited } from "@/lib/write-limit";

/** Codes that name a problem with one field. The screen turns each into a sentence of the Nutrition.errors group */
export type TargetFieldError = "number" | "range" | "weekday_required" | "duplicate_weekday" | "date" | "date_past" | "date_far" | "duplicate_group" | "empty";

export type TargetsState = {
  error?: "consent_required" | "invalid_input" | "save_failed" | "rate_limited" | "unavailable" | "feature_off" | "nutrition_off" | "limit_reached" | "not_editable";
  /** Keyed by the name of the field: `validFrom`, `all_kcal`, `day_0_weekday`, `day_0_proteinG`, or `form` for the whole group */
  fieldErrors?: Record<string, TargetFieldError>;
  saved?: boolean;
};

const idSchema = z.uuid();
const MAX_WEEKDAY_ROWS = 7;

function failure(error: { code?: string | undefined; message?: string | undefined }): NonNullable<TargetsState["error"]> {
  if (isRateLimited(error)) return "rate_limited";
  if (error.code === "23514" && typeof error.message === "string" && error.message.startsWith("limit_reached:")) return "limit_reached";
  return error.code === undefined || error.code.startsWith("5") ? "unavailable" : "save_failed";
}

/** The time zone of the profile when PostgreSQL and JavaScript know it, UTC otherwise: "today" is the one of the person (app.profile_today) */
function profileTimeZone(profile: { timezone?: unknown } | null): string {
  return typeof profile?.timezone === "string" && isValidTimeZone(profile.timezone) ? profile.timezone : "UTC";
}

type ValueRead = { values: Record<TargetValueKey, number | null>; errors: Record<string, TargetFieldError> };

/**
 * Reads the five values of one row. A value that is hidden by preference is NOT read from the form even when somebody sent it: a hidden number
 * never becomes a stored one through this screen (ADR 0029). A field that is not a plain number, or is outside the range of the CHECK, is a
 * problem of that field.
 */
function readValues(formData: FormData, prefix: string, allowed: readonly TargetValueKey[]): ValueRead {
  const values: Record<TargetValueKey, number | null> = { kcal: null, proteinG: null, carbsG: null, fatG: null, waterMl: null };
  const errors: Record<string, TargetFieldError> = {};
  for (const key of allowed) {
    const number = parseTargetNumber(formData.get(`${prefix}${key}`));
    if (number !== null && Number.isNaN(number)) errors[`${prefix}${key}`] = "number";
    else if (number !== null && (number <= 0 || number > TARGET_MAX[key])) errors[`${prefix}${key}`] = "range";
    else values[key] = number;
  }
  return { values, errors };
}

const hasValue = (values: Record<TargetValueKey, number | null>) => targetValueKeys.some((key) => values[key] !== null);

/**
 * Which values the person may see and so may write here. Nutrition off is its own answer (the welcome screen is the way in), and a state that
 * cannot be read is an outage: fail closed, and never the same message as a person who simply has it off
 */
async function allowedKeys(): Promise<{ keys: TargetValueKey[] } | { error: "nutrition_off" | "unavailable" }> {
  const prefs = await loadNutritionPreferences();
  if (prefs.status === "off") return { error: "nutrition_off" };
  if (prefs.status === "error") return { error: "unavailable" };
  return { keys: visibleValueKeys(targetVisibility(prefs)) };
}

/**
 * Saves a NEW group of targets: the rows that start on one day, the every-day row and up to one row per weekday, in a single insert (one
 * statement, all or nothing). The start day is today up to today plus 366 days, today in the time zone of the profile, and the database checks
 * the same again. A group that starts on a day that already has one is refused (the unique indexes), it is never an upsert: an existing row is
 * edited by id with `updateTargetAction`. Nothing here reads a weight or a workout, and nothing is computed: the numbers are the ones typed.
 */
export async function saveTargetGroupAction(_previous: TargetsState, formData: FormData): Promise<TargetsState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  if (!nutritionFeatureEnabled()) return { error: "feature_off" };
  const userId = await signedInUserId();
  if (userId === null) return {};
  const gate = await allowedKeys();
  // Off or unreadable: nothing is written. A hand made request cannot create targets for a person who turned nutrition off
  if ("error" in gate) return { error: gate.error };
  const allowed = gate.keys;

  const supabase = await createClient();
  const profile = await supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle();
  if (profile.error) return { error: failure(profile.error) };
  const today = dayInTimeZone(profileTimeZone(profile.data));

  const fieldErrors: Record<string, TargetFieldError> = {};
  const validFrom = formData.get("validFrom");
  if (typeof validFrom !== "string" || !isCalendarDay(validFrom)) fieldErrors.validFrom = "date";
  else {
    const problem = targetDateProblem(validFrom, today);
    if (problem) fieldErrors.validFrom = problem === "past" ? "date_past" : "date_far";
  }

  const rows: { weekday: number | null; values: Record<TargetValueKey, number | null> }[] = [];
  const all = readValues(formData, "all_", allowed);
  Object.assign(fieldErrors, all.errors);
  if (hasValue(all.values)) rows.push({ weekday: null, values: all.values });

  for (let index = 0; index < MAX_WEEKDAY_ROWS; index += 1) {
    const prefix = `day_${index}_`;
    const read = readValues(formData, prefix, allowed);
    Object.assign(fieldErrors, read.errors);
    const rawWeekday = formData.get(`${prefix}weekday`);
    const weekday = typeof rawWeekday === "string" && rawWeekday !== "" ? Number(rawWeekday) : null;
    // A row with nothing typed and no weekday is an unused extra row of the form
    if (weekday === null && !hasValue(read.values) && Object.keys(read.errors).length === 0) continue;
    if (weekday === null || !Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
      fieldErrors[`${prefix}weekday`] = "weekday_required";
      continue;
    }
    if (!hasValue(read.values) && Object.keys(read.errors).length === 0) {
      fieldErrors[`${prefix}form`] = "empty";
      continue;
    }
    if (rows.some((row) => row.weekday === weekday)) fieldErrors[`${prefix}weekday`] = "duplicate_weekday";
    rows.push({ weekday, values: read.values });
  }

  if (Object.keys(fieldErrors).length === 0 && rows.length === 0) fieldErrors.form = "empty";
  if (Object.keys(fieldErrors).length > 0) return { error: "invalid_input", fieldErrors };

  // The backstop: the same rules as the database, from the one schema of packages/shared
  const parsed = targetGroupInputSchema.safeParse({ validFrom, rows });
  if (!parsed.success) return { error: "invalid_input", fieldErrors: { form: "empty" } };

  // A new group never joins an existing one: the unique indexes only collide on the SAME weekday, so a group with other weekdays would sit beside
  // the rows of the group of that day and silently change it. Ids only, no value column is read. A race that slips through is the 23505 below
  const existing = await supabase.from("nutrition_targets").select("id").eq("user_id", userId).eq("valid_from", parsed.data.validFrom).limit(1);
  if (existing.error) return { error: failure(existing.error) };
  if (existing.data && existing.data.length > 0) return { error: "invalid_input", fieldErrors: { validFrom: "duplicate_group" } };

  const inserted = await supabase.from("nutrition_targets").insert(
    parsed.data.rows.map((row) => ({ user_id: userId, valid_from: parsed.data.validFrom, weekday: row.weekday, source: "manual", ...targetValuesToColumns(row.values) })),
  );
  if (inserted.error) {
    // 23505: a group of that day was saved at the same moment. 42501: the policy refused the day (a clock or a time zone that moved), so it is a past day
    if (inserted.error.code === "23505") return { error: "invalid_input", fieldErrors: { validFrom: "duplicate_group" } };
    if (inserted.error.code === "42501") return { error: "invalid_input", fieldErrors: { validFrom: "date_past" } };
    return { error: failure(inserted.error) };
  }

  redirect({ href: "/app/nutrition/targets?saved=1", locale: await getLocale() });
  return { saved: true };
}

/**
 * Edits the values of ONE saved row, by id, with an UPDATE (never an upsert: an upsert fires the cap trigger of the insert and a person at the
 * cap could not edit). Only the visible columns are written, so a hidden value is neither read nor changed. The database lets the update through
 * only for a row that starts today or later and only for the value columns, so a past row, the owner, the day, the weekday and the source cannot change.
 */
export async function updateTargetAction(_previous: TargetsState, formData: FormData): Promise<TargetsState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  if (!nutritionFeatureEnabled()) return { error: "feature_off" };
  const id = idSchema.safeParse(formData.get("targetId"));
  if (!id.success) return { error: "invalid_input" };
  const userId = await signedInUserId();
  if (userId === null) return {};
  const gate = await allowedKeys();
  if ("error" in gate) return { error: gate.error };
  const allowed = gate.keys;

  const read = readValues(formData, "", allowed);
  if (Object.keys(read.errors).length > 0) return { error: "invalid_input", fieldErrors: read.errors };
  if (!hasValue(read.values)) return { error: "invalid_input", fieldErrors: { form: "empty" } };
  // The same schema as a new row, with the hidden values null: it only checks what is written
  if (!targetValuesSchema.safeParse(read.values).success) return { error: "invalid_input", fieldErrors: { form: "empty" } };

  const columns: Record<string, number | null> = {};
  for (const key of allowed) columns[TARGET_COLUMN[key]] = read.values[key];

  const supabase = await createClient();
  const updated = await supabase.from("nutrition_targets").update(columns).eq("id", id.data).eq("user_id", userId).select("id");
  if (updated.error) return { error: failure(updated.error) };
  // Row level security hides a row that is not yours or a past one instead of failing, so no row back means no change
  if (!updated.data || updated.data.length !== 1) return { error: "not_editable" };

  redirect({ href: "/app/nutrition/targets?saved=1", locale: await getLocale() });
  return { saved: true };
}

/** Removes one row of targets. It is allowed outside any window, the data is the person's (ADR 0030). The owner is the session */
export async function deleteTargetAction(formData: FormData) {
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
  const to = removalHrefs(mode, { ok: "/app/nutrition/targets?removed=1", fail: "/app/nutrition/targets?error=delete" });
  const id = idSchema.safeParse(formData.get("targetId"));
  if (!id.success) {
    redirect({ href: to.fail, locale });
    return;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.from("nutrition_targets").delete().eq("id", id.data).eq("user_id", userId).select("id");
  if (error || !data || data.length !== 1) {
    redirect({ href: to.fail, locale });
    return;
  }
  redirect({ href: to.ok, locale });
}
