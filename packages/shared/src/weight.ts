import { z } from "zod";

export const weightUnits = ["kg", "lb"] as const;

export const weightUnitSchema = z.enum(weightUnits);

export type WeightUnit = z.infer<typeof weightUnitSchema>;

/** Exact definition of the avoirdupois pound. */
export const KG_PER_LB = 0.45359237;

/** Weight as typed by a person, in the unit they chose. */
export const weightInputSchema = z.object({
  value: z.number().positive().max(2000),
  unit: weightUnitSchema,
});

export type WeightInput = z.infer<typeof weightInputSchema>;

export function roundTo(value: number, step: number): number {
  if (step <= 0) throw new RangeError("step must be greater than zero");
  return Math.round(value / step) * step;
}

/** Converts to kilograms and keeps three decimals, which is what we store. */
export function toKg(value: number, unit: WeightUnit): number {
  const kg = unit === "kg" ? value : value * KG_PER_LB;
  return roundTo(kg, 0.001);
}

export function fromKg(kg: number, unit: WeightUnit): number {
  return unit === "kg" ? kg : kg / KG_PER_LB;
}

export function convertWeight(value: number, from: WeightUnit, to: WeightUnit): number {
  return from === to ? value : fromKg(toKg(value, from), to);
}

/**
 * Value to show on screen. When the unit matches the one typed, the original
 * value is returned untouched so 135 lb never turns into 135.01 lb.
 */
export function displayWeight(
  kg: number,
  unit: WeightUnit,
  entered?: { value: number; unit: WeightUnit },
): number {
  if (entered && entered.unit === unit) return entered.value;
  return roundTo(fromKg(kg, unit), unit === "kg" ? 0.25 : 0.5);
}

export function formatWeight(value: number, unit: WeightUnit): string {
  const text = Number.isInteger(value) ? value.toString() : value.toFixed(2).replace(/0+$/, "");
  return `${text} ${unit}`;
}

/** Total load is the bar plus everything added on top. Dumbbells and machines use a bar of zero. */
export function totalLoadKg(barKg: number, addedKg: number): number {
  if (barKg < 0 || addedKg < 0) throw new RangeError("weights cannot be negative");
  return roundTo(barKg + addedKg, 0.001);
}

/** Weight to put on each side of the bar. Throws when the total is lighter than the bar. */
export function plateLoadPerSideKg(totalKg: number, barKg: number): number {
  if (totalKg < barKg) throw new RangeError("total load is lighter than the bar");
  return roundTo((totalKg - barKg) / 2, 0.001);
}
