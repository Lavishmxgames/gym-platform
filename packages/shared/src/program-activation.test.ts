import { describe, expect, it } from "vitest";
import { activateProgramInputSchema, programStartProblem, programStartWindow } from "./program-activation";

const program = "00000000-0000-4000-8000-0000000000a1";

describe("programStartWindow", () => {
  it("goes from 14 days back to 90 days ahead, across months and years", () => {
    expect(programStartWindow("2026-11-08")).toEqual({ min: "2026-10-25", max: "2027-02-06" });
    expect(programStartWindow("2026-01-05")).toEqual({ min: "2025-12-22", max: "2026-04-05" });
  });

  it("accepts the edge days and refuses the next one", () => {
    expect(programStartProblem("2026-10-25", "2026-11-08")).toBeNull();
    expect(programStartProblem("2027-02-06", "2026-11-08")).toBeNull();
    expect(programStartProblem("2026-10-24", "2026-11-08")).toBe("too_early");
    expect(programStartProblem("2027-02-07", "2026-11-08")).toBe("too_late");
  });
});

describe("activateProgramInputSchema", () => {
  it("accepts a program id and a calendar day", () => {
    expect(activateProgramInputSchema.safeParse({ programId: program, startsOn: "2026-11-08" }).success).toBe(true);
  });

  it("refuses a bad id, a day that does not exist, a date with a time and an empty day", () => {
    for (const startsOn of ["2026-02-30", "2026-11-08T10:00:00Z", "", "08/11/2026"]) {
      expect(activateProgramInputSchema.safeParse({ programId: program, startsOn }).success, startsOn).toBe(false);
    }
    expect(activateProgramInputSchema.safeParse({ programId: "nope", startsOn: "2026-11-08" }).success).toBe(false);
  });
});
