"use server";

import { buildSetRecord, dayInTimeZone, isValidTimeZone, setInputSchema } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

export type SetState = {
  error?: "invalid_input" | "weight_below_bar" | "workout_finished" | "save_failed" | "unavailable";
  saved?: boolean;
};

const idSchema = z.uuid();
const UNIQUE_VIOLATION = "23505";

/** Empty fields of a form arrive as empty text, a missing number must not turn into zero. */
function toNumber(value: FormDataEntryValue | null): number {
  if (typeof value !== "string" || value.trim() === "") return Number.NaN;
  return Number(value);
}

function toNullableNumber(value: FormDataEntryValue | null): number | null {
  if (value === null || (typeof value === "string" && value.trim() === "")) return null;
  return toNumber(value);
}

/** Empty means none. Something that is not text, such as a file, is not "none": it stays invalid. */
function toNullableText(value: FormDataEntryValue | null): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  return value.trim() === "" ? null : value;
}

/**
 * A rejected request and an outage are different things for the person. A missing code means the
 * request never reached the database.
 */
function failure(error: { code?: string | undefined }): NonNullable<SetState["error"]> {
  return error.code === undefined || error.code.startsWith("5") ? "unavailable" : "save_failed";
}

async function currentUser() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  return { supabase, user: error ? null : data.user };
}

/**
 * Starts a workout for today, in the time zone of the person, and opens it. A workout that is still open is
 * resumed instead of creating another, so tapping twice never leaves two.
 */
export async function startWorkoutAction(): Promise<void> {
  const locale = await getLocale();
  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale });
    return;
  }

  const open = await supabase
    .from("workout_logs")
    .select("id")
    .eq("user_id", user.id)
    .is("ended_at", null)
    .order("started_at", { ascending: false })
    .limit(1);
  const resumable = Array.isArray(open.data) ? (open.data[0] as { id?: string } | undefined) : undefined;
  if (!open.error && resumable?.id) {
    redirect({ href: `/app/log/${resumable.id}`, locale });
    return;
  }

  // Without the time zone the day could be wrong, so a failure here stops instead of guessing
  const { data: profile, error: profileError } = await supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
  if (profileError) {
    redirect({ href: "/app/log?error=start_failed", locale });
    return;
  }
  const timeZone = typeof profile?.timezone === "string" && isValidTimeZone(profile.timezone) ? profile.timezone : "UTC";

  const { data, error } = await supabase
    .from("workout_logs")
    .insert({ user_id: user.id, performed_on: dayInTimeZone(timeZone), started_at: new Date().toISOString() })
    .select("id")
    .single();

  if (error || !data) {
    redirect({ href: "/app/log?error=start_failed", locale });
    return;
  }
  redirect({ href: `/app/log/${data.id}`, locale });
}

/**
 * Adds a set to a workout. The weight of the bar is read from the database and never taken from the
 * browser, and the owner is never sent: row level security derives it from the workout.
 * The number of the set is the largest one so far plus one, and the database refuses a repeated number.
 */
export async function addSetAction(_previous: SetState, formData: FormData): Promise<SetState> {
  const parsed = setInputSchema.safeParse({
    workoutLogId: formData.get("workoutLogId"),
    exerciseId: formData.get("exerciseId"),
    barId: toNullableText(formData.get("barId")),
    reps: toNumber(formData.get("reps")),
    weight: { value: toNumber(formData.get("weightValue")), unit: formData.get("weightUnit") },
    rpe: toNullableNumber(formData.get("rpe")),
  });
  if (!parsed.success) return { error: "invalid_input" };
  const input = parsed.data;

  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }

  // The workout must be the own one and still open. Others do not exist for this person
  const { data: workout, error: workoutError } = await supabase
    .from("workout_logs")
    .select("id, ended_at")
    .eq("id", input.workoutLogId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (workoutError) return { error: failure(workoutError) };
  if (!workout) return { error: "invalid_input" };
  if (workout.ended_at) return { error: "workout_finished" };

  let bar: { weightKg: number } | null = null;
  if (input.barId) {
    const { data, error } = await supabase.from("bars").select("id, weight_kg").eq("id", input.barId).maybeSingle();
    if (error) return { error: failure(error) };
    // A bar the person cannot see does not exist for them
    if (!data) return { error: "invalid_input" };
    bar = { weightKg: Number(data.weight_kg) };
  }

  async function nextNumber(): Promise<{ number: number } | { error: NonNullable<SetState["error"]> }> {
    const { data, error } = await supabase
      .from("set_logs")
      .select("set_number")
      .eq("workout_log_id", input.workoutLogId)
      .eq("exercise_id", input.exerciseId)
      .order("set_number", { ascending: false })
      .limit(1);
    if (error) return { error: failure(error) };
    const last = Array.isArray(data) ? (data[0] as { set_number?: number } | undefined)?.set_number : undefined;
    return { number: (last ?? 0) + 1 };
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const next = await nextNumber();
    if ("error" in next) return { error: next.error };

    const built = buildSetRecord(input, bar, next.number);
    if (!built.ok) return { error: built.error === "weight_below_bar" ? "weight_below_bar" : "invalid_input" };
    const { error } = await supabase.from("set_logs").insert(built.record);
    if (!error) {
      revalidatePath(`/${await getLocale()}/app/log/${input.workoutLogId}`);
      return { saved: true };
    }
    // Two sets sent at the same moment picked the same number: the loser looks again and tries once more
    if (error.code !== UNIQUE_VIOLATION || attempt === 1) return { error: failure(error) };
  }
  return { error: "save_failed" };
}

export async function deleteSetAction(formData: FormData): Promise<void> {
  const setId = idSchema.safeParse(formData.get("setId"));
  const logId = idSchema.safeParse(formData.get("workoutLogId"));
  if (!setId.success || !logId.success) return;

  const locale = await getLocale();
  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale });
    return;
  }

  // Row level security only lets the owner remove it, for anyone else no row matches
  const { data, error } = await supabase.from("set_logs").delete().eq("id", setId.data).select("id");
  if (error || !Array.isArray(data) || data.length !== 1) {
    redirect({ href: `/app/log/${logId.data}?error=delete_failed`, locale });
    return;
  }
  revalidatePath(`/${locale}/app/log/${logId.data}`);
}

/** Finishing sets the end once. A workout that is already finished keeps its first end. */
export async function finishWorkoutAction(formData: FormData): Promise<void> {
  const logId = idSchema.safeParse(formData.get("workoutLogId"));
  if (!logId.success) return;

  const locale = await getLocale();
  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale });
    return;
  }

  const { data, error } = await supabase
    .from("workout_logs")
    .update({ ended_at: new Date().toISOString() })
    .eq("id", logId.data)
    .eq("user_id", user.id)
    .is("ended_at", null)
    .select("id");
  if (error || !Array.isArray(data) || data.length !== 1) {
    redirect({ href: `/app/log/${logId.data}?error=finish_failed`, locale });
    return;
  }
  redirect({ href: "/app/log", locale });
}
