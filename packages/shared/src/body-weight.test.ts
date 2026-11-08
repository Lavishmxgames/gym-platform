import { describe, expect, it } from "vitest";
import { daysBetween, weeklyWeightInputSchema, weightReminderDue, WEIGHT_MAX_KG, WEIGHT_MIN_KG } from "./body-weight";

describe("weeklyWeightInputSchema", () => {
  it("accepts a plausible weight in kg and in lb", () => {
    expect(weeklyWeightInputSchema.safeParse({ value: 72.4, unit: "kg" }).success).toBe(true);
    expect(weeklyWeightInputSchema.safeParse({ value: 160, unit: "lb" }).success).toBe(true);
  });

  it("checks the range after converting to kg, the unit we store", () => {
    expect(weeklyWeightInputSchema.safeParse({ value: WEIGHT_MIN_KG, unit: "kg" }).success).toBe(true);
    expect(weeklyWeightInputSchema.safeParse({ value: WEIGHT_MAX_KG, unit: "kg" }).success).toBe(true);
    expect(weeklyWeightInputSchema.safeParse({ value: 19.9, unit: "kg" }).success).toBe(false);
    expect(weeklyWeightInputSchema.safeParse({ value: 500.1, unit: "kg" }).success).toBe(false);
    // 150 typed as kg is fine, 45 typed as lb is 20.4 kg, 40 lb is 18.1 kg
    expect(weeklyWeightInputSchema.safeParse({ value: 45, unit: "lb" }).success).toBe(true);
    expect(weeklyWeightInputSchema.safeParse({ value: 40, unit: "lb" }).success).toBe(false);
    expect(weeklyWeightInputSchema.safeParse({ value: 1200, unit: "lb" }).success).toBe(false);
  });

  it("rejects zero, negatives, NaN and infinity", () => {
    for (const value of [0, -70, Number.NaN, Number.POSITIVE_INFINITY, 2001]) {
      expect(weeklyWeightInputSchema.safeParse({ value, unit: "kg" }).success, String(value)).toBe(false);
    }
    expect(weeklyWeightInputSchema.safeParse({ value: 70, unit: "stone" }).success).toBe(false);
  });
});

describe("weightReminderDue", () => {
  const today = "2026-11-15";
  it("shows when there is no weight at all", () => {
    expect(weightReminderDue(null, today)).toBe(true);
  });

  it("does not show for a weight from the last 6 days, nor from today", () => {
    expect(weightReminderDue("2026-11-15", today)).toBe(false);
    expect(weightReminderDue("2026-11-09", today)).toBe(false);
  });

  it("shows when the last weight is 7 days old or older", () => {
    expect(weightReminderDue("2026-11-08", today)).toBe(true);
    expect(weightReminderDue("2026-01-01", today)).toBe(true);
  });

  it("does not show for a weight dated in the future", () => {
    expect(weightReminderDue("2026-11-16", today)).toBe(false);
  });

  it("counts days over month and year changes", () => {
    expect(daysBetween("2025-12-30", "2026-01-02")).toBe(3);
    expect(weightReminderDue("2025-12-26", "2026-01-02")).toBe(true);
    expect(weightReminderDue("2025-12-27", "2026-01-02")).toBe(false);
  });
});
