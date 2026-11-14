import { describe, expect, it } from "vitest";
import { barInUnit, barKgForUnit, displayBarWeight, MAX_LOAD_KG, resolveBarLoad, suggestionForMode, weightModeSchema } from "./bar-load";
import { toKg } from "./weight";

const OLYMPIC = 20;
const WOMEN = 15;
const EZ = 10;
const TECHNIQUE = 7;

function load(input: Parameters<typeof resolveBarLoad>[0]) {
  const result = resolveBarLoad(input);
  if (!result.ok) throw new Error(`expected a load, got ${result.error}`);
  return result.load;
}

describe("the bar in each unit", () => {
  it("shows the nominal pounds of the two standard bars and never 44.09 or 33.07", () => {
    expect(displayBarWeight(OLYMPIC, "lb")).toBe(45);
    expect(displayBarWeight(WOMEN, "lb")).toBe(35);
    expect(barInUnit(OLYMPIC, "lb")).toBe(45);
    expect(barInUnit(WOMEN, "lb")).toBe(35);
  });

  it("shows kilograms as they are stored", () => {
    expect(displayBarWeight(OLYMPIC, "kg")).toBe(20);
    expect(displayBarWeight(WOMEN, "kg")).toBe(15);
    expect(barInUnit(OLYMPIC, "kg")).toBe(20);
  });

  it("converts any other bar and rounds only for the screen", () => {
    expect(barInUnit(TECHNIQUE, "lb")).toBeCloseTo(15.4324, 4);
    expect(displayBarWeight(TECHNIQUE, "lb")).toBe(15.5);
    expect(displayBarWeight(EZ, "lb")).toBe(22);
    // A kilogram value is rounded to a quarter for the screen, the stored number is not touched
    expect(displayBarWeight(12.3, "kg")).toBe(12.25);
    expect(barInUnit(12.3, "kg")).toBe(12.3);
  });

  it("recognises a standard bar read back from numeric(7,3) with float noise", () => {
    expect(displayBarWeight(20.0000001, "lb")).toBe(45);
    expect(barKgForUnit(19.9999999, "lb")).toBe(toKg(45, "lb"));
  });

  it("stores the exact conversion of the nominal value for a standard bar in pounds", () => {
    expect(barKgForUnit(OLYMPIC, "lb")).toBe(20.412);
    expect(barKgForUnit(WOMEN, "lb")).toBe(15.876);
  });

  it("stores the bar as it is in kilograms and for any other bar", () => {
    expect(barKgForUnit(OLYMPIC, "kg")).toBe(20);
    expect(barKgForUnit(WOMEN, "kg")).toBe(15);
    expect(barKgForUnit(TECHNIQUE, "lb")).toBe(7);
    expect(barKgForUnit(12.345, "lb")).toBe(12.345);
  });
});

describe("total on the bar", () => {
  it("keeps the typed total in kilograms and splits it into plates and bar", () => {
    const result = load({ typed: 100, unit: "kg", mode: "total", barKg: OLYMPIC });
    expect(result).toMatchObject({ totalKg: 100, barKg: 20, platesKg: 80, perSideKg: 40, total: 100, plates: 80, bar: 20, entered: 100 });
  });

  it("converts pounds once and uses the nominal bar: 135 lb on the 45 lb bar is 45 lb per side", () => {
    const result = load({ typed: 135, unit: "lb", mode: "total", barKg: OLYMPIC });
    expect(result.totalKg).toBe(61.235);
    expect(result.barKg).toBe(20.412);
    expect(result.bar).toBe(45);
    expect(result.plates).toBe(90);
    expect(result.entered).toBe(135);
    expect(result.platesKg).toBeCloseTo(40.823, 3);
    expect(result.perSideKg).toBeCloseTo(20.4115, 3);
  });

  it("accepts a total exactly equal to the bar, in both units", () => {
    expect(load({ typed: 20, unit: "kg", mode: "total", barKg: OLYMPIC })).toMatchObject({ totalKg: 20, platesKg: 0, plates: 0 });
    expect(load({ typed: 45, unit: "lb", mode: "total", barKg: OLYMPIC })).toMatchObject({ totalKg: 20.412, barKg: 20.412, platesKg: 0, plates: 0 });
    expect(load({ typed: 35, unit: "lb", mode: "total", barKg: WOMEN })).toMatchObject({ platesKg: 0 });
  });

  it("refuses a total lighter than the bar", () => {
    expect(resolveBarLoad({ typed: 19.9, unit: "kg", mode: "total", barKg: OLYMPIC })).toEqual({ ok: false, error: "weight_below_bar" });
    expect(resolveBarLoad({ typed: 44.5, unit: "lb", mode: "total", barKg: OLYMPIC })).toEqual({ ok: false, error: "weight_below_bar" });
    expect(resolveBarLoad({ typed: 44.9, unit: "lb", mode: "total", barKg: OLYMPIC })).toEqual({ ok: false, error: "weight_below_bar" });
  });

  it("with no bar the total is the number, kilograms or pounds", () => {
    expect(load({ typed: 82.5, unit: "kg", mode: "total", barKg: null })).toMatchObject({ totalKg: 82.5, barKg: 0, platesKg: 82.5, bar: 0, plates: 82.5 });
    expect(load({ typed: 50, unit: "lb", mode: "total", barKg: null })).toMatchObject({ totalKg: 22.68, barKg: 0, entered: 50 });
  });

  it("a bar of zero kilograms is the same as no bar", () => {
    expect(load({ typed: 10, unit: "kg", mode: "total", barKg: 0 })).toMatchObject({ barKg: 0, bar: 0, plates: 10 });
  });

  it("keeps decimals of the typed number", () => {
    expect(load({ typed: 102.5, unit: "kg", mode: "total", barKg: OLYMPIC })).toMatchObject({ totalKg: 102.5, platesKg: 82.5, perSideKg: 41.25 });
    expect(load({ typed: 137.5, unit: "lb", mode: "total", barKg: OLYMPIC }).entered).toBe(137.5);
  });
});

describe("plates only", () => {
  it("adds the bar: 80 kg of plates on the 20 kg bar is 100 kg", () => {
    const result = load({ typed: 80, unit: "kg", mode: "plates", barKg: OLYMPIC });
    expect(result).toMatchObject({ totalKg: 100, barKg: 20, platesKg: 80, perSideKg: 40, total: 100, plates: 80, bar: 20, entered: 100 });
  });

  it("adds the nominal bar in pounds before converting: 90 lb of plates is 135 lb, 61.235 kg", () => {
    const result = load({ typed: 90, unit: "lb", mode: "plates", barKg: OLYMPIC });
    expect(result.totalKg).toBe(61.235);
    expect(result.total).toBe(135);
    expect(result.entered).toBe(135);
    expect(result.plates).toBe(90);
    expect(result.bar).toBe(45);
    expect(result.barKg).toBe(20.412);
  });

  it("gives the same row as typing the total, so both ways agree", () => {
    for (const [unit, bar, plates, total] of [
      ["kg", OLYMPIC, 60, 80],
      ["kg", WOMEN, 42.5, 57.5],
      ["lb", OLYMPIC, 135, 180],
      ["lb", WOMEN, 100, 135],
      ["lb", TECHNIQUE, 100.5, 115.9324],
    ] as const) {
      const byPlates = load({ typed: plates, unit, mode: "plates", barKg: bar });
      const byTotal = load({ typed: byPlates.entered, unit, mode: "total", barKg: bar });
      expect(byPlates.totalKg, `${plates} ${unit} on ${bar}`).toBeCloseTo(byTotal.totalKg, 3);
      expect(byPlates.barKg).toBe(byTotal.barKg);
      expect(byPlates.platesKg).toBeCloseTo(byTotal.platesKg, 2);
      expect(byPlates.total).toBeCloseTo(total, 3);
    }
  });

  it("does not drift with decimals", () => {
    const result = load({ typed: 0.1, unit: "kg", mode: "plates", barKg: OLYMPIC });
    expect(result.totalKg).toBe(20.1);
    expect(result.entered).toBe(20.1);
    expect(load({ typed: 2.5, unit: "lb", mode: "plates", barKg: WOMEN }).entered).toBe(37.5);
  });

  it("rounds only the final kilograms, to three decimals", () => {
    expect(load({ typed: 1.23456, unit: "kg", mode: "plates", barKg: OLYMPIC }).totalKg).toBe(21.235);
  });

  it("with no bar there is nothing to add", () => {
    expect(load({ typed: 30, unit: "kg", mode: "plates", barKg: null })).toMatchObject({ totalKg: 30, barKg: 0, bar: 0, plates: 30, entered: 30 });
    expect(load({ typed: 30, unit: "kg", mode: "plates", barKg: null }).totalKg).toBe(load({ typed: 30, unit: "kg", mode: "total", barKg: null }).totalKg);
  });

  it("never fails because of the bar, since the plates always cover it", () => {
    expect(resolveBarLoad({ typed: 0.001, unit: "kg", mode: "plates", barKg: OLYMPIC }).ok).toBe(true);
  });

  it("refuses zero plates with a clear code, a bare bar is logged as a total equal to the bar", () => {
    expect(resolveBarLoad({ typed: 0, unit: "kg", mode: "plates", barKg: OLYMPIC })).toEqual({ ok: false, error: "plates_required" });
    expect(resolveBarLoad({ typed: 0, unit: "lb", mode: "plates", barKg: WOMEN })).toEqual({ ok: false, error: "plates_required" });
    // No bar: zero is just not a weight
    expect(resolveBarLoad({ typed: 0, unit: "kg", mode: "plates", barKg: null })).toEqual({ ok: false, error: "invalid_weight" });
  });

  it("refuses plates so small that the total equals the bar", () => {
    expect(resolveBarLoad({ typed: 0.0001, unit: "kg", mode: "plates", barKg: OLYMPIC })).toEqual({ ok: false, error: "plates_required" });
    expect(resolveBarLoad({ typed: 0.0004, unit: "kg", mode: "plates", barKg: OLYMPIC })).toEqual({ ok: false, error: "plates_required" });
  });
});

describe("limits and other units", () => {
  it("refuses zero, negative, not a number and infinite", () => {
    for (const mode of ["total", "plates"] as const) {
      for (const typed of [0, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        const plateless = mode === "plates" && Number.isFinite(typed) && typed <= 0;
        expect(resolveBarLoad({ typed, unit: "kg", mode, barKg: OLYMPIC }), `${mode} ${typed}`).toEqual({ ok: false, error: plateless ? "plates_required" : "invalid_weight" });
        expect(resolveBarLoad({ typed, unit: "kg", mode, barKg: null }), `no bar ${mode} ${typed}`).toEqual({ ok: false, error: "invalid_weight" });
      }
    }
  });

  it("refuses a number that rounds to zero kilograms", () => {
    expect(resolveBarLoad({ typed: 0.0001, unit: "kg", mode: "total", barKg: null })).toEqual({ ok: false, error: "invalid_weight" });
    expect(resolveBarLoad({ typed: 0.001, unit: "lb", mode: "total", barKg: null })).toEqual({ ok: false, error: "invalid_weight" });
  });

  it("accepts the largest value and refuses the next one", () => {
    expect(resolveBarLoad({ typed: 2000, unit: "kg", mode: "total", barKg: null }).ok).toBe(true);
    expect(resolveBarLoad({ typed: 2000.01, unit: "kg", mode: "total", barKg: null })).toEqual({ ok: false, error: "invalid_weight" });
    expect(resolveBarLoad({ typed: 2000, unit: "lb", mode: "total", barKg: OLYMPIC }).ok).toBe(true);
    expect(resolveBarLoad({ typed: 1e12, unit: "lb", mode: "plates", barKg: OLYMPIC })).toEqual({ ok: false, error: "invalid_weight" });
  });

  it("refuses plates that push the total past the 2000 kg of the database", () => {
    expect(MAX_LOAD_KG).toBe(2000);
    expect(resolveBarLoad({ typed: 1980, unit: "kg", mode: "plates", barKg: OLYMPIC }).ok).toBe(true);
    expect(resolveBarLoad({ typed: 1980.01, unit: "kg", mode: "plates", barKg: OLYMPIC })).toEqual({ ok: false, error: "invalid_weight" });
    expect(resolveBarLoad({ typed: 2000, unit: "kg", mode: "plates", barKg: OLYMPIC })).toEqual({ ok: false, error: "invalid_weight" });
  });

  it("refuses a broken bar from the caller", () => {
    expect(resolveBarLoad({ typed: 50, unit: "kg", mode: "total", barKg: -1 })).toEqual({ ok: false, error: "invalid_weight" });
    expect(resolveBarLoad({ typed: 50, unit: "kg", mode: "total", barKg: Number.NaN })).toEqual({ ok: false, error: "invalid_weight" });
  });

  it("uses the unit of the form, not the unit of the profile: the same bar is 20 kg in one and 45 lb in the other", () => {
    const inKg = load({ typed: 100, unit: "kg", mode: "plates", barKg: OLYMPIC });
    const inLb = load({ typed: 100, unit: "lb", mode: "plates", barKg: OLYMPIC });
    expect(inKg.totalKg).toBe(120);
    expect(inLb.total).toBe(145);
    expect(inLb.totalKg).toBe(65.771);
  });

  it("a bar that is not standard keeps its kilograms in pounds and adds its conversion", () => {
    const result = load({ typed: 100, unit: "lb", mode: "plates", barKg: TECHNIQUE });
    expect(result.barKg).toBe(7);
    expect(result.bar).toBeCloseTo(15.432, 3);
    expect(result.totalKg).toBeCloseTo(toKg(100, "lb") + 7, 3);
  });

  it("the bar weight stored never changes with the mode", () => {
    for (const unit of ["kg", "lb"] as const) {
      expect(load({ typed: 150, unit, mode: "plates", barKg: OLYMPIC }).barKg).toBe(load({ typed: 150, unit, mode: "total", barKg: OLYMPIC }).barKg);
    }
  });
});

describe("mode schema", () => {
  it("accepts the two modes and nothing else", () => {
    expect(weightModeSchema.safeParse("total").success).toBe(true);
    expect(weightModeSchema.safeParse("plates").success).toBe(true);
    for (const bad of ["", "TOTAL", "per_side", null, undefined, 1]) expect(weightModeSchema.safeParse(bad).success).toBe(false);
  });
});

describe("suggestion for a mode", () => {
  it("keeps the total as it is in total mode and with no bar", () => {
    expect(suggestionForMode({ suggested: 100, unit: "kg", mode: "total", barKg: OLYMPIC })).toBe(100);
    expect(suggestionForMode({ suggested: 100, unit: "kg", mode: "plates", barKg: null })).toBe(100);
  });

  it("subtracts the bar in the unit for plates only: 100 kg is 80 kg of plates, 135 lb is 90 lb", () => {
    expect(suggestionForMode({ suggested: 100, unit: "kg", mode: "plates", barKg: OLYMPIC })).toBe(80);
    expect(suggestionForMode({ suggested: 135, unit: "lb", mode: "plates", barKg: OLYMPIC })).toBe(90);
    expect(suggestionForMode({ suggested: 62.5, unit: "kg", mode: "plates", barKg: WOMEN })).toBe(47.5);
  });

  it("never goes below zero, and the plates plus the bar give the suggestion back", () => {
    expect(suggestionForMode({ suggested: 15, unit: "kg", mode: "plates", barKg: OLYMPIC })).toBe(0);
    const plates = suggestionForMode({ suggested: 102.5, unit: "kg", mode: "plates", barKg: OLYMPIC });
    expect(load({ typed: plates, unit: "kg", mode: "plates", barKg: OLYMPIC }).entered).toBe(102.5);
  });
});
