import { z } from "zod";
import type { ExerciseUsage } from "@/lib/exercise-library";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

const SECTION_TO_PROGRAM = "workout_sections!inner(workouts!inner(program_weeks!inner(programs!inner(user_id))))";
const USER_OF_LINE = "workout_sections.workouts.program_weeks.programs.user_id";

/**
 * How much of the person's own data an exercise holds up: lines of their routines, sets they logged, maxes they saved and the prescriptions their workouts kept.
 * This is the rule behind deleting an own exercise. The database lets the delete through for lines and maxes (their foreign keys
 * cascade, so a delete would take the lines out of the routines and the maxes with it) and refuses it only for logged sets (no
 * action). The app is stricter than the database on purpose: any of the three stops the delete, so a person never loses a
 * routine line or a max by removing an exercise. Every count names the owner, and row level security narrows it too.
 * Null when any of the counts failed: with the use unknown nothing may be deleted.
 */
export async function countExerciseUsage(supabase: Client, userId: string, exerciseId: string): Promise<ExerciseUsage | null> {
  const [lines, sets, maxes, prescriptions] = await Promise.all([
    supabase.from("workout_exercises").select(`id, ${SECTION_TO_PROGRAM}`, { count: "exact", head: true }).eq("exercise_id", exerciseId).eq(USER_OF_LINE, userId),
    supabase.from("set_logs").select("id, workout_logs!inner(user_id)", { count: "exact", head: true }).eq("exercise_id", exerciseId).eq("workout_logs.user_id", userId),
    supabase.from("one_rep_maxes").select("id", { count: "exact", head: true }).eq("exercise_id", exerciseId).eq("user_id", userId),
    // The prescription that a started or finished workout kept (migration 0016). Its exercise_id has no foreign key, so the database never blocks on it
    supabase.from("workout_log_prescriptions").select("exercise_id, workout_logs!inner(user_id)", { count: "exact", head: true }).eq("exercise_id", exerciseId).eq("workout_logs.user_id", userId),
  ]);
  if (lines.error || sets.error || maxes.error || prescriptions.error) return null;
  const count = z.number().int().min(0);
  const counts = z.tuple([count, count, count, count]).safeParse([lines.count, sets.count, maxes.count, prescriptions.count]);
  if (!counts.success) return null;
  return { lines: counts.data[0], sets: counts.data[1], maxes: counts.data[2], prescriptions: counts.data[3] };
}

const routineRowSchema = z.object({ workout_sections: z.object({ workouts: z.object({ program_weeks: z.object({ programs: z.object({ id: z.uuid(), name: z.string() }) }) }) }) });

/** Most routine lines read to name the routines that use an exercise */
export const ROUTINE_ROWS_LIMIT = 200;

/** The routines of the person that use the exercise, by name, once each. Null when the read fails or does not fit its shape */
export async function routinesUsing(supabase: Client, userId: string, exerciseId: string): Promise<{ id: string; name: string }[] | null> {
  const result = await supabase
    .from("workout_exercises")
    .select("id, workout_sections!inner(workouts!inner(program_weeks!inner(programs!inner(id, name, user_id))))")
    .eq("exercise_id", exerciseId)
    .eq(USER_OF_LINE, userId)
    .limit(ROUTINE_ROWS_LIMIT);
  if (result.error) return null;
  const rows = z.array(routineRowSchema).safeParse(result.data ?? []);
  if (!rows.success) return null;
  const seen = new Map<string, string>();
  for (const row of rows.data) {
    const program = row.workout_sections.workouts.program_weeks.programs;
    if (!seen.has(program.id)) seen.set(program.id, program.name);
  }
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}
