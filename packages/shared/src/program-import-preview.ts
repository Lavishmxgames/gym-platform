import type { DefaultsByKey } from "./exercise-defaults";
import type { PhaseKind, ProgramPlan, SectionKind, WorkoutKind } from "./program";
import type { ExerciseRef } from "./program-import-match";
import type { ProgramImport } from "./program-import";
import { expandParsedImport } from "./program-import";

// What an import will create, worked out before anything is saved. Pure: the screen shows it, the action saves nothing from it.

export type PreviewWarning =
  /** Percent lines whose exercise has no recorded 1RM, so the weight cannot be shown until it is recorded */
  | { code: "missing_one_rep_max"; names: string[] }
  /** Lines written only as free text: they are shown but have no sets and reps to log against */
  | { code: "text_only_lines"; count: number }
  /** Exercises that will be created as the person's own */
  | { code: "new_exercises"; count: number }
  /** A load above 100 percent of the 1RM */
  | { code: "percent_above_max"; percent: number }
  /** A week without any session */
  | { code: "empty_weeks"; weeks: number[] };

export type PreviewBlock = { label: string; kind: SectionKind; minutes: number | null; lines: number };
export type PreviewSession = { weekday: number; title: string; kind: WorkoutKind; weeks: number[] | null; blocks: PreviewBlock[] };

export type ImportPreview = {
  name: string;
  goal: string | null;
  weeks: number;
  phases: { name: string; kind: PhaseKind; firstWeek: number; lastWeek: number }[];
  totals: { sessions: number; lines: number; textOnlyLines: number };
  sessions: PreviewSession[];
  warnings: PreviewWarning[];
};

export type PreviewInput = {
  /** Exercises of the file with how they are used */
  refs: readonly ExerciseRef[];
  /** Keys that will be created as new exercises of the person */
  creating: ReadonlySet<string>;
  /** Library ids of the exercise each key resolves to, for those that already exist */
  ids: ReadonlyMap<string, string>;
  /** Library ids that have a recorded 1RM */
  withOneRepMax: ReadonlySet<string>;
  /** Defaults of the exercises the keys resolved to, for the lines the file does not fully say (ADR 0028) */
  defaults?: DefaultsByKey;
};

export function countPlan(plan: ProgramPlan): { sessions: number; lines: number; textOnlyLines: number } {
  let sessions = 0;
  let lines = 0;
  let textOnlyLines = 0;
  for (const week of plan.weeks) {
    sessions += week.workouts.length;
    for (const workout of week.workouts) {
      for (const section of workout.sections) {
        for (const line of section.exercises) {
          lines++;
          if (line.sets === null) textOnlyLines++;
        }
      }
    }
  }
  return { sessions, lines, textOnlyLines };
}

export function buildImportPreview(doc: ProgramImport, input: PreviewInput): ImportPreview {
  const { name, goal, plan } = expandParsedImport(doc, input.defaults);
  const totals = countPlan(plan);

  const warnings: PreviewWarning[] = [];
  const missing = input.refs.filter((ref) => ref.usesPercent && (input.creating.has(ref.key) || !input.withOneRepMax.has(input.ids.get(ref.key) ?? ""))).map((ref) => ref.label);
  if (missing.length > 0) warnings.push({ code: "missing_one_rep_max", names: missing });
  if (totals.textOnlyLines > 0) warnings.push({ code: "text_only_lines", count: totals.textOnlyLines });
  if (input.creating.size > 0) warnings.push({ code: "new_exercises", count: input.creating.size });

  let highest = 0;
  for (const week of plan.weeks) for (const workout of week.workouts) for (const section of workout.sections) for (const line of section.exercises) highest = Math.max(highest, line.percent1rm ?? 0);
  if (highest > 100) warnings.push({ code: "percent_above_max", percent: highest });

  const empty = plan.weeks.filter((week) => week.workouts.length === 0).map((week) => week.weekNumber);
  if (empty.length > 0) warnings.push({ code: "empty_weeks", weeks: empty });

  return {
    name,
    goal,
    weeks: doc.weeks,
    phases: plan.phases,
    totals,
    sessions: doc.sessions.map((session) => ({
      weekday: session.weekday,
      title: session.title,
      kind: session.kind,
      weeks: session.weeks ?? null,
      blocks: session.sections.map((section) => ({ label: section.label, kind: section.kind, minutes: section.durationMinutes ?? null, lines: section.exercises.length })),
    })),
    warnings,
  };
}
