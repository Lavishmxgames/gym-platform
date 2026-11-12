import { HISTORY, type HistoryQuery } from "@gym/shared";
import { z } from "zod";

// Shapes and pure rules of the History screen (issue 152). The page reads with the session of the person, always with the own id in the query
// and row level security under it. These functions only shape what came back, and are tested without a database.

/** One finished workout of the list: the log, the session it followed and the routine and week of that session */
export const LOG_COLUMNS = "id, workout_id, performed_on, started_at, ended_at, workouts(title, program_weeks(week_number, programs(id, name)))";
/** The same, with inner joins, to narrow the list to one routine through `workouts.program_weeks.program_id` */
export const LOG_COLUMNS_BY_ROUTINE = "id, workout_id, performed_on, started_at, ended_at, workouts!inner(title, program_weeks!inner(week_number, program_id, programs(id, name)))";

export const historyLogSchema = z.object({
  id: z.uuid(),
  workout_id: z.uuid().nullable(),
  performed_on: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/),
  started_at: z.string().nullable(),
  ended_at: z.string(),
  workouts: z
    .object({
      title: z.string(),
      program_weeks: z.object({ week_number: z.number().int(), programs: z.object({ id: z.uuid(), name: z.string() }).nullable() }).nullable(),
    })
    .nullable(),
});
export type HistoryLog = z.infer<typeof historyLogSchema>;

/** The open workout of the person, for the quiet row at the top */
export const OPEN_COLUMNS = "id, performed_on, started_at, workouts(title), set_logs(count)";
export const openLogSchema = z.object({
  id: z.uuid(),
  performed_on: z.string(),
  started_at: z.string().nullable(),
  workouts: z.object({ title: z.string() }).nullable(),
  set_logs: z.array(z.object({ count: z.number().int() })),
});
export type OpenLog = z.infer<typeof openLogSchema>;

/** What counting the sets of a page reads: the line each set answers, and the sets each saved line prescribed */
export const setCountSchema = z.object({ workout_log_id: z.uuid(), planned_line_id: z.uuid().nullable() });
export const prescriptionCountSchema = z.object({ workout_log_id: z.uuid(), workout_exercise_id: z.uuid(), sets: z.number().int().nullable() });
export type SetCountRow = z.infer<typeof setCountSchema>;
export type PrescriptionCountRow = z.infer<typeof prescriptionCountSchema>;

/** The routines of the person for the filter */
export const routineOptionSchema = z.object({ id: z.uuid(), name: z.string() });
export type RoutineOption = z.infer<typeof routineOptionSchema>;

/** The rows to read for a page: one before it and one after it are read too, to say that a month continues across pages */
export function pageWindow(page: number): { from: number; to: number } {
  const offset = (page - 1) * HISTORY.pageSize;
  return { from: Math.max(0, offset - 1), to: offset + HISTORY.pageSize };
}

/** Splits the rows of `pageWindow` into the row before the page, the rows of the page and the row after it */
export function splitWindow<T>(rows: readonly T[], page: number): { previous: T | null; items: T[]; next: T | null } {
  const skip = page > 1 ? 1 : 0;
  return { previous: skip === 1 ? (rows[0] ?? null) : null, items: rows.slice(skip, skip + HISTORY.pageSize), next: rows[skip + HISTORY.pageSize] ?? null };
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / HISTORY.pageSize));
}

export type MonthGroup<T> = {
  /** `YYYY-MM` of the day each row was done on: the day of the person, never the UTC day of the end */
  month: string;
  items: T[];
  /** The month began on the page before */
  fromPrevious: boolean;
  /** The month goes on in the page after */
  toNext: boolean;
};

const monthOf = (day: string): string => day.slice(0, 7);

/**
 * Groups rows that are already sorted by day, newest first, by the month of `performed_on`. That column is a calendar day the server action
 * computes from the time zone of the profile (UTC when it is not valid) when the workout starts, so a workout that ended after midnight UTC (or in another month of
 * another zone) stays in its own month. `previous` and `next` are the neighbours of the page, to tell that a month continues.
 */
export function groupByMonth<T extends { performed_on: string }>(items: readonly T[], previous: { performed_on: string } | null, next: { performed_on: string } | null): MonthGroup<T>[] {
  const groups: MonthGroup<T>[] = [];
  for (const item of items) {
    const month = monthOf(item.performed_on);
    const last = groups[groups.length - 1];
    if (last && last.month === month) last.items.push(item);
    else groups.push({ month, items: [item], fromPrevious: false, toNext: false });
  }
  const head = groups[0];
  const tail = groups[groups.length - 1];
  if (head && previous && monthOf(previous.performed_on) === head.month) head.fromPrevious = true;
  if (tail && next && monthOf(next.performed_on) === tail.month) tail.toNext = true;
  return groups;
}

/** Whole minutes between the start and the end, or null when either is missing or the end is before the start */
export function durationMinutes(startedAt: string | null, endedAt: string | null): number | null {
  if (!startedAt || !endedAt) return null;
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return Math.round((end - start) / 60_000);
}

/**
 * How many sets were done, as words and never as a score:
 * * `of`: sets done out of the sets the saved prescription asked for. A line counts at most the sets it prescribed, so an extra set
 *   never makes "19 of 18", and a set that answers no line of the copy is not counted
 * * `count`: sets with nothing to compare them to (a free workout, or one finished before the copy existed)
 * * `none`: no sets, and how many free text lines the copy holds (a run, mobility)
 */
export type SeriesSummary = { kind: "of"; done: number; total: number } | { kind: "count"; count: number } | { kind: "none"; notes: number };

export function summarizeSeries(sets: readonly Pick<SetCountRow, "planned_line_id">[], prescriptions: readonly Pick<PrescriptionCountRow, "workout_exercise_id" | "sets">[]): SeriesSummary {
  const total = prescriptions.reduce((sum, line) => sum + (line.sets ?? 0), 0);
  if (prescriptions.length === 0 || total === 0) {
    if (sets.length > 0) return { kind: "count", count: sets.length };
    return { kind: "none", notes: prescriptions.length };
  }
  const doneByLine = new Map<string, number>();
  for (const set of sets) {
    if (set.planned_line_id) doneByLine.set(set.planned_line_id, (doneByLine.get(set.planned_line_id) ?? 0) + 1);
  }
  const done = prescriptions.reduce((sum, line) => sum + Math.min(doneByLine.get(line.workout_exercise_id) ?? 0, line.sets ?? 0), 0);
  return { kind: "of", done, total };
}

/** The months of the filter grouped by year, newest year first, each with its months newest first */
export function monthsByYear(months: readonly string[]): { year: string; months: string[] }[] {
  const years: { year: string; months: string[] }[] = [];
  for (const month of months) {
    const year = month.slice(0, 4);
    const last = years[years.length - 1];
    if (last && last.year === year) last.months.push(month);
    else years.push({ year, months: [month] });
  }
  return years;
}

/** The address of the list with some parameters changed. Only what is set is written and the page goes back to the first one unless it is given */
export function historyHref(query: HistoryQuery, change: Partial<HistoryQuery> = {}): string {
  const next = { ...query, page: 1, ...change };
  const params = new URLSearchParams();
  if (next.month) params.set("mes", next.month);
  if (next.routine) params.set("rutina", next.routine);
  if (next.page > 1) params.set("pagina", String(next.page));
  const text = params.toString();
  return text ? `/app/programs/history?${text}` : "/app/programs/history";
}
