import { loadRules, prescriptionMeasures, weightUnitSchema } from "@gym/shared";
import { z } from "zod";

// Shapes of what the database returns for the workout screens. They are checked on the way in, so a change
// in a table shows up as an error here and not as a wrong number on the screen.

const numeric = z.coerce.number();

export const exerciseRowSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  category: z.string(),
  default_bar_id: z.uuid().nullable(),
  // The measure a free set of this exercise starts with (ADR 0028). Pages that do not select it get null
  default_measure: z.enum(prescriptionMeasures).nullish().transform((value) => value ?? null),
  // How the exercise is loaded, to word a line or a set with no weight (issue 315). A page that words no load does not select them
  equipment: z.string().nullish(),
  default_load_rule: z.enum(loadRules).nullish(),
  exercise_translations: z.array(z.object({ locale: z.string(), name: z.string() })),
});
export type ExerciseRow = z.infer<typeof exerciseRowSchema>;

export const barRowSchema = z.object({ id: z.uuid(), name: z.string(), weight_kg: numeric });
export type BarRow = z.infer<typeof barRowSchema>;

/** Most sets read for one workout. It depends on the default max_rows of PostgREST (1000): a lower setting would cut sooner without this guard knowing */
export const SET_LIMIT = 1000;

export const setRowSchema = z.object({
  id: z.uuid(),
  exercise_id: z.uuid(),
  workout_exercise_id: z.uuid().nullable(),
  // Copy of the line id with no foreign key: it is still there when the line or the program was deleted
  planned_line_id: z.uuid().nullable(),
  measure: z.enum(["reps", "seconds", "meters"]),
  set_number: z.number().int(),
  reps: z.number().int().nullable(),
  duration_seconds: z.number().int().nullish(),
  load_kg: numeric.nullable(),
  bar_kg: numeric.nullable(),
  entered_value: numeric.nullable(),
  entered_unit: weightUnitSchema.nullable(),
  rpe: numeric.nullable(),
  // Copied by the database when the set was saved, a set from before migration 0016 has none. The open and the finished workout read the rule,
  // only the finished one reads the side
  load_rule: z.enum(loadRules).nullish(),
  per_side: z.boolean().nullish(),
});
export type SetRow = z.infer<typeof setRowSchema>;

export const workoutLogRowSchema = z.object({
  id: z.uuid(),
  workout_id: z.uuid().nullable(),
  performed_on: z.string(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  // The note of the day, read by the finished workout only
  notes: z.string().nullish(),
});
export type WorkoutLogRow = z.infer<typeof workoutLogRowSchema>;

export const workoutListRowSchema = workoutLogRowSchema.extend({ set_logs: z.array(z.object({ id: z.uuid() })) });

/** Name of an exercise in the language of the person, English when that translation is missing. */
export function exerciseName(exercise: ExerciseRow, locale: string): string {
  const translations = exercise.exercise_translations;
  return translations.find((t) => t.locale === locale)?.name ?? translations.find((t) => t.locale === "en")?.name ?? exercise.slug;
}

/** Parses the rows a query returned, dropping nothing silently: a bad row is an error. */
export function parseRows<T>(schema: z.ZodType<T>, data: unknown): T[] {
  return z.array(schema).parse(data ?? []);
}
