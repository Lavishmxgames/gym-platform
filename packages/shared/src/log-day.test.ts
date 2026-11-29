import { describe, expect, it } from "vitest";
import { hasIgnoredLogDay, isAllowedLogDay, isBackdatedLog, logDayChoiceSchema, pastLogWindow } from "./log-day";
import { maxesAsOf } from "./strength";

const today = "2026-11-28";
const active = { startsOn: "2026-11-02", status: "active" };

describe("pastLogWindow", () => {
  it("goes from the start of the routine to today, also for a finished routine", () => {
    expect(pastLogWindow(active, today)).toEqual({ min: "2026-11-02", max: today });
    expect(pastLogWindow({ ...active, status: "finished" }, today)).toEqual({ min: "2026-11-02", max: today });
  });

  it("has no earlier day for a draft, no start, a start that is not a day, and a start today or later", () => {
    for (const routine of [{ ...active, status: "draft" }, { ...active, startsOn: null }, { ...active, startsOn: "soon" }, { ...active, startsOn: today }, { ...active, startsOn: "2026-12-01" }]) {
      expect(pastLogWindow(routine, today), JSON.stringify(routine)).toBeNull();
    }
  });
});

describe("isAllowedLogDay", () => {
  it("accepts the edges and refuses the day before the start and tomorrow", () => {
    for (const day of ["2026-11-02", "2026-11-23", today]) expect(isAllowedLogDay(day, active, today), day).toBe(true);
    for (const day of ["2026-11-01", "2026-11-29", "2026-02-30", ""]) expect(isAllowedLogDay(day, active, today), day).toBe(false);
  });

  it("only accepts today without a past window", () => {
    const draft = { ...active, status: "draft" };
    expect(isAllowedLogDay(today, draft, today)).toBe(true);
    expect(isAllowedLogDay("2026-11-27", draft, today)).toBe(false);
    expect(isAllowedLogDay("2026-11-29", { ...active, startsOn: "2026-12-01" }, today)).toBe(false);
  });
});

describe("logDayChoiceSchema", () => {
  const parse = (value: unknown) => logDayChoiceSchema.safeParse(value);

  it("gives the day of the radio, or the date field for another day", () => {
    for (const otherDay of ["", null, undefined, "2026-11-23"]) expect(parse({ day: "2026-11-23", otherDay }), String(otherDay)).toMatchObject({ success: true, data: "2026-11-23" });
    expect(parse({ day: "other", otherDay: "2026-11-10" })).toMatchObject({ success: true, data: "2026-11-10" });
  });

  it("never ignores a typed date: another one next to the chosen radio is refused", () => {
    for (const otherDay of ["2026-11-10", "garbage"]) {
      expect(parse({ day: "2026-11-23", otherDay }).success, otherDay).toBe(false);
      expect(hasIgnoredLogDay("2026-11-23", otherDay)).toBe(true);
      // No radio at all, and a typed date
      expect(hasIgnoredLogDay(null, otherDay)).toBe(true);
    }
    expect(hasIgnoredLogDay("other", "2026-11-10")).toBe(false);
    expect(hasIgnoredLogDay("2026-11-23", "")).toBe(false);
    expect(hasIgnoredLogDay(null, null)).toBe(false);
  });

  it("refuses another day with no date, and anything that is not a day", () => {
    for (const bad of [{ day: "other", otherDay: "" }, { day: "other" }, { day: "other", otherDay: null }, { day: "2026-13-01" }, { day: "" }, { day: null }, {}]) {
      expect(parse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("isBackdatedLog", () => {
  it("compares the day of the log with the day it was opened in the zone of the person", () => {
    expect(isBackdatedLog("2026-11-23", "2026-11-28T10:00:00Z", "UTC")).toBe(true);
    expect(isBackdatedLog("2026-11-28", "2026-11-28T23:30:00Z", "UTC")).toBe(false);
    // 23:30 UTC is already the 29th in Madrid
    expect(isBackdatedLog("2026-11-28", "2026-11-28T23:30:00Z", "Europe/Madrid")).toBe(true);
    expect(isBackdatedLog("2026-11-29", "2026-11-28T10:00:00Z", "UTC")).toBe(false);
  });

  it("says nothing without a moment of start", () => {
    expect(isBackdatedLog("2026-11-23", null, "UTC")).toBe(false);
    expect(isBackdatedLog("2026-11-23", "nope", "UTC")).toBe(false);
  });
});

describe("maxesAsOf", () => {
  const max = (id: string, measured_on: string, value_kg: number, corrects_id: string | null = null) => ({ id, exercise_id: "squat", value_kg, measured_on, created_at: `${measured_on}T10:00:00Z`, corrects_id });

  it("takes the last max measured up to the day, never a later one", () => {
    const rows = [max("a", "2026-11-01", 100), max("b", "2026-11-20", 120)];
    expect(maxesAsOf(rows, "2026-11-19").get("squat")?.id).toBe("a");
    expect(maxesAsOf(rows, "2026-11-20").get("squat")?.id).toBe("b");
    expect(maxesAsOf(rows, "2026-10-31").size).toBe(0);
  });

  it("never brings back a corrected row, also when the correction is dated after the day", () => {
    const rows = [max("a", "2026-11-01", 100), max("wrong", "2026-11-10", 300), max("fix", "2026-11-15", 110, "wrong")];
    expect(maxesAsOf(rows, "2026-11-12").get("squat")?.id).toBe("a");
    expect(maxesAsOf(rows, "2026-11-15").get("squat")?.id).toBe("fix");
  });
});
