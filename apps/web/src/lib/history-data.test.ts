import { describe, expect, it } from "vitest";
import { HISTORY_COLUMNS, historyRowSchema, toHistorySet } from "./history-data";

const base = {
  id: "00000000-0000-4000-8000-000000000001",
  exercise_id: "00000000-0000-4000-8000-000000000002",
  measure: "reps",
  set_number: 1,
  reps: 5,
  duration_seconds: null,
  load_kg: "102.5",
  entered_value: "102.5",
  entered_unit: "kg",
  rpe: "8.5",
  created_at: "2026-11-01T10:00:00Z",
  workout_logs: { performed_on: "2026-11-01" },
  load_rule: null,
  per_side: null,
};

describe("historyRowSchema", () => {
  it("coerces the numbers PostgREST sends as text", () => {
    const row = historyRowSchema.parse(base);
    expect(row.load_kg).toBe(102.5);
    expect(row.rpe).toBe(8.5);
  });

  it("asks for the time of a distance and keeps it", () => {
    expect(HISTORY_COLUMNS).toContain("duration_seconds");
    const set = toHistorySet(historyRowSchema.parse({ ...base, measure: "meters", reps: 5000, duration_seconds: 1745 }));
    expect(set.durationSeconds).toBe(1745);
  });

  it("rejects a shape that changed", () => {
    expect(() => historyRowSchema.parse({ ...base, measure: "furlongs" })).toThrow();
    expect(() => historyRowSchema.parse({ ...base, workout_logs: null })).toThrow();
    expect(() => historyRowSchema.parse({ ...base, load_rule: "mystery", per_side: false })).toThrow();
  });
});

describe("toHistorySet", () => {
  it("does not guess the rule of a legacy set that was never stored", () => {
    const set = toHistorySet(historyRowSchema.parse(base));
    expect(set.loadRule).toBe("unknown");
    expect(set.perSide).toBe(false);
    expect(set.day).toBe("2026-11-01");
    expect(set.loadKg).toBe(102.5);
  });

  it("takes how the load is read from the rule stored on the set", () => {
    const set = toHistorySet(historyRowSchema.parse({ ...base, load_rule: "per_dumbbell", per_side: true }));
    expect(set.loadRule).toBe("per_dumbbell");
    expect(set.perSide).toBe(true);
  });

  it("asks for the stored rule and never joins the program", () => {
    expect(HISTORY_COLUMNS).toContain("load_rule, per_side");
    expect(HISTORY_COLUMNS).not.toMatch(/workout_exercises/);
  });

  it("keeps a bodyweight set without a load", () => {
    const set = toHistorySet(historyRowSchema.parse({ ...base, load_kg: null, entered_value: null, entered_unit: null }));
    expect(set.loadKg).toBeNull();
  });
});
