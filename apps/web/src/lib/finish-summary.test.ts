import { describe, expect, it } from "vitest";
import { finishSummary } from "./finish-summary";

const set = (exercise_id: string, workout_exercise_id: string | null = null) => ({ exercise_id, workout_exercise_id });

describe("what the finish confirmation tells (issue 327)", () => {
  it("counts the sets and the different exercises they belong to, and has nothing pending in a free workout", () => {
    expect(finishSummary([set("squat"), set("squat"), set("row")], null)).toEqual({ sets: 3, exercises: 2, planned: null });
  });

  it("counts the lines of the session with no set linked to them", () => {
    expect(finishSummary([set("squat", "l1"), set("squat", "l1"), set("curl")], ["l1", "l2", "l3"])).toEqual({ sets: 3, exercises: 2, planned: { lines: 3, pending: 2 } });
  });

  it("does not take a set outside the routine, or one of a line that is gone, for the set of a line", () => {
    expect(finishSummary([set("squat"), set("row", "gone")], ["l1"]).planned).toEqual({ lines: 1, pending: 1 });
  });

  it("has nothing pending when each line has a set, and counts an exercise of two lines once", () => {
    expect(finishSummary([set("squat", "l1"), set("squat", "l2")], ["l1", "l2"])).toEqual({ sets: 2, exercises: 1, planned: { lines: 2, pending: 0 } });
  });

  it("is zero with no sets", () => {
    expect(finishSummary([], ["l1"])).toEqual({ sets: 0, exercises: 0, planned: { lines: 1, pending: 1 } });
    expect(finishSummary([], null)).toEqual({ sets: 0, exercises: 0, planned: null });
  });
});
