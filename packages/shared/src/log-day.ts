import { z } from "zod";
import { isCalendarDay } from "./strength";
import { dayInTimeZone } from "./workout";

// The day a workout log of a routine session is dated (issue 325, ADR 0035). The database enforces the limits too (migration 0044).

/** The value of the radio "another day": the day is then the one of the date field */
export const OTHER_DAY = "other";

type Routine = { startsOn: string | null; status: string };

/**
 * The days a past session can be logged with: from the start of the routine to today, in the days of the person. Null when there is no
 * earlier day to choose: a draft, a routine without a start date, or one that starts today or later.
 */
export function pastLogWindow(routine: Routine, today: string): { min: string; max: string } | null {
  const { startsOn, status } = routine;
  if (status === "draft" || startsOn === null || !isCalendarDay(startsOn) || startsOn >= today) return null;
  return { min: startsOn, max: today };
}

/** True when a new log of a session of the routine may carry this day. Today always can, a past day only inside the window */
export function isAllowedLogDay(day: string, routine: Routine, today: string): boolean {
  if (!isCalendarDay(day)) return false;
  if (day === today) return true;
  const window = pastLogWindow(routine, today);
  return window !== null && day >= window.min && day <= window.max;
}

const calendarDay = z.string().refine(isCalendarDay, "not a calendar day");

/**
 * True when the date field holds a date that is not the one the chosen radio stands for. It happens when the page sends the form
 * before it is interactive, or without JavaScript. Starting then would ignore what the person typed, so it is refused.
 */
export function hasIgnoredLogDay(day: unknown, otherDay: unknown): boolean {
  return typeof otherDay === "string" && otherDay !== "" && day !== OTHER_DAY && day !== otherDay;
}

/**
 * The day the start form sends. `day` is the value of the chosen radio, a date or "other", and `otherDay` the date field. The answer
 * is the chosen day. A date typed next to a radio that stands for another day is refused (`hasIgnoredLogDay`).
 */
export const logDayChoiceSchema = z.union([
  z
    .object({ day: calendarDay, otherDay: z.unknown() })
    .refine(({ day, otherDay }) => !hasIgnoredLogDay(day, otherDay), "ignored_day")
    .transform(({ day }) => day),
  z.object({ day: z.literal(OTHER_DAY), otherDay: calendarDay }).transform(({ otherDay }) => otherDay),
]);

/** True when the log is dated before the day it was opened, in the zone of the person: its times say nothing about the workout */
export function isBackdatedLog(performedOn: string, startedAt: string | null, timeZone: string): boolean {
  if (startedAt === null) return false;
  const started = new Date(startedAt);
  if (Number.isNaN(started.getTime())) return false;
  return performedOn < dayInTimeZone(timeZone, started);
}
