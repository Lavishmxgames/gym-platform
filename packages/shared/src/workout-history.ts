import { z } from "zod";

// The History screen (issue 152): what the address may ask for. Months are calendar days of `performed_on`, which the server action
// computes from the time zone of the profile (UTC when it is not valid) when a workout starts, never the UTC day of `ended_at`. Every value is read with a strict format or a whitelist and a bad one
// falls back to its default, so a stale or hostile link still opens the list. Nothing here is ever pasted into a query as text.

export const HISTORY = {
  /** Finished workouts on a page of the list */
  pageSize: 20,
  /** Highest page number the list accepts */
  maxPage: 500,
  /** Most months the month filter offers, the newest ones */
  monthsMax: 60,
  /** Most routines the routine filter offers */
  routinesMax: 100,
} as const;

export type HistoryQuery = {
  /** `YYYY-MM`, one of the months the person has finished workouts in, or null for all of them */
  month: string | null;
  /** The id of one of the routines of the person, or null for all of them */
  routine: string | null;
  page: number;
};

type RawParam = string | string[] | undefined;
const first = (value: RawParam): string | undefined => (Array.isArray(value) ? value[0] : value);

const monthPattern = /^(20[0-9]{2}|21[0-9]{2})-(0[1-9]|1[0-2])$/;

/** True for `YYYY-MM` of a real month between 2000 and 2199 */
export const isMonthKey = (value: string): boolean => monthPattern.test(value);

/** The first day of a month and of the next one, to read `performed_on >= from` and `< to`. Null for anything that is not `YYYY-MM` */
export function monthRange(month: string): { from: string; to: string } | null {
  const match = monthPattern.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const number = Number(match[2]);
  const pad = (value: number) => String(value).padStart(2, "0");
  return { from: `${year}-${pad(number)}-01`, to: number === 12 ? `${year + 1}-01-01` : `${year}-${pad(number + 1)}-01` };
}

/** The `YYYY-MM` of a calendar day `YYYY-MM-DD`, or null when it is not one */
export function monthOfDay(day: string): string | null {
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(day) && isMonthKey(day.slice(0, 7)) ? day.slice(0, 7) : null;
}

/** Every month from `newest` back to `oldest` (both `YYYY-MM`), newest first, at most `limit`. Empty when either is not a month or they are reversed */
export function monthsBetween(oldest: string, newest: string, limit: number = HISTORY.monthsMax): string[] {
  if (!isMonthKey(oldest) || !isMonthKey(newest) || oldest > newest) return [];
  const months: string[] = [];
  let year = Number(newest.slice(0, 4));
  let month = Number(newest.slice(5, 7));
  while (months.length < limit) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    if (key < oldest) break;
    months.push(key);
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return months;
}

/**
 * Reads the address of the list. `routineIds` are the routines of the person and `months` the months the filter offers: a routine or a
 * month that is not in them falls back to "all". Pass `null` when the list could not be read: nothing is then known to be valid and the
 * filter is dropped (a month still has to be a strict `YYYY-MM`, it only narrows a read that RLS and the owner id already scope).
 * Arrays and repeated parameters use the first value.
 */
export function parseHistoryQuery(raw: Record<string, RawParam>, known: { routineIds: readonly string[] | null; months: readonly string[] | null }): HistoryQuery {
  const monthValue = first(raw.mes);
  const month = typeof monthValue === "string" && isMonthKey(monthValue) && (known.months === null || known.months.includes(monthValue)) ? monthValue : null;
  const routineValue = first(raw.rutina);
  const routineId = z.uuid().safeParse(routineValue);
  const routine = routineId.success && known.routineIds !== null && known.routineIds.some((id) => id.toLowerCase() === routineId.data.toLowerCase()) ? routineId.data.toLowerCase() : null;
  const pageValue = z.string().regex(/^[0-9]{1,3}$/).safeParse(first(raw.pagina));
  const pageNumber = pageValue.success ? Number(pageValue.data) : 1;
  return { month, routine, page: Math.min(Math.max(pageNumber, 1), HISTORY.maxPage) };
}
