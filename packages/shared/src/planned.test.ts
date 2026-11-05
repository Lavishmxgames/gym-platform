import { describe, expect, it } from "vitest";
import { compareLine, loadStanding, loadToleranceKg, measureSuffix, repsStanding } from "./planned";
import { fromKg, toKg } from "./weight";

const target = { sets: 4, reps_min: 5, reps_max: 8 };

describe("repsStanding", () => {
  it("tells below, within and above the range", () => {
    expect(repsStanding(target, 4)).toBe("below");
    expect(repsStanding(target, 5)).toBe("within");
    expect(repsStanding(target, 8)).toBe("within");
    expect(repsStanding(target, 9)).toBe("above");
  });

  it("treats a single number as a range of one", () => {
    expect(repsStanding({ sets: 3, reps_min: 5, reps_max: 5 }, 5)).toBe("within");
    expect(repsStanding({ sets: 3, reps_min: 5, reps_max: null }, 6)).toBe("above");
  });

  it("is unknown without reps or without a prescription", () => {
    expect(repsStanding(target, null)).toBe("unknown");
    expect(repsStanding({ sets: 3, reps_min: null, reps_max: null }, 5)).toBe("unknown");
  });
});

describe("loadStanding", () => {
  it("compares in kilograms", () => {
    expect(loadStanding(100, 100)).toBe("within");
    expect(loadStanding(100, 97.5)).toBe("below");
    expect(loadStanding(100, 102.5)).toBe("above");
    expect(loadStanding(null, 100)).toBe("unknown");
    expect(loadStanding(100, null)).toBe("unknown");
  });
});

describe("measure of the set", () => {
  it("does not compare reps when the set counts something else than the line", () => {
    const timed = { sets: 3, reps_min: 30, reps_max: 60, measure: "seconds" as const };
    expect(repsStanding(timed, 45, "seconds")).toBe("within");
    expect(repsStanding(timed, 45, "reps")).toBe("unknown");
    expect(repsStanding({ ...timed, measure: "reps" }, 45, "seconds")).toBe("unknown");
    // Without a measure on one side there is nothing to contradict
    expect(repsStanding(target, 6, "seconds")).toBe("within");
  });

  it("skips the standing of that set in compareLine", () => {
    const result = compareLine({ ...target, measure: "reps" }, null, [
      { reps: 6, load_kg: null, measure: "reps" },
      { reps: 6, load_kg: null, measure: "seconds" },
    ]);
    expect(result.sets.map((set) => set.reps)).toEqual(["within", "unknown"]);
  });
});

describe("tolerance of the load", () => {
  it("is half a plate step: 1.25 kg, or half of 5 lb", () => {
    expect(loadToleranceKg("kg")).toBe(1.25);
    expect(fromKg(loadToleranceKg("lb"), "lb")).toBeCloseTo(2.5, 2);
  });

  it("counts 62.5 kg as met for a prescribed fixed load of 62.6 kg", () => {
    expect(loadStanding(62.6, 62.5, loadToleranceKg("kg"))).toBe("within");
    expect(compareLine({ sets: 1, reps_min: 5, reps_max: 5 }, 62.6, [{ reps: 5, load_kg: 62.5 }], "kg").sets[0]?.load).toBe("within");
  });

  it("counts 132.5 lb as met for 60 kg, which is 132.28 lb", () => {
    const loggedKg = 60.102;
    expect(compareLine({ sets: 1, reps_min: 5, reps_max: 5 }, 60, [{ reps: 5, load_kg: loggedKg }], "lb").sets[0]?.load).toBe("within");
  });

  it("is capped at 2.5 percent of the prescribed load: 100 kg tolerates 1.25 kg, 20 kg 0.5 kg, 2 kg 0.05 kg", () => {
    expect(loadToleranceKg("kg", 100)).toBe(1.25);
    expect(loadToleranceKg("kg", 20)).toBe(0.5);
    expect(loadToleranceKg("kg", 2)).toBe(0.05);
  });

  it("never goes under 50 g, also for a zero or a tiny load", () => {
    expect(loadToleranceKg("kg", 0)).toBe(0.05);
    expect(loadToleranceKg("kg", 0.5)).toBe(0.05);
    expect(loadToleranceKg("kg", 1)).toBe(0.05);
  });

  it("keeps half a plate step when the share is larger, in pounds too", () => {
    // 2.5 percent of 200 kg is 5 kg, more than half a step
    expect(loadToleranceKg("kg", 200)).toBe(1.25);
    expect(fromKg(loadToleranceKg("lb", 200), "lb")).toBeCloseTo(2.5, 2);
    // A 20 kg load in a person who works in pounds: the cap of 0.5 kg wins over 1.134 kg
    expect(loadToleranceKg("lb", 20)).toBe(0.5);
    expect(loadToleranceKg("lb")).toBe(toKg(2.5, "lb"));
  });

  it("judges a light dumbbell tightly in compareLine", () => {
    const target = { sets: 1, reps_min: 10, reps_max: 10 };
    const standing = (prescribed: number, performed: number, unit: "kg" | "lb" = "kg") =>
      compareLine(target, prescribed, [{ reps: 10, load_kg: performed }], unit).sets[0]?.load;
    expect(standing(100, 101)).toBe("within");
    expect(standing(100, 101.5)).toBe("above");
    expect(standing(20, 20.4)).toBe("within");
    expect(standing(20, 21)).toBe("above");
    expect(standing(20, 19)).toBe("below");
    expect(standing(2, 2.04)).toBe("within");
    expect(standing(2, 2.5)).toBe("above");
    expect(standing(2, 1.5)).toBe("below");
    expect(standing(0, 0.04)).toBe("within");
    expect(standing(100, 100.9, "lb")).toBe("within");
  });

  it("keeps an exact comparison when no unit is given", () => {
    const target = { sets: 1, reps_min: 5, reps_max: 5 };
    expect(compareLine(target, 100, [{ reps: 5, load_kg: 100 }]).sets[0]?.load).toBe("within");
    expect(compareLine(target, 100, [{ reps: 5, load_kg: 100.01 }]).sets[0]?.load).toBe("above");
  });

  it("still tells a real step apart: 2.5 kg less is below, 2.5 kg more is above", () => {
    expect(loadStanding(100, 97.5, loadToleranceKg("kg"))).toBe("below");
    expect(loadStanding(100, 102.5, loadToleranceKg("kg"))).toBe("above");
    expect(loadStanding(100, 90.7, loadToleranceKg("lb"))).toBe("below");
  });
});

describe("compareLine", () => {
  it("counts done and remaining sets and judges each one", () => {
    const result = compareLine(target, 100, [
      { reps: 5, load_kg: 100 },
      { reps: 4, load_kg: 95 },
    ]);
    expect(result).toEqual({
      prescribedSets: 4,
      performedSets: 2,
      remainingSets: 2,
      sets: [
        { index: 1, reps: "within", load: "within" },
        { index: 2, reps: "below", load: "below" },
      ],
    });
  });

  it("never gives a negative remainder and keeps extra sets", () => {
    const sets = Array.from({ length: 5 }, () => ({ reps: 5, load_kg: 100 }));
    expect(compareLine(target, 100, sets)).toMatchObject({ performedSets: 5, remainingSets: 0 });
  });

  it("has no remainder when no sets are prescribed", () => {
    expect(compareLine({ sets: null, reps_min: null, reps_max: null }, null, [])).toMatchObject({ remainingSets: null, performedSets: 0 });
  });
});

describe("measureSuffix", () => {
  it("is empty for reps, s for seconds and m for meters", () => {
    expect([measureSuffix("reps"), measureSuffix("seconds"), measureSuffix("meters")]).toEqual(["", "s", "m"]);
  });
});
