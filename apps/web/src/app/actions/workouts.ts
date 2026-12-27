"use server";

import { buildSetRecord, dayInTimeZone, hasIgnoredLogDay, isAllowedLogDay, isValidTimeZone, logDayChoiceSchema, setInputSchema } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { distanceWeightOptional } from "@/lib/free-measure";
import { redirect } from "@/i18n/navigation";
import { assertConsent, requireConsentForAction } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { isRateLimited } from "@/lib/write-limit";

export type StartError = "start_failed" | "open_workout" | "invalid_day" | "day_conflict";

/** The open workout of the person, if any. A person has one at a time, the database enforces it. */
async function findOpenWorkout(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const { data, error } = await supabase.from("workout_logs").select("id, workout_id, performed_on").eq("user_id", userId).is("ended_at", null).limit(1);
  if (error) return { error: true as const };
  const row = Array.isArray(data) ? (data[0] as { id?: string; workout_id?: string | null; performed_on?: string } | undefined) : undefined;
  return { error: false as const, open: row?.id ? { id: row.id, workoutId: row.workout_id ?? null, performedOn: row.performed_on } : null };
}

/** Today in the time zone of the person (UTC when it is not valid), or null when the profile cannot be read */
async function todayOfPerson(supabase: Awaited<ReturnType<typeof createClient>>, userId: string): Promise<string | null> {
  const { data, error } = await supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle();
  if (error) return null;
  return dayInTimeZone(typeof data?.timezone === "string" && isValidTimeZone(data.timezone) ? data.timezone : "UTC");
}

/**
 * Where an open log is resumed. When its day is not the one asked for, or the day asked for cannot be told, the log says so with its
 * date: the person must never think a new log with another day was started (a finished log cannot be deleted).
 */
function resumeHref(logId: string, performedOn: string | undefined, asked: string | null): string {
  return asked !== null && performedOn === asked ? `/app/log/${logId}` : `/app/log/${logId}?notice=resumed_other_day`;
}

export type SetState = {
  error?: "consent_required" | "invalid_input" | "weight_below_bar" | "plates_required" | "workout_finished" | "save_failed" | "rate_limited" | "unavailable";
  saved?: boolean;
};

const idSchema = z.uuid();
const lineSchema = z.object({
  id: z.uuid(),
  exercise_id: z.uuid(),
  measure: z.enum(["reps", "seconds", "meters"]),
  load_type: z.enum(["percent_1rm", "fixed_kg", "bodyweight", "rpe"]),
  load_rule: z.enum(["total", "per_dumbbell", "combined", "added_to_bodyweight", "sled"]),
  workout_sections: z.object({ workout_id: z.uuid() }),
});
const plannedStartSchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  // The start and the status limit a past day. A row without them reads as a draft: only today
  program_weeks: z.object({ programs: z.object({ user_id: z.uuid(), starts_on: z.string().nullable().default(null), status: z.string().default("draft") }) }),
});
const UNIQUE_VIOLATION = "23505";
const CHECK_VIOLATION = "23514";
/** Fixed prefix of the refusal of migration 0044: the day of the log is outside the limits */
const DAY_OUT_OF_WINDOW = /^performed_on_out_of_window/;
const ALREADY_FINISHED = "55000";
/**
 * Fixed prefix of the refusals of migrations 0034 (delete or move a set of a finished workout) and 0036 (add a set to one),
 * code 55000. Only the prefix is read, the rest of the database message is never shown
 */
const SET_OF_FINISHED = /^set_of_finished_workout/;

/** Empty fields of a form arrive as empty text, a missing number must not turn into zero. */
function toNumber(value: FormDataEntryValue | null): number {
  if (typeof value !== "string" || value.trim() === "") return Number.NaN;
  return Number(value);
}

function toNullableNumber(value: FormDataEntryValue | null): number | null {
  if (value === null || (typeof value === "string" && value.trim() === "")) return null;
  return toNumber(value);
}

/** A missing field means the total on the bar, the way forms behaved before the selector. Anything else goes to zod as it is. */
function toWeightMode(value: FormDataEntryValue | null): FormDataEntryValue | undefined {
  return value === null ? undefined : value;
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
  if (isRateLimited(error)) return "rate_limited";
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
  await requireConsentForAction();
  const locale = await getLocale();
  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale });
    return;
  }

  const open = await supabase
    .from("workout_logs")
    .select("id, performed_on")
    .eq("user_id", user.id)
    .is("ended_at", null)
    .order("started_at", { ascending: false })
    .limit(1);
  const resumable = Array.isArray(open.data) ? (open.data[0] as { id?: string; performed_on?: string } | undefined) : undefined;
  if (!open.error && resumable?.id) {
    redirect({ href: resumeHref(resumable.id, resumable.performed_on, await todayOfPerson(supabase, user.id)), locale });
    return;
  }

  // Without the time zone the day could be wrong, so a failure here stops instead of guessing
  const { data: profile, error: profileError } = await supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
  if (profileError) {
    redirect({ href: "/app/log?error=start_failed", locale });
    return;
  }
  const timeZone = typeof profile?.timezone === "string" && isValidTimeZone(profile.timezone) ? profile.timezone : "UTC";

  const today = dayInTimeZone(timeZone);

  const { data, error } = await supabase
    .from("workout_logs")
    .insert({ user_id: user.id, performed_on: today, started_at: new Date().toISOString() })
    .select("id")
    .single();

  if (error?.code === UNIQUE_VIOLATION) {
    // Another tap won the race and opened one already: continue with that one
    const found = await findOpenWorkout(supabase, user.id);
    if (!found.error && found.open) {
      redirect({ href: resumeHref(found.open.id, found.open.performedOn, today), locale });
      return;
    }
  }
  if (error || !data) {
    redirect({ href: "/app/log?error=start_failed", locale });
    return;
  }
  redirect({ href: `/app/log/${data.id}`, locale });
}

/**
 * Starts a workout from a session of a program of the person and opens it. The log keeps only the link to the
 * session, the prescription stays where it is and is read from there. A forged id of someone else's session
 * is not found for this person, and the database refuses the link too. Tapping twice resumes the same workout.
 * The log is dated today, in the time zone of the person, unless the form names another day (a past session,
 * issue 325): from the start of the routine to today, which the database enforces too (migration 0044).
 */
export async function startPlannedWorkoutAction(formData: FormData): Promise<void> {
  await requireConsentForAction();
  const workoutId = idSchema.safeParse(formData.get("workoutId"));
  if (!workoutId.success) return;
  const programId = idSchema.safeParse(formData.get("programId"));
  const back = (error: StartError, openId?: string) => {
    const query = `error=${error}${openId ? `&open=${openId}` : ""}`;
    // Back to the session the person pressed Start on, so they land where they were. Without a program there is only the log list
    return programId.success ? `/app/programs/${programId.data}/sessions/${workoutId.data}?${query}` : `/app/log?${query}`;
  };

  const locale = await getLocale();
  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale });
    return;
  }

  // The session must be of a program of the person, and be a gym session
  const { data: session, error: sessionError } = await supabase
    .from("workouts")
    .select("id, kind, program_weeks(programs(user_id, starts_on, status))")
    .eq("id", workoutId.data)
    .maybeSingle();
  const planned = plannedStartSchema.safeParse(session);
  if (sessionError || !planned.success || planned.data.kind !== "gym" || planned.data.program_weeks.programs.user_id !== user.id) {
    redirect({ href: back("start_failed"), locale });
    return;
  }

  const sameSession = await supabase
    .from("workout_logs")
    .select("id, performed_on")
    .eq("user_id", user.id)
    .eq("workout_id", workoutId.data)
    .is("ended_at", null)
    .order("started_at", { ascending: false })
    .limit(1);
  const resumable = Array.isArray(sameSession.data) ? (sameSession.data[0] as { id?: string; performed_on?: string } | undefined) : undefined;
  // The day the form asks for: null when it asks for something that is not one day
  const chosen = formData.has("day") || formData.has("otherDay") ? logDayChoiceSchema.safeParse({ day: formData.get("day"), otherDay: formData.get("otherDay") }) : null;
  if (!sameSession.error && resumable?.id) {
    const asked = chosen === null ? await todayOfPerson(supabase, user.id) : chosen.success ? chosen.data : null;
    redirect({ href: resumeHref(resumable.id, resumable.performed_on, asked), locale });
    return;
  }

  // Another workout is still open: finish it first instead of leaving two at once
  const anyOpen = await findOpenWorkout(supabase, user.id);
  if (anyOpen.error || anyOpen.open) {
    redirect({ href: anyOpen.error ? back("start_failed") : back("open_workout", anyOpen.open?.id), locale });
    return;
  }

  const { data: profile, error: profileError } = await supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
  if (profileError) {
    redirect({ href: back("start_failed"), locale });
    return;
  }
  const timeZone = typeof profile?.timezone === "string" && isValidTimeZone(profile.timezone) ? profile.timezone : "UTC";
  const today = dayInTimeZone(timeZone);

  // A date typed next to another choice is never dropped: the person is asked to say which day they mean
  if (hasIgnoredLogDay(formData.get("day"), formData.get("otherDay"))) {
    redirect({ href: back("day_conflict"), locale });
    return;
  }

  // Without a day field this is the plain start, dated today. With one, the chosen day must be allowed: nothing is replaced by today
  let performedOn = today;
  if (chosen !== null) {
    const routine = planned.data.program_weeks.programs;
    if (!chosen.success || !isAllowedLogDay(chosen.data, { startsOn: routine.starts_on, status: routine.status }, today)) {
      redirect({ href: back("invalid_day"), locale });
      return;
    }
    performedOn = chosen.data;
  }

  const { data, error } = await supabase
    .from("workout_logs")
    .insert({ user_id: user.id, workout_id: workoutId.data, performed_on: performedOn, started_at: new Date().toISOString() })
    .select("id")
    .single();
  // The database is the last word on the day (migration 0044). Only the prefix is read, its text is never shown
  if (error?.code === CHECK_VIOLATION && DAY_OUT_OF_WINDOW.test(error.message ?? "")) {
    redirect({ href: back("invalid_day"), locale });
    return;
  }
  if (error?.code === UNIQUE_VIOLATION) {
    // Two taps at the same moment: the same session continues, another one asks to finish the open workout first
    const found = await findOpenWorkout(supabase, user.id);
    if (!found.error && found.open) {
      redirect({ href: found.open.workoutId === workoutId.data ? resumeHref(found.open.id, found.open.performedOn, performedOn) : back("open_workout", found.open.id), locale });
      return;
    }
  }
  if (error || !data) {
    redirect({ href: back("start_failed"), locale });
    return;
  }
  redirect({ href: `/app/log/${data.id}`, locale });
}

/** Minutes and seconds as one time, null when both are empty. Anything else that does not make sense is NaN, which the schema refuses */
function toDuration(minutes: FormDataEntryValue | null, seconds: FormDataEntryValue | null): number | null {
  const m = toNullableNumber(minutes);
  const s = toNullableNumber(seconds);
  if (m === null && s === null) return null;
  const whole = (value: number, max: number) => Number.isInteger(value) && value >= 0 && value <= max;
  if (!whole(m ?? 0, 1440) || !whole(s ?? 0, 59)) return Number.NaN;
  return (m ?? 0) * 60 + (s ?? 0);
}

/**
 * Adds a set to a workout. The weight of the bar is read from the database and never taken from the
 * browser, and the owner is never sent: row level security derives it from the workout.
 * The number of the set is the largest one so far plus one, and the database refuses a repeated number.
 */
export async function addSetAction(_previous: SetState, formData: FormData): Promise<SetState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const weightValue = toNullableNumber(formData.get("weightValue"));
  const parsed = setInputSchema.safeParse({
    workoutLogId: formData.get("workoutLogId"),
    exerciseId: formData.get("exerciseId"),
    barId: toNullableText(formData.get("barId")),
    workoutExerciseId: toNullableText(formData.get("workoutExerciseId")),
    measure: formData.get("measure") ?? undefined,
    reps: toNumber(formData.get("reps")),
    durationSeconds: toDuration(formData.get("durationMinutes"), formData.get("durationSecs")),
    // An empty weight, or a zero, is a set without load. Only a bodyweight line, one added to the body weight, or a run of an effort line or of no line
    // allows it. Anything else is refused below
    weight: weightValue === null || weightValue === 0 ? null : { value: weightValue, unit: formData.get("weightUnit") },
    // Missing means the total on the bar, as before the selector. Anything else but the two modes is refused
    weightMode: toWeightMode(formData.get("weightMode")),
    rpe: toNullableNumber(formData.get("rpe")),
  });
  if (!parsed.success) return { error: "invalid_input" };
  const input = parsed.data;
  // Plates only with no plates on a free set: say what to do instead of a generic error
  // A distance may go without a weight, depending on the exercise, which is read below
  const freeWithoutWeight = input.weight === null && input.workoutExerciseId === null;
  if (freeWithoutWeight) {
    if (input.weightMode === "plates" && input.barId) return { error: "plates_required" };
    if (input.measure !== "meters") return { error: "invalid_input" };
  }

  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }

  // The workout must be the own one and still open. Others do not exist for this person
  const { data: workout, error: workoutError } = await supabase
    .from("workout_logs")
    .select("id, ended_at, workout_id")
    .eq("id", input.workoutLogId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (workoutError) return { error: failure(workoutError) };
  if (!workout) return { error: "invalid_input" };
  if (workout.ended_at) return { error: "workout_finished" };

  // A set without a weight that only the kind of exercise can allow, read below
  let weightDependsOnExercise = freeWithoutWeight;
  // A set linked to a prescription line must belong to the planned workout of this log, repeat its exercise and
  // its measure. The database refuses the same, this gives the person a clear answer first. The values of the
  // line are never copied, only the link
  if (input.workoutExerciseId) {
    if (!workout.workout_id) return { error: "invalid_input" };
    const { data: line, error: lineError } = await supabase
      .from("workout_exercises")
      .select("id, exercise_id, measure, load_type, load_rule, workout_sections(workout_id)")
      .eq("id", input.workoutExerciseId)
      .maybeSingle();
    if (lineError) return { error: failure(lineError) };
    const parsedLine = lineSchema.safeParse(line);
    if (
      !parsedLine.success ||
      parsedLine.data.workout_sections.workout_id !== workout.workout_id ||
      parsedLine.data.exercise_id !== input.exerciseId ||
      parsedLine.data.measure !== input.measure
    ) {
      return { error: "invalid_input" };
    }
    if (input.weight === null && parsedLine.data.load_type !== "bodyweight" && parsedLine.data.load_rule !== "added_to_bodyweight") {
      // A line that names a weight or a percent still needs one. An effort line may be a run
      if (parsedLine.data.load_type !== "rpe") return { error: "invalid_input" };
      weightDependsOnExercise = true;
    }
  }

  if (weightDependsOnExercise) {
    const { data: exercise, error } = await supabase.from("exercises").select("category, equipment").eq("id", input.exerciseId).maybeSingle();
    if (error) return { error: failure(error) };
    if (!distanceWeightOptional((exercise as { category: string; equipment: string | null } | null) ?? undefined, input.measure)) return { error: "invalid_input" };
  }

  let bar: { weightKg: number } | null = null;
  if (input.barId && input.weight !== null) {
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
    if (!built.ok) return { error: built.error === "weight_below_bar" || built.error === "plates_required" ? built.error : "invalid_input" };
    const { error } = await supabase.from("set_logs").insert(built.record);
    if (!error) {
      revalidatePath(`/${await getLocale()}/app/log/${input.workoutLogId}`);
      return { saved: true };
    }
    // The workout was finished between the read above and the insert (or the check was skipped): the database refuses with a fixed
    // prefix (0036) and the person gets the same safe message as the check of ended_at, never the text of the database
    if (error.code === ALREADY_FINISHED && SET_OF_FINISHED.test(error.message ?? "")) return { error: "workout_finished" };
    // Two sets sent at the same moment picked the same number: the loser looks again and tries once more
    if (error.code !== UNIQUE_VIOLATION || attempt === 1) return { error: failure(error) };
  }
  return { error: "save_failed" };
}

export async function deleteSetAction(formData: FormData): Promise<void> {
  await requireConsentForAction();
  const setId = idSchema.safeParse(formData.get("setId"));
  const logId = idSchema.safeParse(formData.get("workoutLogId"));
  if (!setId.success || !logId.success) return;

  const locale = await getLocale();
  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale });
    return;
  }

  // Row level security only lets the owner remove it, for anyone else no row matches. The database refuses a set of a FINISHED workout
  // (migration 0034, the history is read only), also for a direct call: that gets its own safe answer, nothing else of the error is shown
  const { data, error } = await supabase.from("set_logs").delete().eq("id", setId.data).select("id");
  if (error && SET_OF_FINISHED.test(error.message ?? "")) {
    redirect({ href: `/app/log/${logId.data}?error=set_finished`, locale });
    return;
  }
  if (error || !Array.isArray(data) || data.length !== 1) {
    redirect({ href: `/app/log/${logId.data}?error=delete_failed`, locale });
    return;
  }
  revalidatePath(`/${locale}/app/log/${logId.data}`);
}

/**
 * Finishing goes through `public.finish_workout`: in one transaction it ends the workout and saves the prescription
 * it was compared with (the lines of the session and the load computed with the 1RM of the day performed). The only
 * thing sent is the id of the workout, the database reads the program and the 1RM itself, so no number can be forged.
 * The owner is the signed in person, the end is the time of the database. A workout that is already finished keeps its
 * first end and its first snapshot, the function refuses a second finish and the action treats that as done.
 */
export async function finishWorkoutAction(formData: FormData): Promise<void> {
  await requireConsentForAction();
  const logId = idSchema.safeParse(formData.get("workoutLogId"));
  if (!logId.success) return;

  const locale = await getLocale();
  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale });
    return;
  }

  const finished = await supabase.rpc("finish_workout", { p_log: logId.data });
  // 55000 is a workout that is already finished (a second tap, or another tab): the first end and the first snapshot
  // stay as they were, and the person has what they wanted, so it is not an error. Since migration 0018 it means only
  // that: "could not be finished" has its own code (55006) and is an error here like any other
  const alreadyFinished = finished.error?.code === ALREADY_FINISHED;
  if (!alreadyFinished && (finished.error || typeof finished.data !== "string")) {
    redirect({ href: `/app/log/${logId.data}?error=finish_failed`, locale });
    return;
  }
  revalidatePath(`/${locale}/app/log/${logId.data}`);
  redirect({ href: "/app/log", locale });
}

/**
 * Discards a workout that is still open: the log is deleted and its sets go with it (ON DELETE CASCADE of
 * `set_logs.workout_log_id`, migration 0000). The owner may DELETE `workout_logs` only while it is open (policy
 * `workout_logs_delete`, tightened to `ended_at IS NULL` in migration 0034, proved against the real policies in
 * `packages/db/src/finished-sets-and-rest.test.ts`) and the cascade removes the sets and the saved prescription rows.
 * Only the own, open log is touched: the delete carries `id`, `user_id` and `ended_at IS NULL` besides row level
 * security, so a finished log, a missing one and someone else's end the same way and nothing tells them apart.
 * The sets are counted first. A log with sets is deleted only when the form carries exactly one `confirm` field with
 * the value `yes`, so a stale page can never remove sets with one tap. Without confirmation the sets are counted
 * again right before the delete. What is left is a window of milliseconds between that count and the delete, a known
 * limit accepted for the pilot: closing it needs a Postgres function that counts and deletes in one statement. Nothing about the discarded log is kept. The prescription of the program
 * is never read nor written here, and a finished log is never reachable.
 */
export async function discardWorkoutAction(formData: FormData): Promise<void> {
  await requireConsentForAction();
  const logId = idSchema.safeParse(formData.get("workoutLogId"));
  if (!logId.success) return;
  // One field with the exact value, anything else (no, a repeated field, a file) is not a confirmation
  const confirmValues = formData.getAll("confirm");
  const confirmed = confirmValues.length === 1 && confirmValues[0] === "yes";

  const locale = await getLocale();
  const { supabase, user } = await currentUser();
  if (!user) {
    redirect({ href: "/login", locale });
    return;
  }

  // The same neutral end for a missing, finished or foreign log: back to Today, no message, no hint
  const neutral = () => redirect({ href: "/app", locale });

  const found = await supabase.from("workout_logs").select("id").eq("id", logId.data).eq("user_id", user.id).is("ended_at", null).maybeSingle();
  if (found.error) {
    // An outage is not "nothing to discard": say so on the log, which the person can still open
    redirect({ href: `/app/log/${logId.data}?error=discard_failed`, locale });
    return;
  }
  if (!found.data) {
    neutral();
    return;
  }

  // From here on the log is the own open one, so the answers may name it
  const counted = await supabase.from("set_logs").select("id", { count: "exact", head: true }).eq("workout_log_id", logId.data);
  if (counted.error || typeof counted.count !== "number") {
    redirect({ href: `/app/log/${logId.data}?error=discard_failed`, locale });
    return;
  }
  if (counted.count > 0 && !confirmed) {
    redirect({ href: `/app/log/${logId.data}?error=discard_confirm`, locale });
    return;
  }

  if (!confirmed) {
    // A set may have been added since the first count (another tab): look again right before deleting
    const again = await supabase.from("set_logs").select("id", { count: "exact", head: true }).eq("workout_log_id", logId.data);
    if (again.error || again.count !== 0) {
      redirect({ href: `/app/log/${logId.data}?error=${again.error ? "discard_failed" : "discard_confirm"}`, locale });
      return;
    }
  }

  const removed = await supabase.from("workout_logs").delete().eq("id", logId.data).eq("user_id", user.id).is("ended_at", null).select("id");
  if (removed.error) {
    redirect({ href: `/app/log/${logId.data}?error=discard_failed`, locale });
    return;
  }

  // Today, the log list and the log, the routines and the session pages that show the open workout
  revalidatePath(`/${locale}/app`);
  revalidatePath(`/${locale}/app/log`);
  revalidatePath(`/${locale}/app/log/${logId.data}`);
  revalidatePath("/[locale]/app/programs", "page");
  revalidatePath("/[locale]/app/programs/[id]", "page");
  revalidatePath("/[locale]/app/programs/[id]/sessions/[workoutId]", "page");
  neutral();
}
