import { bodyWeightRowSchema, daysBetween, displayWeight, isCalendarDay, shiftDay, weightUnitSchema, type ChartPoint, type WeightUnit } from "@gym/shared";
import { z } from "zod";
import { programRowSchema, type ProgramRow } from "@/lib/program-data";

// What the dashboard reads and how it decides what "today" and "this week" mean. Pure functions where possible, so the
// rules are tested without a database. Nothing here reads a prescription value: the prescribed load is computed by
// `prescriptionText` in lib/prescription.ts, the same code the program page uses.

/** Logs of the current week with the sets that were performed in them. Only the own rows are asked for, see the page. */
export const WEEK_LOG_COLUMNS =
  "id, workout_id, performed_on, ended_at, set_logs(id, exercise_id, workout_exercise_id, measure, set_number, reps, load_kg, entered_value, entered_unit)";

const numeric = z.coerce.number();

export const dashboardSetSchema = z.object({
  id: z.uuid(),
  exercise_id: z.uuid(),
  workout_exercise_id: z.uuid().nullable(),
  measure: z.enum(["reps", "seconds", "meters"]),
  set_number: z.number().int(),
  reps: z.number().int().nullable(),
  load_kg: numeric.nullable(),
  entered_value: numeric.nullable(),
  entered_unit: weightUnitSchema.nullable(),
});
export type DashboardSet = z.infer<typeof dashboardSetSchema>;

export const weekLogRowSchema = z.object({
  id: z.uuid(),
  workout_id: z.uuid().nullable(),
  performed_on: z.string().refine(isCalendarDay),
  ended_at: z.string().nullable(),
  set_logs: z.array(dashboardSetSchema),
});
export type WeekLogRow = z.infer<typeof weekLogRowSchema>;

/** The own programs that can still be followed, with the start date and the numbers of their weeks. */
export const PROGRAM_COLUMNS = "id, name, goal, status, origin, created_at, starts_on, program_weeks(week_number)";

export const dashboardProgramSchema = programRowSchema.extend({
  starts_on: z.string().nullable(),
  program_weeks: z.array(z.object({ week_number: z.number().int() })),
});
export type DashboardProgram = z.infer<typeof dashboardProgramSchema>;

/** Most sets read to draw the small chart. Newest first, so the last sessions are always inside. */
export const DASHBOARD_HISTORY_LIMIT = 500;

/** Weekday of a calendar day numbered like the program: 1 for Monday to 7 for Sunday. */
export function weekdayOf(day: string): number {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/** The seven days of the week of `today`, Monday first. */
export function weekDays(today: string): string[] {
  const monday = shiftDay(today, -(weekdayOf(today) - 1));
  return Array.from({ length: 7 }, (_, index) => shiftDay(monday, index));
}

/**
 * The program the dashboard follows. The active program wins (the database allows one per person, see ADR 0015) and,
 * for a person who has not activated any yet, the newest one that is still a draft. A finished program is never followed.
 * `programs` come newest first.
 */
export function pickProgram<T extends Pick<ProgramRow, "status">>(programs: readonly T[]): T | null {
  return programs.find((program) => program.status === "active") ?? programs.find((program) => program.status === "draft") ?? null;
}

export type CurrentWeek =
  | { kind: "none" }
  /** The start date is in the future: the program has not begun, today has no session of it */
  | { kind: "upcoming"; startsOn: string }
  /** The start date is set and the weeks of the program are over */
  | { kind: "ended" }
  /** `fromStart` is false when the program has no start date and the first week is shown */
  | { kind: "week"; week: number; position: number; total: number; fromStart: boolean };

/**
 * The week of the program that today falls in. It counts from `starts_on` when the program has one. Without a start
 * date nothing says which week the person is in, so the first week is shown and the screen says so.
 */
export function currentProgramWeek(startsOn: string | null, today: string, weekNumbers: readonly number[]): CurrentWeek {
  const weeks = [...weekNumbers].sort((a, b) => a - b);
  const first = weeks[0];
  if (first === undefined) return { kind: "none" };
  if (startsOn === null || !isCalendarDay(startsOn)) return { kind: "week", week: first, position: 1, total: weeks.length, fromStart: false };
  const elapsed = daysBetween(startsOn, today);
  if (elapsed < 0) return { kind: "upcoming", startsOn };
  const index = Math.floor(elapsed / 7);
  const week = weeks[index];
  if (week === undefined) return { kind: "ended" };
  return { kind: "week", week, position: index + 1, total: weeks.length, fromStart: true };
}

export type LineState = "done" | "pending";

/** A line is done when the person performed as many sets as it prescribes (one when it prescribes no number). */
export function lineState(prescribedSets: number | null, performed: number): LineState {
  return performed > 0 && performed >= (prescribedSets ?? 1) ? "done" : "pending";
}

/** The sets of a line performed on a day, in the order they were numbered. */
export function setsOfLine(logs: readonly WeekLogRow[], day: string, lineId: string): DashboardSet[] {
  return logs
    .filter((log) => log.performed_on === day)
    .flatMap((log) => log.set_logs)
    .filter((set) => set.workout_exercise_id === lineId)
    .sort((a, b) => a.set_number - b.set_number);
}

/** `missed` is a day before today with a session and no finished workout, `partial` has sets logged but no finished workout */
export type DayStatus = "done" | "partial" | "missed" | "today" | "pending" | "rest";

export type WeekDay = { day: string; weekday: number; isToday: boolean; titles: string[]; status: DayStatus };

/**
 * The week as a list of seven days. A day with sessions is done when each of them has a workout with `ended_at` among the
 * logs of the week that points at it, even if it was done on another day. Otherwise: partial when a log of it has sets,
 * missed when the day is before today, today when it is today, pending for the days to come.
 */
export function buildWeek(today: string, workouts: readonly { id: string; weekday: number; title: string }[], logs: readonly WeekLogRow[]): WeekDay[] {
  return weekDays(today).map((day) => {
    const weekday = weekdayOf(day);
    const planned = workouts.filter((workout) => workout.weekday === weekday);
    const isToday = day === today;
    const done = planned.length > 0 && planned.every((workout) => logs.some((log) => log.workout_id === workout.id && log.ended_at !== null));
    const partial = planned.some((workout) => logs.some((log) => log.workout_id === workout.id && log.ended_at === null && log.set_logs.length > 0));
    const status: DayStatus =
      planned.length === 0 ? "rest" : done ? "done" : partial ? "partial" : day < today ? "missed" : isToday ? "today" : "pending";
    return { day, weekday, isToday, titles: planned.map((workout) => workout.title), status };
  });
}

/** Days the check-in count looks at, today included */
export const CHECK_IN_WINDOW_DAYS = 7;

/** First day of the window of check-ins that ends today, in the days of the person */
export function checkInWindowStart(today: string): string {
  return shiftDay(today, -(CHECK_IN_WINDOW_DAYS - 1));
}

export const checkInDayRowSchema = z.object({ checked_on: z.string().refine(isCalendarDay) });

/** How many different days of the window have a check-in. Rows outside the window and repeated days do not count. */
export function countCheckInDays(rows: readonly { checked_on: string }[], today: string): number {
  const from = checkInWindowStart(today);
  return new Set(rows.map((row) => row.checked_on).filter((day) => day >= from && day <= today)).size;
}

/**
 * What the one filled button of the Today card does. Never two start buttons: a workout that is open anywhere wins, so the
 * button continues it (this one) or continues the other one, and the screen says so. Otherwise a finished session shows no
 * button, a session that is not a gym session cannot be logged here, and the rest starts.
 */
export type TodayAction = { kind: "start" } | { kind: "continue" } | { kind: "other" } | { kind: "finished" } | { kind: "none" };

export function todayAction(input: { workoutId: string; canLog: boolean; finished: boolean; open: { workoutId: string | null } | null }): TodayAction {
  if (input.open) return { kind: input.open.workoutId === input.workoutId ? "continue" : "other" };
  if (input.finished) return { kind: "finished" };
  return { kind: input.canLog ? "start" : "none" };
}

/** The workout log that is still open: the newest one with no end, with the sets that count for "exercises started" */
export const OPEN_LOG_COLUMNS = "id, workout_id, performed_on, started_at, workouts(title), set_logs(workout_exercise_id, completed)";
export const openLogRowSchema = z.object({
  id: z.uuid(),
  workout_id: z.uuid().nullable(),
  performed_on: z.string().refine(isCalendarDay),
  started_at: z.string(),
  workouts: z.object({ title: z.string() }).nullable(),
  // Every set of the log counts for the discard confirmation, `completed` (true by default in the database) only for "exercises started"
  set_logs: z.array(z.object({ workout_exercise_id: z.uuid().nullable(), completed: z.boolean().default(true) })),
});
export type OpenLogRow = z.infer<typeof openLogRowSchema>;

/** The last workout that was finished, with the title of the planned session when it followed one. A free workout has none. */
export const FINISHED_LOG_COLUMNS = "id, performed_on, workouts(title)";
export const finishedLogRowSchema = z.object({
  id: z.uuid(),
  performed_on: z.string().refine(isCalendarDay),
  workouts: z.object({ title: z.string() }).nullable(),
});

/** Days of weights the small chart draws, today included */
export const WEIGHT_TREND_DAYS = 90;
/** Above this many points the chart draws the line only, a dot per record would crowd it */
export const WEIGHT_TREND_MAX_DOTS = 40;
/** Rows read for the chart, newest first, so a long history cuts the oldest rows and never the latest. One a day is the normal case */
export const WEIGHT_TREND_LIMIT = 400;

/** Narrowest span the vertical scale shows, so a small change never looks big: 2 kg or 4 lb */
const MIN_RANGE: Record<WeightUnit, number> = { kg: 2, lb: 4 };

export const weightTrendRowSchema = bodyWeightRowSchema;

/** First day of the weights of the chart for `today` */
export function weightTrendStart(today: string): string {
  return shiftDay(today, -(WEIGHT_TREND_DAYS - 1));
}

/**
 * The weights of the last 90 days, oldest first, in the unit of the person and with the same rounding as the check-in
 * page. When a day has more than one weight the one with the highest id wins, the same one the latest weight query
 * picks (day then id, newest first), so the big number and the last point always agree. The rows may come in any order.
 * Days outside the window are dropped.
 */
export function weightTrend(rows: readonly { id: string; measured_on: string; weight_kg: number }[], today: string, unit: WeightUnit): ChartPoint[] {
  const from = weightTrendStart(today);
  const byDay = new Map<string, { id: string; value: number }>();
  for (const row of rows) {
    if (row.measured_on < from || row.measured_on > today) continue;
    const seen = byDay.get(row.measured_on);
    if (!seen || row.id > seen.id) byDay.set(row.measured_on, { id: row.id, value: displayWeight(row.weight_kg, unit) });
  }
  return [...byDay.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([day, entry]) => ({ day, value: entry.value }));
}

/** Size of the box of the weight chart, in SVG units. The component draws it with the same numbers */
export const WEIGHT_SPARK_BOX = { width: 320, height: 96, pad: 8 } as const;

export type WeightSparkGeometry = { path: string; dots: { day: string; x: number; y: number }[]; min: number; max: number };

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * Places the weights in a box. Left to right is the calendar of the last 90 days. The vertical scale is centred on the
 * range of the values and is never narrower than 2 kg or 4 lb, with a tenth of margin above and below, so a small change
 * stays a small change. There are no ticks, no goal line and no area. Returns null with fewer than two points.
 */
export function weightSparkline(points: readonly ChartPoint[], today: string, unit: WeightUnit, box: { width: number; height: number; pad: number }): WeightSparkGeometry | null {
  if (points.length < 2) return null;
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, MIN_RANGE[unit]) * 1.2;
  const middle = (min + max) / 2;
  const bottom = middle - span / 2;
  const from = weightTrendStart(today);
  const x = (day: string) => round1(box.pad + (daysBetween(from, day) / (WEIGHT_TREND_DAYS - 1)) * (box.width - 2 * box.pad));
  const y = (value: number) => round1(box.pad + (box.height - 2 * box.pad) * (1 - (value - bottom) / span));
  const laidOut = points.map((point) => ({ day: point.day, x: x(point.day), y: y(point.value) }));
  return {
    path: laidOut.map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`).join(" "),
    dots: laidOut.length > WEIGHT_TREND_MAX_DOTS ? [] : laidOut,
    min,
    max,
  };
}
