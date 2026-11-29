import { z } from "zod";
import { resolveBarLoad, weightModeSchema } from "./bar-load";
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
  /** `total` (the default): the weight includes the bar. `plates`: the weight is only the plates and the bar is added. */
  weightMode: weightModeSchema.optional(),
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

export type BuiltMax = { ok: true; record: OneRepMaxRecord } | { ok: false; error: "invalid_weight" | "weight_below_bar" | "plates_required" };

/** A maximum that is typed by hand or tested. The typed value stays next to the kilograms. */
export function buildOneRepMaxRecord(input: OneRepMaxInput, bar: { weightKg: number } | null): BuiltMax {
  const resolved = resolveBarLoad({ typed: input.weight.value, unit: input.weight.unit, mode: input.weightMode ?? "total", barKg: bar ? bar.weightKg : null });
  if (!resolved.ok) return resolved;
  return {
    ok: true,
    record: {
      exercise_id: input.exerciseId,
      value_kg: resolved.load.totalKg,
      entered_value: resolved.load.entered,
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

/**
 * A typed weight converted to the other unit for the form, not for storage. It keeps one decimal, because a typed max
 * is not a load on the bar: 80 lb is 36.3 kg, 80 kg is 176.4 lb, 135 lb is 61.2 kg. Plate rounding belongs to the
 * loads of a percent (loadAtPercent) and stays there. Null when there is nothing sensible to show: no number, not
 * above zero, above the 2000 limit of the field (also after converting), or a result that rounds to zero.
 * The same unit returns the value untouched.
 */
export function convertTypedWeight(value: number, from: WeightUnit, to: WeightUnit): number | null {
  if (!Number.isFinite(value) || value <= 0 || value > 2000) return null;
  if (from === to) return value;
  const rounded = Math.round(fromKg(toKg(value, from), to) * 10) / 10;
  return rounded > 0 && rounded <= 2000 ? rounded : null;
}

/** A correction: the same as a new max, plus the row it replaces. The exercise is the one of the replaced row. */
export const oneRepMaxCorrectionSchema = oneRepMaxInputSchema.extend({ correctsId: z.uuid() });

export type OneRepMaxCorrection = z.infer<typeof oneRepMaxCorrectionSchema>;

export type BuiltCorrection = { ok: true; record: OneRepMaxRecord & { corrects_id: string } } | { ok: false; error: "invalid_weight" | "weight_below_bar" | "plates_required" };

/** Builds the row that replaces another one. The old row is never edited, the history keeps both. */
export function buildCorrectionRecord(input: OneRepMaxCorrection, bar: { weightKg: number } | null): BuiltCorrection {
  const built = buildOneRepMaxRecord(input, bar);
  if (!built.ok) return built;
  return { ok: true, record: { ...built.record, corrects_id: input.correctsId } };
}

export type MaxRow = {
  id: string;
  exercise_id: string;
  value_kg: number;
  measured_on: string;
  created_at?: string | undefined;
  /** The row this one replaces, when it is a correction. */
  corrects_id?: string | null | undefined;
};

/** A timestamp as text, from the database, in a form that sorts by time: whole seconds and the fraction to 9 digits. */
function timestampKey(value: string | undefined): { seconds: number; fraction: string } {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(value ?? "");
  if (!match) return { seconds: Number.NEGATIVE_INFINITY, fraction: "" };
  const zone = match[4] ?? "Z";
  const normalized = zone === "Z" ? "Z" : zone.length === 3 ? `${zone}:00` : zone.length === 5 ? `${zone.slice(0, 3)}:${zone.slice(3)}` : zone;
  const seconds = Date.parse(`${match[1]}T${match[2]}${normalized}`) / 1000;
  return { seconds: Number.isNaN(seconds) ? Number.NEGATIVE_INFINITY : seconds, fraction: (match[3] ?? "").padEnd(9, "0") };
}

/**
 * The order of maxes, newest first, with an explicit tie rule that the database uses too:
 * 1. the most recent measured_on (the day of the test)
 * 2. on the same day, the one saved last (created_at, down to the fraction of a second)
 * 3. if they were saved in the same instant, the larger id, so the order is the same on every read
 * Returns a negative number when `a` comes before `b`.
 */
export function compareMaxesNewestFirst(a: MaxRow, b: MaxRow): number {
  if (a.measured_on !== b.measured_on) return a.measured_on > b.measured_on ? -1 : 1;
  const left = timestampKey(a.created_at);
  const right = timestampKey(b.created_at);
  if (left.seconds !== right.seconds) return left.seconds > right.seconds ? -1 : 1;
  if (left.fraction !== right.fraction) return left.fraction > right.fraction ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id > b.id ? -1 : 1;
}

/** Ids of the rows that a correction replaces. They stay in the history but are never the current max. */
export function replacedIds(rows: readonly MaxRow[]): Set<string> {
  const ids = new Set<string>();
  for (const row of rows) if (row.corrects_id) ids.add(row.corrects_id);
  return ids;
}

/**
 * The current maximum of each exercise, by the order above, skipping the rows a correction replaces.
 * A test and an estimate on the same day are different rows, the last saved wins.
 */
export function currentMaxes<T extends MaxRow>(rows: readonly T[]): Map<string, T> {
  const replaced = replacedIds(rows);
  const best = new Map<string, T>();
  for (const row of rows) {
    if (replaced.has(row.id)) continue;
    const held = best.get(row.exercise_id);
    if (!held || compareMaxesNewestFirst(row, held) < 0) best.set(row.exercise_id, row);
  }
  return best;
}

/**
 * The maximum of each exercise as of a day, the one the database uses for a workout of that day (`app.fill_log_prescription`). A row
 * replaced by a correction never counts, whatever the day of the correction, and a max measured after the day is not known yet.
 */
export function maxesAsOf<T extends MaxRow>(rows: readonly T[], day: string): Map<string, T> {
  const replaced = replacedIds(rows);
  return currentMaxes(rows.filter((row) => row.measured_on <= day && !replaced.has(row.id)));
}
