import type { PrescriptionMeasure } from "@gym/shared";

/**
 * The measure of a free set after the person picks another exercise. A measure they chose by hand stays, one that only came from the
 * default of the previous exercise follows the new exercise (its default, then reps). Only a starting point, never a prescription.
 */
export function measureAfterExerciseChange(input: { current: PrescriptionMeasure; touched: boolean; next: PrescriptionMeasure | null | undefined }): PrescriptionMeasure {
  return input.touched ? input.current : (input.next ?? "reps");
}

/**
 * Whether a set may be saved without a weight: a distance of a conditioning, bodyweight or bike exercise, such as a run (issue 193).
 * It holds for a free set and for a planned line that asks only for an effort. The form and the server use this same rule
 */
export function distanceWeightOptional(exercise: { category: string; equipment?: string | null | undefined } | undefined, measure: string | undefined): boolean {
  if (!exercise || measure !== "meters") return false;
  return exercise.category === "conditioning" || exercise.equipment === "bodyweight" || exercise.equipment === "bike";
}
