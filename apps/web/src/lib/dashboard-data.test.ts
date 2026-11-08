import { describe, expect, it } from "vitest";
import { buildWeek, currentProgramWeek, lineState, pickProgram, setsOfLine, weekDays, weekdayOf, weekLogRowSchema, type WeekLogRow } from "./dashboard-data";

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
