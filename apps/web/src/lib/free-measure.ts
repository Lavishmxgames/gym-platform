import type { PrescriptionMeasure } from "@gym/shared";

/**
 * The measure of a free set after the person picks another exercise. A measure they chose by hand stays, one that only came from the
 * default of the previous exercise follows the new exercise (its default, then reps). Only a starting point, never a prescription.
 */
export function measureAfterExerciseChange(input: { current: PrescriptionMeasure; touched: boolean; next: PrescriptionMeasure | null | undefined }): PrescriptionMeasure {
  return input.touched ? input.current : (input.next ?? "reps");
}
