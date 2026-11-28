import { describe, expect, it } from "vitest";
import { resolveBarLoad, suggestionForMode, type WeightMode } from "./bar-load";
import { startFromLoggedLoad, type LoggedLoad } from "./last-weight";
import type { WeightUnit } from "./weight";

const bars = [
  { id: "olympic", weightKg: 20 },
  { id: "women", weightKg: 15 },
  { id: "garage", weightKg: 12.1 },
];

/** The set as the server stores it for what a person typed */
function logged(typed: number, unit: WeightUnit, mode: WeightMode, barId: string): LoggedLoad {
  const bar = bars.find((candidate) => candidate.id === barId) ?? null;
  const result = resolveBarLoad({ typed, unit, mode, barKg: bar ? bar.weightKg : null });
  if (!result.ok) throw new Error(result.error);
  return { loadKg: result.load.totalKg, barId: bar ? bar.id : null, barKg: result.load.barKg, enteredValue: result.load.entered, enteredUnit: unit };
}

describe("where the weight field starts from the last logged set (issue 313)", () => {
  const cases: [number, WeightUnit, WeightMode, string][] = [
    [24, "kg", "total", ""],
    [100, "kg", "total", "olympic"],
    [80, "kg", "plates", "olympic"],
    [135, "lb", "total", "olympic"],
    [90, "lb", "plates", "olympic"],
    [25, "lb", "plates", "women"],
    [90, "lb", "plates", "garage"],
    [45, "lb", "total", "olympic"],
    [20, "kg", "total", "olympic"],
  ];

  it.each(cases)("stores the same set again when %s %s typed as %s on '%s' is confirmed, in both modes", (typed, unit, mode, barId) => {
    const set = logged(typed, unit, mode, barId);
    const start = startFromLoggedLoad(set, unit, bars, "");
    expect(start.barId).toBe(barId);
    const bar = bars.find((candidate) => candidate.id === start.barId);
    for (const next of ["total", "plates"] as const) {
      const shown = suggestionForMode({ suggested: start.weight, unit, mode: next, barKg: bar ? bar.weightKg : null });
      // A bare bar has no plates to type, the form asks for the total there
      if (shown <= 0) continue;
      const again = logged(shown, unit, next, start.barId);
      expect(again.loadKg).toBeCloseTo(set.loadKg, 2);
      expect(again.barKg).toBe(set.barKg);
    }
  });

  it("shows the value typed when the unit is the same, and converts to plate steps when it is not", () => {
    const set = logged(135, "lb", "total", "olympic");
    expect(startFromLoggedLoad(set, "lb", bars, "").weight).toBe(135);
    expect(startFromLoggedLoad(set, "kg", bars, "").weight).toBe(61.25);
    expect(startFromLoggedLoad(logged(100, "kg", "total", ""), "lb", bars, "").weight).toBe(220.5);
  });

  it("never starts under the bar after converting: a bare 20 kg bar is the 45 lb bar", () => {
    expect(startFromLoggedLoad(logged(20, "kg", "total", "olympic"), "lb", bars, "")).toEqual({ weight: 45, barId: "olympic" });
    const garage = startFromLoggedLoad(logged(12.1, "kg", "total", "garage"), "lb", bars, "");
    expect(resolveBarLoad({ typed: garage.weight, unit: "lb", mode: "total", barKg: 12.1 }).ok).toBe(true);
  });

  it("replaces a bar that is gone with the usual one only when it fits, and never raises the weight", () => {
    const gone: LoggedLoad = { loadKg: 30, barId: null, barKg: 12, enteredValue: 30, enteredUnit: "kg" };
    expect(startFromLoggedLoad(gone, "kg", bars, "olympic")).toEqual({ weight: 30, barId: "olympic" });
    expect(startFromLoggedLoad({ ...gone, loadKg: 14, enteredValue: 14 }, "kg", bars, "olympic")).toEqual({ weight: 14, barId: "" });
  });

  it("does not raise the weight when the bar of the set weighs something else now", () => {
    const edited: LoggedLoad = { loadKg: 14, barId: "olympic", barKg: 10, enteredValue: 14, enteredUnit: "kg" };
    expect(startFromLoggedLoad(edited, "kg", bars, "olympic")).toEqual({ weight: 14, barId: "" });
  });

  it("keeps no bar for a set logged with none, even on a line with a usual bar", () => {
    expect(startFromLoggedLoad(logged(10, "kg", "total", ""), "kg", bars, "olympic")).toEqual({ weight: 10, barId: "" });
  });

  it("reads a set with no typed value, and never rounds a tiny load to zero", () => {
    const old: LoggedLoad = { loadKg: 22.6, barId: null, barKg: null, enteredValue: null, enteredUnit: null };
    expect(startFromLoggedLoad(old, "kg", bars, "").weight).toBe(22.5);
    expect(startFromLoggedLoad({ ...old, loadKg: 0.1 }, "kg", bars, "").weight).toBeCloseTo(0.1, 3);
  });
});
