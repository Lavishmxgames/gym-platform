import { describe, expect, it } from "vitest";
import { formatDay, formatShortDay } from "./format";

describe("formatDay", () => {
  it("formats a day in the language of the person", () => {
    expect(formatDay("2026-11-04", "en")).toContain("November");
    expect(formatDay("2026-11-04", "en")).toContain("2026");
    expect(formatDay("2026-11-04", "es")).toContain("noviembre");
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
