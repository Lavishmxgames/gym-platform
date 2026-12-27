import { describe, expect, it } from "vitest";
import { buildHistory, chartSeries, compareSets, e1rmApplies, loadInUnit, paceSecondsPerKm, setE1rmKg, setLoadInUnit, setVolumeKg, type HistorySet } from "./history";

let counter = 0;
const set = (overrides: Partial<HistorySet> = {}): HistorySet => {
  counter += 1;
  return {
    id: `set-${counter}`,
    day: "2026-11-01",
    createdAt: `2026-11-01T10:00:${String(counter % 60).padStart(2, "0")}Z`,
    setNumber: counter,
    measure: "reps",
    reps: 5,
    loadKg: 100,
    enteredValue: null,
    enteredUnit: null,
    rpe: null,
    loadRule: "total",
    perSide: false,
    ...overrides,
  };
};

describe("e1rmApplies", () => {
  it("only for repetitions with a load lifted as a whole", () => {
    expect(e1rmApplies("reps", "total")).toBe(true);
    expect(e1rmApplies("reps", "per_dumbbell")).toBe(true);
    expect(e1rmApplies("reps", "combined")).toBe(true);
    expect(e1rmApplies("reps", "added_to_bodyweight")).toBe(false);
    expect(e1rmApplies("reps", "sled")).toBe(false);
    expect(e1rmApplies("seconds", "total")).toBe(false);
    expect(e1rmApplies("meters", "total")).toBe(false);
  });
});

describe("setE1rmKg and setVolumeKg", () => {
  it("estimates with Epley and multiplies load by reps", () => {
    expect(setE1rmKg(set({ loadKg: 100, reps: 5 }))).toBeCloseTo(116.667, 3);
    expect(setVolumeKg(set({ loadKg: 100, reps: 5 }))).toBe(500);
  });

  it("gives no estimate above 12 reps, without a load, or when the rule says no", () => {
    expect(setE1rmKg(set({ reps: 13 }))).toBeNull();
    expect(setE1rmKg(set({ loadKg: null }))).toBeNull();
    expect(setE1rmKg(set({ loadRule: "added_to_bodyweight" }))).toBeNull();
    expect(setE1rmKg(set({ measure: "seconds", reps: 30 }))).toBeNull();
  });

  it("gives no volume for time or distance, nor without a load", () => {
    expect(setVolumeKg(set({ measure: "seconds", reps: 45, loadKg: 20 }))).toBeNull();
    expect(setVolumeKg(set({ measure: "meters", reps: 20, loadKg: 100 }))).toBeNull();
    expect(setVolumeKg(set({ loadKg: null }))).toBeNull();
    expect(setVolumeKg(set({ loadKg: 0 }))).toBeNull();
  });
});

describe("paceSecondsPerKm", () => {
  it("is the time over the distance in kilometers, to the nearest second", () => {
    expect(paceSecondsPerKm({ measure: "meters", reps: 5000, durationSeconds: 1745 })).toBe(349);
    expect(paceSecondsPerKm({ measure: "meters", reps: 400, durationSeconds: 90 })).toBe(225);
    // 300.5 rounds up
    expect(paceSecondsPerKm({ measure: "meters", reps: 2000, durationSeconds: 601 })).toBe(301);
  });

  it("is nothing without a distance with its time", () => {
    expect(paceSecondsPerKm({ measure: "meters", reps: 5000, durationSeconds: null })).toBeNull();
    expect(paceSecondsPerKm({ measure: "meters", reps: 5000 })).toBeNull();
    expect(paceSecondsPerKm({ measure: "meters", reps: null, durationSeconds: 60 })).toBeNull();
    expect(paceSecondsPerKm({ measure: "seconds", reps: 60, durationSeconds: 60 })).toBeNull();
  });
});

describe("compareSets", () => {
  it("prefers the heavier set, then more reps", () => {
    expect(compareSets(set({ loadKg: 110, reps: 3 }), set({ loadKg: 100, reps: 8 }))).toBeGreaterThan(0);
    expect(compareSets(set({ loadKg: 100, reps: 8 }), set({ loadKg: 100, reps: 5 }))).toBeGreaterThan(0);
  });

  it("prefers the longer hold, then the heavier load, for time", () => {
    expect(compareSets(set({ measure: "seconds", reps: 60, loadKg: null }), set({ measure: "seconds", reps: 45, loadKg: 10 }))).toBeGreaterThan(0);
    expect(compareSets(set({ measure: "seconds", reps: 45, loadKg: 20 }), set({ measure: "seconds", reps: 45, loadKg: 10 }))).toBeGreaterThan(0);
  });
});

describe("buildHistory", () => {
  it("returns nothing for no sets and skips sets with neither value nor load", () => {
    expect(buildHistory([])).toEqual([]);
    expect(buildHistory([set({ reps: null, loadKg: null })])).toEqual([]);
  });

  it("groups by day, oldest first, with best set, estimate and volume", () => {
    const [variant] = buildHistory([
      set({ day: "2026-11-08", loadKg: 105, reps: 5 }),
      set({ day: "2026-11-01", loadKg: 100, reps: 5 }),
      set({ day: "2026-11-01", loadKg: 90, reps: 8 }),
    ]);
    expect(variant?.sessions.map((s) => s.day)).toEqual(["2026-11-01", "2026-11-08"]);
    const first = variant!.sessions[0]!;
    expect(first.setCount).toBe(2);
    expect(first.topSet.loadKg).toBe(100);
    expect(first.volumeKg).toBe(500 + 720);
    // 90 x 8 gives 114 and 100 x 5 gives 116.67, the best of the day
    expect(first.e1rmKg).toBeCloseTo(116.667, 3);
    expect(first.e1rmSet?.loadKg).toBe(100);
  });

  it("finds the records over all days", () => {
    const [variant] = buildHistory([
      set({ day: "2026-11-01", loadKg: 100, reps: 5 }),
      set({ day: "2026-11-08", loadKg: 120, reps: 2 }),
      set({ day: "2026-11-15", loadKg: 80, reps: 12 }),
    ]);
    const records = variant!.records;
    expect(records.topSet.set.loadKg).toBe(120);
    expect(records.topSet.day).toBe("2026-11-08");
    // 120 x 2 = 128, 100 x 5 = 116.67, 80 x 12 = 112
    expect(records.bestE1rm?.kg).toBeCloseTo(128, 3);
    expect(records.bestE1rm?.day).toBe("2026-11-08");
    // 500, 240, 960
    expect(records.bestVolume).toEqual({ kg: 960, day: "2026-11-15" });
  });

  it("keeps the earlier day on a tie", () => {
    const [variant] = buildHistory([set({ day: "2026-11-01", loadKg: 100, reps: 5 }), set({ day: "2026-11-08", loadKg: 100, reps: 5 })]);
    expect(variant?.records.topSet.day).toBe("2026-11-01");
    expect(variant?.records.bestE1rm?.day).toBe("2026-11-01");
  });

  it("never merges sets that are read differently", () => {
    const variants = buildHistory([
      set({ loadRule: "per_dumbbell", loadKg: 20 }),
      set({ loadRule: "combined", loadKg: 40 }),
      set({ loadRule: "total", loadKg: 100 }),
      set({ loadRule: "total", loadKg: 100, perSide: true }),
      set({ measure: "seconds", reps: 45, loadKg: null }),
      set({ loadRule: "total", loadKg: 105 }),
    ]);
    expect(variants).toHaveLength(5);
    // The variant with more sets comes first
    expect(variants[0]?.key).toBe("reps:total:both");
    expect(variants[0]?.setCount).toBe(2);
  });

  it("gives bodyweight sets a best value and no volume", () => {
    const [variant] = buildHistory([set({ loadKg: null, reps: 10, day: "2026-11-01" }), set({ loadKg: null, reps: 12, day: "2026-11-08" })]);
    expect(variant?.sessions.map((s) => s.bestValue)).toEqual([10, 12]);
    expect(variant?.sessions.every((s) => s.volumeKg === null && s.e1rmKg === null)).toBe(true);
    expect(variant?.records.bestE1rm).toBeNull();
    expect(variant?.records.bestVolume).toBeNull();
  });

  it("orders the sets of a day by when they were saved", () => {
    const [variant] = buildHistory([
      set({ createdAt: "2026-11-01T10:05:00Z", loadKg: 100, reps: 5 }),
      set({ createdAt: "2026-11-01T10:00:00Z", loadKg: 100, reps: 5 }),
    ]);
    // Same set twice: the first saved stays the top set
    expect(variant?.sessions[0]?.topSet.createdAt).toBe("2026-11-01T10:00:00Z");
  });
});

describe("chartSeries", () => {
  it("gives estimate, heaviest set and volume in the unit of the person", () => {
    const [variant] = buildHistory([set({ day: "2026-11-01", loadKg: 100, reps: 5 }), set({ day: "2026-11-08", loadKg: 102.5, reps: 5 })]);
    const kg = chartSeries(variant!, "kg");
    expect(kg.map((s) => s.id)).toEqual(["e1rm", "topLoad", "volume"]);
    expect(kg[1]?.points).toEqual([
      { day: "2026-11-01", value: 100 },
      { day: "2026-11-08", value: 102.5 },
    ]);
    const lb = chartSeries(variant!, "lb");
    expect(lb[1]?.points[0]?.value).toBe(220.5);
  });

  it("charts the best value for time and distance", () => {
    const [variant] = buildHistory([set({ measure: "seconds", reps: 30, loadKg: null }), set({ measure: "seconds", reps: 45, loadKg: null, day: "2026-11-08" })]);
    const series = chartSeries(variant!, "kg");
    expect(series.map((s) => s.id)).toEqual(["bestValue"]);
    expect(series[0]?.points.map((p) => p.value)).toEqual([30, 45]);
  });

  it("leaves the estimate out when the rule does not allow it", () => {
    const [variant] = buildHistory([set({ loadRule: "added_to_bodyweight", loadKg: 20 })]);
    expect(chartSeries(variant!, "kg").map((s) => s.id)).toEqual(["topLoad", "volume"]);
  });
});

describe("sets with no program line", () => {
  const free = (overrides: Partial<HistorySet> = {}) => set({ loadRule: "unknown", ...overrides });

  it("never get an estimate or a volume, whatever the measure", () => {
    expect(e1rmApplies("reps", "unknown")).toBe(false);
    expect(setE1rmKg(free({ loadKg: 100, reps: 5 }))).toBeNull();
    expect(setVolumeKg(free({ loadKg: 100, reps: 5 }))).toBeNull();
  });

  it("are a variant of their own, never merged into total", () => {
    const variants = buildHistory([set({ loadRule: "total" }), free(), free({ day: "2026-11-08" })]);
    expect(variants.map((v) => v.key).sort()).toEqual(["reps:total:both", "reps:unknown:both"]);
    const unknown = variants.find((v) => v.loadRule === "unknown")!;
    expect(unknown.sessions.every((s) => s.e1rmKg === null && s.volumeKg === null)).toBe(true);
    expect(unknown.records.bestE1rm).toBeNull();
    expect(unknown.records.bestVolume).toBeNull();
    expect(unknown.records.topSet.set.loadKg).toBe(100);
  });

  it("chart the heaviest set only", () => {
    const [variant] = buildHistory([free(), free({ day: "2026-11-08", loadKg: 105 })]);
    expect(chartSeries(variant!, "kg").map((s) => s.id)).toEqual(["topLoad"]);
  });
});

describe("one rounding path for charts and tables", () => {
  it("charts the load the table shows: typed value in the same unit, else rounded for plates", () => {
    const [typed] = buildHistory([set({ loadKg: 61.235, enteredValue: 135, enteredUnit: "lb" })]);
    expect(chartSeries(typed!, "lb").find((s) => s.id === "topLoad")?.points[0]?.value).toBe(135);
    const [converted] = buildHistory([set({ loadKg: 60, enteredValue: 60, enteredUnit: "kg" })]);
    expect(chartSeries(converted!, "lb").find((s) => s.id === "topLoad")?.points[0]?.value).toBe(132.5);
    expect(setLoadInUnit(set({ loadKg: 60, enteredValue: 60, enteredUnit: "kg" }), "lb")).toBe(132.5);
  });
});

describe("loadInUnit", () => {
  it("rounds to one decimal in the unit", () => {
    expect(loadInUnit(60, "kg")).toBe(60);
    expect(loadInUnit(60, "lb")).toBe(132.3);
  });
});

describe("variant sets", () => {
  it("lists every set of the variant, oldest first", () => {
    const [variant] = buildHistory([set({ day: "2026-11-08", setNumber: 1 }), set({ day: "2026-11-01", setNumber: 2 }), set({ day: "2026-11-01", setNumber: 1, createdAt: "2026-11-01T09:00:00Z" })]);
    expect(variant?.sets.map((s) => `${s.day}#${s.setNumber}`)).toEqual(["2026-11-01#1", "2026-11-01#2", "2026-11-08#1"]);
  });
});
