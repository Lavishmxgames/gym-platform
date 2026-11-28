import { z } from "zod";
import { shiftDay } from "./check-in";
import { isCalendarDay } from "./strength";

/** The start date of a program may always go back this many days. The database function activate_program enforces the same window. */
export const PROGRAM_START_MIN_DAYS_BACK = 14;
/** How far ahead of today the start date of a program may be. */
export const PROGRAM_START_DAYS_AHEAD = 90;

/**
 * The first and the last day a program may start (ADR 0034), today being the date in the time zone of the person. It may go back
 * 14 days, or further while today still falls inside the program, which lasts seven days per week it has.
 */
export function programStartWindow(today: string, weeks: number): { min: string; max: string } {
  return { min: shiftDay(today, -Math.max(PROGRAM_START_MIN_DAYS_BACK, weeks * 7 - 1)), max: shiftDay(today, PROGRAM_START_DAYS_AHEAD) };
}

/** Where a start date is relative to the window of a program with that many weeks. */
export function programStartProblem(day: string, today: string, weeks: number): "too_early" | "too_late" | null {
  const window = programStartWindow(today, weeks);
  if (day < window.min) return "too_early";
  if (day > window.max) return "too_late";
  return null;
}

/** What the activation action reads of the program: its weeks, to know how far back it may start. */
export const activationProgramRowSchema = z.object({ program_weeks: z.array(z.object({ week_number: z.number().int() })) });

/** What the activation form sends: the program and the day it starts. The owner never comes from the form. */
export const activateProgramInputSchema = z.object({
  programId: z.uuid(),
  startsOn: z.string().refine(isCalendarDay, "not a calendar day"),
});
export type ActivateProgramInput = z.infer<typeof activateProgramInputSchema>;
