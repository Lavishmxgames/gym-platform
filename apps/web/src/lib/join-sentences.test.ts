import { describe, expect, it } from "vitest";
import { joinSentences } from "./join-sentences";

describe("joinSentences (issue 328)", () => {
  it("adds one period between facts that have none", () => {
    expect(joinSentences(["Build strength", "13 weeks"])).toBe("Build strength. 13 weeks");
  });

  it.each([
    ["es", "Fuerza y potencia.", "13 semanas", "Fuerza y potencia. 13 semanas"],
    ["en", "Strength and power.", "13 weeks", "Strength and power. 13 weeks"],
  ])("does not double the period of a fact that ends with one (%s)", (_locale, goal, weeks, line) => {
    expect(joinSentences([goal, weeks])).toBe(line);
  });

  it.each(["!", "?", "…", "...", ":", ";"])("adds nothing after a fact that ends with %s", (end) => {
    expect(joinSentences([`Goal${end}`, "2 weeks"])).toBe(`Goal${end} 2 weeks`);
  });

  it("trims the facts, skips empty ones and keeps the end of the last one", () => {
    expect(joinSentences(["  Goal.  ", "   ", "Started on 2 nov."])).toBe("Goal. Started on 2 nov.");
    expect(joinSentences([])).toBe("");
  });
});
