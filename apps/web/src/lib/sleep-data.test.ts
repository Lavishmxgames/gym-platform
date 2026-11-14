import { describe, expect, it } from "vitest";
import { sleepRowSchema, sleepSeries, type SleepRow } from "./sleep-data";

const today = "2026-11-04";
const row = (checked_on: string, hours: number | null, quality: number | null, effort: number | null): SleepRow => ({ checked_on, sleep_hours: hours, sleep_quality: quality, session_effort: effort });

describe("sleepRowSchema", () => {
  it("coerces the hours that arrive as text and keeps null as null", () => {
    expect(sleepRowSchema.parse({ checked_on: "2026-11-01", sleep_hours: "7.5", sleep_quality: 3, session_effort: null })).toEqual(row("2026-11-01", 7.5, 3, null));
    expect(sleepRowSchema.parse({ checked_on: "2026-11-01", sleep_hours: null, sleep_quality: null, session_effort: 6 }).sleep_hours).toBeNull();
  });
  it("refuses a quality that is not a whole number", () => {
    expect(sleepRowSchema.safeParse({ checked_on: "2026-11-01", sleep_hours: 7, sleep_quality: 3.5, session_effort: 5 }).success).toBe(false);
  });
});

describe("sleepSeries", () => {
  it("returns the table newest first and the lines oldest first, from the same values", () => {
    const series = sleepSeries([row("2026-11-03", 7, 4, 5), row("2026-10-20", 6.5, 3, 7), row("2026-11-01", 8, 5, 6)], today, 30);
    expect(series.entries.map((entry) => entry.day)).toEqual(["2026-11-03", "2026-11-01", "2026-10-20"]);
    expect(series.hours).toEqual([
      { day: "2026-10-20", value: 6.5 },
      { day: "2026-11-01", value: 8 },
      { day: "2026-11-03", value: 7 },
    ]);
    expect(series.effort.map((point) => point.value)).toEqual([7, 6, 5]);
  });

  it("keeps a day that has only one of the values and leaves the other line without it", () => {
    const series = sleepSeries([row("2026-11-03", 7, null, null), row("2026-11-02", null, null, 6), row("2026-11-01", 8, null, 4)], today, 30);
    expect(series.entries).toHaveLength(3);
    expect(series.hours.map((point) => point.day)).toEqual(["2026-11-01", "2026-11-03"]);
    expect(series.effort.map((point) => point.day)).toEqual(["2026-11-01", "2026-11-02"]);
  });

  it("drops days outside the period, in the future, and rows with no usable value", () => {
    const series = sleepSeries([row("2026-11-05", 7, 3, 5), row("2026-10-05", 7, 3, 5), row("2026-10-06", 7, 3, 5), row("2026-11-02", null, null, null)], today, 30);
    // 30 days that end 2026-11-04 start on 2026-10-06
    expect(series.entries.map((entry) => entry.day)).toEqual(["2026-10-06"]);
  });

  it("drops a value the database would refuse, without dropping the rest of the day", () => {
    const series = sleepSeries([row("2026-11-03", 30, 9, 11), row("2026-11-02", 7, 6, 5)], today, 30);
    expect(series.entries).toEqual([{ day: "2026-11-02", hours: 7, quality: null, effort: 5 }]);
  });

  it("is empty without rows", () => {
    expect(sleepSeries([], today, 90)).toEqual({ entries: [], hours: [], effort: [] });
  });
});
