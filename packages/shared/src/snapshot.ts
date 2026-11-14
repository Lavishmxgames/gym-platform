import { z } from "zod";
import { compareLine, type LineComparison, type PerformedSet } from "./planned";
import { loadRules, prescriptionMeasures } from "./program";
import { fromKg, roundTo, type WeightUnit } from "./weight";

// The prescription of a finished workout, as the database saved it when the workout was finished
// (`workout_log_prescriptions`). It is a copy of what the program said that day, so the comparison of a finished
// workout does not move when the program or the 1RM change. It never mixes with the performed sets: the two are
// only read side by side here.

const numeric = z.coerce.number();

/** One row of `workout_log_prescriptions`, checked on the way in. Kilograms are numbers, ids are UUIDs. */
export const prescriptionSnapshotSchema = z.object({
  workout_exercise_id: z.uuid(),
  exercise_id: z.uuid(),
  line_order: z.number().int(),
  sets: z.number().int().nullable(),
  reps_min: z.number().int().nullable(),
  reps_max: z.number().int().nullable(),
  measure: z.enum(prescriptionMeasures),
  per_side: z.boolean(),
  load_rule: z.enum(loadRules),
  load_type: z.enum(["percent_1rm", "fixed_kg", "bodyweight", "rpe"]),
  percent_1rm: numeric.nullable(),
  fixed_kg: numeric.nullable(),
  target_rpe: numeric.nullable(),
  one_rep_max_kg: numeric.nullable(),
  prescribed_load_kg: numeric.nullable(),
  // Copied with the line since migration 0029. Rows saved before, and rows of lines without them, hold null or nothing
  prescription_text: z.string().nullish(),
  unit_text: z.string().nullish(),
  equipment: z.string().nullish(),
  bar_kg: numeric.nullish(),
  // Copied with the line since migration 0032 (issue 146): the group the line was in when the workout ended. Null on older copies
  group_label: z.string().nullish(),
  group_position: z.number().int().nullish(),
  group_rounds: z.number().int().nullish(),
  group_rest_seconds: z.number().int().nullish(),
  // Copied with the line since migration 0034 (issue 182): the rest of the line in seconds. Null on older copies, which are not backfilled
  rest_seconds: z.number().int().nullish(),
});
export type PrescriptionSnapshot = z.infer<typeof prescriptionSnapshotSchema>;

/** Columns to ask for, in the order of the schema above. */
export const SNAPSHOT_COLUMNS =
  "workout_exercise_id, exercise_id, line_order, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, one_rep_max_kg, prescribed_load_kg, prescription_text, unit_text, equipment, bar_kg, group_label, group_position, group_rounds, group_rest_seconds, rest_seconds";

/** Snapshot rows in the order of the session, whatever order they came in. */
export function sortSnapshots(rows: readonly PrescriptionSnapshot[]): PrescriptionSnapshot[] {
  return [...rows].sort((a, b) => a.line_order - b.line_order);
}

/** The saved load in the unit of the person, ready to format. Null when the line had no load in kilograms. Same rounding as `prescribedLoadInUnit`. */
export function snapshotLoadInUnit(snapshot: Pick<PrescriptionSnapshot, "prescribed_load_kg">, unit: WeightUnit): number | null {
  return snapshot.prescribed_load_kg === null ? null : roundTo(fromKg(snapshot.prescribed_load_kg, unit), 0.01);
}

/** Performed sets against the saved prescription. The load to reach is the saved one, never recomputed from today's 1RM. */
export function compareSnapshot(snapshot: PrescriptionSnapshot, performed: readonly PerformedSet[], unit?: WeightUnit): LineComparison {
  return compareLine(snapshot, snapshot.prescribed_load_kg, performed, unit);
}

/**
 * Where the prescription of a workout comes from:
 * * `snapshot`: finished, and the database saved the prescription
 * * `partial`: finished with a snapshot that does not match the session now, by the ids of the lines and not by their
 *   number: the snapshot has a line the session no longer has (the program changed), or a set was logged against a
 *   line the snapshot does not have (a row is missing). A line added to the program afterwards is not partial.
 *   The snapshot is still the one shown, with a visible note
 * * `live`: still open, the program as it is now
 * * `legacy`: finished before snapshots existed (or ended without `finish_workout`) and the program still has lines,
 *   so the comparison is against the program as it is now and the screen must say it may have changed
 * * `none`: nothing to compare, a free workout or a session without lines
 */
export type ComparisonSource = "snapshot" | "partial" | "live" | "legacy" | "none";

/**
 * `snapshotLineIds` are the lines saved when the workout ended, `liveLineIds` the lines of the session in the program as
 * it is now (empty when the program is gone), `performedLineIds` the line copies (`planned_line_id`) of the sets logged.
 */
export function comparisonSource(params: {
  finished: boolean;
  snapshotLineIds: readonly string[];
  liveLineIds: readonly string[];
  performedLineIds?: readonly string[];
}): ComparisonSource {
  const saved = new Set(params.snapshotLineIds);
  if (params.finished && saved.size > 0) {
    const live = new Set(params.liveLineIds);
    // A removed program (no lines to read) is not partial by itself, the copy is all there is
    const lostLine = live.size > 0 && params.snapshotLineIds.some((lineId) => !live.has(lineId));
    // A set answered a line that the snapshot does not hold: the row was never saved, whatever the counts say
    const missingRow = (params.performedLineIds ?? []).some((lineId) => !saved.has(lineId));
    return lostLine || missingRow ? "partial" : "snapshot";
  }
  if (params.liveLineIds.length === 0) return "none";
  return params.finished ? "legacy" : "live";
}
