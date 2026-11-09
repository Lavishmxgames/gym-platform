import {
  compareLine,
  compareSnapshot,
  comparisonSource,
  currentMaxes,
  displayWeight,
  formatWeight,
  prescribedLoadInUnit,
  prescribedLoadKg,
  prescriptionSnapshotSchema,
  profileRowSchema,
  SNAPSHOT_COLUMNS,
  sortSnapshots,
  type LineComparison,
  type PerformedSet,
  type PrescriptionSnapshot,
  type WeightUnit,
} from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { deleteSetAction, finishWorkoutAction } from "@/app/actions/workouts";
import { SetForm, type PlannedLineOption } from "@/components/set-form";
import { DiscardWorkout } from "@/components/workout/discard-workout";
import { Link, redirect } from "@/i18n/navigation";
import { formatDay, weekdayName } from "@/lib/format";
import { MAX_COLUMNS, MAX_WINDOW, correctionRows, maxRowSchema, mergeMaxRows } from "@/lib/maxes-data";
import { equipmentText, prescriptionText, repsText, snapshotText } from "@/lib/prescription";
import { plannedWorkoutRowSchema, type LineRow, type PlannedWorkoutRow } from "@/lib/program-data";
import { createClient } from "@/lib/supabase/server";
import {
  barRowSchema,
  exerciseName,
  exerciseRowSchema,
  parseRows,
  setRowSchema,
  workoutLogRowSchema,
  type SetRow,
} from "@/lib/workout-data";

type Props = {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ error?: string }>;
};

/**
 * One workout: the sets so far and a form to add another. The id of the address is only a lookup key.
 * The workout is asked for with the own id of the person, a coach who can read a client through row level
 * security must not see it here as if it were theirs. A workout that is not the own one is simply not there.
 */
export default async function WorkoutPage({ params, searchParams }: Props) {
  const { locale, id } = await params;
  const { error } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }

  const [logResult, setsResult, exercisesResult, barsResult, profileResult] = await Promise.all([
    supabase.from("workout_logs").select("id, workout_id, performed_on, started_at, ended_at").eq("id", id).eq("user_id", auth.user.id).maybeSingle(),
    supabase
      .from("set_logs")
      .select("id, exercise_id, workout_exercise_id, planned_line_id, measure, set_number, reps, load_kg, bar_kg, entered_value, entered_unit, rpe")
      .eq("workout_log_id", id)
      .order("created_at")
      .order("set_number"),
    supabase.from("exercises").select("id, slug, category, default_bar_id, exercise_translations(locale, name)").order("slug").limit(1000),
    supabase.from("bars").select("id, name, weight_kg").order("weight_kg", { ascending: false }),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", auth.user.id).maybeSingle(),
  ]);

  // Any failed query is an outage. Showing "not found" or "no sets" would hide it, and an empty list of sets
  // invites the person to enter them again
  for (const result of [logResult, setsResult, exercisesResult, barsResult, profileResult]) {
    if (result.error) throw new Error("workout unavailable");
  }

  const log = workoutLogRowSchema.safeParse(logResult.data);
  if (!log.success) notFound();

  const sets = parseRows(setRowSchema, setsResult.data);
  const exercises = parseRows(exerciseRowSchema, exercisesResult.data);
  const bars = parseRows(barRowSchema, barsResult.data).map((bar) => ({ id: bar.id, name: bar.name, weightKg: bar.weight_kg }));
  const profile = profileRowSchema.safeParse(profileResult.data);
  const unit: WeightUnit = profile.success ? profile.data.weight_unit : "kg";

  const options = exercises
    .map((exercise) => ({
      id: exercise.id,
      name: exerciseName(exercise, locale),
      category: exercise.category,
      defaultBarId: exercise.default_bar_id,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  const t = await getTranslations("Log");
  const tp = await getTranslations("Programs");

  // The planned session of this workout, read from the program: it stays where it was prescribed and is never
  // copied into the performed rows. A program that was removed leaves a free workout
  const finished = log.data.ended_at !== null;

  // A finished workout is compared with the prescription saved when it ended, not with the program as it is now.
  // Only the owner reads it (row level security), and an open workout never uses it
  let snapshots: PrescriptionSnapshot[] = [];
  if (finished) {
    const snapshotResult = await supabase.from("workout_log_prescriptions").select(SNAPSHOT_COLUMNS).eq("workout_log_id", log.data.id).order("line_order");
    if (snapshotResult.error) throw new Error("workout unavailable");
    const parsedSnapshots = z.array(prescriptionSnapshotSchema).safeParse(snapshotResult.data ?? []);
    if (!parsedSnapshots.success) throw new Error("workout snapshot unavailable");
    snapshots = sortSnapshots(parsedSnapshots.data);
  }

  // The ids of the lines the session has in the program now, to tell a snapshot that does not match it. A removed
  // program has none and the copy is all there is
  let liveSessionLineIds: string[] = [];
  if (finished && snapshots.length > 0 && log.data.workout_id) {
    const countResult = await supabase.from("workout_sections").select("id, workout_exercises(id)").eq("workout_id", log.data.workout_id);
    if (countResult.error) throw new Error("workout unavailable");
    const parsedCount = z.array(z.object({ id: z.uuid(), workout_exercises: z.array(z.object({ id: z.uuid() })) })).safeParse(countResult.data ?? []);
    if (!parsedCount.success) throw new Error("workout plan unavailable");
    liveSessionLineIds = parsedCount.data.flatMap((section) => section.workout_exercises.map((line) => line.id));
  }

  let plan: PlannedWorkoutRow | null = null;
  let maxByExercise = new Map<string, { value_kg: number }>();
  if (log.data.workout_id && snapshots.length === 0) {
    const planResult = await supabase
      .from("workouts")
      .select(
        "id, weekday, title, kind, workout_sections(id, position, label, kind, duration_minutes, workout_exercises(id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds, tempo, notes, prescription_text, unit_text, equipment, bar_kg))",
      )
      .eq("id", log.data.workout_id)
      .maybeSingle();
    if (planResult.error) throw new Error("workout unavailable");
    // No row is legitimate (a removed program, or a session this person cannot see) and shows a free workout.
    // A row that does not fit the schema is a change in the table, and must not pass as a free workout
    if (planResult.data !== null && planResult.data !== undefined) {
      const parsedPlan = plannedWorkoutRowSchema.safeParse(planResult.data);
      if (!parsedPlan.success) throw new Error("workout plan unavailable");
      plan = parsedPlan.data;
    }
    const lineExercises = [...new Set((plan?.workout_sections ?? []).flatMap((section) => section.workout_exercises.map((line) => line.exercise_id)))];
    if (lineExercises.length > 0) {
      const [maxesResult, correctionsResult] = await Promise.all([
        supabase
          .from("one_rep_maxes")
          .select(MAX_COLUMNS)
          .eq("user_id", auth.user.id)
          .in("exercise_id", lineExercises)
          .order("measured_on", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(MAX_WINDOW),
        correctionRows(supabase, auth.user.id, lineExercises),
      ]);
      if (maxesResult.error || correctionsResult.error) throw new Error("workout unavailable");
      maxByExercise = currentMaxes(mergeMaxRows(parseRows(maxRowSchema, maxesResult.data), parseRows(maxRowSchema, correctionsResult.data)));
    }
  }
  const livePlanLineIds = (plan?.workout_sections ?? []).flatMap((section) => section.workout_exercises.map((line) => line.id));
  const source = comparisonSource({
    finished,
    snapshotLineIds: snapshots.map((snapshot) => snapshot.workout_exercise_id),
    liveLineIds: snapshots.length > 0 ? liveSessionLineIds : livePlanLineIds,
    performedLineIds: sets.flatMap((set) => (set.planned_line_id ? [set.planned_line_id] : [])),
  });
  const fromSnapshot = source === "snapshot" || source === "partial";
  const lineIds = new Set(
    fromSnapshot
      ? snapshots.map((snapshot) => snapshot.workout_exercise_id)
      : (plan?.workout_sections ?? []).flatMap((section) => section.workout_exercises.map((line) => line.id)),
  );
  const plannedSets = new Map<string, SetRow[]>();
  for (const set of sets) {
    // A snapshot is matched through the copy of the line id, which a deleted line or program does not clear
    const lineOf = fromSnapshot ? set.planned_line_id : set.workout_exercise_id;
    if (lineOf && lineIds.has(lineOf)) {
      plannedSets.set(lineOf, [...(plannedSets.get(lineOf) ?? []), set]);
    }
  }
  // Sets that answer no line of the plan, shown the way a free workout shows them
  const freeSets = sets.filter((set) => {
    const lineOf = fromSnapshot ? set.planned_line_id : set.workout_exercise_id;
    return !lineOf || !lineIds.has(lineOf);
  });

  // Exercises in the order they were first done, sets in their own order
  const byExercise = new Map<string, SetRow[]>();
  for (const set of freeSets) byExercise.set(set.exercise_id, [...(byExercise.get(set.exercise_id) ?? []), set]);
  const nameOf = (exerciseId: string) => options.find((option) => option.id === exerciseId)?.name ?? t("unknownExercise");

  /** In the unit of the person, keeping the value they typed when it was typed in that same unit. */
  function weightText(set: SetRow): string {
    if (set.load_kg === null) return "";
    const entered = set.entered_value !== null && set.entered_unit !== null ? { value: set.entered_value, unit: set.entered_unit } : undefined;
    return formatWeight(displayWeight(set.load_kg, unit, entered), unit);
  }

  /** `5`, `45 s` or `20 m`, with the weight when the set has one. A set without load is a bodyweight set. */
  function setText(set: SetRow): string {
    const value = set.reps === null ? "" : t(`measureValue.${set.measure}`, { value: set.reps });
    return `${value} × ${set.load_kg === null ? t("bodyweight") : weightText(set)}`;
  }

  /** Where the form starts from. The person confirms or changes it, nothing is stored until they send the set. */
  function lineOption(line: LineRow): PlannedLineOption {
    const maxKg = maxByExercise.get(line.exercise_id)?.value_kg ?? null;
    // The same rounding as the prescribed text, so the number that is confirmed is the number that was shown
    const suggested = prescribedLoadInUnit(line, maxKg, unit);
    const exercise = exercises.find((row) => row.id === line.exercise_id);
    return {
      id: line.id,
      exerciseId: line.exercise_id,
      measure: line.measure,
      suggestedReps: line.reps_min ?? line.reps_max,
      suggestedWeight: suggested,
      weightOptional: line.load_type === "bodyweight" || line.load_rule === "added_to_bodyweight",
      barId: line.load_rule === "total" && line.load_type !== "bodyweight" ? (exercise?.default_bar_id ?? "") : "",
    };
  }

  const errorKey = error === "delete_failed" || error === "finish_failed" || error === "discard_failed" || error === "discard_confirm" ? error : null;

  const hasPlan = fromSnapshot || plan !== null;
  type PlannedItem = { id: string; exerciseId: string; text: string; extra?: string; comparison: LineComparison; line: LineRow | null };
  type PlannedGroup = { id: string; label: string | null; items: PlannedItem[] };
  const performedOf = (done: SetRow[]) => done.map((set): PerformedSet => ({ reps: set.reps, load_kg: set.load_kg, measure: set.measure }));

  // The groups to show: the saved prescription as one list, or the program as it is now by section
  const groups: PlannedGroup[] =
    fromSnapshot
      ? [
          {
            id: "saved",
            label: null,
            items: snapshots.map((snapshot) => ({
              id: snapshot.workout_exercise_id,
              exerciseId: snapshot.exercise_id,
              text: snapshotText(snapshot, unit, tp) || repsText(snapshot) || t("noPrescription"),
              // The equipment and the bar saved with the line, apart from what was performed
              extra: equipmentText(snapshot, unit, tp),
              comparison: compareSnapshot(snapshot, performedOf(plannedSets.get(snapshot.workout_exercise_id) ?? []), unit),
              line: null,
            })),
          },
        ]
      : source === "none" || plan === null
        ? []
        : [...plan.workout_sections]
            .sort((a, b) => a.position - b.position)
            .map((section) => ({
              id: section.id,
              label: section.label,
              items: [...section.workout_exercises]
                .sort((a, b) => a.position - b.position)
                .map((line) => {
                  const maxKg = maxByExercise.get(line.exercise_id)?.value_kg ?? null;
                  return {
                    id: line.id,
                    exerciseId: line.exercise_id,
                    text: prescriptionText(line, maxKg, unit, tp) || repsText(line) || t("noPrescription"),
                    extra: [equipmentText(line, unit, tp), line.notes].filter(Boolean).join(" · "),
                    comparison: compareLine(line, prescribedLoadKg(line, maxKg, unit), performedOf(plannedSets.get(line.id) ?? []), unit),
                    line,
                  };
                }),
            }));

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">{formatDay(log.data.performed_on, locale)}</h1>
      {finished ? <p className="text-sm text-neutral-600">{t("finishedNotice")}</p> : null}
      {errorKey ? <p className="text-sm text-red-800">{t(`errors.${errorKey}`)}</p> : null}


      {hasPlan ? (
        <section aria-labelledby="planned-title" className="flex flex-col gap-4">
          <div>
            <h2 id="planned-title" className="text-lg font-medium">
              {fromSnapshot ? t("savedSession") : t("plannedSession", { title: plan?.title ?? "" })}
            </h2>
            {plan && !fromSnapshot ? <p className="text-xs text-neutral-600">{weekdayName(plan.weekday, locale)}</p> : null}
            <p className="text-xs text-neutral-600">{fromSnapshot ? t("savedNote") : t("plannedNote")}</p>
            {source === "partial" ? <p className="text-xs text-neutral-700">{t("partialNote")}</p> : null}
            {source === "legacy" ? <p className="text-xs text-neutral-700">{t("legacyNote")}</p> : null}
          </div>
          {groups.map((group) => (
            <div key={group.id} className="flex flex-col gap-3">
              {group.label !== null ? <h3 className="text-sm font-medium">{group.label}</h3> : null}
              <ul className="flex flex-col gap-3">
                {group.items.map((item) => {
                  const done = plannedSets.get(item.id) ?? [];
                  const comparison = item.comparison;
                  return (
                    <li key={item.id} className="rounded border border-neutral-200 px-4 py-3">
                      <h4 className="font-medium">{nameOf(item.exerciseId)}</h4>
                      <dl className="mt-1 flex flex-col gap-1 text-sm">
                        <div>
                          <dt className="text-xs text-neutral-600">{t("prescribed")}</dt>
                          <dd>{item.text}</dd>
                          {item.extra ? <dd className="text-xs text-neutral-600">{item.extra}</dd> : null}
                        </div>
                        <div>
                          <dt className="text-xs text-neutral-600">{t("performed")}</dt>
                          <dd>
                            {comparison.prescribedSets === null
                              ? t("setCount", { count: comparison.performedSets })
                              : t("progress", { done: comparison.performedSets, total: comparison.prescribedSets })}
                            {done.length > 0 ? (
                              <ol className="mt-1 flex flex-col gap-1">
                                {done.map((set, index) => {
                                  const standing = comparison.sets[index];
                                  return (
                                    <li key={set.id} className="flex items-center justify-between gap-2">
                                      <span>
                                        {set.set_number}. {setText(set)}
                                        {set.rpe !== null ? ` · RPE ${set.rpe}` : ""}
                                        {standing && standing.reps !== "unknown" ? ` · ${t("repsStanding", { standing: t(`standing.${standing.reps}`) })}` : ""}
                                        {standing && standing.load !== "unknown" ? ` · ${t("loadStanding", { standing: t(`standing.${standing.load}`) })}` : ""}
                                      </span>
                                      <form action={deleteSetAction}>
                                        <input type="hidden" name="setId" value={set.id} />
                                        <input type="hidden" name="workoutLogId" value={log.data.id} />
                                        <button type="submit" className="min-h-11 px-2 text-xs underline" aria-label={t("deleteSetNamed", { number: set.set_number, name: nameOf(item.exerciseId) })}>
                                          {t("delete")}
                                        </button>
                                      </form>
                                    </li>
                                  );
                                })}
                              </ol>
                            ) : null}
                          </dd>
                        </div>
                      </dl>
                      {finished || item.line === null ? null : (
                        <details className="mt-2">
                          <summary className="min-h-11 cursor-pointer py-2 text-sm underline">{t("addSetTo", { name: nameOf(item.exerciseId) })}</summary>
                          <SetForm workoutLogId={log.data.id} exercises={[]} bars={bars} unit={unit} line={lineOption(item.line)} />
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      ) : null}

      {freeSets.length === 0 ? (
        hasPlan ? null : <p className="text-sm text-neutral-600">{t("noSets")}</p>
      ) : (
        <div className="flex flex-col gap-4">
          {[...byExercise.entries()].map(([exerciseId, rows]) => (
            <section key={exerciseId}>
              <h2 className="font-medium">{nameOf(exerciseId)}</h2>
              <ol className="mt-1 flex flex-col gap-1 text-sm">
                {rows.map((set) => (
                  <li key={set.id} className="flex items-center justify-between">
                    <span>
                      {set.set_number}. {setText(set)}
                      {set.bar_kg ? ` · ${t("withBar", { weight: formatWeight(displayWeight(set.bar_kg, unit), unit) })}` : ""}
                      {set.rpe !== null ? ` · RPE ${set.rpe}` : ""}
                    </span>
                    <form action={deleteSetAction}>
                      <input type="hidden" name="setId" value={set.id} />
                      <input type="hidden" name="workoutLogId" value={log.data.id} />
                      <button type="submit" className="min-h-11 px-2 text-xs underline" aria-label={t("deleteSetNamed", { number: set.set_number, name: nameOf(exerciseId) })}>
                        {t("delete")}
                      </button>
                    </form>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}

      {finished ? null : (
        <section aria-labelledby={hasPlan ? "free-title" : undefined} className="flex flex-col gap-3">
          {hasPlan ? (
            <h2 id="free-title" className="text-sm font-medium">
              {t("extraExercise")}
            </h2>
          ) : null}
          <SetForm workoutLogId={log.data.id} exercises={options} bars={bars} unit={unit} />
        </section>
      )}

      <div className="flex items-center gap-4 text-sm">
        {finished ? null : (
          <form action={finishWorkoutAction}>
            <input type="hidden" name="workoutLogId" value={log.data.id} />
            <button type="submit" className="min-h-11 rounded border border-neutral-500 px-4 py-2">
              {t("finish")}
            </button>
          </form>
        )}
        <Link href="/app/log" className="inline-flex min-h-11 items-center underline">
          {t("back")}
        </Link>
      </div>
      {finished ? null : <DiscardWorkout logId={log.data.id} sets={sets.length} tone="light" />}
    </main>
  );
}
