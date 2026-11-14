import { compareMaxesNewestFirst, currentMaxes, replacedIds } from "@gym/shared";
import type { MaxRow } from "@/lib/maxes-data";

// The maxes of each exercise by month, for the Progress tab (issue 134). Pure functions over rows already read, tested without a
// database. Nothing here judges: a max is a number, a date and the way it was obtained. No points, no records, no comparison.

/** Months the history shows, the month of today included */
export const MAX_HISTORY_MONTHS = 12;

/** Exercises that get a card on Progress, the ones whose current max is the newest. The maxes screen has all of them */
export const MAX_HISTORY_CARDS = 6;

export type MaxMonth = { month: string; row: MaxRow };

export type ExerciseMaxes = {
  exerciseId: string;
  /** The max in force today by the same rule as the maxes screen (newest, corrections respected) */
  current: MaxRow;
  /** One entry per month that has a max, oldest first: the last max measured in that month. Months without one are not invented */
  months: MaxMonth[];
};

/** The `YYYY-MM` that is `count` months before the month of `day`. */
export function monthBefore(day: string, count: number): string {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const index = year * 12 + (month - 1) - count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** First day of the history: the first of the oldest month shown */
export function maxHistoryStart(today: string): string {
  return `${monthBefore(today, MAX_HISTORY_MONTHS - 1)}-01`;
}

/**
 * The maxes of each exercise by month. Rows that a correction replaces are left out of the months and of the current max, so a
 * wrong entry never shows again once it was corrected. Within a month the newest row wins by the same rule as everywhere
 * (day, then the one saved last). A test and an estimate stay separate rows: the row that wins keeps its own type, which is
 * written next to the value. Exercises come newest current max first. Rows measured after today are left out of everything, the current max included.
 */
export function maxesByExercise(allRows: readonly MaxRow[], today: string): ExerciseMaxes[] {
  // A row dated after today is not part of this view at all, neither the months nor the current max
  const rows = allRows.filter((row) => row.measured_on <= today);
  const replaced = replacedIds(rows);
  const start = maxHistoryStart(today);
  const live = rows.filter((row) => !replaced.has(row.id));
  const perExercise = new Map<string, Map<string, MaxRow>>();
  for (const row of live) {
    if (row.measured_on < start) continue;
    const months = perExercise.get(row.exercise_id) ?? new Map<string, MaxRow>();
    const month = row.measured_on.slice(0, 7);
    const held = months.get(month);
    if (!held || compareMaxesNewestFirst(row, held) < 0) months.set(month, row);
    perExercise.set(row.exercise_id, months);
  }
  return [...currentMaxes(rows).values()]
    .sort(compareMaxesNewestFirst)
    .map((current) => ({
      exerciseId: current.exercise_id,
      current,
      months: [...(perExercise.get(current.exercise_id) ?? new Map<string, MaxRow>()).entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([month, row]) => ({ month, row })),
    }));
}
