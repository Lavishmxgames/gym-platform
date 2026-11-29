import { formatWeight, programStartWindow, shiftDay } from "@gym/shared";
import { describe, expect, it } from "vitest";
import { buildWeek, todayAction, openLogRowSchema, checkInWindowStart, countCheckInDays, currentProgramWeek, WEIGHT_TREND_DAYS, weightTrend, weightTrendStart, lineState, pickProgram, setsOfLine, weekDays, weekdayOf, weekLogRowSchema, type WeekLogRow } from "./dashboard-data";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("weekdayOf and weekDays", () => {
  it("numbers Monday 1 to Sunday 7, like the programs", () => {
    expect(weekdayOf("2026-11-02")).toBe(1);
    expect(weekdayOf("2026-11-04")).toBe(3);
    expect(weekdayOf("2026-11-08")).toBe(7);
  });

  it("lists the week from Monday to Sunday, across a month boundary", () => {
    expect(weekDays("2026-11-04")).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"]);
    expect(weekDays("2026-12-02")[0]).toBe("2026-11-30");
    expect(weekDays("2026-11-08")[0]).toBe("2026-11-02");
  });
});

describe("pickProgram", () => {
  const program = (n: number, status: "draft" | "active" | "finished") => ({ id: id(n), status });

  it("prefers an active program, then the newest draft, and never a finished one", () => {
    expect(pickProgram([program(1, "draft"), program(2, "active")])?.id).toBe(id(2));
    expect(pickProgram([program(1, "draft"), program(2, "draft")])?.id).toBe(id(1));
    expect(pickProgram([program(1, "finished")])).toBeNull();
    expect(pickProgram([])).toBeNull();
  });
});

describe("currentProgramWeek", () => {
  const weeks = [3, 1, 2, 4];

  it("counts the weeks from the start date", () => {
    expect(currentProgramWeek("2026-11-02", "2026-11-02", weeks)).toEqual({ kind: "week", week: 1, position: 1, total: 4, fromStart: true });
    expect(currentProgramWeek("2026-11-02", "2026-11-08", weeks)).toMatchObject({ week: 1, position: 1 });
    expect(currentProgramWeek("2026-11-02", "2026-11-09", weeks)).toMatchObject({ week: 2, position: 2 });
    expect(currentProgramWeek("2026-11-02", "2026-11-23", weeks)).toMatchObject({ week: 4, position: 4 });
  });

  it("says the program ended when the weeks are over", () => {
    expect(currentProgramWeek("2026-11-02", "2026-11-30", weeks)).toEqual({ kind: "ended" });
  });

  it("shows the first week and says so when there is no start date", () => {
    expect(currentProgramWeek(null, "2026-11-04", weeks)).toEqual({ kind: "week", week: 1, position: 1, total: 4, fromStart: false });
  });

  it("is upcoming when the start date is in the future, and begins on the start day itself", () => {
    expect(currentProgramWeek("2026-12-01", "2026-11-04", weeks)).toEqual({ kind: "upcoming", startsOn: "2026-12-01" });
    expect(currentProgramWeek("2026-11-05", "2026-11-04", weeks)).toEqual({ kind: "upcoming", startsOn: "2026-11-05" });
    expect(currentProgramWeek("2026-11-04", "2026-11-04", weeks)).toMatchObject({ kind: "week", week: 1, fromStart: true });
    expect(currentProgramWeek("2026-11-03", "2026-11-04", weeks)).toMatchObject({ kind: "week", week: 1, fromStart: true });
  });

  it("is in its last week on the first day of the activation window of 3 weeks or more, and over one day earlier (ADR 0034)", () => {
    const today = "2026-11-28";
    for (const total of [3, 4, 60]) {
      const numbers = Array.from({ length: total }, (_, i) => i + 1);
      const { min } = programStartWindow(today, total);
      expect(currentProgramWeek(min, today, numbers), `${total}`).toMatchObject({ kind: "week", week: total });
      expect(currentProgramWeek(shiftDay(min, -1), today, numbers), `${total}`).toEqual({ kind: "ended" });
    }
  });

  it("can be over on the first day of the window of 1 or 2 weeks, because of the floor of 14 days (ADR 0034)", () => {
    const today = "2026-11-28";
    for (const numbers of [[1], [1, 2]]) {
      expect(currentProgramWeek(programStartWindow(today, numbers.length).min, today, numbers)).toEqual({ kind: "ended" });
    }
  });

  it("is none when the program has no weeks", () => {
    expect(currentProgramWeek("2026-11-02", "2026-11-04", [])).toEqual({ kind: "none" });
  });
});

describe("an activated program", () => {
  const weeks = [1, 2, 3, 4];

  it("is the one followed, and its week comes from the start date chosen when it was activated", () => {
    const programs = [{ id: id(1), status: "active" as const, starts_on: "2026-11-04" }, { id: id(2), status: "draft" as const, starts_on: null }];
    const followed = pickProgram(programs);
    expect(followed?.id).toBe(id(1));
    // Started today: week 1 counted from the start date, so the screen does not say it is a guess
    expect(currentProgramWeek(followed?.starts_on ?? null, "2026-11-04", weeks)).toEqual({ kind: "week", week: 1, position: 1, total: 4, fromStart: true });
    // Started 9 days ago: week 2
    expect(currentProgramWeek("2026-10-26", "2026-11-04", weeks)).toMatchObject({ kind: "week", week: 2, position: 2, fromStart: true });
    // Starts in 3 days: upcoming, with the day
    expect(currentProgramWeek("2026-11-07", "2026-11-04", weeks)).toEqual({ kind: "upcoming", startsOn: "2026-11-07" });
  });

  it("stops following a program once it is finished", () => {
    expect(pickProgram([{ id: id(1), status: "finished" as const }])).toBeNull();
  });
});

describe("lineState", () => {
  it("is done when as many sets as prescribed were performed", () => {
    expect(lineState(3, 3)).toBe("done");
    expect(lineState(3, 4)).toBe("done");
    expect(lineState(3, 2)).toBe("pending");
    expect(lineState(3, 0)).toBe("pending");
  });

  it("needs one set when the line prescribes no number", () => {
    expect(lineState(null, 0)).toBe("pending");
    expect(lineState(null, 1)).toBe("done");
  });
});

const set = (n: number, line: string | null, setNumber: number) => ({
  id: id(100 + n),
  exercise_id: id(7),
  workout_exercise_id: line,
  measure: "reps" as const,
  set_number: setNumber,
  reps: 5,
  load_kg: 100,
  entered_value: null,
  entered_unit: null,
});
const log = (n: number, workout: string | null, day: string, ended: string | null, sets: ReturnType<typeof set>[] = []): WeekLogRow => ({
  id: id(200 + n),
  workout_id: workout,
  performed_on: day,
  ended_at: ended,
  set_logs: sets,
});

describe("setsOfLine", () => {
  it("takes only the sets of that line on that day, in set order, and never a free set", () => {
    const logs = [
      log(1, id(50), "2026-11-04", null, [set(1, id(60), 2), set(2, id(60), 1), set(3, null, 1), set(4, id(61), 1)]),
      log(2, id(50), "2026-11-03", null, [set(5, id(60), 1)]),
    ];
    expect(setsOfLine(logs, "2026-11-04", id(60)).map((item) => item.set_number)).toEqual([1, 2]);
    expect(setsOfLine(logs, "2026-11-04", id(62))).toEqual([]);
  });
});

describe("buildWeek", () => {
  const workouts = [
    { id: id(50), weekday: 1, title: "A" },
    { id: id(51), weekday: 3, title: "B" },
    { id: id(52), weekday: 5, title: "C" },
  ];

  it("marks rest, done, today and pending", () => {
    const week = buildWeek("2026-11-04", workouts, [log(1, id(50), "2026-11-02", "2026-11-02T18:00:00Z")]);
    expect(week.map((entry) => entry.status)).toEqual(["done", "rest", "today", "rest", "pending", "rest", "rest"]);
    expect(week[2]).toMatchObject({ isToday: true, titles: ["B"] });
    expect(week.filter((entry) => entry.isToday)).toHaveLength(1);
  });

  it("does not count an unfinished workout as done: a past day without finished log is missed", () => {
    expect(buildWeek("2026-11-04", workouts, [log(1, id(50), "2026-11-02", null)])[0]?.status).toBe("missed");
  });

  it("tells a past day with a session and no log from a day to come: missed and pending are different", () => {
    const week = buildWeek("2026-11-04", workouts, []);
    expect(week.map((entry) => entry.status)).toEqual(["missed", "rest", "today", "rest", "pending", "rest", "rest"]);
  });

  it("shows partial when a workout has sets but was not finished", () => {
    const partial = log(1, id(50), "2026-11-02", null, [set(1, id(60), 1)]);
    expect(buildWeek("2026-11-04", workouts, [partial])[0]?.status).toBe("partial");
    expect(buildWeek("2026-11-04", workouts, [log(2, id(51), "2026-11-04", null, [set(2, id(61), 1)])])[2]?.status).toBe("partial");
  });

  it("counts a session done on another day of the week", () => {
    expect(buildWeek("2026-11-06", workouts, [log(1, id(51), "2026-11-05", "2026-11-05T18:00:00Z")])[2]?.status).toBe("done");
  });

  it("is all rest with no sessions", () => {
    expect(buildWeek("2026-11-04", [], []).every((entry) => entry.status === "rest")).toBe(true);
  });
});

describe("weekLogRowSchema", () => {
  it("accepts numbers that arrive as text and refuses a row of another shape", () => {
    const row = { id: id(1), workout_id: null, performed_on: "2026-11-04", ended_at: null, set_logs: [{ ...set(1, null, 1), load_kg: "82.5" }] };
    expect(weekLogRowSchema.parse(row).set_logs[0]?.load_kg).toBe(82.5);
    expect(() => weekLogRowSchema.parse({ ...row, performed_on: "soon" })).toThrow();
  });
});

describe("check-ins of the last seven days", () => {
  it("starts six days before today, across a month boundary", () => {
    expect(checkInWindowStart("2026-11-04")).toBe("2026-10-29");
    expect(checkInWindowStart("2026-03-02")).toBe("2026-02-24");
  });

  it("counts different days inside the window, today included, and nothing outside it", () => {
    const rows = ["2026-10-28", "2026-10-29", "2026-11-04", "2026-11-04", "2026-11-05"].map((checked_on) => ({ checked_on }));
    expect(countCheckInDays(rows, "2026-11-04")).toBe(2);
    expect(countCheckInDays([], "2026-11-04")).toBe(0);
  });

  it("follows the day of the person, which can be a day ahead of UTC", () => {
    const rows = ["2026-10-29", "2026-11-04"].map((checked_on) => ({ checked_on }));
    expect(countCheckInDays(rows, "2026-11-04")).toBe(2);
    // 12:00 UTC on the 4th is already the 5th in Auckland: the 29th has just left the window there
    expect(countCheckInDays(rows, "2026-11-05")).toBe(1);
  });
});

describe("weightTrend", () => {
  // Each row gets a higher id than the one before, like rows inserted later
  let next = 0;
  const row = (measured_on: string, weight_kg: number) => ({ id: id(++next), measured_on, weight_kg });

  it("keeps 90 days including today, oldest first", () => {
    expect(weightTrendStart("2026-11-04")).toBe("2026-08-07");
    const points = weightTrend([row("2026-11-04", 80), row("2026-08-07", 81), row("2026-08-06", 99)], "2026-11-04", "kg");
    expect(points.map((point) => point.day)).toEqual(["2026-08-07", "2026-11-04"]);
  });

  it("draws the 90 days in the day of a person far ahead of UTC", () => {
    // Auckland on the 5th: the window starts on 2026-08-08, so the 7th is already out
    const points = weightTrend([row("2026-08-07", 81), row("2026-08-08", 82), row("2026-11-05", 80)], "2026-11-05", "kg");
    expect(points.map((point) => point.day)).toEqual(["2026-08-08", "2026-11-05"]);
    expect(WEIGHT_TREND_DAYS).toBe(90);
  });

  it("uses the last row of a day and rounds like the check-in page, in kg and in lb", () => {
    const points = weightTrend([row("2026-11-03", 80.1), row("2026-11-03", 80.4), row("2026-11-04", 79)], "2026-11-04", "kg");
    expect(points).toEqual([
      { day: "2026-11-03", value: 80.5 },
      { day: "2026-11-04", value: 79 },
    ]);
    expect(weightTrend([row("2026-11-04", 100)], "2026-11-04", "lb")).toEqual([{ day: "2026-11-04", value: 220.5 }]);
  });

  it("picks the same row of a day whatever the order the rows come in, the one with the highest id", () => {
    const early = row("2026-11-03", 80);
    const late = row("2026-11-03", 81);
    expect(weightTrend([early, late], "2026-11-04", "kg")).toEqual([{ day: "2026-11-03", value: 81 }]);
    expect(weightTrend([late, early], "2026-11-04", "kg")).toEqual([{ day: "2026-11-03", value: 81 }]);
  });

  it("gives one point for two rows of the same day, so there is nothing to draw", () => {
    const points = weightTrend([row("2026-11-03", 80), row("2026-11-03", 81)], "2026-11-04", "kg");
    expect(points).toHaveLength(1);
  });

  it("reads rows newest first and still draws oldest first", () => {
    const rows = [row("2026-11-03", 79), row("2026-10-10", 80), row("2026-09-10", 82)];
    expect(weightTrend(rows, "2026-11-04", "kg").map((point) => point.day)).toEqual(["2026-09-10", "2026-10-10", "2026-11-03"]);
  });
});

describe("weightTrend with a period and odd rows", () => {
  const row = (measured_on: string, weight_kg: number, n = 1) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, measured_on, weight_kg });

  it("reads a window of any length that ends today, today included", () => {
    expect(weightTrendStart("2026-11-04", 30)).toBe("2026-10-06");
    expect(weightTrendStart("2026-11-04", 365)).toBe("2025-11-05");
    const rows = [row("2026-10-05", 80, 1), row("2026-10-06", 81, 2), row("2026-11-04", 82, 3)];
    expect(weightTrend(rows, "2026-11-04", "kg", 30).map((point) => point.day)).toEqual(["2026-10-06", "2026-11-04"]);
    expect(weightTrend(rows, "2026-11-04", "kg", 90)).toHaveLength(3);
  });

  it("drops a weight that is not a plausible number, so it is never drawn", () => {
    const rows = [row("2026-11-01", Number.NaN, 1), row("2026-11-02", Number.POSITIVE_INFINITY, 2), row("2026-11-03", -5, 3), row("2026-11-04", 1e9, 4), row("2026-10-30", 0, 5), row("2026-10-31", 79, 6)];
    expect(weightTrend(rows, "2026-11-04", "kg")).toEqual([{ day: "2026-10-31", value: 79 }]);
  });
});

describe("the weight text", () => {
  it("keeps the decimal point of formatWeight in Spanish, so a change is a conscious one", () => {
    expect(formatWeight(78.25, "kg")).toBe("78.25 kg");
    expect(formatWeight(80, "kg")).toBe("80 kg");
    expect(formatWeight(177.5, "lb")).toBe("177.5 lb");
  });
});

describe("todayAction", () => {
  const session = { workoutId: id(30), canLog: true, finished: false };

  it("starts when nothing is open and the session can be logged", () => {
    expect(todayAction({ ...session, open: null })).toEqual({ kind: "start" });
  });

  it("continues when a log of this session is open, and offers the other one when another is open, never a start", () => {
    expect(todayAction({ ...session, open: { workoutId: id(30) } })).toEqual({ kind: "continue" });
    expect(todayAction({ ...session, open: { workoutId: id(31) } })).toEqual({ kind: "other" });
    expect(todayAction({ ...session, open: { workoutId: null } })).toEqual({ kind: "other" });
  });

  it("lets an open workout win over a session that is finished or cannot be logged", () => {
    expect(todayAction({ ...session, finished: true, open: { workoutId: id(31) } })).toEqual({ kind: "other" });
    expect(todayAction({ ...session, canLog: false, open: { workoutId: id(31) } })).toEqual({ kind: "other" });
  });

  it("shows a finished session as finished and a session that is not a gym session as none", () => {
    expect(todayAction({ ...session, finished: true, open: null })).toEqual({ kind: "finished" });
    expect(todayAction({ ...session, canLog: false, open: null })).toEqual({ kind: "none" });
  });
});

describe("openLogRowSchema", () => {
  const row = { id: id(50), workout_id: id(30), performed_on: "2026-11-04", started_at: "2026-11-04T09:15:00Z", workouts: { title: "Strength A" }, set_logs: [{ exercise_id: id(7), workout_exercise_id: id(40) }, { exercise_id: id(8), workout_exercise_id: null }] };

  it("reads an open log with its sets, a free one with no planned session", () => {
    expect(openLogRowSchema.parse(row).set_logs).toHaveLength(2);
    expect(openLogRowSchema.parse({ ...row, workout_id: null, workouts: null }).workouts).toBeNull();
  });

  it("refuses a row that is not an open log", () => {
    expect(openLogRowSchema.safeParse({ ...row, performed_on: "tomorrow" }).success).toBe(false);
    expect(openLogRowSchema.safeParse({ ...row, id: "nope" }).success).toBe(false);
    // A set with no exercise cannot be counted, so the row is refused instead of telling a wrong number
    expect(openLogRowSchema.safeParse({ ...row, set_logs: [{ workout_exercise_id: null }] }).success).toBe(false);
  });
});
