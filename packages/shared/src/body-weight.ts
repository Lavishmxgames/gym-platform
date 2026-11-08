import { z } from "zod";
import { isCalendarDay } from "./strength";
import { toKg, weightInputSchema } from "./weight";

/** The database refuses a weight outside this range (migration 0025). Kilograms, the unit we store. */
export const WEIGHT_MIN_KG = 20;
export const WEIGHT_MAX_KG = 500;

/** A weight older than this many days (or none at all) makes the check-in screen offer to enter a new one. */
export const WEIGHT_REMINDER_DAYS = 7;

/** The weekly weight as a person types it, in the unit they chose. It must be plausible once converted to kg. */
export const weeklyWeightInputSchema = weightInputSchema.refine(
  (input) => {
    const kg = toKg(input.value, input.unit);
    return kg >= WEIGHT_MIN_KG && kg <= WEIGHT_MAX_KG;
  },
  { message: "range", path: ["value"] },
);
export type WeeklyWeightInput = z.infer<typeof weeklyWeightInputSchema>;

/** Row of `body_metrics` as the database returns it. The numeric may arrive as text. */
export const bodyWeightRowSchema = z.object({
  id: z.uuid(),
  measured_on: z.string().refine(isCalendarDay),
  weight_kg: z.coerce.number(),
});

/** Whole days from `from` to `to`, both calendar days, negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * True when the weekly reminder should show: there is no weight, or the last one is at least 7 days old. The days
 * are the ones in the time zone of the person. A weight from the future (a clock or time zone change) never nags.
 */
export function weightReminderDue(lastWeighedOn: string | null, today: string): boolean {
  if (lastWeighedOn === null) return true;
  return daysBetween(lastWeighedOn, today) >= WEIGHT_REMINDER_DAYS;
}
