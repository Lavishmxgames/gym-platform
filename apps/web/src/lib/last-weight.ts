import { weightUnitSchema, type LoadRule, type LoggedLoad, type PrescriptionMeasure } from "@gym/shared";
import { z } from "zod";
import type { createClient } from "@/lib/supabase/server";

// The last weight the person logged for an exercise, with the same measure, load rule and side (issue 313, issue 338). Performed sets only,
// nothing of a program is read here and nothing is written. "Last" follows the day of the workout log, not the moment a set
// was saved, so a past session counts on its own day (issue 325).

type Client = Awaited<ReturnType<typeof createClient>>;

const rowSchema = z.object({
  load_kg: z.coerce.number().positive(),
  bar_id: z.uuid().nullable(),
  bar_kg: z.coerce.number().nullable(),
  entered_value: z.coerce.number().nullable(),
  entered_unit: weightUnitSchema.nullable(),
  workout_logs: z.object({ performed_on: z.string() }),
});

export type LastWeightKey = { exerciseId: string; measure: PrescriptionMeasure; loadRule: LoadRule; perSide: boolean };

/** `none` is a read that worked and found nothing. `unavailable` is a read that failed, which must never pass as no history */
export type LastWeight = { status: "found"; day: string; load: LoggedLoad } | { status: "none" } | { status: "unavailable" };

export function lastWeightKey({ exerciseId, measure, loadRule, perSide }: LastWeightKey): string {
  return `${exerciseId}:${measure}:${loadRule}:${perSide ? "side" : "both"}`;
}

async function readOne(supabase: Client, userId: string, key: LastWeightKey, upTo: string): Promise<LastWeight> {
  const { data, error } = await supabase
    .from("set_logs")
    .select("load_kg, bar_id, bar_kg, entered_value, entered_unit, workout_logs!inner(performed_on)")
    // The owner, always. Row level security also lets a coach with consent read a client, whose weight must never show here
    .eq("workout_logs.user_id", userId)
    .lte("workout_logs.performed_on", upTo)
    .eq("exercise_id", key.exerciseId)
    .eq("measure", key.measure)
    .eq("load_rule", key.loadRule)
    // A set done one side at a time is another weight than the same exercise with both sides
    .eq("per_side", key.perSide)
    .eq("completed", true)
    .gt("load_kg", 0)
    // The newest day first (the log of a set is one row, so the sets can be ordered by it), then the set saved last
    .order("workout_logs(performed_on)", { ascending: false })
    .order("created_at", { ascending: false })
    .order("set_number", { ascending: false })
    .limit(1);
  if (error) return { status: "unavailable" };
  const rows = z.array(rowSchema).safeParse(data);
  if (!rows.success) return { status: "unavailable" };
  const row = rows.data[0];
  if (!row) return { status: "none" };
  return {
    status: "found",
    day: row.workout_logs.performed_on,
    load: { loadKg: row.load_kg, barId: row.bar_id, barKg: row.bar_kg, enteredValue: row.entered_value, enteredUnit: row.entered_unit },
  };
}

/**
 * One read of one row for each different exercise, measure, load rule and side, so a long history never hides an exercise. The result is
 * keyed by `lastWeightKey`. A failed read only marks its own key: the person can still log the set. `upTo` is the day of the
 * workout being filled: nothing dated after it counts, so a past session starts from what was known on its day.
 */
export async function readLastWeights(supabase: Client, userId: string, keys: readonly LastWeightKey[], upTo: string): Promise<Map<string, LastWeight>> {
  const distinct = new Map(keys.map((key) => [lastWeightKey(key), key]));
  return new Map(await Promise.all([...distinct].map(async ([id, key]) => [id, await readOne(supabase, userId, key, upTo)] as const)));
}
