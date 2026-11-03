import { describe, expect, it } from "vitest";
import {
  convertWeight,
  displayWeight,
  formatWeight,
  fromKg,
  plateLoadPerSideKg,
  roundTo,
  toKg,
  totalLoadKg,
  weightInputSchema,
} from "./weight";

describe("conversion", () => {
  it("converts pounds to kilograms with three decimals", () => {
    expect(toKg(135, "lb")).toBe(61.235);
    expect(toKg(100, "kg")).toBe(100);
  });

  it("converts kilograms to pounds", () => {
    expect(fromKg(100, "lb")).toBeCloseTo(220.462, 3);
  });

  it("keeps the value when the unit does not change", () => {
    expect(convertWeight(82.5, "kg", "kg")).toBe(82.5);
  });

  it("round trips a plate based pound value", () => {
    const kg = toKg(225, "lb");
    expect(roundTo(fromKg(kg, "lb"), 0.5)).toBe(225);
  });
});

describe("display", () => {
  it("returns the typed value when the unit matches", () => {
    const kg = toKg(135, "lb");
    expect(displayWeight(kg, "lb", { value: 135, unit: "lb" })).toBe(135);
  });

  it("converts and rounds to plate friendly steps when the unit differs", () => {
    expect(displayWeight(100, "lb", { value: 100, unit: "kg" })).toBe(220.5);
    expect(displayWeight(61.235, "kg", { value: 135, unit: "lb" })).toBe(61.25);
  });

  it("formats without trailing zeros", () => {
    expect(formatWeight(100, "kg")).toBe("100 kg");
    expect(formatWeight(61.25, "kg")).toBe("61.25 kg");
    expect(formatWeight(135.5, "lb")).toBe("135.5 lb");
  });
});

describe("bar and total load", () => {
  it("adds the bar to the plates", () => {
    expect(totalLoadKg(20, 60)).toBe(80);
    expect(totalLoadKg(0, 24)).toBe(24);
  });

  it("computes the plates per side", () => {
    expect(plateLoadPerSideKg(100, 20)).toBe(40);
    expect(plateLoadPerSideKg(20, 20)).toBe(0);
  });

  it("rejects a total lighter than the bar", () => {
    expect(() => plateLoadPerSideKg(15, 20)).toThrow(RangeError);
  });

  it("rejects negative weights", () => {
    expect(() => totalLoadKg(-1, 10)).toThrow(RangeError);
  });

  it("supports a trap bar heavier than an olympic bar", () => {
    expect(plateLoadPerSideKg(140, 27.5)).toBe(56.25);
  });
});

describe("input schema", () => {
  it("accepts a positive weight with a known unit", () => {
    expect(weightInputSchema.safeParse({ value: 82.5, unit: "kg" }).success).toBe(true);
  });

  it("rejects zero, negatives, huge values and unknown units", () => {
    expect(weightInputSchema.safeParse({ value: 0, unit: "kg" }).success).toBe(false);
    expect(weightInputSchema.safeParse({ value: -5, unit: "lb" }).success).toBe(false);
    expect(weightInputSchema.safeParse({ value: 5000, unit: "kg" }).success).toBe(false);
    expect(weightInputSchema.safeParse({ value: 50, unit: "st" }).success).toBe(false);
  });
});
