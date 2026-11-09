import { daysBetween, isCalendarDay, shiftDay } from "@gym/shared";
import { z } from "zod";
import { weekdayOf, type DayStatus } from "@/lib/dashboard-data";
import type { LineRow, PlannedWorkoutRow } from "@/lib/program-data";

// What the Routines tab decides about a program, as pure functions so the rules are tested without a database. Nothing
// here reads a prescription value: loads come from `prescriptionParts` in lib/prescription.ts, the same code Today uses.

/** A line with no sets and no repetitions is a free text note ("10 min of easy bike"), not an exercise with a prescription */
export const isNote = (line: Pick<LineRow, "sets" | "reps_min">) => line.sets === null && line.reps_min === null;

type SectionLike = { position: number; workout_exercises: readonly unknown[] };

/** The sections of a session in the order of the program */
export function orderedSections<S extends { position: number }>(sections: readonly S[]): S[] {
  return [...sections].sort((a, b) => a.position - b.position);
}

/** The lines a session has. Used to know whether a session can be logged at all */
export function lineCount(workout: { workout_sections: readonly SectionLike[] }): number {
  return workout.workout_sections.reduce((sum, section) => sum + section.workout_exercises.length, 0);
}

/** A gym session with at least one line can be started as a workout. Runs, rest and mobility days are read only */
export const canLogSession = (workout: { kind: string; workout_sections: readonly SectionLike[] }) => workout.kind === "gym" && lineCount(workout) > 0;

/** Blocks, exercises and free text notes of a session, for the line under its title */
export function sessionCounts(workout: PlannedWorkoutRow): { blocks: number; exercises: number; notes: number } {
  const lines = workout.workout_sections.flatMap((section) => section.workout_exercises);
  const notes = lines.filter(isNote).length;
  return { blocks: workout.workout_sections.length, exercises: lines.length - notes, notes };
}

/** The weekdays of the strip, 1 for Monday to 7 for Sunday, in the order the days come. A program with a start date begins its week on that weekday */
export function weekdayOrder(startsOn: string | null): number[] {
  const first = startsOn !== null && isCalendarDay(startsOn) ? weekdayOf(startsOn) : 1;
  return Array.from({ length: 7 }, (_, index) => ((first - 1 + index) % 7) + 1);
}

/** The first day of the week at `index` (0 for the first week of the program), or null without a start date */
export function weekStart(startsOn: string | null, index: number): string | null {
  return startsOn !== null && isCalendarDay(startsOn) ? shiftDay(startsOn, index * 7) : null;
}

/** The calendar day of a session: the day of that weekday inside the seven days of its week. Null without a start date */
export function sessionDay(startsOn: string | null, index: number, weekday: number): string | null {
  const start = weekStart(startsOn, index);
  if (start === null || startsOn === null) return null;
  return shiftDay(start, (weekday - weekdayOf(startsOn) + 7) % 7);
}

/** `planned` is a day with a session when nothing says whether it was done (a draft, or the logs could not be read) */
export type ProgramDayStatus = Exclude<DayStatus, "partial"> | "planned";

export type ProgramDay = {
  weekday: number;
  /** Null when the program has no start date, or is a draft */
  day: string | null;
  sessions: { id: string; title: string }[];
  status: ProgramDayStatus;
};

/**
 * The seven days of one week of a program. With a start date the days are dated and, when it is known which sessions have a
 * finished workout, each one says Done, Today, Not done (a day before today) or Pending. A draft, or a week whose logs could not be
 * read, only says which days have a session. The state is never stored: it is read from the finished logs.
 */
export function buildProgramDays(input: {
  startsOn: string | null;
  index: number;
  sessions: readonly { id: string; weekday: number; title: string }[];
  /** The ids of the sessions with a finished workout, or null when that could not be read or does not apply */
  finished: ReadonlySet<string> | null;
  today: string;
}): ProgramDay[] {
  const finished = input.finished;
  return weekdayOrder(input.startsOn).map((weekday) => {
    const day = sessionDay(input.startsOn, input.index, weekday);
    const sessions = input.sessions.filter((session) => session.weekday === weekday).map((session) => ({ id: session.id, title: session.title }));
    let status: ProgramDayStatus;
    if (sessions.length === 0) status = "rest";
    else if (finished !== null && sessions.every((session) => finished.has(session.id))) status = "done";
    else if (day !== null && day === input.today) status = "today";
    else if (day !== null && finished !== null && day < input.today) status = "missed";
    else if (day !== null && finished !== null) status = "pending";
    else status = "planned";
    return { weekday, day, sessions, status };
  });
}

/**
 * The weekday that opens when the address names none (or a wrong one): the one asked for, else today when today falls inside the
 * week, else the first day with a session, else the first day.
 */
export function pickWeekday(requested: number | null, days: readonly ProgramDay[], today: string): number {
  if (requested !== null && days.some((entry) => entry.weekday === requested)) return requested;
  return days.find((entry) => entry.day === today)?.weekday ?? days.find((entry) => entry.sessions.length > 0)?.weekday ?? days[0]?.weekday ?? 1;
}

/**
 * The week of the address as a number of the program. Anything that is not one of its weeks is ignored: then the `fallback` (the
 * current week of a dated, active routine) if it is one of them, else the first week.
 */
export function pickWeek(requested: string | string[] | undefined, weekNumbers: readonly number[], fallback?: number): number | undefined {
  const value = Number(Array.isArray(requested) ? requested[0] : requested);
  if (weekNumbers.includes(value)) return value;
  return fallback !== undefined && weekNumbers.includes(fallback) ? fallback : weekNumbers[0];
}

/** `1` to `7` from the address, or null */
export function parseWeekday(value: string | string[] | undefined): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined || raw === "") return null;
  const number = Number(raw);
  return Number.isInteger(number) && number >= 1 && number <= 7 ? number : null;
}

/** The plan of a program as the list page reads it: only what progress and the next workout need */
export const progressPlanSchema = z.object({
  program_weeks: z.array(
    z.object({
      week_number: z.number().int(),
      workouts: z.array(
        z.object({
          id: z.uuid(),
          weekday: z.number().int(),
          title: z.string(),
          kind: z.string(),
          workout_sections: z.array(z.object({ position: z.number().int(), workout_exercises: z.array(z.object({ id: z.uuid() })) })),
        }),
      ),
    }),
  ),
});
export type ProgressPlan = z.infer<typeof progressPlanSchema>;

export type NextSession = { id: string; title: string; day: string | null; when: "today" | "tomorrow" | "date" | "unknown" };

export type ProgramProgress = { done: number; total: number; next: NextSession | null };

/**
 * Workouts done of the total, and the next one. Only sessions that can be logged count, a run or a rest day has nothing to finish.
 * A session is done when a finished workout points at it. The next one is the first not done that is today or later, in the
 * order of the program. Without a start date nothing is dated, so it is simply the first one not done.
 */
export function programProgress(input: { startsOn: string | null; today: string; plan: ProgressPlan; finished: ReadonlySet<string> }): ProgramProgress {
  const weeks = [...input.plan.program_weeks].sort((a, b) => a.week_number - b.week_number);
  const loggable = weeks.flatMap((week, index) => week.workouts.filter(canLogSession).map((workout) => ({ workout, index })));
  const done = loggable.filter(({ workout }) => input.finished.has(workout.id)).length;
  const open = loggable
    .filter(({ workout }) => !input.finished.has(workout.id))
    .map(({ workout, index }) => ({ workout, index, day: sessionDay(input.startsOn, index, workout.weekday) }))
    .sort((a, b) => a.index - b.index || (a.day ?? "").localeCompare(b.day ?? "") || a.workout.weekday - b.workout.weekday);
  const upcoming = input.startsOn === null ? open : open.filter((entry) => entry.day !== null && entry.day >= input.today);
  const pick = upcoming[0];
  if (!pick) return { done, total: loggable.length, next: null };
  const when = pick.day === null ? "unknown" : pick.day === input.today ? "today" : daysBetween(input.today, pick.day) === 1 ? "tomorrow" : "date";
  return { done, total: loggable.length, next: { id: pick.workout.id, title: pick.workout.title, day: pick.day, when } };
}

/** The position (0 based) of a week number among the sorted weeks of the program */
export function weekIndex(weekNumbers: readonly number[], week: number): number {
  return [...weekNumbers].sort((a, b) => a - b).indexOf(week);
}
