import { comparisonSource, displayWeight, formatWeight, groupOf, isBackdatedLog, type GroupMember, type ComparisonSource, type ExerciseLoadSource, type PrescriptionSnapshot, type WeightUnit, formatDuration } from "@gym/shared";
import { z } from "zod";
import { prescribedBarInUnit, prescriptionParts, snapshotParts, type Translate } from "@/lib/prescription";
import type { LineRow, PlannedWorkoutRow } from "@/lib/program-data";
import type { SetRow } from "@/lib/workout-data";
import { summarizeSeries, type SeriesSummary } from "@/lib/workout-history";

// The finished workout detail (issue 152, proposal F). Prescribed and performed stay apart: the left box is the copy of the prescription saved
// when the workout ended (`workout_log_prescriptions`), the right box is the sets as they were recorded. Nothing here recomputes a load,
// and nothing sums kilograms, compares with another workout or scores the result. This file is pure: the page reads, this shapes.

/** The routine of the workout, as the context query read it. `sections` hold the ids of their lines, the order of the blocks */
export const contextSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  kind: z.string(),
  program_weeks: z
    .object({ week_number: z.number().int(), programs: z.object({ id: z.uuid(), name: z.string() }).nullable() })
    .nullable(),
  workout_sections: z.array(
    z.object({ id: z.uuid(), position: z.number().int(), label: z.string(), kind: z.string(), workout_exercises: z.array(z.object({ id: z.uuid() })) }),
  ),
});
export const CONTEXT_COLUMNS = "id, title, kind, program_weeks(week_number, programs(id, name)), workout_sections(id, position, label, kind, workout_exercises(id))";
export type WorkoutContext = z.infer<typeof contextSchema>;

export type NoteKind = "text" | "mobility" | "run";

/** What the left box says: the saved copy or today's routine, or why there is nothing to say */
export type PrescribedView =
  | { kind: "lift"; source: "saved" | "live"; amount: string | null; detail: string[]; equipment: string | null; bar: string | null; rest: string | null }
  | { kind: "none"; reason: "free" | "added" | "missing" };

export type PerformedSetView = { id: string; number: number; value: string; load: string | null; /** The bar weight recorded with the set, when the unit is known */ bar: string | null; rpe: string | null };

export type ExerciseItem = {
  kind: "lift";
  id: string;
  name: string;
  prescribed: PrescribedView;
  performed: { summary: string; sets: PerformedSetView[]; note: "total_bar" | "total" | "per_dumbbell" | "combined" | "added_to_bodyweight" | "sled" | null };
  /** The group of exercises done back to back the line was in (the saved copy, or the routine as it is now), or null */
  group?: GroupMember | null;
};
/** A free text line. Sets recorded against it (the open page offers Add set on every line) are never hidden: they show in a Performed box under the note */
export type NoteItem = { kind: "note"; id: string; note: NoteKind; name: string | null; text: string; performed: ExerciseItem["performed"] | null; group?: GroupMember | null };
export type BlockView = { id: string; number: number; label: string; items: (ExerciseItem | NoteItem)[]; exercises: number; notes: number };

export type SummaryView = {
  day: string;
  dayShort: string;
  year: string;
  minutes: number | null;
  times: { start: string; end: string } | null;
  series: SeriesSummary;
  routine: { kind: "routine"; name: string; week: number; weeks: number | null } | { kind: "none" } | { kind: "removed" } | { kind: "unavailable" };
};

export type FinishedView = {
  title: string;
  source: ComparisonSource;
  /** The copy of the prescription exists, so the screen says Prescribed is the saved copy */
  hasCopy: boolean;
  /** Finished before the copy existed: the left box shows today's routine and the screen says so */
  legacy: boolean;
  /** The routine changed after the workout: a line of the copy is gone or a set answers a line the copy lacks */
  changed: boolean;
  /** The routine, its week and its blocks could not be read: the blocks are one plain list */
  contextFailed: boolean;
  /** The profile could not be read: no load and no bar weight are shown, never a kilogram value */
  loadsHidden: boolean;
  note: string | null;
  summary: SummaryView;
  blocks: BlockView[];
};

export type FinishedInput = {
  log: { performed_on: string; started_at: string | null; ended_at: string | null; notes?: string | null | undefined; workout_id: string | null };
  /** Null when the profile could not be read */
  unit: WeightUnit | null;
  zone: string | null;
  snapshots: readonly PrescriptionSnapshot[];
  sets: readonly SetRow[];
  /** Null when there is no routine to read (a free workout, a removed routine) or it could not be read, see `contextFailed` */
  context: WorkoutContext | null;
  contextFailed: boolean;
  /** Total weeks of the routine, when known */
  weeks: number | null;
  /** The live plan of the session and the maxes of today, only read for a workout with no copy */
  livePlan: PlannedWorkoutRow | null;
  maxByExercise: ReadonlyMap<string, { value_kg: number }>;
  exerciseName: (exerciseId: string) => string;
  exerciseCategory: (exerciseId: string) => string | undefined;
  /** How the exercise is loaded as the library says today, only to word a line with no weight given (issue 315) */
  exerciseLoad: (exerciseId: string) => ExerciseLoadSource | undefined;
  /** Formatters of the language of the person */
  format: { day: (day: string) => string; dayShort: (day: string) => string; time: (moment: string, zone: string) => string; minutes: (start: string | null, end: string | null) => number | null };
  t: Translate;
  tp: Translate;
};

type Line = { id: string; exerciseId: string; sectionId: string | null; snapshot: PrescriptionSnapshot | null; live: LineRow | null };

const isNoteLine = (line: { sets: number | null; reps_min: number | null }) => line.sets === null && line.reps_min === null;

/** The set as it was recorded: `12 reps`, `45 s`, `20 m`. A load follows only when the unit is known. Never recomputed */
function performedSet(set: SetRow, unit: WeightUnit | null, t: Translate): PerformedSetView {
  const amount = set.reps === null ? "" : t(`performed.${set.measure}`, { value: set.reps });
  const value = set.duration_seconds != null ? `${amount} · ${formatDuration(set.duration_seconds)}` : amount;
  let load: string | null = null;
  if (unit !== null && set.load_kg !== null) {
    const entered = set.entered_value !== null && set.entered_unit !== null ? { value: set.entered_value, unit: set.entered_unit } : undefined;
    load = formatWeight(displayWeight(set.load_kg, unit, entered), unit);
  }
  const bar = unit !== null && set.bar_kg !== null && set.bar_kg > 0 ? t("performed.bar", { weight: formatWeight(prescribedBarInUnit(set.bar_kg, unit), unit) }) : null;
  return { id: set.id, number: set.set_number, value, load, bar, rpe: set.rpe === null ? null : t("performed.rpe", { rpe: set.rpe }) };
}

/** How the load of these sets was read, in words: the rule saved with the set, or the one of the line when the set has none. Null when no set has a load */
function loadNote(sets: readonly SetRow[], fallbackRule: string | null, barSaved: boolean): ExerciseItem["performed"]["note"] {
  const loaded = sets.filter((set) => set.load_kg !== null);
  const first = loaded[0];
  if (!first) return null;
  const rule = first.load_rule ?? fallbackRule ?? "total";
  if (rule === "total") return barSaved || loaded.some((set) => (set.bar_kg ?? 0) > 0) ? "total_bar" : "total";
  if (rule === "per_dumbbell" || rule === "combined" || rule === "added_to_bodyweight" || rule === "sled") return rule;
  return null;
}

function performedView(sets: readonly SetRow[], total: number | null, unit: WeightUnit | null, t: Translate, fallbackRule: string | null, barSaved: boolean): ExerciseItem["performed"] {
  const ordered = [...sets].sort((a, b) => a.set_number - b.set_number);
  const summary = ordered.length === 0 ? t("performed.none") : total !== null ? t("performed.setsOf", { done: ordered.length, total }) : t("performed.setsCount", { count: ordered.length });
  return { summary, sets: ordered.map((set) => performedSet(set, unit, t)), note: unit === null ? null : loadNote(ordered, fallbackRule, barSaved) };
}

export function buildFinishedView(input: FinishedInput): FinishedView {
  const { log, unit, snapshots, sets, context, t, tp } = input;
  const finished = log.ended_at !== null;
  const liveLineIds = (input.livePlan?.workout_sections ?? []).flatMap((section) => section.workout_exercises.map((line) => line.id));
  const sessionLineIds = context?.workout_sections.flatMap((section) => section.workout_exercises.map((line) => line.id)) ?? [];
  const source = comparisonSource({
    finished,
    snapshotLineIds: snapshots.map((snapshot) => snapshot.workout_exercise_id),
    liveLineIds: snapshots.length > 0 ? sessionLineIds : liveLineIds,
    performedLineIds: sets.flatMap((set) => (set.planned_line_id ? [set.planned_line_id] : [])),
  });
  const fromSnapshot = source === "snapshot" || source === "partial";
  const legacy = source === "legacy";
  const loadsHidden = unit === null;

  // The lines to show, in the order of the session: the saved copy, or the routine as it is now for a workout with no copy
  const sectionOfLine = new Map<string, string>();
  for (const section of context?.workout_sections ?? []) for (const line of section.workout_exercises) sectionOfLine.set(line.id, section.id);
  const lines: Line[] = fromSnapshot
    ? snapshots.map((snapshot) => ({ id: snapshot.workout_exercise_id, exerciseId: snapshot.exercise_id, sectionId: sectionOfLine.get(snapshot.workout_exercise_id) ?? null, snapshot, live: null }))
    : legacy
      ? [...(input.livePlan?.workout_sections ?? [])]
          .sort((a, b) => a.position - b.position)
          .flatMap((section) => [...section.workout_exercises].sort((a, b) => a.position - b.position).map((line): Line => ({ id: line.id, exerciseId: line.exercise_id, sectionId: section.id, snapshot: null, live: line })))
      : [];
  const lineIds = new Set(lines.map((line) => line.id));

  // A copy is matched through the copy of the line id, which a deleted line or routine does not clear. A routine as it is now through the live link
  const lineOf = (set: SetRow) => (fromSnapshot ? set.planned_line_id : set.workout_exercise_id);
  const setsOfLine = new Map<string, SetRow[]>();
  const extraSets: SetRow[] = [];
  for (const set of sets) {
    const target = lineOf(set);
    if (target && lineIds.has(target)) setsOfLine.set(target, [...(setsOfLine.get(target) ?? []), set]);
    else extraSets.push(set);
  }

  const noteKind = (line: Line): NoteKind => (context?.kind === "run" ? "run" : input.exerciseCategory(line.exerciseId) === "mobility" || sectionKind(line.sectionId) === "mobility" ? "mobility" : "text");
  const sectionKind = (sectionId: string | null) => [...(context?.workout_sections ?? []), ...(input.livePlan?.workout_sections ?? [])].find((section) => section.id === sectionId)?.kind;

  /** The sets recorded against a free text line, or null when there are none. Performed data is never dropped */
  const notePerformed = (done: SetRow[], rule: string): NoteItem["performed"] => (done.length === 0 ? null : performedView(done, null, unit, t, rule, false));

  function itemOf(line: Line): ExerciseItem | NoteItem {
    const done = setsOfLine.get(line.id) ?? [];
    if (line.snapshot) {
      const snapshot = line.snapshot;
      if (isNoteLine(snapshot)) {
        const text = [snapshot.prescription_text, snapshot.unit_text].filter(Boolean).join(" · ");
        return { kind: "note", id: line.id, note: noteKind(line), name: text ? input.exerciseName(line.exerciseId) : null, text: text || input.exerciseName(line.exerciseId), performed: notePerformed(done, snapshot.load_rule), group: groupOf(snapshot) };
      }
      const parts = snapshotParts(snapshot, input.exerciseLoad(line.exerciseId), unit ?? "kg", tp);
      // Without the unit no load and no bar weight, never a kilogram value for someone who may use pounds
      const detail = loadsHidden ? [snapshot.prescription_text, snapshot.unit_text].filter((text): text is string => Boolean(text)) : parts.detail;
      return {
        kind: "lift",
        id: line.id,
        name: input.exerciseName(line.exerciseId),
        prescribed: { kind: "lift", source: "saved", amount: parts.sets === null ? null : t("prescribed.amount", { sets: parts.sets, reps: parts.target }), detail, equipment: snapshot.equipment ?? null, bar: loadsHidden ? null : barText(snapshot.bar_kg, unit, t), rest: snapshot.rest_seconds != null ? t("prescribed.rest", { seconds: snapshot.rest_seconds }) : null },
        performed: performedView(done, snapshot.sets, unit, t, snapshot.load_rule, snapshot.bar_kg != null),
        group: groupOf(snapshot),
      };
    }
    const live = line.live!;
    if (isNoteLine(live)) {
      const text = live.prescription_text ?? live.notes ?? "";
      return { kind: "note", id: line.id, note: noteKind(line), name: text ? input.exerciseName(line.exerciseId) : null, text: text || input.exerciseName(line.exerciseId), performed: notePerformed(done, live.load_rule), group: groupOf(live) };
    }
    const parts = prescriptionParts(live, input.exerciseLoad(live.exercise_id), input.maxByExercise.get(live.exercise_id)?.value_kg ?? null, unit ?? "kg", tp);
    const detail = loadsHidden ? [live.prescription_text, live.unit_text].filter((text): text is string => Boolean(text)) : parts.detail;
    return {
      kind: "lift",
      id: line.id,
      name: input.exerciseName(line.exerciseId),
      prescribed: {
        kind: "lift",
        source: "live",
        amount: parts.sets === null ? null : t("prescribed.amount", { sets: parts.sets, reps: parts.target }),
        detail,
        equipment: live.equipment ?? null,
        bar: !loadsHidden && live.bar_kg != null ? barText(live.bar_kg, unit, t) : null,
        rest: live.rest_seconds !== null ? t("prescribed.rest", { seconds: live.rest_seconds }) : null,
      },
      performed: performedView(done, live.sets, unit, t, live.load_rule, live.bar_kg != null),
      group: groupOf(live),
    };
  }

  const lineItems = lines.map((line) => ({ line, item: itemOf(line) }));

  // Sets that answer no line: an exercise added by hand, or every exercise of a free workout. They have nothing prescribed to sit beside
  const extraByExercise = new Map<string, SetRow[]>();
  for (const set of extraSets) extraByExercise.set(set.exercise_id, [...(extraByExercise.get(set.exercise_id) ?? []), set]);
  const extraItems: ExerciseItem[] = [...extraByExercise.entries()].map(([exerciseId, rows]) => ({
    kind: "lift",
    id: `extra-${exerciseId}`,
    name: input.exerciseName(exerciseId),
    prescribed: { kind: "none", reason: lines.length > 0 ? "added" : source === "none" && log.workout_id === null ? "free" : "missing" },
    performed: performedView(rows, null, unit, t, null, false),
  }));

  // Blocks: the sections of the routine in their order, each with the lines it still holds. A line the routine no longer has goes last
  const blocks: Omit<BlockView, "number">[] = [];
  const push = (id: string, label: string, items: (ExerciseItem | NoteItem)[]) => {
    if (items.length > 0) blocks.push({ id, label, items, exercises: items.filter((item) => item.kind === "lift").length, notes: items.filter((item) => item.kind === "note").length });
  };
  const sections = context ? [...context.workout_sections].sort((a, b) => a.position - b.position) : null;
  if (sections === null) {
    push("all", t("blocks.fallback"), [...lineItems.map((entry) => entry.item), ...extraItems]);
  } else {
    for (const section of sections) push(section.id, section.label, lineItems.filter((entry) => entry.line.sectionId === section.id).map((entry) => entry.item));
    push("removed", t("blocks.removed"), lineItems.filter((entry) => entry.line.sectionId === null || !sections.some((section) => section.id === entry.line.sectionId)).map((entry) => entry.item));
    push("added", t("blocks.added"), extraItems);
  }

  const series: SeriesSummary = summarizeSeries(
    sets.map((set) => ({ planned_line_id: lineOf(set) })),
    fromSnapshot ? snapshots.map((snapshot) => ({ workout_exercise_id: snapshot.workout_exercise_id, sets: snapshot.sets })) : [],
  );

  const programName = context?.program_weeks?.programs?.name ?? null;
  const week = context?.program_weeks?.week_number ?? null;
  const routine: SummaryView["routine"] =
    context && programName !== null && week !== null
      ? { kind: "routine", name: programName, week, weeks: input.weeks }
      : context
        ? { kind: "unavailable" }
        : input.contextFailed
          ? { kind: "unavailable" }
          : log.workout_id === null && snapshots.length > 0
            ? { kind: "removed" }
            : { kind: "none" };

  // A past session logged afterwards (issue 325): when it was opened and finished says nothing about the workout, so no duration.
  // Without the zone of the person the day it was opened is unknown and nothing is judged
  const backdated = input.zone !== null && isBackdatedLog(log.performed_on, log.started_at, input.zone);
  const times = !backdated && input.zone && log.started_at && log.ended_at ? { start: input.format.time(log.started_at, input.zone), end: input.format.time(log.ended_at, input.zone) } : null;

  return {
    title: context?.title ?? (snapshots.length > 0 || log.workout_id !== null ? t("untitled") : t("freeTitle")),
    source,
    hasCopy: fromSnapshot,
    legacy,
    changed: source === "partial",
    contextFailed: input.contextFailed,
    loadsHidden,
    note: log.notes && log.notes.trim() !== "" ? log.notes : null,
    summary: { day: input.format.day(log.performed_on), dayShort: input.format.dayShort(log.performed_on), year: log.performed_on.slice(0, 4), minutes: backdated ? null : input.format.minutes(log.started_at, log.ended_at), times, series, routine },
    blocks: blocks.map((block, index) => ({ ...block, number: index + 1 })),
  };
}

function barText(barKg: number | null | undefined, unit: WeightUnit | null, t: Translate): string | null {
  if (barKg == null || unit === null) return null;
  return t("prescribed.bar", { weight: formatWeight(prescribedBarInUnit(barKg, unit), unit) });
}
