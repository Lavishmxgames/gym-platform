import { describe, expect, it } from "vitest";
import {
  DEFAULT_PERCENTS,
  MAX_ESTIMATE_REPS,
  buildCorrectionRecord,
  buildEstimatedMaxRecord,
  buildOneRepMaxRecord,
  compareMaxesNewestFirst,
  convertTypedWeight,
  currentMaxes,
  oneRepMaxCorrectionSchema,
  replacedIds,
  estimateOneRepMaxKg,
  isCalendarDay,
  loadAtPercent,
  oneRepMaxInputSchema,
  percentTable,
  plateStep,
  roundLoadKg,
  type OneRepMaxInput,
} from "./strength";

const ids = { exercise: "00000000-0000-4000-8000-000000000001", bar: "00000000-0000-4000-8000-000000000002" };

describe("estimateOneRepMaxKg", () => {
  it("uses the Epley formula", () => {
    expect(estimateOneRepMaxKg(100, 5)).toBe(116.667);
    expect(estimateOneRepMaxKg(80, 10)).toBe(106.667);
  });

  it("is the weight itself for one rep", () => {
    expect(estimateOneRepMaxKg(140, 1)).toBe(140);
  });

  it("stops at twelve reps, where an estimate says little", () => {
    expect(MAX_ESTIMATE_REPS).toBe(12);
    expect(estimateOneRepMaxKg(100, 12)).toBe(140);
    expect(estimateOneRepMaxKg(100, 13)).toBeNull();
  });

  it("gives no number for input that is not a real set", () => {
    for (const [load, reps] of [[0, 5], [-10, 5], [100, 0], [100, -1], [100, 5.5], [Number.NaN, 5], [100, Number.NaN], [Infinity, 5]] as const) {
      expect(estimateOneRepMaxKg(load, reps), `${load} x ${reps}`).toBeNull();
    }
  });
});

describe("rounding to plates", () => {
  it("uses steps of 2.5 kg or 5 lb", () => {
    expect(plateStep("kg")).toBe(2.5);
    expect(plateStep("lb")).toBe(5);
  });

  it("rounds to the nearest step and a tie goes up", () => {
    expect(roundLoadKg(84, "kg")).toBe(85);
    expect(roundLoadKg(86.2, "kg")).toBe(85);
    expect(roundLoadKg(86.3, "kg")).toBe(87.5);
    // exactly halfway between 112.5 and 115
    expect(roundLoadKg(113.75, "kg")).toBe(115);
  });

  it("rounds in pounds and returns kilograms with three decimals", () => {
    // 176.37 lb rounds to 175 lb
    expect(roundLoadKg(80, "lb")).toBe(79.379);
  });
});

describe("loadAtPercent", () => {
  it("computes the total load for a percent of the maximum, rounded to the plates", () => {
    const expected: [number, number][] = [
      [60, 72.5],
      [65, 77.5],
      [70, 85],
      [72.5, 87.5],
      [77.5, 92.5],
      [80, 95],
      [82.5, 100],
      [85, 102.5],
      [87.5, 105],
    ];
    for (const [percent, load] of expected) {
      expect(loadAtPercent(120, percent, "kg"), `${percent}%`).toBe(load);
    }
  });

  it("rounds a tie up", () => {
    // 62.5 percent of 90 is 56.25, halfway between 55 and 57.5
    expect(loadAtPercent(90, 62.5, "kg")).toBe(57.5);
  });

  it("works for people who use pounds", () => {
    // 100 kg is 220.46 lb, 80 percent is 176.37 lb, which rounds to 175 lb
    expect(loadAtPercent(100, 80, "lb")).toBe(79.379);
  });

  it("never returns more than the percent asked plus half a step", () => {
    for (const percent of DEFAULT_PERCENTS) {
      const load = loadAtPercent(137.5, percent, "kg");
      expect(Math.abs(load - (137.5 * percent) / 100)).toBeLessThanOrEqual(1.25);
    }
  });

  it("rejects values that make no sense", () => {
    expect(() => loadAtPercent(0, 80, "kg")).toThrow(RangeError);
    expect(() => loadAtPercent(-100, 80, "kg")).toThrow(RangeError);
    expect(() => loadAtPercent(100, 0, "kg")).toThrow(RangeError);
    expect(() => loadAtPercent(100, 121, "kg")).toThrow(RangeError);
    expect(() => loadAtPercent(Number.NaN, 80, "kg")).toThrow(RangeError);
    expect(() => loadAtPercent(100, Number.NaN, "kg")).toThrow(RangeError);
  });
});

describe("percentTable", () => {
  it("has one row per percent and never goes down as the percent goes up", () => {
    const table = percentTable(120, "kg");
    expect(table).toHaveLength(DEFAULT_PERCENTS.length);
    for (let index = 1; index < table.length; index += 1) {
      expect(table[index]!.loadKg).toBeGreaterThanOrEqual(table[index - 1]!.loadKg);
    }
  });

  it("accepts the percents of a program", () => {
    expect(percentTable(100, "kg", [70, 85]).map((row) => row.loadKg)).toEqual([70, 85]);
  });
});

describe("isCalendarDay", () => {
  it("accepts real days and rejects the rest", () => {
    expect(isCalendarDay("2026-11-04")).toBe(true);
    expect(isCalendarDay("2028-02-29")).toBe(true);
    for (const bad of ["2026-02-31", "2026-13-01", "2026-1-4", "2026-11-04T10:00", "", "yesterday", "2027-02-29"]) {
      expect(isCalendarDay(bad), bad).toBe(false);
    }
  });
});

const input = (overrides: Partial<OneRepMaxInput> = {}): OneRepMaxInput => ({
  exerciseId: ids.exercise,
  barId: ids.bar,
  weight: { value: 100, unit: "kg" },
  measuredOn: "2026-11-04",
  source: "test",
  ...overrides,
});

describe("oneRepMaxInputSchema", () => {
  it("accepts a test or a manual maximum", () => {
    expect(oneRepMaxInputSchema.safeParse(input()).success).toBe(true);
    expect(oneRepMaxInputSchema.safeParse(input({ source: "manual", barId: null })).success).toBe(true);
  });

  it("does not accept an estimate typed by hand, estimates are computed", () => {
    expect(oneRepMaxInputSchema.safeParse({ ...input(), source: "estimated" }).success).toBe(false);
  });

  it("rejects bad dates, weights and ids", () => {
    expect(oneRepMaxInputSchema.safeParse(input({ measuredOn: "2026-02-31" })).success).toBe(false);
    expect(oneRepMaxInputSchema.safeParse(input({ weight: { value: 0, unit: "kg" } })).success).toBe(false);
    expect(oneRepMaxInputSchema.safeParse(input({ weight: { value: 2001, unit: "kg" } })).success).toBe(false);
    expect(oneRepMaxInputSchema.safeParse(input({ exerciseId: "nope" })).success).toBe(false);
    expect(oneRepMaxInputSchema.safeParse(input({ barId: "../bar" })).success).toBe(false);
  });
});

describe("buildOneRepMaxRecord", () => {
  it("stores the kilograms next to what was typed", () => {
    const built = buildOneRepMaxRecord(input({ weight: { value: 225, unit: "lb" } }), { weightKg: 20 });
    expect(built).toEqual({
      ok: true,
      record: {
        exercise_id: ids.exercise,
        value_kg: 102.058,
        entered_value: 225,
        entered_unit: "lb",
        bar_id: ids.bar,
        measured_on: "2026-11-04",
        source: "test",
      },
    });
  });

  it("drops the bar id when there is no bar", () => {
    const built = buildOneRepMaxRecord(input(), null);
    if (!built.ok) throw new Error("expected a record");
    expect(built.record.bar_id).toBeNull();
  });

  it("rejects a maximum lighter than the bar and a weight that rounds to zero", () => {
    expect(buildOneRepMaxRecord(input({ weight: { value: 15, unit: "kg" } }), { weightKg: 20 })).toEqual({ ok: false, error: "weight_below_bar" });
    expect(buildOneRepMaxRecord(input({ weight: { value: 0.0001, unit: "kg" } }), null)).toEqual({ ok: false, error: "invalid_weight" });
  });

  it("never carries an owner", () => {
    const built = buildOneRepMaxRecord(input(), null);
    if (!built.ok) throw new Error("expected a record");
    expect(Object.keys(built.record).sort()).toEqual(
      ["bar_id", "entered_unit", "entered_value", "exercise_id", "measured_on", "source", "value_kg"].sort(),
    );
  });
});

describe("buildOneRepMaxRecord, plates only", () => {
  it("adds the bar: 80 kg of plates on the 20 kg bar is a max of 100 kg typed as 100", () => {
    const built = buildOneRepMaxRecord(input({ weight: { value: 80, unit: "kg" }, weightMode: "plates" }), { weightKg: 20 });
    if (!built.ok) throw new Error("expected a record");
    expect(built.record).toMatchObject({ value_kg: 100, entered_value: 100, entered_unit: "kg" });
  });

  it("in pounds adds the nominal 45 lb: 180 lb of plates is a max of 225 lb", () => {
    const built = buildOneRepMaxRecord(input({ weight: { value: 180, unit: "lb" }, weightMode: "plates" }), { weightKg: 20 });
    if (!built.ok) throw new Error("expected a record");
    expect(built.record).toMatchObject({ value_kg: 102.058, entered_value: 225, entered_unit: "lb" });
  });

  it("total mode in pounds compares with the nominal bar", () => {
    expect(buildOneRepMaxRecord(input({ weight: { value: 44.5, unit: "lb" } }), { weightKg: 20 })).toEqual({ ok: false, error: "weight_below_bar" });
    expect(buildOneRepMaxRecord(input({ weight: { value: 45, unit: "lb" } }), { weightKg: 20 }).ok).toBe(true);
  });

  it("the mode is optional and means total", () => {
    expect(oneRepMaxInputSchema.safeParse({ ...input(), weightMode: undefined }).success).toBe(true);
    expect(oneRepMaxInputSchema.safeParse({ ...input(), weightMode: "per_side" }).success).toBe(false);
    const withMode = buildOneRepMaxRecord(input({ weightMode: "total" }), { weightKg: 20 });
    const without = buildOneRepMaxRecord(input(), { weightKg: 20 });
    expect(withMode).toEqual(without);
  });
});

describe("buildEstimatedMaxRecord", () => {
  it("stores the estimate without a typed value", () => {
    const built = buildEstimatedMaxRecord({ exerciseId: ids.exercise, loadKg: 100, reps: 5, measuredOn: "2026-11-04" });
    expect(built).toEqual({
      ok: true,
      record: {
        exercise_id: ids.exercise,
        value_kg: 116.667,
        entered_value: null,
        entered_unit: null,
        bar_id: null,
        measured_on: "2026-11-04",
        source: "estimated",
      },
    });
  });

  it("refuses sets that cannot be estimated", () => {
    expect(buildEstimatedMaxRecord({ exerciseId: ids.exercise, loadKg: 100, reps: 20, measuredOn: "2026-11-04" })).toEqual({
      ok: false,
      error: "not_estimable",
    });
  });
});

describe("currentMaxes", () => {
  const row = (id: string, exercise: string, value: number, day: string, created = "") => ({
    id,
    exercise_id: exercise,
    value_kg: value,
    measured_on: day,
    created_at: created,
  });

  it("keeps the most recent maximum of each exercise", () => {
    const current = currentMaxes([
      row("a", "squat", 120, "2026-09-01"),
      row("b", "squat", 130, "2026-11-01"),
      row("c", "squat", 125, "2026-10-01"),
      row("d", "bench", 80, "2026-10-15"),
    ]);
    expect(current.get("squat")?.id).toBe("b");
    expect(current.get("bench")?.id).toBe("d");
    expect(current.size).toBe(2);
  });

  it("does not take the heaviest, a lower recent test is the current one", () => {
    const current = currentMaxes([row("a", "squat", 140, "2026-01-01"), row("b", "squat", 130, "2026-11-01")]);
    expect(current.get("squat")?.value_kg).toBe(130);
  });

  it("prefers the one saved last when two share a day", () => {
    const current = currentMaxes([
      row("a", "squat", 130, "2026-11-01", "2026-11-01T08:00:00Z"),
      row("b", "squat", 128, "2026-11-01", "2026-11-01T09:00:00Z"),
    ]);
    expect(current.get("squat")?.id).toBe("b");
  });

  it("is empty without rows", () => {
    expect(currentMaxes([]).size).toBe(0);
  });

  it("skips a row that a correction replaces, even when the wrong one was saved later", () => {
    const wrong = { ...row("w", "squat", 200, "2026-11-01", "2026-11-01T10:00:00Z") };
    const fixed = { ...row("f", "squat", 120, "2026-11-01", "2026-11-01T09:00:00Z"), corrects_id: "w" };
    expect(currentMaxes([wrong, fixed]).get("squat")?.id).toBe("f");
    expect(currentMaxes([fixed, wrong]).get("squat")?.id).toBe("f");
  });

  it("follows a chain of corrections to the last one", () => {
    const a = row("a", "squat", 100, "2026-11-01", "2026-11-01T08:00:00Z");
    const b = { ...row("b", "squat", 110, "2026-11-01", "2026-11-01T09:00:00Z"), corrects_id: "a" };
    const c = { ...row("c", "squat", 120, "2026-11-01", "2026-11-01T10:00:00Z"), corrects_id: "b" };
    expect(currentMaxes([a, b, c]).get("squat")?.id).toBe("c");
    expect([...replacedIds([a, b, c])].sort()).toEqual(["a", "b"]);
  });

  it("keeps the older row current when the correction is gone", () => {
    expect(currentMaxes([row("a", "squat", 100, "2026-11-01")]).get("squat")?.id).toBe("a");
  });
});

describe("compareMaxesNewestFirst", () => {
  const row = (id: string, day: string, created: string) => ({ id, exercise_id: "squat", value_kg: 100, measured_on: day, created_at: created });
  const order = (rows: ReturnType<typeof row>[]) => [...rows].sort(compareMaxesNewestFirst).map((item) => item.id);

  it("puts the latest day first, then the one saved last, then the larger id", () => {
    expect(
      order([
        row("a", "2026-11-01", "2026-11-01T08:00:00Z"),
        row("b", "2026-11-02", "2026-11-02T07:00:00Z"),
        row("c", "2026-11-02", "2026-11-02T07:00:01Z"),
        row("d", "2026-11-02", "2026-11-02T07:00:01Z"),
      ]),
    ).toEqual(["d", "c", "b", "a"]);
  });

  it("reads the timestamps of the database whatever their shape, down to the microsecond", () => {
    const early = row("a", "2026-11-04", "2026-11-04T10:00:00.5+00:00");
    const late = row("b", "2026-11-04", "2026-11-04T10:00:00.50001+00:00");
    expect(order([early, late])).toEqual(["b", "a"]);
    // Whole seconds are printed with no fraction, and an offset is another way to write the same instant
    expect(order([row("a", "2026-11-04", "2026-11-04T10:00:00+00:00"), row("b", "2026-11-04", "2026-11-04 10:00:00.1+00")])).toEqual(["b", "a"]);
    expect(order([row("a", "2026-11-04", "2026-11-04T12:00:00+02:00"), row("b", "2026-11-04", "2026-11-04T09:59:59Z")])).toEqual(["a", "b"]);
  });

  it("is the same whatever the order of the input and puts an unreadable time last", () => {
    const rows = [row("a", "2026-11-04", "garbage"), row("b", "2026-11-04", "2026-11-04T10:00:00Z")];
    expect(order(rows)).toEqual(["b", "a"]);
    expect(order([...rows].reverse())).toEqual(["b", "a"]);
  });

  it("returns zero for the same row", () => {
    const same = row("a", "2026-11-04", "2026-11-04T10:00:00Z");
    expect(compareMaxesNewestFirst(same, same)).toBe(0);
  });

  it("keeps two saves of one day in two units, 80 kg and then 80 lb, as two rows with the last first", () => {
    const kg = { ...row("a", "2026-11-04", "2026-11-04T09:00:00Z"), value_kg: 80 };
    const lb = { ...row("b", "2026-11-04", "2026-11-04T09:05:00Z"), value_kg: 36.287 };
    expect(currentMaxes([kg, lb]).get("squat")?.value_kg).toBe(36.287);
    expect(order([kg, lb])).toEqual(["b", "a"]);
  });
});

describe("convertTypedWeight", () => {
  it("keeps one decimal and does not round to plates", () => {
    expect(convertTypedWeight(80, "lb", "kg")).toBe(36.3);
    expect(convertTypedWeight(80, "kg", "lb")).toBe(176.4);
    expect(convertTypedWeight(135, "lb", "kg")).toBe(61.2);
    expect(convertTypedWeight(225, "lb", "kg")).toBe(102.1);
    expect(convertTypedWeight(100, "kg", "lb")).toBe(220.5);
  });

  it("does not turn a small valid weight into nothing", () => {
    expect(convertTypedWeight(1, "lb", "kg")).toBe(0.5);
    expect(convertTypedWeight(1, "kg", "lb")).toBe(2.2);
  });

  it("returns the same value when the unit does not change", () => {
    expect(convertTypedWeight(87.3, "kg", "kg")).toBe(87.3);
  });

  it("returns null when there is nothing sensible to show", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, 0, -5, 2001]) expect(convertTypedWeight(value, "kg", "lb")).toBeNull();
    expect(convertTypedWeight(1000, "kg", "lb")).toBeNull();
  });
});

describe("correction of a max", () => {
  const correctsId = "00000000-0000-4000-8000-000000000009";
  const input = { exerciseId: ids.exercise, barId: ids.bar, weight: { value: 120, unit: "kg" }, measuredOn: "2026-11-04", source: "test", correctsId };

  it("requires the id of the row it replaces", () => {
    expect(oneRepMaxCorrectionSchema.safeParse(input).success).toBe(true);
    expect(oneRepMaxCorrectionSchema.safeParse({ ...input, correctsId: "x" }).success).toBe(false);
    expect(oneRepMaxCorrectionSchema.safeParse({ ...input, correctsId: undefined }).success).toBe(false);
  });

  it("builds the row like a new max plus corrects_id, with what was typed", () => {
    const built = buildCorrectionRecord(oneRepMaxCorrectionSchema.parse({ ...input, weight: { value: 225, unit: "lb" } }), { weightKg: 20 });
    expect(built).toEqual({
      ok: true,
      record: {
        exercise_id: ids.exercise,
        value_kg: 102.058,
        entered_value: 225,
        entered_unit: "lb",
        bar_id: ids.bar,
        measured_on: "2026-11-04",
        source: "test",
        corrects_id: correctsId,
      },
    });
  });

  it("refuses a weight below the bar", () => {
    expect(buildCorrectionRecord(oneRepMaxCorrectionSchema.parse({ ...input, weight: { value: 15, unit: "kg" } }), { weightKg: 20 })).toEqual({ ok: false, error: "weight_below_bar" });
  });
});
