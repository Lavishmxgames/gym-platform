import { describe, expect, it } from "vitest";
import { buildProgramDays, canLogSession, isNote, parseWeekday, pickWeek, pickWeekday, programProgress, sessionDay, sessionCounts, weekdayOrder, type ProgressPlan } from "./programs-view";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("weekdayOrder and sessionDay", () => {
  it("starts the week on the weekday of the start date, Monday without one", () => {
    expect(weekdayOrder(null)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // 2026-11-04 is a Wednesday
    expect(weekdayOrder("2026-11-04")).toEqual([3, 4, 5, 6, 7, 1, 2]);
  });

  it("dates a session inside the seven days of its week, the same way Today finds today's session", () => {
    // Monday start: weekday 3 of week 1 is the Wednesday, week 2 a week later
    expect(sessionDay("2026-10-26", 0, 3)).toBe("2026-10-28");
    expect(sessionDay("2026-10-26", 1, 3)).toBe("2026-11-04");
    // Wednesday start: a Monday session is the Monday after the start
    expect(sessionDay("2026-11-04", 0, 1)).toBe("2026-11-09");
    expect(sessionDay(null, 0, 1)).toBeNull();
  });
});

describe("buildProgramDays", () => {
  const sessions = [{ id: "a", weekday: 1, title: "A" }, { id: "b", weekday: 3, title: "B" }, { id: "c", weekday: 5, title: "C" }];
  const states = (finished: Set<string> | null, today = "2026-10-28") => buildProgramDays({ startsOn: "2026-10-26", index: 0, sessions, finished, today }).map((day) => day.status);

  it("says Done, Not done, Today, Pending and Free from the finished workouts", () => {
    expect(states(new Set(["a"]))).toEqual(["done", "rest", "today", "rest", "pending", "rest", "rest"]);
    expect(states(new Set())).toEqual(["missed", "rest", "today", "rest", "pending", "rest", "rest"]);
  });

  it("a session finished on another day still counts as done", () => {
    expect(states(new Set(["a", "b", "c"]))).toEqual(["done", "rest", "done", "rest", "done", "rest", "rest"]);
  });

  it("only says which days have a session when it is not known what was done, or for a draft", () => {
    expect(states(null)).toEqual(["planned", "rest", "today", "rest", "planned", "rest", "rest"]);
    const draft = buildProgramDays({ startsOn: null, index: 0, sessions, finished: null, today: "2026-10-28" });
    expect(draft.map((day) => day.status)).toEqual(["planned", "rest", "planned", "rest", "planned", "rest", "rest"]);
    expect(draft.every((day) => day.day === null)).toBe(true);
  });
});

describe("the choice of week and day from the address", () => {
  it("ignores anything that is not a week of the program", () => {
    expect(pickWeek("2", [1, 2, 3])).toBe(2);
    expect(pickWeek(["3", "1"], [1, 2, 3])).toBe(3);
    expect(pickWeek("9", [1, 2, 3])).toBe(1);
    expect(pickWeek("x", [1, 2, 3])).toBe(1);
    expect(pickWeek(undefined, [])).toBeUndefined();
  });

  it("reads a weekday from 1 to 7 and nothing else", () => {
    expect(parseWeekday("3")).toBe(3);
    for (const bad of ["0", "8", "1.5", "x", "", undefined]) expect(parseWeekday(bad)).toBeNull();
  });

  it("opens today when it falls in the week, else the first day with a session, else the first day", () => {
    const sessions = [{ id: "b", weekday: 3, title: "B" }];
    const days = buildProgramDays({ startsOn: "2026-10-26", index: 0, sessions, finished: new Set(), today: "2026-10-27" });
    expect(pickWeekday(null, days, "2026-10-27")).toBe(2);
    expect(pickWeekday(null, days, "2026-12-01")).toBe(3);
    expect(pickWeekday(5, days, "2026-10-27")).toBe(5);
    const empty = buildProgramDays({ startsOn: null, index: 0, sessions: [], finished: null, today: "2026-10-27" });
    expect(pickWeekday(null, empty, "2026-10-27")).toBe(1);
  });
});

describe("what can be logged", () => {
  const line = { id: id(1) };
  it("only a gym session with at least one line", () => {
    expect(canLogSession({ kind: "gym", workout_sections: [{ position: 1, workout_exercises: [line] }] })).toBe(true);
    expect(canLogSession({ kind: "gym", workout_sections: [{ position: 1, workout_exercises: [] }] })).toBe(false);
    expect(canLogSession({ kind: "run", workout_sections: [{ position: 1, workout_exercises: [line] }] })).toBe(false);
  });

  it("a line with no sets and no repetitions is a free text note", () => {
    expect(isNote({ sets: null, reps_min: null })).toBe(true);
    expect(isNote({ sets: 3, reps_min: 5 })).toBe(false);
    expect(isNote({ sets: null, reps_min: 10 })).toBe(false);
  });

  it("counts blocks, exercises and notes", () => {
    const workout = {
      id: id(1),
      weekday: 1,
      title: "T",
      kind: "gym",
      workout_sections: [
        { id: id(2), position: 1, label: "a", kind: "warmup", duration_minutes: null, workout_exercises: [{ sets: null, reps_min: null }, { sets: null, reps_min: null }] },
        { id: id(3), position: 2, label: "b", kind: "strength", duration_minutes: null, workout_exercises: [{ sets: 3, reps_min: 5 }] },
      ],
    };
    expect(sessionCounts(workout as never)).toEqual({ blocks: 2, exercises: 1, notes: 2 });
  });
});

describe("programProgress", () => {
  const workout = (n: number, weekday: number, kind = "gym") => ({ id: id(n), weekday, title: `W${n}`, kind, workout_sections: [{ position: 1, workout_exercises: [{ id: id(100 + n) }] }] });
  const plan: ProgressPlan = {
    program_weeks: [
      { week_number: 2, workouts: [workout(3, 1), workout(4, 3)] },
      { week_number: 1, workouts: [workout(1, 1), workout(2, 3), workout(9, 5, "run")] },
    ],
  };

  it("counts only sessions that can be logged, done when a finished workout points at them", () => {
    expect(programProgress({ startsOn: "2026-11-02", today: "2026-11-03", plan, finished: new Set([id(1), id(2)]) })).toMatchObject({ done: 2, total: 4 });
  });

  it("picks the first session not done that is today or later, in the order of the program", () => {
    const next = programProgress({ startsOn: "2026-11-02", today: "2026-11-04", plan, finished: new Set([id(1)]) }).next;
    expect(next).toEqual({ id: id(2), title: "W2", day: "2026-11-04", when: "today" });
    const later = programProgress({ startsOn: "2026-11-02", today: "2026-11-03", plan, finished: new Set([id(1)]) }).next;
    expect(later?.when).toBe("tomorrow");
    expect(programProgress({ startsOn: "2026-11-02", today: "2026-11-02", plan, finished: new Set() }).next?.when).toBe("today");
    expect(programProgress({ startsOn: "2026-11-02", today: "2026-11-01", plan, finished: new Set() }).next?.when).toBe("tomorrow");
    expect(programProgress({ startsOn: "2026-11-02", today: "2026-11-06", plan, finished: new Set() }).next).toMatchObject({ id: id(3), when: "date" });
  });

  it("has no next session when everything left is in the past or done", () => {
    expect(programProgress({ startsOn: "2026-11-02", today: "2026-12-01", plan, finished: new Set() }).next).toBeNull();
    expect(programProgress({ startsOn: "2026-11-02", today: "2026-11-02", plan, finished: new Set([id(1), id(2), id(3), id(4)]) }).next).toBeNull();
  });

  it("without a start date nothing is dated, the next one is the first not done", () => {
    expect(programProgress({ startsOn: null, today: "2026-11-02", plan, finished: new Set([id(1)]) }).next).toEqual({ id: id(2), title: "W2", day: null, when: "unknown" });
  });
});
