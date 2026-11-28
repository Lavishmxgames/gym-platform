import {
  currentMaxes,
  isValidTimeZone,
  prescriptionSnapshotSchema,
  profileRowSchema,
  SNAPSHOT_COLUMNS,
  sortSnapshots,
  type WeightUnit,
} from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { FinishedWorkout } from "@/components/workout/finished-view";
import { Page } from "@/components/ui/page";
import { traceBlock } from "@/lib/block-trace";
import { buildFinishedView, CONTEXT_COLUMNS, contextSchema, type WorkoutContext } from "@/lib/finished-workout";
import { capitalize, formatDay, formatDayShortWithWeekday, formatTime } from "@/lib/format";
import { MAX_COLUMNS, MAX_WINDOW, correctionRows, maxRowSchema, mergeMaxRows } from "@/lib/maxes-data";
import { plannedWorkoutRowSchema, type PlannedWorkoutRow } from "@/lib/program-data";
import type { createClient } from "@/lib/supabase/server";
import { exerciseName, exerciseRowSchema, parseRows, setRowSchema, type WorkoutLogRow } from "@/lib/workout-data";
import { durationMinutes } from "@/lib/workout-history";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Most sets read for one workout. It depends on the default max_rows of PostgREST (1000): a lower setting would cut sooner without this guard knowing */
const SET_LIMIT = 1000;
const SET_COLUMNS = "id, exercise_id, workout_exercise_id, planned_line_id, measure, set_number, reps, load_kg, bar_kg, entered_value, entered_unit, rpe, load_rule, per_side";
const PLAN_COLUMNS =
  "id, weekday, title, kind, workout_sections(id, position, label, kind, duration_minutes, workout_exercises(id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds, tempo, notes, prescription_text, unit_text, equipment, bar_kg, group_label, group_position, group_rounds, group_rest_seconds))";

/**
 * The detail of a finished workout (issue 152): what was prescribed, as the database copied it when the workout ended, beside what was
 * performed, as it was recorded. Read only. The log is the own one (the page asked with `user_id`), and everything else hangs from its id.
 * The sets, the saved copy and the profile stop the page when they fail, because a screen without them would say something false. The routine
 * (its name, its week and its blocks) fails on its own: the exercises show as one list and a retry link says why. A profile that cannot be
 * read as a profile fails closed: no load and no bar weight, never a kilogram value for someone who may use pounds.
 */
export async function renderFinished({ supabase, userId, locale, log, error }: { supabase: Supabase; userId: string; locale: string; log: WorkoutLogRow; error?: string | undefined }) {
  const [setsResult, snapshotResult, profileResult, contextResult] = await Promise.all([
    supabase.from("set_logs").select(SET_COLUMNS).eq("workout_log_id", log.id).order("created_at").order("set_number").limit(SET_LIMIT),
    supabase.from("workout_log_prescriptions").select(SNAPSHOT_COLUMNS).eq("workout_log_id", log.id).order("line_order"),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", userId).maybeSingle(),
    log.workout_id ? supabase.from("workouts").select(CONTEXT_COLUMNS).eq("id", log.workout_id).maybeSingle() : Promise.resolve(null),
  ]);
  for (const result of [setsResult, snapshotResult, profileResult]) {
    if (result.error) throw new Error("workout unavailable");
  }
  // The API cuts a read at its max_rows (1000 by default in PostgREST and Supabase). Sets cut there would be missing from the performed box
  // and from the count while the screen said it was complete, so a read that reaches the limit stops the page like any failed read
  if ((setsResult.data?.length ?? 0) >= SET_LIMIT) throw new Error("workout unavailable");
  const sets = z.array(setRowSchema).parse(setsResult.data ?? []);
  const parsedSnapshots = z.array(prescriptionSnapshotSchema).safeParse(snapshotResult.data ?? []);
  if (!parsedSnapshots.success) throw new Error("workout snapshot unavailable");
  const snapshots = sortSnapshots(parsedSnapshots.data);
  const profile = profileRowSchema.safeParse(profileResult.data);
  const unit: WeightUnit | null = profile.success ? profile.data.weight_unit : null;
  const zone = profile.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : null;

  // The routine of the workout: its title, week and blocks. A missing row is a removed routine, an error or a bad shape is a failed block
  let context: WorkoutContext | null = null;
  let contextFailed = false;
  if (contextResult !== null) {
    if (contextResult.error) {
      traceBlock("finished-context", contextResult.error);
      contextFailed = true;
    } else if (contextResult.data !== null && contextResult.data !== undefined) {
      const parsed = contextSchema.safeParse(contextResult.data);
      if (parsed.success) context = parsed.data;
      else {
        traceBlock("finished-context", { code: "invalid_shape" });
        contextFailed = true;
      }
    }
  }

  // A workout with no saved copy is shown against the routine as it is now, with a note. The maxes only matter for a percent load, which
  // needs the unit: without a readable profile no load is shown at all
  let livePlan: PlannedWorkoutRow | null = null;
  let maxByExercise = new Map<string, { value_kg: number }>();
  if (snapshots.length === 0 && log.workout_id && !contextFailed && context !== null) {
    const planResult = await supabase.from("workouts").select(PLAN_COLUMNS).eq("id", log.workout_id).maybeSingle();
    const parsedPlan = planResult.error || planResult.data === null || planResult.data === undefined ? null : plannedWorkoutRowSchema.safeParse(planResult.data);
    if (planResult.error) traceBlock("finished-plan", planResult.error);
    else if (parsedPlan && !parsedPlan.success) traceBlock("finished-plan", { code: "invalid_shape" });
    if (planResult.error || (parsedPlan && !parsedPlan.success)) contextFailed = true;
    else if (parsedPlan?.success) livePlan = parsedPlan.data;
    const lineExercises = [...new Set((livePlan?.workout_sections ?? []).flatMap((section) => section.workout_exercises.map((line) => line.exercise_id)))];
    if (lineExercises.length > 0 && unit !== null) {
      const [maxesResult, correctionsResult] = await Promise.all([
        supabase
          .from("one_rep_maxes")
          .select(MAX_COLUMNS)
          .eq("user_id", userId)
          .in("exercise_id", lineExercises)
          .order("measured_on", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(MAX_WINDOW),
        correctionRows(supabase, userId, lineExercises),
      ]);
      if (maxesResult.error || correctionsResult.error) {
        traceBlock("finished-plan", maxesResult.error ?? correctionsResult.error);
        contextFailed = true;
        livePlan = null;
      } else {
        maxByExercise = currentMaxes(mergeMaxRows(parseRows(maxRowSchema, maxesResult.data), parseRows(maxRowSchema, correctionsResult.data)));
      }
    }
  }

  // The names of the exercises of this workout only, never the whole library
  const exerciseIds = [
    ...new Set([
      ...sets.map((set) => set.exercise_id),
      ...snapshots.map((snapshot) => snapshot.exercise_id),
      ...(livePlan?.workout_sections ?? []).flatMap((section) => section.workout_exercises.map((line) => line.exercise_id)),
    ]),
  ];
  const programId = context?.program_weeks?.programs?.id ?? null;
  const [exercisesResult, weeksResult] = await Promise.all([
    exerciseIds.length > 0
      ? supabase.from("exercises").select("id, slug, category, default_bar_id, equipment, default_load_rule, exercise_translations(locale, name)").in("id", exerciseIds).limit(1000)
      : Promise.resolve({ data: [], error: null }),
    programId ? supabase.from("program_weeks").select("id", { count: "exact", head: true }).eq("program_id", programId) : Promise.resolve({ count: null, error: null }),
  ]);
  if (exercisesResult.error) throw new Error("workout unavailable");
  const exercises = parseRows(exerciseRowSchema, exercisesResult.data);
  // The total of weeks is only a detail of the summary: without it the week is shown alone
  const weeks = weeksResult.error || weeksResult.count === null || weeksResult.count === undefined ? null : weeksResult.count;
  if (weeksResult.error) traceBlock("finished-weeks", weeksResult.error);

  const t = await getTranslations("Finished");
  const tp = await getTranslations("Programs");
  const view = buildFinishedView({
    log,
    unit,
    zone,
    snapshots,
    sets,
    context,
    contextFailed,
    weeks,
    livePlan,
    maxByExercise,
    exerciseName: (exerciseId) => {
      const row = exercises.find((exercise) => exercise.id === exerciseId);
      return row ? exerciseName(row, locale) : tp("unknownExercise");
    },
    exerciseLoad: (exerciseId) => exercises.find((exercise) => exercise.id === exerciseId),
    exerciseCategory: (exerciseId) => exercises.find((exercise) => exercise.id === exerciseId)?.category,
    format: {
      day: (day) => capitalize(formatDay(day, locale), locale),
      dayShort: (day) => capitalize(formatDayShortWithWeekday(day, locale), locale),
      time: (moment, timeZone) => formatTime(moment, locale, timeZone),
      minutes: durationMinutes,
    },
    t,
    tp,
  });

  return (
    <Page>
      <FinishedWorkout view={view} alert={error === "set_finished" ? t("setFinished") : null} intro={view.hasCopy ? t("intro", { day: view.summary.day }) : t("introNoCopy", { day: view.summary.day })} retryHref={`/app/log/${log.id}`} />
    </Page>
  );
}
