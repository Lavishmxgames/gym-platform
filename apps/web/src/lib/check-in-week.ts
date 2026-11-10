import { shiftDay } from "@gym/shared";
import { CHECK_IN_WINDOW_DAYS, weekdayOf } from "@/lib/dashboard-data";
import { weekdayName, weekdayNarrow } from "@/lib/format";

/** A day of the strip: done (a check-in exists), missed (none and the day is over) or today, done or still pending */
export type CheckInWeekState = "done" | "missed" | "today-done" | "today-pending";

export type CheckInWeekDay = {
  day: string;
  state: CheckInWeekState;
  /** One capital letter, read with the full name */
  narrow: string;
  name: string;
  /** Day of the month */
  number: number;
};

/**
 * The seven days that end today, oldest first, each with its state. It only looks at which days have a check-in: no score, no
 * streak and no judgment about a day without one. `doneDays` are days such as 2026-11-04, `today` is the day in the time zone of the person.
 */
export function checkInWeek(today: string, doneDays: readonly string[], locale: string): CheckInWeekDay[] {
  const done = new Set(doneDays);
  return Array.from({ length: CHECK_IN_WINDOW_DAYS }, (_, index) => {
    const day = shiftDay(today, index - (CHECK_IN_WINDOW_DAYS - 1));
    const weekday = weekdayOf(day);
    const state: CheckInWeekState = day === today ? (done.has(day) ? "today-done" : "today-pending") : done.has(day) ? "done" : "missed";
    return { day, state, narrow: weekdayNarrow(weekday, locale).toLocaleUpperCase(locale), name: weekdayName(weekday, locale), number: Number(day.slice(8, 10)) };
  });
}
