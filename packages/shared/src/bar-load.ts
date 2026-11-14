import { z } from "zod";
import { fromKg, roundTo, toKg, type WeightUnit } from "./weight";

/**
 * How the number a person types relates to the bar.
 * `total`: the number is everything on the bar, the bar included.
 * `plates`: the number is only the plates (all of them, both sides) and the bar is added on top.
 */
export const weightModes = ["total", "plates"] as const;
export const weightModeSchema = z.enum(weightModes);
export type WeightMode = z.infer<typeof weightModeSchema>;

/** The database limit of a load, the same one for a set and for a max. */
export const MAX_LOAD_KG = 2000;
/** The largest number a person can type, in the unit they chose. It is the limit of `weightInputSchema`. */
export const MAX_TYPED_WEIGHT = 2000;

/**
 * Bars that are sold with a round weight in pounds. A 20 kg bar is a 45 lb bar, not the 44.09 lb of converting it, and a
 * 15 kg bar is a 35 lb bar. The kilograms are what the table of bars stores, the pounds are the nominal value shown to a person
 * who uses pounds. Any other bar has no nominal value in pounds and keeps its stored kilograms.
 */
const NOMINAL_POUNDS: readonly { kg: number; lb: number }[] = [
  { kg: 20, lb: 45 },
  { kg: 15, lb: 35 },
];
const SAME_BAR_KG = 0.0005;

function nominalPounds(barKg: number): number | null {
  return NOMINAL_POUNDS.find((bar) => Math.abs(bar.kg - barKg) < SAME_BAR_KG)?.lb ?? null;
}

/** Exact value of a bar in a unit, never rounded: the nominal pounds of a standard bar, else the conversion of its kilograms. */
export function barInUnit(barKg: number, unit: WeightUnit): number {
  if (unit === "kg") return barKg;
  return nominalPounds(barKg) ?? fromKg(barKg, unit);
}

/**
 * The weight of a bar for a label. A standard bar shows its nominal value (20 kg or 45 lb, 15 kg or 35 lb). Any other bar is
 * rounded for the screen only, as every displayed weight is. Nothing stored is ever rewritten from this number.
 */
export function displayBarWeight(barKg: number, unit: WeightUnit): number {
  if (unit === "lb") {
    const nominal = nominalPounds(barKg);
    if (nominal !== null) return nominal;
  }
  const exact = barInUnit(barKg, unit);
  return roundTo(exact, unit === "kg" ? 0.25 : 0.5);
}

/**
 * The kilograms to store as the weight of the bar used with a unit. For a person who uses kilograms it is the bar as it is. For a
 * standard bar in pounds it is the exact conversion of the nominal value (45 lb is 20.412 kg), so a total of 45 lb on that bar is
 * exactly the bar. Any other bar keeps its stored kilograms.
 */
export function barKgForUnit(barKg: number, unit: WeightUnit): number {
  if (unit === "kg") return barKg;
  const nominal = nominalPounds(barKg);
  return nominal === null ? barKg : toKg(nominal, "lb");
}

export type BarLoadInput = {
  /** The number as typed, in `unit`. */
  typed: number;
  unit: WeightUnit;
  mode: WeightMode;
  /** The kilograms the table of bars stores for the chosen bar, null when there is no bar. */
  barKg: number | null;
};

export type BarLoad = {
  /** Everything on the bar, in kilograms with three decimals. This is what is stored as the load. */
  totalKg: number;
  /** The bar in kilograms as it is stored with the set. Zero when there is no bar. */
  barKg: number;
  /** The plates in kilograms (both sides). */
  platesKg: number;
  /** Plates on each side in kilograms. */
  perSideKg: number;
  /** The same three parts in the unit of the person, for the summary. Rounded only to three decimals, never for the screen. */
  total: number;
  plates: number;
  bar: number;
  /** What to keep as the typed value: the typed number in `total` mode, the total in the unit in `plates` mode. */
  entered: number;
};

export type BarLoadResult = { ok: true; load: BarLoad } | { ok: false; error: "invalid_weight" | "weight_below_bar" | "plates_required" };

const round3 = (value: number) => roundTo(value, 0.001);

/**
 * Turns a typed number into the load to store. This is the one rule for sets and maxes.
 *
 * `total`: the number is the total in the unit typed. It becomes kilograms with `toKg` and must cover the bar.
 * `plates`: the number is the plates only. The bar is added in the unit typed (45 lb or 20 kg) and the sum becomes kilograms once,
 * so 90 lb of plates on the 45 lb bar is 135 lb, 61.235 kg, and the typed total kept next to it is exactly 135.
 * No bar adds nothing, both modes then give the same total.
 *
 * Fails closed: not a number, zero or less, above 2000 in the unit typed, a total above 2000 kg, or a total lighter than the bar.
 * Zero plates, or so few that the total equals the bar, is refused with `plates_required` when there is a bar: a bare bar is
 * logged as a total equal to the bar. Nothing is rounded except the final kilograms
 * (three decimals) and the numbers kept for the summary, a stored value is never rewritten.
 */
export function resolveBarLoad({ typed, unit, mode, barKg }: BarLoadInput): BarLoadResult {
  if (!Number.isFinite(typed) || typed > MAX_TYPED_WEIGHT) return { ok: false, error: "invalid_weight" };
  if (barKg !== null && (!Number.isFinite(barKg) || barKg < 0)) return { ok: false, error: "invalid_weight" };

  const hasBar = barKg !== null && barKg > 0;
  // Plates only needs plates. A bare bar is a total equal to the bar, and the message says so
  if (typed <= 0) return { ok: false, error: mode === "plates" && hasBar ? "plates_required" : "invalid_weight" };
  const barInTheUnit = hasBar ? barInUnit(barKg, unit) : 0;
  const storedBarKg = hasBar ? barKgForUnit(barKg, unit) : 0;

  const totalInUnit = mode === "plates" ? typed + barInTheUnit : typed;
  const totalKg = toKg(totalInUnit, unit);
  if (totalKg <= 0 || totalKg > MAX_LOAD_KG) return { ok: false, error: "invalid_weight" };
  if (totalKg < storedBarKg) return { ok: false, error: "weight_below_bar" };

  const platesKg = round3(totalKg - storedBarKg);
  // So few plates that the total equals the bar (0.0001 kg) would store a bare bar as if plates were added
  if (mode === "plates" && hasBar && platesKg <= 0) return { ok: false, error: "plates_required" };
  return {
    ok: true,
    load: {
      totalKg,
      barKg: storedBarKg,
      platesKg,
      perSideKg: round3(platesKg / 2),
      total: round3(totalInUnit),
      plates: Math.max(0, round3(totalInUnit - barInTheUnit)),
      bar: round3(barInTheUnit),
      entered: mode === "plates" ? round3(totalInUnit) : typed,
    },
  };
}

/**
 * The number to show in the weight field for a prescribed suggestion, which is always a TOTAL on the bar. In `total` mode, or with
 * no bar, it is the suggestion as it is. In `plates` mode it is the suggestion minus the bar in the unit, never below zero, so a
 * prescribed 100 kg on the 20 kg bar starts as 80 kg of plates and is not logged as 120 kg.
 */
export function suggestionForMode(params: { suggested: number; unit: WeightUnit; mode: WeightMode; barKg: number | null }): number {
  const { suggested, unit, mode, barKg } = params;
  if (mode === "total" || barKg === null || barKg <= 0) return suggested;
  return Math.max(0, round3(suggested - barInUnit(barKg, unit)));
}
