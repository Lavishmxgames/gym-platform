import {
  arrangeGroups,
  compareLine,
  displayWeight,
  formatWeight,
  groupOf,
  isBackdatedLog,
  isValidTimeZone,
  maxesAsOf,
  planRounds,
  type ArrangedGroup,
  prescribedLoadInUnit,
  prescribedLoadKg,
  profileRowSchema,
  startFromLoggedLoad,
  takesNoLoad, usesExternalLoad,
  type LineComparison,
  type PerformedSet,
  type WeightUnit,
  formatDuration,
} from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { deleteSetAction } from "@/app/actions/workouts";
import { GroupCard, PositionTag } from "@/components/group-card";
import { SetForm, type PlannedLineOption } from "@/components/set-form";
import { BackLink } from "@/components/ui/back-link";
import { Card } from "@/components/ui/card";
import { FormMessage } from "@/components/ui/field";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { Section } from "@/components/ui/section";
import { summaryButtonClass, summaryLinkClass } from "@/components/ui/text-link";
import { distanceWeightOptional } from "@/lib/free-measure";
import { finishSummary } from "@/lib/finish-summary";
import { restAfterText } from "@/lib/group-text";
import { lastWeightKey, readLastWeights, type LastWeight } from "@/lib/last-weight";
import { isNote } from "@/lib/programs-view";
import { ConfirmRemove } from "@/components/confirm-remove";
import { DiscardWorkout } from "@/components/workout/discard-workout";
import { FinishWorkout } from "@/components/workout/finish-workout";
import { renderFinished } from "./finished-screen";
import { redirect } from "@/i18n/navigation";
import { formatDay, formatShortDay, weekdayName } from "@/lib/format";
import { MAX_COLUMNS, MAX_WINDOW, correctionRows, maxRowSchema, mergeMaxRows } from "@/lib/maxes-data";
import { equipmentText, prescriptionText, repsText } from "@/lib/prescription";
import { plannedWorkoutRowSchema, type LineRow, type PlannedWorkoutRow } from "@/lib/program-data";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import {
  SET_LIMIT,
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
  searchParams: Promise<{ error?: string; notice?: string }>;
};

/**
 * One workout: the sets so far and a form to add another. The id of the address is only a lookup key.
 * The workout is asked for with the own id of the person, a coach who can read a client through row level
 * security must not see it here as if it were theirs. A workout that is not the own one is simply not there.
 */
export default async function WorkoutPage({ params, searchParams }: Props) {
  const { locale, id } = await params;
  const { error, notice } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);

  // The log comes first: a finished workout is the History detail (issue 152) and reads what it needs on its own. Only an open workout is
  // logged here, with the forms below
  const logResult = await supabase.from("workout_logs").select("id, workout_id, performed_on, started_at, ended_at, notes").eq("id", id).eq("user_id", auth.user.id).maybeSingle();
  if (logResult.error) throw new Error("workout unavailable");
  const log = workoutLogRowSchema.safeParse(logResult.data);
  if (!log.success) notFound();
  if (log.data.ended_at !== null) return renderFinished({ supabase, userId: auth.user.id, locale, log: log.data, error });

  const [setsResult, exercisesResult, barsResult, profileResult] = await Promise.all([
    supabase
      .from("set_logs")
      .select("id, exercise_id, workout_exercise_id, planned_line_id, measure, set_number, reps, duration_seconds, load_kg, bar_kg, entered_value, entered_unit, rpe, load_rule")
      .eq("workout_log_id", id)
      .order("created_at")
      .order("set_number")
      .limit(SET_LIMIT),
    supabase.from("exercises").select("id, slug, category, default_bar_id, default_measure, equipment, default_load_rule, exercise_translations(locale, name)").order("slug").limit(1000),
    supabase.from("bars").select("id, name, weight_kg").order("weight_kg", { ascending: false }),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", auth.user.id).maybeSingle(),
  ]);

  // Any failed query is an outage. Showing "not found" or "no sets" would hide it, and an empty list of sets
  // invites the person to enter them again
  for (const result of [setsResult, exercisesResult, barsResult, profileResult]) {
    if (result.error) throw new Error("workout unavailable");
  }

  // A read that reaches the cap of the API may be cut, and a missing set invites the person to enter it again
  if ((setsResult.data?.length ?? 0) >= SET_LIMIT) throw new Error("workout unavailable");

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
      defaultMeasure: exercise.default_measure,
      equipment: exercise.equipment,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  const t = await getTranslations("Log");
  const tp = await getTranslations("Programs");
  const tg = await getTranslations("Groups");
  const tc = await getTranslations("ConfirmRemove");

  // The planned session of this workout, read from the program: it stays where it was prescribed and is never
  // copied into the performed rows. A program that was removed leaves a free workout

  let plan: PlannedWorkoutRow | null = null;
  let maxByExercise = new Map<string, { value_kg: number }>();
  if (log.data.workout_id) {
    const planResult = await supabase
      .from("workouts")
      .select(
        "id, weekday, title, kind, workout_sections(id, position, label, kind, duration_minutes, workout_exercises(id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds, tempo, notes, prescription_text, unit_text, equipment, bar_kg, group_label, group_position, group_rounds, group_rest_seconds))",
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
          .lte("measured_on", log.data.performed_on)
          .order("measured_on", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(MAX_WINDOW),
        correctionRows(supabase, auth.user.id, lineExercises),
      ]);
      if (maxesResult.error || correctionsResult.error) throw new Error("workout unavailable");
      // The maxes of the day of the log, the ones the saved copy will use when the workout is finished (issue 325)
      maxByExercise = maxesAsOf(mergeMaxRows(parseRows(maxRowSchema, maxesResult.data), parseRows(maxRowSchema, correctionsResult.data)), log.data.performed_on);
    }
  }
  const lineIds = new Set((plan?.workout_sections ?? []).flatMap((section) => section.workout_exercises.map((line) => line.id)));
  const plannedSets = new Map<string, SetRow[]>();
  for (const set of sets) {
    const lineOf = set.workout_exercise_id;
    if (lineOf && lineIds.has(lineOf)) {
      plannedSets.set(lineOf, [...(plannedSets.get(lineOf) ?? []), set]);
    }
  }
  // Sets that answer no line of the plan, shown the way a free workout shows them
  const freeSets = sets.filter((set) => {
    const lineOf = set.workout_exercise_id;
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

  const exerciseOf = (exerciseId: string) => exercises.find((row) => row.id === exerciseId);

  /** The number the next set of an exercise gets, by the rule of `addSetAction`: the largest one in the workout plus one */
  const nextNumberOf = (exerciseId: string) => Math.max(0, ...sets.filter((set) => set.exercise_id === exerciseId).map((set) => set.set_number)) + 1;

  /** `5`, `45 s` or `20 m`, with the weight when the set has one. A set without load is a bodyweight set, unless its exercise is loaded externally, or is a bike or a rope: then only the amount, with its unit */
  function setText(set: SetRow): string {
    const amount = set.reps === null ? "" : t(`measureValue.${set.measure}`, { value: set.reps });
    const value = set.duration_seconds != null ? `${amount} · ${formatDuration(set.duration_seconds)}` : amount;
    const exercise = exerciseOf(set.exercise_id);
    if (set.load_kg === null && (usesExternalLoad(exercise, set.load_rule) || takesNoLoad(exercise, set.load_rule))) return set.reps !== null && set.measure === "reps" ? t("repsOnly", { value: set.reps }) : value;
    return `${value} × ${set.load_kg === null ? t("bodyweight") : weightText(set)}`;
  }

  /** Where the form starts from. The person confirms or changes it, nothing is stored until they send the set. */
  function lineOption(line: LineRow): PlannedLineOption {
    const maxKg = maxByExercise.get(line.exercise_id)?.value_kg ?? null;
    // The same rounding as the prescribed text, so the number that is confirmed is the number that was shown
    const suggested = prescribedLoadInUnit(line, maxKg, unit);
    const exercise = exerciseOf(line.exercise_id);
    const usualBarId = line.load_rule === "total" && line.load_type !== "bodyweight" ? (exercise?.default_bar_id ?? "") : "";
    const last: LastWeight = lastWeights.get(lastWeightKey(lastKeyOf(line))) ?? { status: "unavailable" };
    const otherUnit = unit === "kg" ? "lb" : "kg";
    const start =
      last.status === "found"
        ? {
            ...startFromLoggedLoad(last.load, unit, bars, usualBarId),
            // Read from the stored load too, so a change of unit in the form never rounds a rounded number (issue 344)
            otherUnitWeight: startFromLoggedLoad(last.load, otherUnit, bars, usualBarId).weight,
            barIncluded: (last.load.barKg ?? 0) > 0,
            day: formatShortDay(last.day, locale),
          }
        : null;
    // A run of an effort line, issue 193. It starts empty, or a weight logged while the line required one would be saved unnoticed
    const unweightedDistance = line.load_type === "rpe" && distanceWeightOptional(exercise, line.measure);
    const weightOptional = line.load_type === "bodyweight" || line.load_rule === "added_to_bodyweight" || unweightedDistance;
    // A bodyweight line starts empty: an added weight of another day is only a reference. A line with no weight given on an external
    // load is stored as bodyweight too, and that one does start from the last weight (issue 315)
    const prefill = !unweightedDistance && (!weightOptional || usesExternalLoad(exercise, line.load_rule));
    return {
      id: line.id,
      exerciseId: line.exercise_id,
      name: nameOf(line.exercise_id),
      measure: line.measure,
      suggestedReps: line.reps_min ?? line.reps_max,
      suggestedWeight: suggested,
      weightOptional,
      // A form that starts from the last weight starts with the bar of that set too
      barId: suggested === null && prefill && start ? start.barId : usualBarId,
      lastWeight: start
        ? { status: "found", weight: start.weight, otherUnitWeight: start.otherUnitWeight, barIncluded: start.barIncluded, day: start.day, prefill }
        : last.status === "unavailable"
          ? { status: "unavailable" }
          : undefined,
    };
  }

  const errorKey = error === "delete_failed" || error === "finish_failed" || error === "discard_failed" || error === "discard_confirm" ? error : null;

  const hasPlan = plan !== null;
  type PlannedItem = { id: string; exerciseId: string; text: string; extra?: string; comparison: LineComparison; line: LineRow | null };
  type PlannedBlock = { id: string; label: string | null; items: PlannedItem[] };
  const performedOf = (done: SetRow[]) => done.map((set): PerformedSet => ({ reps: set.reps, load_kg: set.load_kg, measure: set.measure }));

  // The groups to show: the program as it is now, by section
  const blocks: PlannedBlock[] =
    plan === null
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
                  text: prescriptionText(line, exerciseOf(line.exercise_id), maxKg, unit, tp) || repsText(line) || t("noPrescription"),
                  extra: [equipmentText(line, unit, tp), line.notes].filter(Boolean).join(" · "),
                  comparison: compareLine(line, prescribedLoadKg(line, maxKg, unit), performedOf(plannedSets.get(line.id) ?? []), unit),
                  line,
                };
              }),
          }));

  // What the person last lifted for each line with a form, read from their performed sets only. A note inside a group has no form.
  // A failed read marks the line and does not stop the page
  const lastKeyOf = (line: LineRow) => ({ exerciseId: line.exercise_id, measure: line.measure, loadRule: line.load_rule, perSide: line.per_side });
  const formLines = blocks
    .flatMap((block) => arrangeGroups(block.items, (candidate) => (candidate.line ? groupOf(candidate.line) : null)))
    .flatMap((entry) => (entry.kind === "group" ? entry.items.filter((item) => item.line !== null && !isNote(item.line)) : [entry.item]))
    .flatMap((item) => (item.line === null ? [] : [item.line]));
  const lastWeights = await readLastWeights(supabase, auth.user.id, formLines.map(lastKeyOf), log.data.performed_on);

  /**
   * A group of exercises done back to back (issue 146): what is PRESCRIBED once, at the top (the exercises with their numbers), and then
   * the ROUNDS. A round is one set of each exercise in the order of the group, and the one rest comes after each round. A round shows the
   * sets that were performed in it (with their delete control, none hidden) and the next set to record. Sets beyond the rounds of the
   * plan show as extra rounds. The sets are the same rows of `set_logs`, linked to the line: a round is only a way of reading them.
   */
  const logId = log.data.id;
  const roundsOf = (entry: ArrangedGroup<PlannedItem>) =>
    planRounds(entry.items, entry.rounds, (item) => plannedSets.get(item.id) ?? [], (item) => item.line !== null && isNote(item.line));
  // The one filled save button of the page: the form of the next set in reading order, that is the first current line of a group or the first
  // plain line with planned sets left. With none left it is the one of the free exercise form. Every other form is outlined (ADR 0014)
  const pendingLine = (item: PlannedItem) =>
    item.line !== null && !isNote(item.line) && (item.comparison.remainingSets === null ? item.comparison.performedSets === 0 : item.comparison.remainingSets > 0);
  const filledLineId = blocks
    .flatMap((block) => arrangeGroups(block.items, (candidate) => (candidate.line ? groupOf(candidate.line) : null)))
    .flatMap((entry) => {
      if (entry.kind !== "group") return pendingLine(entry.item) ? [entry.item.id] : [];
      const rounds = roundsOf(entry);
      const current = rounds.current;
      const cells = current === null ? [] : rounds.rounds.filter((round) => round.number === current.round).flatMap((round) => round.cells);
      return cells.filter((cell) => cell.position === current?.position && cell.state === "next" && cell.item.line !== null).map((cell) => cell.item.id);
    })[0];
  const hasCurrentForm = filledLineId !== undefined;
  function renderGroup(entry: ArrangedGroup<PlannedItem>) {
    const rounds = roundsOf(entry);
    const afterRound = restAfterText(tg, entry.restSeconds);
    return (
      <li key={`group-${entry.items[0]!.id}`}>
        <GroupCard group={entry}>
          <div className="flex flex-col gap-3 px-2 pb-2">
            <dl className="flex flex-col gap-1 rounded-2xl bg-surface p-3 text-sm">
              <dt className="text-sm text-muted">{t("prescribed")}</dt>
              {entry.items.map((item, index) => (
                <dd key={item.id} className="flex flex-wrap items-center gap-x-2">
                  <PositionTag label={entry.label} position={index + 1} />
                  <span className="font-medium">{nameOf(item.exerciseId)}</span>
                  <span>{item.text}</span>
                  {item.extra ? <span className="text-sm text-muted">{item.extra}</span> : null}
                </dd>
              ))}
            </dl>
            <p id={`performed-${entry.items[0]!.id}`} className="text-sm font-semibold">{t("performed")}</p>
            <ol aria-labelledby={`performed-${entry.items[0]!.id}`} className="flex flex-col gap-3">
              {rounds.rounds.map((round) => (
                <li key={round.number} className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
                  <p className="text-sm font-semibold">{round.extra ? tg("extraRound", { number: round.number }) : tg("round", { number: round.number })}</p>
                  <ul className="flex flex-col gap-2">
                    {round.cells.map((cell) => {
                      const item = cell.item;
                      const isCurrent = rounds.current?.round === round.number && rounds.current.position === cell.position;
                      const standing = cell.set ? item.comparison.sets[round.number - 1] : undefined;
                      return (
                        <li key={item.id} className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="flex flex-wrap items-center gap-x-2">
                              <PositionTag label={entry.label} position={cell.position} />
                              <span className="font-medium">{nameOf(item.exerciseId)}</span>
                              {cell.set ? (
                                <span>
                                  {cell.set.set_number}. {setText(cell.set)}
                                  {cell.set.rpe !== null ? ` · RPE ${cell.set.rpe}` : ""}
                                  {standing && standing.reps !== "unknown" ? ` · ${t("repsStanding", { standing: t(`standing.${standing.reps}`) })}` : ""}
                                  {standing && standing.load !== "unknown" ? ` · ${t("loadStanding", { standing: t(`standing.${standing.load}`) })}` : ""}
                                </span>
                              ) : (
                                <span className="text-muted">{cell.state === "text" ? item.text : cell.state === "next" ? tg("next") : tg("pending")}</span>
                              )}
                            </span>
                            {cell.set ? (
                              <ConfirmRemove
                                key={cell.set.id}
                                action={deleteSetAction}
                                fields={{ setId: cell.set.id, workoutLogId: logId }}
                                triggerLabel={t("delete")}
                                triggerName={t("deleteSetNamed", { number: cell.set.set_number, name: nameOf(item.exerciseId) })}
                                question={t("deleteSetQuestion", { number: cell.set.set_number, name: nameOf(item.exerciseId) })}
                                confirmLabel={tc("confirm")}
                                cancelLabel={tc("cancel")}
                                look="text"
                              />
                            ) : null}
                          </div>
                          {cell.state === "next" && item.line !== null ? (
                            <div role="group" aria-label={t("nextSetOf", { name: nameOf(item.exerciseId) })}>
                              <SetForm workoutLogId={logId} exercises={[]} bars={bars} unit={unit} line={lineOption(item.line)} nested={!isCurrent || item.id !== filledLineId} />
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  {!round.extra && afterRound ? <p className="text-sm text-muted">{afterRound}</p> : null}
                </li>
              ))}
            </ol>
          </div>
        </GroupCard>
      </li>
    );
  }

  const freeForm = <SetForm workoutLogId={log.data.id} exercises={options} bars={bars} unit={unit} nested={hasCurrentForm} />;

  // For the confirmation to finish: the sets of this workout and the exercise lines of the plan, free text notes left out
  const exerciseLineIds = plan === null ? null : plan.workout_sections.flatMap((section) => section.workout_exercises.filter((line) => !isNote(line)).map((line) => line.id));
  // The same control at the top and at the bottom, each with its own confirmation
  // A log dated before the day it was opened names its day next to the control and in the confirmation. Without a usable time zone
  // UTC decides, which at worst shows a true date that was not needed
  const zone = profile.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const pastDay = isBackdatedLog(log.data.performed_on, log.data.started_at, zone) ? formatDay(log.data.performed_on, locale) : null;
  const finish = <FinishWorkout logId={log.data.id} summary={finishSummary(sets, exerciseLineIds)} tone="light" pastDay={pastDay} />;

  return (
    <Page>
      <PageHeader title={formatDay(log.data.performed_on, locale)} intro={t("openStatus", { count: sets.length })} action={finish} />
      {notice === "resumed_other_day" ? (
        <p role="status" className="rounded-2xl border-2 border-royal bg-tint px-4 py-3 text-base font-semibold text-ink">
          {t("resumedOtherDay", { day: formatDay(log.data.performed_on, locale) })}
        </p>
      ) : null}
      {errorKey ? (
        <div role="alert">
          <FormMessage tone="error" size="base">
            {t(`errors.${errorKey}`)}
          </FormMessage>
        </div>
      ) : null}

      {hasPlan ? (
        <Section id="planned" title={t("plannedSession", { title: plan?.title ?? "" })} subtitle={[plan ? weekdayName(plan.weekday, locale) : "", t("plannedNote")].filter(Boolean).join(" · ")}>
          {blocks.map((group) => (
            <div key={group.id} className="flex flex-col gap-3">
              {group.label !== null ? <h3 className="text-card font-semibold text-ink">{group.label}</h3> : null}
              <ul className="flex flex-col gap-3">
                {arrangeGroups(group.items, (candidate) => (candidate.line ? groupOf(candidate.line) : null)).map((entry) => {
                  if (entry.kind === "group") return renderGroup(entry);
                  const item = entry.item;
                  const done = plannedSets.get(item.id) ?? [];
                  const comparison = item.comparison;
                  const setForm = item.line === null ? null : <SetForm workoutLogId={log.data.id} exercises={[]} bars={bars} unit={unit} line={lineOption(item.line)} nested={item.id !== filledLineId} />;
                  return (
                    <Card key={item.id} as="li" level="secondary">
                      <h4 className="text-row font-semibold text-ink [overflow-wrap:anywhere]">{nameOf(item.exerciseId)}</h4>
                      <dl className="flex flex-col gap-3 text-base">
                        <div>
                          <dt className="text-sm text-gray">{t("prescribed")}</dt>
                          <dd>{item.text}</dd>
                          {item.extra ? <dd className="text-sm text-gray">{item.extra}</dd> : null}
                        </div>
                        <div>
                          <dt className="text-sm text-gray">{t("performed")}</dt>
                          <dd>
                            {comparison.prescribedSets === null
                              ? t("setCount", { count: comparison.performedSets })
                              : t("progress", { done: comparison.performedSets, total: comparison.prescribedSets })}
                            {done.length > 0 ? (
                              <ol className="mt-1 flex flex-col">
                                {done.map((set, index) => {
                                  const standing = comparison.sets[index];
                                  return (
                                    <li key={set.id} className="flex items-center justify-between gap-2">
                                      <span className="min-w-0">
                                        {set.set_number}. {setText(set)}
                                        {set.rpe !== null ? ` · RPE ${set.rpe}` : ""}
                                        {standing && standing.reps !== "unknown" ? ` · ${t("repsStanding", { standing: t(`standing.${standing.reps}`) })}` : ""}
                                        {standing && standing.load !== "unknown" ? ` · ${t("loadStanding", { standing: t(`standing.${standing.load}`) })}` : ""}
                                      </span>
                                      <ConfirmRemove
                                        key={set.id}
                                        action={deleteSetAction}
                                        fields={{ setId: set.id, workoutLogId: log.data.id }}
                                        triggerLabel={t("delete")}
                                        triggerName={t("deleteSetNamed", { number: set.set_number, name: nameOf(item.exerciseId) })}
                                        question={t("deleteSetQuestion", { number: set.set_number, name: nameOf(item.exerciseId) })}
                                        confirmLabel={tc("confirm")}
                                        cancelLabel={tc("cancel")}
                                        look="text"
                                      />
                                    </li>
                                  );
                                })}
                              </ol>
                            ) : null}
                          </dd>
                        </div>
                      </dl>
                      {item.line === null ? null : isNote(item.line) ? (
                        // A free text line is an instruction more than a set to log: its form stays behind the link
                        <details>
                          <summary className={summaryLinkClass}>{t("addSetTo", { name: nameOf(item.exerciseId) })}</summary>
                          {setForm}
                        </details>
                      ) : (
                        <div role="group" aria-labelledby={`next-set-${item.id}`} className="flex flex-col gap-3 border-t border-gray/25 pt-4">
                          <p id={`next-set-${item.id}`} className="text-base font-semibold">
                            {t(comparison.remainingSets === 0 ? "extraSet" : "nextSet", { number: nextNumberOf(item.exerciseId) })}
                            <span className="sr-only">: {nameOf(item.exerciseId)}</span>
                          </p>
                          {setForm}
                        </div>
                      )}
                    </Card>
                  );
                })}
              </ul>
            </div>
          ))}
        </Section>
      ) : null}

      {freeSets.length === 0 ? (
        hasPlan ? null : <p className="text-base text-gray">{t("noSets")}</p>
      ) : (
        <div className="flex flex-col gap-4">
          {[...byExercise.entries()].map(([exerciseId, rows]) => (
            <Card key={exerciseId} as="section" level="secondary">
              <h2 className="text-row font-semibold text-ink [overflow-wrap:anywhere]">{nameOf(exerciseId)}</h2>
              <ol className="flex flex-col text-base">
                {rows.map((set) => (
                  <li key={set.id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0">
                      {set.set_number}. {setText(set)}
                      {set.bar_kg ? ` · ${t("withBar", { weight: formatWeight(displayWeight(set.bar_kg, unit), unit) })}` : ""}
                      {set.rpe !== null ? ` · RPE ${set.rpe}` : ""}
                    </span>
                    <ConfirmRemove
                      key={set.id}
                      action={deleteSetAction}
                      fields={{ setId: set.id, workoutLogId: log.data.id }}
                      triggerLabel={t("delete")}
                      triggerName={t("deleteSetNamed", { number: set.set_number, name: nameOf(exerciseId) })}
                      question={t("deleteSetQuestion", { number: set.set_number, name: nameOf(exerciseId) })}
                      confirmLabel={tc("confirm")}
                      cancelLabel={tc("cancel")}
                      look="text"
                    />
                  </li>
                ))}
              </ol>
            </Card>
          ))}
        </div>
      )}

      {/* With a plan, an exercise outside it is set apart and folded, so it is not taken for the way to log a set of the routine (issue 326) */}
      <section aria-labelledby={hasPlan ? "free-title" : undefined} className={hasPlan ? "flex flex-col gap-3 rounded-3xl border-2 border-dashed border-gray p-5" : "flex flex-col gap-3"}>
        {hasPlan ? (
          <>
            <h2 id="free-title" className="font-sans text-base text-gray">
              {t("extraExercise")}
            </h2>
            <details>
              <summary className={summaryButtonClass}>{t("extraExerciseOpen")}</summary>
              <div className="pt-5">{freeForm}</div>
            </details>
          </>
        ) : (
          freeForm
        )}
      </section>

      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
        {finish}
        <BackLink href="/app/log">{t("back")}</BackLink>
      </div>
      <DiscardWorkout logId={log.data.id} sets={sets.length} tone="light" />
    </Page>
  );
}
