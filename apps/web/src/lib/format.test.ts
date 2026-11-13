import { describe, expect, it } from "vitest";
import { formatDay, formatShortDay, formatTime, weekdayNarrow } from "./format";

describe("formatDay", () => {
  it("formats a day in the language of the person", () => {
    expect(formatDay("2026-11-04", "en")).toContain("November");
    expect(formatDay("2026-11-04", "en")).toContain("2026");
    expect(formatDay("2026-11-04", "es")).toContain("noviembre");
    // The whole text is in Spanish, the weekday and the month, so the heading of a Spanish page has no English in it
    expect(formatDay("2026-11-02", "es")).toBe("lunes, 2 de noviembre de 2026");
  });

  it("keeps the day whatever the time zone of the machine", () => {
    expect(formatDay("2026-01-01", "en")).toContain("January 1");
    expect(formatDay("2026-12-31", "en")).toContain("December 31");
  });

  it("returns the text unchanged when it is not a day", () => {
    expect(formatDay("not a day", "en")).toBe("not a day");
  });
});

describe("formatShortDay", () => {
  it("is short, in the language of the person and in the same day whatever the machine", () => {
    expect(formatShortDay("2026-11-04", "en")).toBe("Nov 4, 2026");
    expect(formatShortDay("2026-11-04", "es")).toContain("nov");
    expect(formatShortDay("nope", "en")).toBe("nope");
  });
});

describe("weekdayNarrow", () => {
  it("is one letter per weekday in the language of the person, Monday first", () => {
    expect(Array.from({ length: 7 }, (_, index) => weekdayNarrow(index + 1, "es")).join("")).toBe("LMXJVSD");
    expect(Array.from({ length: 7 }, (_, index) => weekdayNarrow(index + 1, "en")).join("")).toBe("MTWTFSS");
  });
});

describe("formatTime", () => {
  it("tells the time in the time zone of the person", () => {
    expect(formatTime("2026-11-04T18:42:00Z", "es", "UTC")).toBe("18:42");
    expect(formatTime("2026-11-04T18:42:00Z", "en", "UTC")).toBe("6:42 PM");
    expect(formatTime("2026-11-04T18:42:00Z", "es", "America/New_York")).toBe("13:42");
  });

  it("gives the text back when it is not a moment", () => {
    expect(formatTime("nope", "en", "UTC")).toBe("nope");
  });
});
