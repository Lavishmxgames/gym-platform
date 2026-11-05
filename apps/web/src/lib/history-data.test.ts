import { describe, expect, it } from "vitest";
import { historyRowSchema, toHistorySet } from "./history-data";

const base = {
  id: "00000000-0000-4000-8000-000000000001",
  exercise_id: "00000000-0000-4000-8000-000000000002",
  measure: "reps",
  set_number: 1,
  reps: 5,
  load_kg: "102.5",
  entered_value: "102.5",
  entered_unit: "kg",
  rpe: "8.5",
  created_at: "2026-11-01T10:00:00Z",
  workout_logs: { performed_on: "2026-11-01" },
  workout_exercises: null,
};

describe("historyRowSchema", () => {
  it("coerces the numbers PostgREST sends as text", () => {
    const row = historyRowSchema.parse(base);
    expect(row.load_kg).toBe(102.5);
    expect(row.rpe).toBe(8.5);
  });

  it("rejects a shape that changed", () => {
    expect(() => historyRowSchema.parse({ ...base, measure: "furlongs" })).toThrow();
    expect(() => historyRowSchema.parse({ ...base, workout_logs: null })).toThrow();
    expect(() => historyRowSchema.parse({ ...base, workout_exercises: { load_rule: "mystery", per_side: false } })).toThrow();
  });
});

describe("toHistorySet", () => {
  it("does not guess the rule of a free set, or of one whose program was removed", () => {
    const set = toHistorySet(historyRowSchema.parse(base));
    expect(set.loadRule).toBe("unknown");
    expect(set.perSide).toBe(false);
    expect(set.day).toBe("2026-11-01");
    expect(set.loadKg).toBe(102.5);
  });

  it("takes how the load is read from the line of the set", () => {
    const set = toHistorySet(historyRowSchema.parse({ ...base, workout_exercises: { load_rule: "per_dumbbell", per_side: true } }));
    expect(set.loadRule).toBe("per_dumbbell");
    expect(set.perSide).toBe(true);
  });

  it("keeps a bodyweight set without a load", () => {
    const set = toHistorySet(historyRowSchema.parse({ ...base, load_kg: null, entered_value: null, entered_unit: null }));
    expect(set.loadKg).toBeNull();
  });
});
