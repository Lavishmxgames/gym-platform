import { z } from "zod";
import { shiftDay } from "./check-in";
import { isCalendarDay } from "./strength";

/** How far the start date of a program may be from today. The database function activate_program enforces the same window. */
export const PROGRAM_START_DAYS_BACK = 14;
export const PROGRAM_START_DAYS_AHEAD = 90;

/** The first and the last day a program may start, today being the date in the time zone of the person. */
export function programStartWindow(today: string): { min: string; max: string } {
  return { min: shiftDay(today, -PROGRAM_START_DAYS_BACK), max: shiftDay(today, PROGRAM_START_DAYS_AHEAD) };
}

/** Where a start date is relative to the window. */
export function programStartProblem(day: string, today: string): "too_early" | "too_late" | null {
  const window = programStartWindow(today);
  if (day < window.min) return "too_early";
  if (day > window.max) return "too_late";
  return null;
}

/** What the activation form sends: the program and the day it starts. The owner never comes from the form. */
export const activateProgramInputSchema = z.object({
  programId: z.uuid(),
  startsOn: z.string().refine(isCalendarDay, "not a calendar day"),
});
export type ActivateProgramInput = z.infer<typeof activateProgramInputSchema>;
