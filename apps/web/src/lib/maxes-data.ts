import { displayWeight, formatWeight, weightUnitSchema, type WeightUnit } from "@gym/shared";
import { z } from "zod";
import type { createClient } from "@/lib/supabase/server";

/** Row of `one_rep_maxes` as the database returns it. Numbers arrive as numbers or as text, so they are coerced. */
export const maxRowSchema = z.object({
  id: z.uuid(),
  exercise_id: z.uuid(),
  value_kg: z.coerce.number(),
  entered_value: z.coerce.number().nullable(),
  entered_unit: weightUnitSchema.nullable(),
  bar_id: z.uuid().nullable(),
  measured_on: z.string(),
  source: z.enum(["test", "estimated", "manual"]),
  created_at: z.string(),
  /** The row this one replaces. Rows read before migration 0017 have none. */
  corrects_id: z.uuid().nullable().optional(),
});

export type MaxRow = z.infer<typeof maxRowSchema>;

export const MAX_COLUMNS = "id, exercise_id, value_kg, entered_value, entered_unit, bar_id, measured_on, source, created_at, corrects_id";

/** Rows the pages read at most, newest first. */
export const MAX_WINDOW = 500;

/** Guard on the corrections query, at the default cap of Supabase. */
const CORRECTIONS_GUARD = 1000;

/**
 * Every correction of the person, whatever the window of the newest rows. A correction can be older than the window
 * while the row it replaces is inside it, and without it the wrong row would look current. Few rows exist, so
 * the limit is a guard and not a page size.
 */
export function correctionRows(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, exerciseIds?: string[]) {
  const base = supabase.from("one_rep_maxes").select(MAX_COLUMNS).eq("user_id", userId).not("corrects_id", "is", null);
  // Newest first, so if the guard ever cuts the list it cuts the oldest. Supabase also caps a response at 1000 rows by
  // default (max_rows), so 1000 is the real ceiling here, a person has a handful of corrections
  return (exerciseIds ? base.in("exercise_id", exerciseIds) : base).order("created_at", { ascending: false }).limit(CORRECTIONS_GUARD);
}

/** The newest rows and the corrections joined, once each. */
export function mergeMaxRows(window: MaxRow[], corrections: MaxRow[]): MaxRow[] {
  const byId = new Map<string, MaxRow>();
  for (const row of [...window, ...corrections]) byId.set(row.id, row);
  return [...byId.values()];
}

/**
 * What the person typed, in the unit they typed it: 80 lb stays 80 lb. When that is not their unit of the profile the
 * equivalent follows in brackets. An estimate has no typed value, it is shown in the unit of the profile.
 */
export function maxWeightText(max: Pick<MaxRow, "value_kg" | "entered_value" | "entered_unit">, unit: WeightUnit): string {
  if (max.entered_value === null || max.entered_unit === null) return formatWeight(displayWeight(max.value_kg, unit), unit);
  const typed = formatWeight(max.entered_value, max.entered_unit);
  return max.entered_unit === unit ? typed : `${typed} (${formatWeight(displayWeight(max.value_kg, unit), unit)})`;
}
