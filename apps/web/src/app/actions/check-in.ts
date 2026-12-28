"use server";

import {
  bodyWeightRowSchema,
  buildCheckInRecord,
  checkInDayProblem,
  checkInFieldErrors,
  checkInInputSchema,
  dayInTimeZone,
  discomfortZones,
  isCalendarDay,
  isValidTimeZone,
  toKg,
  weeklyWeightInputSchema,
  weightUnitSchema,
  type CheckInField,
  type CheckInFieldError,
  type DiscomfortZone,
} from "@gym/shared";
import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { assertConsent, requireConsentForAction } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { isRateLimited } from "@/lib/write-limit";
import { isConfirmed } from "@/lib/confirmed";

export type CheckInState = {
  error?: "consent_required" | "invalid_input" | "save_failed" | "rate_limited" | "unavailable";
  fieldErrors?: Partial<Record<CheckInField, CheckInFieldError>>;
  saved?: boolean;
};

export type WeightState = {
  error?: "consent_required" | "invalid_input" | "out_of_range" | "save_failed" | "rate_limited" | "unavailable";
  saved?: boolean;
};

const idSchema = z.uuid();

/** An empty field means no answer. Something that is not text, such as a file, stays invalid. */
function toNullableNumber(value: FormDataEntryValue | null): number | null {
  if (value === null) return null;
  if (typeof value !== "string") return Number.NaN;
  return value.trim() === "" ? null : Number(value);
}

function toNullableText(value: FormDataEntryValue | null): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** The time zone of the profile when PostgreSQL and JavaScript know it, UTC otherwise */
function profileTimeZone(profile: { timezone?: unknown } | null): string {
  return typeof profile?.timezone === "string" && isValidTimeZone(profile.timezone) ? profile.timezone : "UTC";
}

function failure(error: { code?: string | undefined }): NonNullable<CheckInState["error"]> {
  if (isRateLimited(error)) return "rate_limited";
  return error.code === undefined || error.code.startsWith("5") ? "unavailable" : "save_failed";
}

/** One select per zone, empty means no discomfort there. A value that is not a number is kept so it is rejected. */
function readDiscomforts(formData: FormData): { zone: DiscomfortZone; intensity: number }[] {
  const list: { zone: DiscomfortZone; intensity: number }[] = [];
  for (const zone of discomfortZones) {
    const intensity = toNullableNumber(formData.get(`discomfort_${zone}`));
    if (intensity !== null) list.push({ zone, intensity });
  }
  return list;
}

/**
 * Saves the check-in of the chosen day in one call to the database function `save_check_in`, a single transaction
 * that runs as the signed in person. The day comes from the form but is only accepted from today back to 14 days
 * before it, today being the date in the time zone of the profile (UTC when there is none). The database checks
 * the same window again, so a hand made request cannot skip it. A day that already has a check-in is edited by the
 * function, never duplicated. The owner is not an argument of the function, it is always the caller, and the
 * policies check every row.
 */
export async function saveCheckInAction(_previous: CheckInState, formData: FormData): Promise<CheckInState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }

  const profile = await supabase.from("profiles").select("timezone").eq("id", auth.user.id).maybeSingle();
  if (profile.error) return { error: failure(profile.error) };
  const today = dayInTimeZone(profileTimeZone(profile.data));

  const checkedOn = formData.get("checkedOn");
  if (typeof checkedOn !== "string" || !isCalendarDay(checkedOn)) return { error: "invalid_input", fieldErrors: { checkedOn: "invalid" } };
  const problem = checkInDayProblem(checkedOn, today);
  if (problem) return { error: "invalid_input", fieldErrors: { checkedOn: problem === "future" ? "day_future" : "day_too_old" } };

  const parsed = checkInInputSchema.safeParse({
    checkedOn,
    sleepHours: toNullableNumber(formData.get("sleepHours")),
    sleepQuality: toNullableNumber(formData.get("sleepQuality")),
    sessionEffort: toNullableNumber(formData.get("sessionEffort")),
    digestiveTolerance: toNullableNumber(formData.get("digestiveTolerance")),
    notes: toNullableText(formData.get("notes")),
    discomforts: readDiscomforts(formData),
  });
  if (!parsed.success) return { error: "invalid_input", fieldErrors: checkInFieldErrors(parsed.error.issues) };
  const input = parsed.data;
  const record = buildCheckInRecord(input);

  const saved = await supabase.rpc("save_check_in", {
    p_day: input.checkedOn,
    p_sleep_hours: record.sleep_hours,
    p_sleep_quality: record.sleep_quality,
    p_session_effort: record.session_effort,
    p_notes: record.notes,
    p_discomforts: input.discomforts,
    p_digestive_tolerance: record.digestive_tolerance,
  });
  if (saved.error) return { error: failure(saved.error) };
  if (!idSchema.safeParse(saved.data).success) return { error: "save_failed" };

  revalidatePath(`/${await getLocale()}/app/check-in`);
  return { saved: true };
}

/**
 * Saves the weekly weight of today (the date in the time zone of the profile) in `body_metrics`, in kg, whatever
 * unit the person typed it in. The weight is checked against the same 20 to 500 kg range as the database. If
 * today already has a manual weight it is replaced instead of adding a second one. The owner is the signed in
 * person and row level security checks it again.
 */
export async function saveWeeklyWeightAction(_previous: WeightState, formData: FormData): Promise<WeightState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const unit = weightUnitSchema.safeParse(formData.get("weightUnit"));
  const value = toNullableNumber(formData.get("weightValue"));
  if (!unit.success || value === null) return { error: "invalid_input" };
  const parsed = weeklyWeightInputSchema.safeParse({ value, unit: unit.data });
  // A number above zero that does not fit the range is a range problem, anything else is not a weight
  if (!parsed.success) return { error: Number.isFinite(value) && value > 0 ? "out_of_range" : "invalid_input" };

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }

  const profile = await supabase.from("profiles").select("timezone").eq("id", auth.user.id).maybeSingle();
  if (profile.error) return { error: failure(profile.error) };
  const measuredOn = dayInTimeZone(profileTimeZone(profile.data));
  const weightKg = toKg(parsed.data.value, parsed.data.unit);

  const existing = await supabase
    .from("body_metrics")
    .select("id, measured_on, weight_kg")
    .eq("user_id", auth.user.id)
    .eq("measured_on", measuredOn)
    .eq("source", "manual")
    .not("weight_kg", "is", null)
    .limit(1)
    .maybeSingle();
  if (existing.error) return { error: failure(existing.error) };

  const found = existing.data ? bodyWeightRowSchema.safeParse(existing.data) : null;
  if (existing.data && !found?.success) return { error: "save_failed" };
  const written = found?.success
    ? await supabase.from("body_metrics").update({ weight_kg: weightKg }).eq("id", found.data.id).eq("user_id", auth.user.id)
    : await supabase.from("body_metrics").insert({ user_id: auth.user.id, measured_on: measuredOn, weight_kg: weightKg, source: "manual" });
  if (written.error) return { error: written.error.code === "23514" ? "out_of_range" : failure(written.error) };

  revalidatePath(`/${await getLocale()}/app/check-in`);
  return { saved: true };
}

export async function deleteCheckInAction(formData: FormData): Promise<void> {
  await requireConsentForAction();
  const checkInId = idSchema.safeParse(formData.get("checkInId"));
  if (!checkInId.success) return;

  const locale = await getLocale();
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale });
    return;
  }

  if (!isConfirmed(formData)) {
    redirect({ href: "/app/check-in?error=delete_failed", locale });
    return;
  }

  // Row level security only lets the owner remove it, for anyone else no row matches
  const { data, error } = await supabase.from("daily_check_ins").delete().eq("id", checkInId.data).eq("user_id", auth.user.id).select("id");
  if (error || !Array.isArray(data) || data.length !== 1) {
    redirect({ href: "/app/check-in?error=delete_failed", locale });
    return;
  }
  revalidatePath(`/${locale}/app/check-in`);
}
