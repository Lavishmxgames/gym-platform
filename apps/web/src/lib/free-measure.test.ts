import { describe, expect, it } from "vitest";
import { measureAfterExerciseChange } from "./free-measure";

describe("measureAfterExerciseChange", () => {
  it("follows the default of the new exercise while the person has not chosen", () => {
    expect(measureAfterExerciseChange({ current: "reps", touched: false, next: "seconds" })).toBe("seconds");
    expect(measureAfterExerciseChange({ current: "seconds", touched: false, next: null })).toBe("reps");
    expect(measureAfterExerciseChange({ current: "seconds", touched: false, next: undefined })).toBe("reps");
  });

  it("keeps a measure picked by hand, whatever the new exercise says", () => {
    expect(measureAfterExerciseChange({ current: "meters", touched: true, next: "seconds" })).toBe("meters");
    expect(measureAfterExerciseChange({ current: "reps", touched: true, next: null })).toBe("reps");
  });
});
