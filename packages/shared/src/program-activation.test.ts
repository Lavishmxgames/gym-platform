import { describe, expect, it } from "vitest";
import { activateProgramInputSchema, activationProgramRowSchema, programStartProblem, programStartWindow } from "./program-activation";

const program = "00000000-0000-4000-8000-0000000000a1";

describe("programStartWindow", () => {
  it("goes back while today is still inside the program and 90 days ahead, across months and years", () => {
    // 4 weeks are 28 days: a start 27 days back makes today the last day of the program
    expect(programStartWindow("2026-11-08", 4)).toEqual({ min: "2026-10-12", max: "2027-02-06" });
    expect(programStartWindow("2026-01-05", 3)).toEqual({ min: "2025-12-16", max: "2026-04-05" });
    expect(programStartWindow("2026-11-08", 60)).toEqual({ min: "2025-09-15", max: "2027-02-06" });
  });

  it("never goes back less than 14 days: no weeks, 1 week and 2 weeks", () => {
    for (const weeks of [0, 1, 2]) {
      expect(programStartWindow("2026-11-08", weeks), `${weeks}`).toEqual({ min: "2026-10-25", max: "2027-02-06" });
      expect(programStartProblem("2026-10-25", "2026-11-08", weeks), `${weeks}`).toBeNull();
      expect(programStartProblem("2026-10-24", "2026-11-08", weeks), `${weeks}`).toBe("too_early");
      expect(programStartProblem("2027-02-06", "2026-11-08", weeks), `${weeks}`).toBeNull();
      expect(programStartProblem("2027-02-07", "2026-11-08", weeks), `${weeks}`).toBe("too_late");
    }
    // From 3 weeks the program itself sets the limit, 20 days back
    expect(programStartProblem("2026-10-19", "2026-11-08", 3)).toBeNull();
    expect(programStartProblem("2026-10-18", "2026-11-08", 3)).toBe("too_early");
  });

  it("accepts the edge days and refuses the next one", () => {
    expect(programStartProblem("2026-10-12", "2026-11-08", 4)).toBeNull();
    expect(programStartProblem("2027-02-06", "2026-11-08", 4)).toBeNull();
    expect(programStartProblem("2026-10-11", "2026-11-08", 4)).toBe("too_early");
    expect(programStartProblem("2027-02-07", "2026-11-08", 4)).toBe("too_late");
  });

  it("allows a block that started 26 days ago when it has 4 weeks or more, and not when it has 3", () => {
    expect(programStartProblem("2026-10-13", "2026-11-08", 4)).toBeNull();
    expect(programStartProblem("2026-10-13", "2026-11-08", 3)).toBe("too_early");
  });
});

describe("activationProgramRowSchema", () => {
  it("reads the weeks of a program and refuses another shape", () => {
    expect(activationProgramRowSchema.safeParse({ program_weeks: [{ week_number: 1 }] }).success).toBe(true);
    for (const row of [null, {}, { program_weeks: null }, { program_weeks: [{}] }]) expect(activationProgramRowSchema.safeParse(row).success).toBe(false);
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
