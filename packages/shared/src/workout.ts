import { z } from "zod";
import { prescriptionMeasures, type PrescriptionMeasure } from "./program";
import { plateLoadPerSideKg, toKg, weightInputSchema, type WeightUnit } from "./weight";

/** The highest value a set can hold for each measure: 200 reps, one hour, or two kilometers. Same as the database. */
export const MEASURE_CEILING: Record<PrescriptionMeasure, number> = { reps: 200, seconds: 3600, meters: 2000 };

/** One set as a person enters it. The weight is the total on the bar, the bar included. */
export const setInputSchema = z.object({
  workoutLogId: z.uuid(),
  exerciseId: z.uuid(),
  barId: z.uuid().nullable(),
  /** The prescription line this set answers, null for a free set. The server checks it against the log. */
  workoutExerciseId: z.uuid().nullable().default(null),
  /** What `reps` counts. For a linked set the server compares it with the measure of the line. */
  measure: z.enum(prescriptionMeasures).default("reps"),
  reps: z.number().int().min(1).max(3600),
  /** Null only for a bodyweight line, the server refuses it anywhere else. */
  weight: weightInputSchema.nullable(),
  rpe: z.number().min(1).max(10).multipleOf(0.5).nullable(),
}).refine((set) => set.reps <= MEASURE_CEILING[set.measure], { path: ["reps"], message: "above the ceiling of the measure" });

export type SetInput = z.infer<typeof setInputSchema>;

/** The columns of `set_logs` the app writes. Never the owner, the database derives it from the workout log. */
export type SetRecord = {
  workout_log_id: string;
  exercise_id: string;
  set_number: number;
  reps: number;
  load_kg: number | null;
  bar_id: string | null;
  bar_kg: number | null;
  entered_value: number | null;
  entered_unit: WeightUnit | null;
  rpe: number | null;
  completed: true;
  /** What `reps` counts. A free set can count seconds or meters too, the database ceiling follows it. */
  measure: PrescriptionMeasure;
  /** Only on a set linked to a prescription line */
  workout_exercise_id?: string;
};

export type BuiltSet =
  | { ok: true; record: SetRecord; platesPerSideKg: number | null }
  | { ok: false; error: "weight_below_bar" | "invalid_weight" };

/**
 * Turns what a person typed into the row to store. The weight of the bar comes from the database, never
 * from the browser. The total is kept in kilograms with the typed value and unit beside it, so 135 lb is
 * shown as 135 lb and never as 135.01 lb. A total lighter than the bar is rejected.
 */
export function buildSetRecord(
  input: SetInput,
  bar: { weightKg: number } | null,
  setNumber: number,
): BuiltSet {
  // The measure is always written, so a set counted in seconds is never read as repetitions. The link is written
  // only for a linked set, nothing else of the prescription is copied
  const link = { measure: input.measure, ...(input.workoutExerciseId ? { workout_exercise_id: input.workoutExerciseId } : {}) };
  if (input.weight === null) {
    // Bodyweight: no load, no bar
    return {
      ok: true,
      platesPerSideKg: null,
      record: {
        workout_log_id: input.workoutLogId,
        exercise_id: input.exerciseId,
        set_number: setNumber,
        reps: input.reps,
        load_kg: null,
        bar_id: null,
        bar_kg: null,
        entered_value: null,
        entered_unit: null,
        rpe: input.rpe,
        completed: true,
        ...link,
      },
    };
  }
  const loadKg = toKg(input.weight.value, input.weight.unit);
  // A tiny value such as 0.0001 passes the schema but rounds to zero kilograms, which is not a real set
  if (loadKg <= 0) return { ok: false, error: "invalid_weight" };
  const barKg = bar?.weightKg ?? 0;
  if (loadKg < barKg) return { ok: false, error: "weight_below_bar" };

  return {
    ok: true,
    platesPerSideKg: bar ? plateLoadPerSideKg(loadKg, barKg) : null,
    record: {
      workout_log_id: input.workoutLogId,
      exercise_id: input.exerciseId,
      set_number: setNumber,
      reps: input.reps,
      load_kg: loadKg,
      bar_id: bar ? input.barId : null,
      bar_kg: barKg,
      entered_value: input.weight.value,
      entered_unit: input.weight.unit,
      rpe: input.rpe,
      completed: true,
      ...link,
    },
  };
}

/** Calendar day of a moment in a time zone, as YYYY-MM-DD. A workout at 23:30 belongs to that day, not to the next in UTC. */
export function dayInTimeZone(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
