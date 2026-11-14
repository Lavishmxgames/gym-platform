import { describe, expect, it } from "vitest";
import { fmt, pattern } from "./text";

describe("text helpers of the e2e suite", () => {
  it("fills the placeholders of a message", () => {
    expect(fmt("Total {total} = {plates} of plates", { total: "100 kg", plates: "80 kg" })).toBe("Total 100 kg = 80 kg of plates");
  });

  it("matches a message with data in it", () => {
    const re = pattern("Check-in for {day}");
    expect(re.test("Check-in for Tuesday, 3 November 2026")).toBe(true);
    expect(re.test("Edit the check-in for Tuesday")).toBe(false);
    expect(pattern("Remove set {number} of {name}").test("Remove set 2 of Back squat")).toBe(true);
  });
});
