import { loadRules, weightUnitSchema, type HistorySet } from "@gym/shared";
import { z } from "zod";
import { readPages } from "@/lib/paged-read";
import type { createClient } from "@/lib/supabase/server";

// Shape of a performed set with its workout day and how its load is read. The rule and the side are stored on the
// set when it is logged, the program is not read. Checked on the way in, so a change in a table is an error and not
// a wrong number on a chart.

/** Most sets one history reads. If the person has more, the oldest are left out and the page says so. */
export const HISTORY_LIMIT = 5000;

export const historyRowSchema = z.object({
  id: z.uuid(),
  exercise_id: z.uuid(),
  measure: z.enum(["reps", "seconds", "meters"]),
  set_number: z.number().int(),
  reps: z.number().int().nullable(),
  duration_seconds: z.number().int().nullish(),
  load_kg: z.coerce.number().nullable(),
  entered_value: z.coerce.number().nullable(),
  entered_unit: weightUnitSchema.nullable(),
  rpe: z.coerce.number().nullable(),
  created_at: z.string(),
  workout_logs: z.object({ performed_on: z.string() }),
  // Both null only on a legacy set that migration 0016 could not backfill: the way to read the load is then unknown
  load_rule: z.enum(loadRules).nullable(),
  per_side: z.boolean().nullable(),
});
export type HistoryRow = z.infer<typeof historyRowSchema>;

/** Columns to ask for. The filter on the owner goes on `workout_logs.user_id`, see the pages. */
export const HISTORY_COLUMNS =
  "id, exercise_id, measure, set_number, reps, duration_seconds, load_kg, entered_value, entered_unit, rpe, created_at, load_rule, per_side, workout_logs!inner(performed_on)";

/**
 * The completed sets of the person, of one exercise or of all, newest day of the workout first, so a past session counts
 * on its day and the limit leaves out the oldest days. Read in pages, see `readPages`. The id makes the order unique.
 */
export function readHistorySets(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, exerciseId?: string) {
  return readPages((from, to, withCount) => {
    const base = supabase.from("set_logs").select(HISTORY_COLUMNS, withCount ? { count: "exact" } : undefined);
    return (exerciseId ? base.eq("exercise_id", exerciseId) : base)
      .eq("workout_logs.user_id", userId)
      .eq("completed", true)
      .order("workout_logs(performed_on)", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);
  }, HISTORY_LIMIT);
}

export function toHistorySet(row: HistoryRow): HistorySet {
  return {
    id: row.id,
    day: row.workout_logs.performed_on,
    createdAt: row.created_at,
    setNumber: row.set_number,
    measure: row.measure,
    reps: row.reps,
    durationSeconds: row.duration_seconds ?? null,
    loadKg: row.load_kg,
    enteredValue: row.entered_value,
    enteredUnit: row.entered_unit,
    rpe: row.rpe,
    // A legacy set without a stored rule is not guessed as total, it gets no estimate and no volume
    loadRule: row.load_rule ?? "unknown",
    perSide: row.per_side ?? false,
  };
}
