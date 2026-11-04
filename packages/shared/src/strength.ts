import { z } from "zod";
import { fromKg, roundTo, toKg, weightInputSchema, type WeightUnit } from "./weight";

export const oneRepMaxSources = ["test", "estimated", "manual"] as const;
export const oneRepMaxSourceSchema = z.enum(oneRepMaxSources);
export type OneRepMaxSource = z.infer<typeof oneRepMaxSourceSchema>;

/** Beyond this many reps a set says little about the maximum, so no estimate is given. */
export const MAX_ESTIMATE_REPS = 12;

/**
 * Estimate of the one rep max with the Epley formula: weight times one plus reps over thirty.
 * One rep is the weight itself. It is an estimate and gets worse as the reps grow, so more than twelve
 * reps, no weight or no reps return null instead of a number that looks precise.
 */
export function estimateOneRepMaxKg(loadKg: number, reps: number): number | null {
  if (!Number.isFinite(loadKg) || loadKg <= 0) return null;
  if (!Number.isInteger(reps) || reps < 1 || reps > MAX_ESTIMATE_REPS) return null;
  return roundTo(reps === 1 ? loadKg : loadKg * (1 + reps / 30), 0.001);
}

/** The smallest step of plates on both sides of the bar: 2.5 kg, or 5 lb for people who work in pounds. */
export function plateStep(unit: WeightUnit): number {
  return unit === "kg" ? 2.5 : 5;
}

/**
 * Rounds a load, in kilograms, to the steps of the plates in the unit of the person. A tie goes up,
 * so 113.75 kg becomes 115 kg, the way a coach rounds on the bar.
 */
export function roundLoadKg(kg: number, unit: WeightUnit): number {
  const step = plateStep(unit);
  return toKg(Math.round(fromKg(kg, unit) / step) * step, unit);
}

/** Load for a percent of the one rep max, as a total on the bar, rounded to the plates. */
export function loadAtPercent(oneRepMaxKg: number, percent: number, unit: WeightUnit): number {
  if (!Number.isFinite(oneRepMaxKg) || oneRepMaxKg <= 0) throw new RangeError("the one rep max must be above zero");
  if (!Number.isFinite(percent) || percent <= 0 || percent > 120) throw new RangeError("percent must be above 0 and up to 120");
  return roundLoadKg((oneRepMaxKg * percent) / 100, unit);
}

export const DEFAULT_PERCENTS = [50, 60, 65, 70, 72.5, 75, 77.5, 80, 82.5, 85, 87.5, 90, 95] as const;

export function percentTable(
  oneRepMaxKg: number,
  unit: WeightUnit,
  percents: readonly number[] = DEFAULT_PERCENTS,
): { percent: number; loadKg: number }[] {
  return percents.map((percent) => ({ percent, loadKg: loadAtPercent(oneRepMaxKg, percent, unit) }));
}

/** A real calendar day as YYYY-MM-DD, not 2026-02-31. */
export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A one rep max as a person enters it. The weight is the total on the bar, the bar included. */
export const oneRepMaxInputSchema = z.object({
  exerciseId: z.uuid(),
  barId: z.uuid().nullable(),
  weight: weightInputSchema,
  measuredOn: z.string().refine(isCalendarDay, "not a calendar day"),
  source: z.enum(["test", "manual"]),
});

export type OneRepMaxInput = z.infer<typeof oneRepMaxInputSchema>;

/** The columns of `one_rep_maxes` the app writes. Never the owner, the database derives it from the session. */
export type OneRepMaxRecord = {
  exercise_id: string;
  value_kg: number;
  entered_value: number | null;
  entered_unit: WeightUnit | null;
  bar_id: string | null;
  measured_on: string;
  source: OneRepMaxSource;
};

export type BuiltMax = { ok: true; record: OneRepMaxRecord } | { ok: false; error: "invalid_weight" | "weight_below_bar" };

/** A maximum that is typed by hand or tested. The typed value stays next to the kilograms. */
export function buildOneRepMaxRecord(input: OneRepMaxInput, bar: { weightKg: number } | null): BuiltMax {
  const valueKg = toKg(input.weight.value, input.weight.unit);
  if (valueKg <= 0) return { ok: false, error: "invalid_weight" };
  if (bar && valueKg < bar.weightKg) return { ok: false, error: "weight_below_bar" };
  return {
    ok: true,
    record: {
      exercise_id: input.exerciseId,
      value_kg: valueKg,
      entered_value: input.weight.value,
      entered_unit: input.weight.unit,
      bar_id: bar ? input.barId : null,
      measured_on: input.measuredOn,
      source: input.source,
    },
  };
}

/** A maximum estimated from a set. There is no typed value, the estimate is a computed number. */
export function buildEstimatedMaxRecord(params: {
  exerciseId: string;
  loadKg: number;
  reps: number;
  measuredOn: string;
}): BuiltMax | { ok: false; error: "not_estimable" } {
  const estimate = estimateOneRepMaxKg(params.loadKg, params.reps);
  if (estimate === null) return { ok: false, error: "not_estimable" };
  return {
    ok: true,
    record: {
      exercise_id: params.exerciseId,
      value_kg: estimate,
      entered_value: null,
      entered_unit: null,
      bar_id: null,
      measured_on: params.measuredOn,
      source: "estimated",
    },
  };
}

export type MaxRow = { id: string; exercise_id: string; value_kg: number; measured_on: string; created_at?: string | undefined };

/**
 * The current maximum of each exercise: the most recent day, and on the same day the one saved last.
 * A test and an estimate on the same day are different rows, the last saved wins.
 */
export function currentMaxes<T extends MaxRow>(rows: readonly T[]): Map<string, T> {
  const best = new Map<string, T>();
  for (const row of rows) {
    const held = best.get(row.exercise_id);
    if (!held || isNewer(row, held)) best.set(row.exercise_id, row);
  }
  return best;
}

function isNewer(a: MaxRow, b: MaxRow): boolean {
  if (a.measured_on !== b.measured_on) return a.measured_on > b.measured_on;
  return (a.created_at ?? "") > (b.created_at ?? "");
}
