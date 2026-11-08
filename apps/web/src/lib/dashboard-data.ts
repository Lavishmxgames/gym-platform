import { daysBetween, isCalendarDay, shiftDay, weightUnitSchema } from "@gym/shared";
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
