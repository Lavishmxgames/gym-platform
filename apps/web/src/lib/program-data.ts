import { z } from "zod";

// Shapes of what the database returns for the program screens, checked on the way in.

const numeric = z.coerce.number();

export const programRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  goal: z.string().nullable(),
  status: z.enum(["draft", "active", "finished"]),
  origin: z.enum(["manual", "coach", "ai"]),
  created_at: z.string(),
  starts_on: z.string().nullable().default(null),
  ends_on: z.string().nullable().default(null),
});
export type ProgramRow = z.infer<typeof programRowSchema>;

export const weekNumberRowSchema = z.object({ week_number: z.number().int(), phase_id: z.uuid().nullable() });

export const phaseRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.string(),
  first_week: z.number().int(),
  last_week: z.number().int(),
});

const lineSchema = z.object({
  id: z.uuid(),
  exercise_id: z.uuid(),
  position: z.number().int(),
  sets: z.number().int().nullable(),
  reps_min: z.number().int().nullable(),
  reps_max: z.number().int().nullable(),
  measure: z.enum(["reps", "seconds", "meters"]),
  per_side: z.boolean(),
  load_rule: z.enum(["total", "per_dumbbell", "combined", "added_to_bodyweight", "sled"]),
  load_type: z.enum(["percent_1rm", "fixed_kg", "bodyweight", "rpe"]),
  percent_1rm: numeric.nullable(),
  fixed_kg: numeric.nullable(),
  target_rpe: numeric.nullable(),
  rest_seconds: z.number().int().nullable(),
  tempo: z.string().nullable(),
  // The cue of the line
  notes: z.string().nullable(),
  // Written by a file import (issue 140): free text prescription, how the amount is read, equipment, weight of the bar
  prescription_text: z.string().nullish(),
  unit_text: z.string().nullish(),
  equipment: z.string().nullish(),
  bar_kg: numeric.nullish(),
  // The group of exercises done back to back the line is in (issue 146): all four are null on a line that is not in one
  group_label: z.string().nullish(),
  group_position: z.number().int().nullish(),
  group_rounds: z.number().int().nullish(),
  group_rest_seconds: z.number().int().nullish(),
});
export type LineRow = z.infer<typeof lineSchema>;

const sectionSchema = z.object({
  id: z.uuid(),
  position: z.number().int(),
  label: z.string(),
  kind: z.string(),
  duration_minutes: z.number().int().nullable(),
  workout_exercises: z.array(lineSchema),
});

export const plannedWorkoutRowSchema = z.object({
  id: z.uuid(),
  weekday: z.number().int(),
  title: z.string(),
  kind: z.string(),
  workout_sections: z.array(sectionSchema),
});

export const weekRowSchema = z.object({
  id: z.uuid(),
  week_number: z.number().int(),
  notes: z.string().nullable(),
  core_level: z.number().int().min(1).max(10).nullable().default(null),
  label: z.string().nullable().default(null),
  target_run_km: numeric.nullable().default(null),
  workouts: z.array(plannedWorkoutRowSchema),
});
export type PlannedWorkoutRow = z.infer<typeof plannedWorkoutRowSchema>;
export type WeekRow = z.infer<typeof weekRowSchema>;
