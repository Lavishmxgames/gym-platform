import { z } from "zod";
import { prescriptionMeasures, type PrescriptionMeasure } from "./program";
import { resolveBarLoad, weightModeSchema } from "./bar-load";
import { weightInputSchema, type WeightUnit } from "./weight";

/**
 * The highest amount a performed set can hold: 200 reps, 24 hours or 500 km. Same as the database (ADR 0050). A plan still stops at
 * `MEASURE_CEILING`, the importer changes in the next part of issue 193
 */
export const LOGGED_CEILING: Record<PrescriptionMeasure, number> = { reps: 200, seconds: 86400, meters: 500000 };

/** `29:05`, or `1:02:03` from one hour on */
export function formatDuration(totalSeconds: number): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${minutes}:${two(seconds)}`;
}

/** One set as a person enters it. The weight is the total on the bar, the bar included, unless `weightMode` says plates only. */
export const setInputSchema = z.object({
  workoutLogId: z.uuid(),
  exerciseId: z.uuid(),
  barId: z.uuid().nullable(),
  /** The prescription line this set answers, null for a free set. The server checks it against the log. */
  workoutExerciseId: z.uuid().nullable().default(null),
  /** What `reps` counts. For a linked set the server compares it with the measure of the line. */
  measure: z.enum(prescriptionMeasures).default("reps"),
  reps: z.number().int().min(1).max(LOGGED_CEILING.meters),
  /** The time of a distance, optional and only for a set in meters */
  durationSeconds: z.number().int().min(1).max(LOGGED_CEILING.seconds).nullable().default(null),
  /** Null only for a bodyweight line, the server refuses it anywhere else. */
  weight: weightInputSchema.nullable(),
  /** `total` (the default): the weight includes the bar. `plates`: the weight is only the plates and the bar is added. */
  weightMode: weightModeSchema.optional(),
  rpe: z.number().min(1).max(10).multipleOf(0.5).nullable(),
})
  .refine((set) => set.reps <= LOGGED_CEILING[set.measure], { path: ["reps"], message: "above the ceiling of the measure" })
  .refine((set) => set.durationSeconds === null || set.measure === "meters", { path: ["durationSeconds"], message: "a time goes with a distance" });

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
  /** Only on a distance with its time */
  duration_seconds?: number;
};

export type BuiltSet =
  | { ok: true; record: SetRecord; platesPerSideKg: number | null }
  | { ok: false; error: "weight_below_bar" | "invalid_weight" | "plates_required" };

/**
 * Turns what a person typed into the row to store. The weight of the bar comes from the database, never
 * from the browser. The total is kept in kilograms with the typed value and unit beside it, so 135 lb is
 * shown as 135 lb and never as 135.01 lb. A total lighter than the bar is rejected.
 */
export function buildSetRecord(
  input: Omit<SetInput, "durationSeconds"> & { durationSeconds?: number | null },
  bar: { weightKg: number } | null,
  setNumber: number,
): BuiltSet {
  // The measure is always written, so a set counted in seconds is never read as repetitions. The link is written
  // only for a linked set, nothing else of the prescription is copied
  const link = {
    measure: input.measure,
    ...(input.workoutExerciseId ? { workout_exercise_id: input.workoutExerciseId } : {}),
    ...(input.durationSeconds != null ? { duration_seconds: input.durationSeconds } : {}),
  };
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
  const resolved = resolveBarLoad({ typed: input.weight.value, unit: input.weight.unit, mode: input.weightMode ?? "total", barKg: bar ? bar.weightKg : null });
  if (!resolved.ok) return resolved;
  const { load } = resolved;

  return {
    ok: true,
    platesPerSideKg: bar ? load.perSideKg : null,
    record: {
      workout_log_id: input.workoutLogId,
      exercise_id: input.exerciseId,
      set_number: setNumber,
      reps: input.reps,
      load_kg: load.totalKg,
      bar_id: bar ? input.barId : null,
      bar_kg: load.barKg,
      entered_value: load.entered,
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
