import type { PrescriptionMeasure } from "./program";
import { plateStep } from "./strength";
import { toKg, type WeightUnit } from "./weight";

// Prescribed against performed for one line of a planned session. Both sides stay separate: nothing here
// writes the prescription into a performed row, it only reads the two and tells how far apart they are.

export type PlannedTarget = {
  sets: number | null;
  reps_min: number | null;
  reps_max: number | null;
  /** What the numbers count. When both the line and the set say it and they differ, the reps are not compared */
  measure?: PrescriptionMeasure;
};

export type PerformedSet = { reps: number | null; load_kg: number | null; measure?: PrescriptionMeasure };

/** Where a performed value stands against what was prescribed. `unknown` when there is nothing to compare. */
export type Standing = "below" | "within" | "above" | "unknown";

/** Reps, seconds or meters against the range of the line. A single number is a range of one. */
export function repsStanding(target: PlannedTarget, reps: number | null, setMeasure?: PrescriptionMeasure): Standing {
  if (reps === null) return "unknown";
  // 45 seconds say nothing about a target of 5 repetitions
  if (target.measure !== undefined && setMeasure !== undefined && target.measure !== setMeasure) return "unknown";
  const min = target.reps_min ?? target.reps_max;
  const max = target.reps_max ?? target.reps_min;
  if (min === null || max === null) return "unknown";
  if (reps < min) return "below";
  if (reps > max) return "above";
  return "within";
}

/** Below this a load is too small for a percentage to mean anything: 50 g. */
export const MIN_LOAD_TOLERANCE_KG = 0.05;

/** The share of the prescribed load that can still count as met: 2.5 percent. */
export const LOAD_TOLERANCE_SHARE = 0.025;

/**
 * Loads are put on the bar in plate steps, so a load within half a step of the prescription counts as met:
 * 62.5 kg against a prescribed 62.6 kg, or 132.5 lb against 60 kg. That is 1.25 kg, or half of 5 lb in kilograms.
 * With the prescribed load the tolerance is also capped at 2.5 percent of it, so a light dumbbell is not judged
 * with the slack of a barbell: 100 kg tolerates 1.25 kg, 20 kg tolerates 0.5 kg and 2 kg tolerates 0.05 kg.
 * The cap never goes under 50 g, so a zero or a very small load stays sane.
 */
export function loadToleranceKg(unit: WeightUnit, prescribedKg: number | null = null): number {
  const halfStep = toKg(plateStep(unit) / 2, unit);
  if (prescribedKg === null || !Number.isFinite(prescribedKg)) return halfStep;
  const share = Math.max(MIN_LOAD_TOLERANCE_KG, Math.abs(prescribedKg) * LOAD_TOLERANCE_SHARE);
  return Math.min(halfStep, share);
}

export function loadStanding(prescribedKg: number | null, performedKg: number | null, toleranceKg = 0.001): Standing {
  if (prescribedKg === null || performedKg === null) return "unknown";
  const difference = performedKg - prescribedKg;
  if (Math.abs(difference) < toleranceKg) return "within";
  return difference < 0 ? "below" : "above";
}

export type LineComparison = {
  prescribedSets: number | null;
  performedSets: number;
  /** Sets still to do, never negative. Null when the line prescribes no number of sets. */
  remainingSets: number | null;
  sets: { index: number; reps: Standing; load: Standing }[];
};

/** `unit` is the unit of the person, it sets how close a load must be to count as met. Without it only an exact load does. */
export function compareLine(
  target: PlannedTarget,
  prescribedLoadKg: number | null,
  performed: readonly PerformedSet[],
  unit?: WeightUnit,
): LineComparison {
  const tolerance = unit === undefined ? 0.001 : loadToleranceKg(unit, prescribedLoadKg);
  return {
    prescribedSets: target.sets,
    performedSets: performed.length,
    remainingSets: target.sets === null ? null : Math.max(0, target.sets - performed.length),
    sets: performed.map((set, index) => ({
      index: index + 1,
      reps: repsStanding(target, set.reps, set.measure),
      load: loadStanding(prescribedLoadKg, set.load_kg, tolerance),
    })),
  };
}

/** The unit that goes after a number of reps: none for repetitions, seconds or meters otherwise. */
export function measureSuffix(measure: PrescriptionMeasure): "" | "s" | "m" {
  return measure === "seconds" ? "s" : measure === "meters" ? "m" : "";
}
