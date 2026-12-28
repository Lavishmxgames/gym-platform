"use server";

import {
  buildCorrectionRecord,
  buildEstimatedMaxRecord,
  buildOneRepMaxRecord,
  dayInTimeZone,
  isValidTimeZone,
  oneRepMaxCorrectionSchema,
  oneRepMaxInputSchema,
  toKg,
  weightUnitSchema,
} from "@gym/shared";
import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { assertConsent, requireConsentForAction } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { isRateLimited } from "@/lib/write-limit";
import { isConfirmed } from "@/lib/confirmed";

export type MaxState = {
  error?: "consent_required" | "invalid_input" | "weight_below_bar" | "plates_required" | "future_date" | "not_estimable" | "not_found" | "already_corrected" | "out_of_range" | "save_failed" | "rate_limited" | "unavailable";
  saved?: boolean;
};

const idSchema = z.uuid();

function toNumber(value: FormDataEntryValue | null): number {
  if (typeof value !== "string" || value.trim() === "") return Number.NaN;
  return Number(value);
}

/** A missing field means the total on the bar, the way forms behaved before the selector. Anything else goes to zod as it is. */
function toWeightMode(value: FormDataEntryValue | null): FormDataEntryValue | undefined {
  return value === null ? undefined : value;
}

/** Empty means none. Something that is not text, such as a file, stays invalid. */
function toNullableText(value: FormDataEntryValue | null): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  return value.trim() === "" ? null : value;
}

function failure(error: { code?: string | undefined }): NonNullable<MaxState["error"]> {
  if (isRateLimited(error)) return "rate_limited";
  return error.code === undefined || error.code.startsWith("5") ? "unavailable" : "save_failed";
}

async function currentUser() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  return { supabase, user: error ? null : data.user };
}

/** Today in the time zone of the person. A maximum cannot be dated in the future. */
async function today(supabase: Awaited<ReturnType<typeof createClient>>, userId: string): Promise<{ day: string } | { error: "unavailable" }> {
  const { data, error } = await supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle();
  if (error) return { error: "unavailable" };
  const timeZone = typeof data?.timezone === "string" && isValidTimeZone(data.timezone) ? data.timezone : "UTC";
  return { day: dayInTimeZone(timeZone) };
}

/**
 * Records a maximum typed by hand or tested. The weight of the bar is read from the database, the owner is
 * the signed in person and row level security checks it again.
 */
export async function addMaxAction(_previous: MaxState, formData: FormData): Promise<MaxState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const parsed = oneRepMaxInputSchema.safeParse({
    exerciseId: formData.get("exerciseId"),
    barId: toNullableText(formData.get("barId")),
    weight: { value: toNumber(formData.get("weightValue")), unit: formData.get("weightUnit") },
    weightMode: toWeightMode(formData.get("weightMode")),
    measuredOn: formData.get("measuredOn"),
    source: formData.get("source"),
  });
  if (!parsed.success) {
    // Plates only with no plates and a bar: say what to do instead of a generic error
    const typed = toNumber(formData.get("weightValue"));
    const noPlates = !Number.isFinite(typed) || typed <= 0;
    return { error: formData.get("weightMode") === "plates" && idSchema.safeParse(formData.get("barId")).success && noPlates ? "plates_required" : "invalid_input" };
  }
  const input = parsed.data;

  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }

  const now = await today(supabase, user.id);
  if ("error" in now) return { error: now.error };
  if (input.measuredOn > now.day) return { error: "future_date" };

  let bar: { weightKg: number } | null = null;
  if (input.barId) {
    const { data, error } = await supabase.from("bars").select("id, weight_kg").eq("id", input.barId).maybeSingle();
    if (error) return { error: failure(error) };
    if (!data) return { error: "invalid_input" };
    bar = { weightKg: Number(data.weight_kg) };
  }

  const built = buildOneRepMaxRecord(input, bar);
  if (!built.ok) return { error: built.error === "weight_below_bar" || built.error === "plates_required" ? built.error : "invalid_input" };

  const { error } = await supabase.from("one_rep_maxes").insert({ user_id: user.id, ...built.record });
  if (error) return { error: failure(error) };

  revalidatePath(`/${await getLocale()}/app/maxes`);
  return { saved: true };
}

/** Saves the maximum estimated from a set, for example 100 kg for 5 reps. It is stored as an estimate. */
export async function saveEstimateAction(_previous: MaxState, formData: FormData): Promise<MaxState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const exerciseId = idSchema.safeParse(formData.get("exerciseId"));
  const unit = weightUnitSchema.safeParse(formData.get("weightUnit"));
  const value = toNumber(formData.get("weightValue"));
  const reps = toNumber(formData.get("reps"));
  if (!exerciseId.success || !unit.success || !Number.isFinite(value) || value <= 0 || value > 2000) {
    return { error: "invalid_input" };
  }

  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }

  const now = await today(supabase, user.id);
  if ("error" in now) return { error: now.error };

  const built = buildEstimatedMaxRecord({
    exerciseId: exerciseId.data,
    loadKg: toKg(value, unit.data),
    reps,
    measuredOn: now.day,
  });
  if (!built.ok) return { error: "not_estimable" };

  const { error } = await supabase.from("one_rep_maxes").insert({ user_id: user.id, ...built.record });
  if (error) return { error: failure(error) };

  revalidatePath(`/${await getLocale()}/app/maxes`);
  return { saved: true };
}

/**
 * Corrects a saved maximum without losing it: a NEW row that replaces the wrong one. The wrong row is never edited,
 * the history keeps both and only the correction is the current max. The exercise is read from the row that is
 * corrected, never from the form. The database refuses a row of another person, another exercise or a row that is
 * already corrected, this action reads first only to give a clear message.
 */
export async function correctMaxAction(_previous: MaxState, formData: FormData): Promise<MaxState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const correctsId = idSchema.safeParse(formData.get("correctsId"));
  if (!correctsId.success) return { error: "invalid_input" };

  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }

  const now = await today(supabase, user.id);
  if ("error" in now) return { error: now.error };

  const original = await supabase.from("one_rep_maxes").select("id, exercise_id").eq("id", correctsId.data).eq("user_id", user.id).maybeSingle();
  if (original.error) return { error: failure(original.error) };
  const exerciseId = idSchema.safeParse(original.data?.exercise_id);
  if (!original.data || !exerciseId.success) return { error: "not_found" };

  const replaced = await supabase.from("one_rep_maxes").select("id").eq("corrects_id", correctsId.data).eq("user_id", user.id).maybeSingle();
  if (replaced.error) return { error: failure(replaced.error) };
  if (replaced.data) return { error: "already_corrected" };

  const parsed = oneRepMaxCorrectionSchema.safeParse({
    exerciseId: exerciseId.data,
    correctsId: correctsId.data,
    barId: toNullableText(formData.get("barId")),
    weight: { value: toNumber(formData.get("weightValue")), unit: formData.get("weightUnit") },
    measuredOn: formData.get("measuredOn"),
    source: formData.get("source"),
  });
  if (!parsed.success) return { error: "invalid_input" };
  const input = parsed.data;
  if (input.measuredOn > now.day) return { error: "future_date" };

  let bar: { weightKg: number } | null = null;
  if (input.barId) {
    const { data, error } = await supabase.from("bars").select("id, weight_kg").eq("id", input.barId).maybeSingle();
    if (error) return { error: failure(error) };
    if (!data) return { error: "invalid_input" };
    bar = { weightKg: Number(data.weight_kg) };
  }

  const built = buildCorrectionRecord(input, bar);
  if (!built.ok) return { error: built.error === "weight_below_bar" ? "weight_below_bar" : "invalid_input" };

  const { error } = await supabase.from("one_rep_maxes").insert({ user_id: user.id, ...built.record });
  if (error) {
    // Someone else corrected it first, or the row is no longer theirs: say so instead of a generic failure
    if (error.code === "23505") return { error: "already_corrected" };
    if (error.code === "23503") return { error: "not_found" };
    if (error.code === "23514") return { error: "out_of_range" };
    return { error: failure(error) };
  }

  revalidatePath(`/${await getLocale()}/app/maxes`);
  return { saved: true };
}

export async function deleteMaxAction(formData: FormData): Promise<void> {
  await requireConsentForAction();
  const maxId = idSchema.safeParse(formData.get("maxId"));
  if (!maxId.success) return;

  const locale = await getLocale();
  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale });
    return;
  }

  if (!isConfirmed(formData)) {
    redirect({ href: "/app/maxes?error=delete_failed", locale });
    return;
  }

  // Row level security only lets the owner remove it, for anyone else no row matches
  const { data, error } = await supabase.from("one_rep_maxes").delete().eq("id", maxId.data).eq("user_id", user.id).select("id");
  if (error || !Array.isArray(data) || data.length !== 1) {
    redirect({ href: "/app/maxes?error=delete_failed", locale });
    return;
  }
  revalidatePath(`/${locale}/app/maxes`);
}
