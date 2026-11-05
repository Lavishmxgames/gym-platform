"use server";

import {
  buildCheckInRecord,
  checkInFieldErrors,
  checkInInputSchema,
  dayInTimeZone,
  discomfortZones,
  isCalendarDay,
  isValidTimeZone,
  type CheckInField,
  type CheckInFieldError,
  type DiscomfortZone,
} from "@gym/shared";
import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

export type CheckInState = {
  error?: "invalid_input" | "save_failed" | "unavailable" | "day_changed";
  fieldErrors?: Partial<Record<CheckInField, CheckInFieldError>>;
  /** The day the server considers today, sent with day_changed so the form can offer to save under it */
  day?: string;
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

function failure(error: { code?: string | undefined }): NonNullable<CheckInState["error"]> {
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
 * Saves the check-in of today in one call to the database function `save_check_in`, a single transaction that
 * runs as the signed in person. The day is today in the time zone of the person, computed here and never read
 * from the form. The form only sends the day it showed, and if the day changed since (a form loaded at 23:59
 * and sent at 00:01) nothing is saved and the person is told, so an answer is never filed under the wrong day.
 * The owner is not an argument of the function, it is always the caller, and the policies check every row.
 */
export async function saveCheckInAction(_previous: CheckInState, formData: FormData): Promise<CheckInState> {
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }

  const profile = await supabase.from("profiles").select("timezone").eq("id", auth.user.id).maybeSingle();
  if (profile.error) return { error: failure(profile.error) };
  const timeZone = typeof profile.data?.timezone === "string" && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const day = dayInTimeZone(timeZone);

  const shownDay = formData.get("shownDay");
  if (typeof shownDay !== "string" || !isCalendarDay(shownDay)) return { error: "invalid_input" };
  if (shownDay !== day) return { error: "day_changed", day };

  const parsed = checkInInputSchema.safeParse({
    checkedOn: day,
    sleepHours: toNullableNumber(formData.get("sleepHours")),
    sleepQuality: toNullableNumber(formData.get("sleepQuality")),
    sessionEffort: toNullableNumber(formData.get("sessionEffort")),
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
  });
  if (saved.error) return { error: failure(saved.error) };
  if (!idSchema.safeParse(saved.data).success) return { error: "save_failed" };

  revalidatePath(`/${await getLocale()}/app/check-in`);
  return { saved: true };
}

export async function deleteCheckInAction(formData: FormData): Promise<void> {
  const checkInId = idSchema.safeParse(formData.get("checkInId"));
  if (!checkInId.success) return;

  const locale = await getLocale();
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale });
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
