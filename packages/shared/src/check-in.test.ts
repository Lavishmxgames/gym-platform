import { describe, expect, it } from "vitest";
import {
  buildCheckInRecord,
  checkInFieldErrors,
  checkInInputSchema,
  checkInRowSchema,
  checkInDayProblem,
  shiftDay,
  discomfortZones,
  hasStrongDiscomfort,
  sortDiscomforts,
  type CheckInInput,
} from "./check-in";

const input = (overrides: Partial<CheckInInput> = {}): CheckInInput => ({
  checkedOn: "2026-11-04",
  sleepHours: 7.5,
  sleepQuality: 4,
  sessionEffort: 8,
  digestiveTolerance: 3,
  notes: "heavy legs",
  discomforts: [{ zone: "knee", intensity: 3 }],
  ...overrides,
});

describe("checkInInputSchema", () => {
  it("accepts a full check-in and a partial one", () => {
    expect(checkInInputSchema.safeParse(input()).success).toBe(true);
    expect(checkInInputSchema.safeParse(input({ sleepQuality: null, sessionEffort: null, digestiveTolerance: null, notes: null, discomforts: [] })).success).toBe(true);
    expect(checkInInputSchema.safeParse(input({ sleepHours: null, sleepQuality: null, sessionEffort: null, digestiveTolerance: null, notes: null })).success).toBe(true);
  });

  it("rejects an empty check-in, also one with blank notes", () => {
    const empty = { sleepHours: null, sleepQuality: null, sessionEffort: null, digestiveTolerance: null, notes: null, discomforts: [] };
    expect(checkInInputSchema.safeParse(input(empty)).success).toBe(false);
    expect(checkInInputSchema.safeParse(input({ ...empty, notes: "   " })).success).toBe(false);
  });

  it("rejects values outside the ranges the database enforces", () => {
    for (const bad of [
      input({ sleepHours: -0.5 }),
      input({ sleepHours: 24.5 }),
      input({ sleepHours: 7.55 }),
      input({ sleepHours: Number.NaN }),
      input({ sleepQuality: 0 }),
      input({ sleepQuality: 6 }),
      input({ sleepQuality: 3.5 }),
      input({ sessionEffort: 0 }),
      input({ sessionEffort: 11 }),
      input({ digestiveTolerance: 0 }),
      input({ digestiveTolerance: 6 }),
      input({ digestiveTolerance: 2.5 }),
      input({ checkedOn: "2026-02-31" }),
      input({ notes: "a".repeat(501) }),
      input({ discomforts: [{ zone: "knee", intensity: 0 }] }),
      input({ discomforts: [{ zone: "knee", intensity: 11 }] }),
      input({ discomforts: [{ zone: "heart" as never, intensity: 3 }] }),
      input({ discomforts: [{ zone: "knee", intensity: 3 }, { zone: "knee", intensity: 4 }] }),
    ]) {
      expect(checkInInputSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("accepts the edges and every zone once", () => {
    expect(checkInInputSchema.safeParse(input({ sleepHours: 0, sleepQuality: 1, sessionEffort: 1 })).success).toBe(true);
    expect(checkInInputSchema.safeParse(input({ sleepHours: 24, sleepQuality: 5, sessionEffort: 10, notes: "a".repeat(500) })).success).toBe(true);
    const all = discomfortZones.map((zone) => ({ zone, intensity: 10 }));
    expect(checkInInputSchema.safeParse(input({ discomforts: all })).success).toBe(true);
    expect(checkInInputSchema.safeParse(input({ discomforts: [...all, { zone: "hip", intensity: 1 }] })).success).toBe(false);
  });

  it("accepts a check-in that only has the digestive tolerance, from 1 to 5", () => {
    const only = { sleepHours: null, sleepQuality: null, sessionEffort: null, notes: null, discomforts: [] };
    for (const value of [1, 2, 3, 4, 5]) expect(checkInInputSchema.safeParse(input({ ...only, digestiveTolerance: value })).success).toBe(true);
    expect(checkInInputSchema.safeParse(input({ ...only, digestiveTolerance: null })).success).toBe(false);
  });

  it("trims the notes", () => {
    const parsed = checkInInputSchema.parse(input({ notes: "  slept badly  " }));
    expect(parsed.notes).toBe("slept badly");
  });

  it("ignores an owner sent by the client", () => {
    const parsed = checkInInputSchema.parse({ ...input(), userId: "00000000-0000-4000-8000-000000000001" });
    expect(parsed).not.toHaveProperty("userId");
  });
});

describe("buildCheckInRecord", () => {
  it("maps the answers to columns and never adds an owner or a day", () => {
    expect(buildCheckInRecord(input())).toEqual({ sleep_hours: 7.5, sleep_quality: 4, session_effort: 8, digestive_tolerance: 3, notes: "heavy legs" });
  });

  it("stores blank notes as null", () => {
    expect(buildCheckInRecord(input({ notes: "" })).notes).toBeNull();
  });
});

describe("rows and discomforts", () => {
  it("parses a row with numbers as text and rejects a malformed one", () => {
    const row = {
      id: "00000000-0000-4000-8000-000000000001",
      checked_on: "2026-11-04",
      sleep_hours: "7.5",
      sleep_quality: null,
      session_effort: 8,
      digestive_tolerance: 4,
      notes: null,
      check_in_discomforts: [{ zone: "knee", intensity: 3 }],
    };
    expect(checkInRowSchema.parse(row).sleep_hours).toBe(7.5);
    expect(checkInRowSchema.parse({ ...row, sleep_hours: null }).sleep_hours).toBeNull();
    expect(checkInRowSchema.safeParse({ ...row, check_in_discomforts: [{ zone: "x", intensity: 3 }] }).success).toBe(false);
  });

  it("flags a strong discomfort from 7", () => {
    expect(hasStrongDiscomfort([{ intensity: 6 }])).toBe(false);
    expect(hasStrongDiscomfort([{ intensity: 2 }, { intensity: 7 }])).toBe(true);
    expect(hasStrongDiscomfort([])).toBe(false);
  });

  it("sorts zones in the order of the list", () => {
    expect(sortDiscomforts([{ zone: "other" as const }, { zone: "neck" as const }, { zone: "knee" as const }]).map((item) => item.zone)).toEqual(["neck", "knee", "other"]);
  });
});

describe("control characters and field errors", () => {
  it("rejects control characters in notes, including U+0000, and allows line breaks and tabs", () => {
    for (const bad of ["a\u0000b", "a\u0007b", "a\u001bb", "a\u007fb", "\u0000"]) {
      expect(checkInInputSchema.safeParse(input({ notes: bad })).success, JSON.stringify(bad)).toBe(false);
    }
    expect(checkInInputSchema.safeParse(input({ notes: "line one\nline two\ttabbed\r\n" })).success).toBe(true);
  });

  it("names the field and the reason of each problem", () => {
    const errors = (value: CheckInInput) => {
      const parsed = checkInInputSchema.safeParse(value);
      return parsed.success ? {} : checkInFieldErrors(parsed.error.issues);
    };
    expect(errors(input({ sleepHours: 7.55 }))).toEqual({ sleepHours: "sleep_step" });
    expect(errors(input({ sleepHours: 25 }))).toEqual({ sleepHours: "range" });
    expect(errors(input({ digestiveTolerance: 6 }))).toEqual({ digestiveTolerance: "range" });
    expect(errors(input({ checkedOn: "2026-02-31" }))).toEqual({ checkedOn: "invalid" });
    expect(errors(input({ sleepQuality: 9 }))).toEqual({ sleepQuality: "range" });
    expect(errors(input({ sessionEffort: 0 }))).toEqual({ sessionEffort: "range" });
    expect(errors(input({ notes: "a".repeat(501) }))).toEqual({ notes: "too_long" });
    expect(errors(input({ notes: "a\u0000" }))).toEqual({ notes: "control_chars" });
    expect(errors(input({ discomforts: [{ zone: "knee", intensity: 11 }] }))).toEqual({ discomforts: "range" });
    expect(errors(input({ discomforts: [{ zone: "knee", intensity: 1 }, { zone: "knee", intensity: 2 }] }))).toEqual({ discomforts: "duplicate_zone" });
    expect(errors(input({ sleepHours: null, sleepQuality: null, sessionEffort: null, digestiveTolerance: null, notes: null, discomforts: [] }))).toEqual({ form: "empty" });
  });
});

describe("the window of the day", () => {
  it("adds days across month and year edges", () => {
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDay("2028-03-01", -1)).toBe("2028-02-29");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2026-11-15", -14)).toBe("2026-11-01");
  });

  it("accepts today and 14 days back, refuses 15 days back and tomorrow", () => {
    const today = "2026-11-15";
    expect(checkInDayProblem("2026-11-15", today)).toBeNull();
    expect(checkInDayProblem("2026-11-01", today)).toBeNull();
    expect(checkInDayProblem("2026-10-31", today)).toBe("too_old");
    expect(checkInDayProblem("2026-11-16", today)).toBe("future");
    expect(checkInDayProblem("2027-01-01", today)).toBe("future");
  });

  it("works over a year change", () => {
    expect(checkInDayProblem("2025-12-18", "2026-01-01")).toBeNull();
    expect(checkInDayProblem("2025-12-17", "2026-01-01")).toBe("too_old");
  });
});
