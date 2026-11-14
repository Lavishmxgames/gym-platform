import {
  buildImportPreview,
  defaultsForKeys,
  exerciseRefs,
  expandParsedImport,
  matchExercises,
  parseRoutineText,
  resolveExercises,
  type Decisions,
  type ImportIssue,
  type ImportLocale,
  type ImportPreview,
  type PlannedExercise,
  type ProgramImport,
  type ProgramPlan,
  type Resolution,
  type UnknownExercise,
} from "@gym/shared";
import type { CatalogEntry } from "@/lib/import-catalog";
import type { LineRow } from "@/lib/program-data";

// What the screen shows about a file before anything is saved. Runs in the browser: the text of the file never leaves the
// device until the person confirms, and nothing in it is executed or fetched.

export type Analysis =
  | { ok: false; errors: ImportIssue[]; truncated: number }
  | { ok: true; doc: ProgramImport; plan: ProgramPlan; unknown: UnknownExercise[]; matched: ReadonlyMap<string, string>; resolution: Resolution; preview: ImportPreview };

export function analyzeImport(text: string, locale: ImportLocale, catalog: readonly CatalogEntry[], decisions: Decisions, withOneRepMax: ReadonlySet<string>): Analysis {
  const parsed = parseRoutineText(text, locale);
  if (!parsed.ok) return { ok: false, errors: parsed.errors, truncated: parsed.truncated };

  const refs = exerciseRefs(parsed.doc);
  const { matched, unknown } = matchExercises(refs, catalog);
  const resolution = resolveExercises(unknown, matched, decisions, catalog);
  // What the file does not say comes from the matched exercise, the same rule the server uses when it saves (ADR 0028)
  const defaults = defaultsForKeys(resolution.ids, catalog);
  const preview = buildImportPreview(parsed.doc, {
    refs,
    creating: new Set(resolution.newExercises.map((item) => item.key)),
    ids: resolution.ids,
    withOneRepMax,
    defaults,
  });
  return { ok: true, doc: parsed.doc, plan: expandParsedImport(parsed.doc, defaults).plan, unknown, matched, resolution, preview };
}

/** A line of the plan in the shape of a stored line, so the preview reads exactly like the program page will. */
export function previewLineRow(line: PlannedExercise, id: string): LineRow {
  return {
    id,
    exercise_id: id,
    position: line.position,
    sets: line.sets,
    reps_min: line.repsMin,
    reps_max: line.repsMax,
    measure: line.measure ?? "reps",
    per_side: line.perSide ?? false,
    load_rule: line.loadRule ?? "total",
    load_type: line.loadType,
    percent_1rm: line.percent1rm,
    fixed_kg: line.fixedKg,
    target_rpe: line.targetRpe,
    rest_seconds: line.restSeconds,
    tempo: null,
    notes: line.notes ?? null,
    prescription_text: line.prescriptionText ?? null,
    unit_text: line.unitText ?? null,
    equipment: line.equipment ?? null,
    bar_kg: line.barKg ?? null,
  };
}
