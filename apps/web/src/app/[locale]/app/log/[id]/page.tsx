import { compareLine, currentMaxes, displayWeight, formatWeight, prescribedLoadInUnit, prescribedLoadKg, profileRowSchema, type PerformedSet, type WeightUnit } from "@gym/shared";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { deleteSetAction, finishWorkoutAction } from "@/app/actions/workouts";
import { SetForm, type PlannedLineOption } from "@/components/set-form";
import { Link, redirect } from "@/i18n/navigation";
import { formatDay, weekdayName } from "@/lib/format";
import { maxRowSchema } from "@/lib/maxes-data";
import { prescriptionText, repsText } from "@/lib/prescription";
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
  setRequestLocale(locale);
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
      .select("id, exercise_id, workout_exercise_id, measure, set_number, reps, load_kg, bar_kg, entered_value, entered_unit, rpe")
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
  let plan: PlannedWorkoutRow | null = null;
  let maxByExercise = new Map<string, { value_kg: number }>();
  if (log.data.workout_id) {
    const planResult = await supabase
      .from("workouts")
      .select(
        "id, weekday, title, kind, workout_sections(id, position, label, kind, duration_minutes, workout_exercises(id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds, tempo, notes))",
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
      const maxesResult = await supabase
        .from("one_rep_maxes")
        .select("id, exercise_id, value_kg, entered_value, entered_unit, bar_id, measured_on, source, created_at")
        .eq("user_id", auth.user.id)
        .in("exercise_id", lineExercises)
        .order("measured_on", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(500);
      if (maxesResult.error) throw new Error("workout unavailable");
      maxByExercise = currentMaxes(parseRows(maxRowSchema, maxesResult.data));
    }
  }
  const lineIds = new Set((plan?.workout_sections ?? []).flatMap((section) => section.workout_exercises.map((line) => line.id)));
  const plannedSets = new Map<string, SetRow[]>();
  for (const set of sets) {
    if (set.workout_exercise_id && lineIds.has(set.workout_exercise_id)) {
      plannedSets.set(set.workout_exercise_id, [...(plannedSets.get(set.workout_exercise_id) ?? []), set]);
    }
  }
  // Sets that answer no line of the plan, shown the way a free workout shows them
  const freeSets = sets.filter((set) => !set.workout_exercise_id || !lineIds.has(set.workout_exercise_id));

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

  const finished = log.data.ended_at !== null;
  const errorKey = error === "delete_failed" || error === "finish_failed" ? error : null;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">{formatDay(log.data.performed_on, locale)}</h1>
      {finished ? <p className="text-sm text-neutral-600">{t("finishedNotice")}</p> : null}
      {errorKey ? <p className="text-sm text-red-700">{t(`errors.${errorKey}`)}</p> : null}


      {plan ? (
        <section aria-labelledby="planned-title" className="flex flex-col gap-4">
          <div>
            <h2 id="planned-title" className="text-lg font-medium">
              {t("plannedSession", { title: plan.title })}
            </h2>
            <p className="text-xs text-neutral-600">{weekdayName(plan.weekday, locale)}</p>
            <p className="text-xs text-neutral-600">{t("plannedNote")}</p>
          </div>
          {[...plan.workout_sections]
            .sort((a, b) => a.position - b.position)
            .map((section) => (
              <div key={section.id} className="flex flex-col gap-3">
                <h3 className="text-sm font-medium">{section.label}</h3>
                <ul className="flex flex-col gap-3">
                  {[...section.workout_exercises]
                    .sort((a, b) => a.position - b.position)
                    .map((line) => {
                      const done = plannedSets.get(line.id) ?? [];
                      const maxKg = maxByExercise.get(line.exercise_id)?.value_kg ?? null;
                      const comparison = compareLine(
                        line,
                        prescribedLoadKg(line, maxKg, unit),
                        done.map((set): PerformedSet => ({ reps: set.reps, load_kg: set.load_kg, measure: set.measure })),
                        unit,
                      );
                      return (
                        <li key={line.id} className="rounded border border-neutral-200 px-4 py-3">
                          <h4 className="font-medium">{nameOf(line.exercise_id)}</h4>
                          <dl className="mt-1 flex flex-col gap-1 text-sm">
                            <div>
                              <dt className="text-xs text-neutral-600">{t("prescribed")}</dt>
                              <dd>{prescriptionText(line, maxKg, unit, tp) || repsText(line) || t("noPrescription")}</dd>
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
                                            <button type="submit" className="min-h-11 px-2 text-xs underline" aria-label={t("deleteSetNamed", { number: set.set_number, name: nameOf(line.exercise_id) })}>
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
                          {finished ? null : (
                            <details className="mt-2">
                              <summary className="min-h-11 cursor-pointer py-2 text-sm underline">{t("addSetTo", { name: nameOf(line.exercise_id) })}</summary>
                              <SetForm workoutLogId={log.data.id} exercises={[]} bars={bars} unit={unit} line={lineOption(line)} />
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
        plan ? null : <p className="text-sm text-neutral-600">{t("noSets")}</p>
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
        <section aria-labelledby={plan ? "free-title" : undefined} className="flex flex-col gap-3">
          {plan ? (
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
            <button type="submit" className="rounded border border-neutral-300 px-4 py-2">
              {t("finish")}
            </button>
          </form>
        )}
        <Link href="/app/log" className="underline">
          {t("back")}
        </Link>
      </div>
    </main>
  );
}
