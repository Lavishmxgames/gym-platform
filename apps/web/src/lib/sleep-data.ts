import type { ChartPoint } from "@gym/shared";
import { z } from "zod";
import { weightTrendStart } from "@/lib/dashboard-data";

// Sleep and effort from the daily check-in, for the Progress tab (issue 134). Pure functions over rows already read, tested
// without a database. The check-in is the person's own report, readable only by them (ADR 0010), so nothing here compares,
// scores or judges: it returns the real values, newest first for the table and oldest first for the line.

/** Most rows one period reads, newest first. There is one check-in a day, so a year fits */
export const SLEEP_PERIOD_LIMIT = 400;

/** Narrowest span of the vertical scale, so a small change never looks big: 2 hours of sleep, 3 steps of effort */
export const SLEEP_MIN_RANGE = 2;
export const EFFORT_MIN_RANGE = 3;

/** Columns read: only what the view shows, never the notes */
export const SLEEP_COLUMNS = "checked_on, sleep_hours, sleep_quality, session_effort";

/** Row of `daily_check_ins` as the database returns it. Numbers may arrive as text, so they are coerced */
export const sleepRowSchema = z.object({
  checked_on: z.string(),
  sleep_hours: z.coerce.number().nullable(),
  sleep_quality: z.number().int().nullable(),
  session_effort: z.number().int().nullable(),
});
export type SleepRow = z.infer<typeof sleepRowSchema>;

export type SleepEntry = { day: string; hours: number | null; quality: number | null; effort: number | null };

export type SleepSeries = {
  /** Days with at least one value, newest first: the same values that are drawn, for the table */
  entries: SleepEntry[];
  /** Hours slept per day, oldest first. Only days that have the value */
  hours: ChartPoint[];
  /** Effort of the session per day, oldest first. Only days that have the value */
  effort: ChartPoint[];
};

// The database refuses anything outside these ranges (migration 0015), so a row outside them is dropped, never drawn
const inRange = (value: number | null, min: number, max: number): number | null => (value !== null && Number.isFinite(value) && value >= min && value <= max ? value : null);

/**
 * The entries of the last `days` days that end `today`. A day outside the window, in the future or without any usable value
 * is dropped. Check-ins are unique per day, so there is nothing to merge. The rows may come in any order.
 */
export function sleepSeries(rows: readonly SleepRow[], today: string, days: number): SleepSeries {
  const start = weightTrendStart(today, days);
  const entries = rows
    .filter((row) => row.checked_on >= start && row.checked_on <= today)
    .map((row): SleepEntry => ({ day: row.checked_on, hours: inRange(row.sleep_hours, 0, 24), quality: inRange(row.sleep_quality, 1, 5), effort: inRange(row.session_effort, 1, 10) }))
    .filter((entry) => entry.hours !== null || entry.quality !== null || entry.effort !== null)
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  const line = (pick: (entry: SleepEntry) => number | null): ChartPoint[] =>
    [...entries]
      .reverse()
      .flatMap((entry) => {
        const value = pick(entry);
        return value === null ? [] : [{ day: entry.day, value }];
      });
  return { entries, hours: line((entry) => entry.hours), effort: line((entry) => entry.effort) };
}
