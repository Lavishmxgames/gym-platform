import type { HistorySet } from "@gym/shared";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_WEIGHT_PERIOD,
  LOAD_MIN_RANGE,
  LOAD_SESSIONS,
  WEIGHT_MIN_RANGE,
  WEIGHT_PERIODS,
  WEEKS_SHOWN,
  axisDays,
  exerciseLoad,
  finishedThisMonth,
  lineGeometry,
  mondayOf,
  parseWeightPeriod,
  progressHref,
  weeksScale,
  weeksStart,
  workoutsPerWeek,
} from "./progress-data";

const point = (day: string, value: number) => ({ day, value });
const box = { width: 1000, height: 300 };

describe("parseWeightPeriod", () => {
  it("accepts each period of the whitelist", () => {
    expect(WEIGHT_PERIODS.map((period) => parseWeightPeriod(period.key).days)).toEqual([30, 90, 180, 365]);
  });

  it("is three months by default", () => {
    expect(DEFAULT_WEIGHT_PERIOD.key).toBe("3m");
    expect(parseWeightPeriod(undefined).key).toBe("3m");
  });

  it("falls back to the default for anything that is not exactly a key", () => {
    for (const bad of ["", "1M", " 1m", "1m ", "30", "all", "__proto__", "constructor", "toString", "1m,1y", ["1m"], ["1m", "1y"], 1, null, {}, true]) {
      expect(parseWeightPeriod(bad).key).toBe("3m");
    }
  });
});

describe("lineGeometry", () => {
  it("draws nothing with fewer than two usable points", () => {
    expect(lineGeometry([], { box, minRange: 2, axis: false })).toBeNull();
    expect(lineGeometry([point("2026-11-04", 80)], { box, minRange: 2, axis: true })).toBeNull();
    expect(lineGeometry([point("2026-11-04", 80), point("2026-11-05", Number.NaN)], { box, minRange: 2, axis: false })).toBeNull();
  });

  it("joins the real points with straight segments and nothing else", () => {
    const geometry = lineGeometry([point("2026-10-01", 80), point("2026-10-10", 82), point("2026-10-20", 79)], { box, minRange: 2, axis: false })!;
    expect(geometry.dots).toHaveLength(3);
    expect(geometry.path).toMatch(/^M[\d.]+ [\d.]+( L[\d.]+ [\d.]+){2}$/);
    expect(geometry.path).not.toMatch(/[CQSAHV]/);
    expect(geometry.dots.map((dot) => dot.value)).toEqual([80, 82, 79]);
  });

  it("never exaggerates a small change: a quarter of a kilo is a tenth of the height", () => {
    const flat = lineGeometry([point("2026-10-01", 80), point("2026-11-04", 80.25)], { box, minRange: WEIGHT_MIN_RANGE.kg, axis: false })!;
    expect(Math.abs(flat.dots[0]!.y - flat.dots[1]!.y)).toBeLessThan(box.height * 0.15);
    const wide = lineGeometry([point("2026-10-01", 80), point("2026-11-04", 90)], { box, minRange: WEIGHT_MIN_RANGE.kg, axis: false })!;
    expect(Math.abs(wide.dots[0]!.y - wide.dots[1]!.y)).toBeGreaterThan(box.height * 0.5);
  });

  it("uses a wider minimum range in pounds than in kilograms, and keeps a margin of a tenth", () => {
    const pair = [point("2026-10-01", 100), point("2026-11-04", 101)];
    const kg = lineGeometry(pair, { box, minRange: WEIGHT_MIN_RANGE.kg, axis: false })!;
    const lb = lineGeometry(pair, { box, minRange: WEIGHT_MIN_RANGE.lb, axis: false })!;
    expect(Math.abs(kg.dots[0]!.y - kg.dots[1]!.y)).toBeGreaterThan(Math.abs(lb.dots[0]!.y - lb.dots[1]!.y));
    // The span is 1.2 times the range: the data keeps a tenth of the box above and below
    const full = lineGeometry([point("2026-10-01", 80), point("2026-11-04", 90)], { box, minRange: 2, axis: false })!;
    expect(full.dots[1]!.y).toBeCloseTo(box.height * (0.1 / 1.2), 0);
    expect(full.dots[0]!.y).toBeCloseTo(box.height * (1 - 0.1 / 1.2), 0);
  });

  it("is centred on the data", () => {
    const geometry = lineGeometry([point("2026-10-01", 78), point("2026-11-04", 80)], { box, minRange: 2, axis: false })!;
    expect((geometry.dots[0]!.y + geometry.dots[1]!.y) / 2).toBeCloseTo(box.height / 2, 0);
  });

  it("draws a flat series in the middle with no division by zero", () => {
    for (const unit of ["kg", "lb"] as const) {
      const geometry = lineGeometry([point("2026-10-01", 80), point("2026-10-20", 80), point("2026-11-04", 80)], { box, minRange: WEIGHT_MIN_RANGE[unit], axis: true, from: "2026-10-01", to: "2026-11-04" })!;
      for (const dot of geometry.dots) expect(dot.y).toBeCloseTo(box.height / 2, 0);
      expect(geometry.path).not.toMatch(/NaN|Infinity/);
      expect(geometry.area).not.toMatch(/NaN|Infinity/);
    }
  });

  it("widens the box to whole guide lines that contain every value, evenly spaced, from low to high", () => {
    const geometry = lineGeometry([point("2026-10-01", 77.9), point("2026-10-20", 79.2), point("2026-11-04", 78.4)], { box, minRange: 2, axis: true, from: "2026-10-01", to: "2026-11-04" })!;
    expect(geometry.ticks.length).toBeGreaterThanOrEqual(2);
    const values = geometry.ticks.map((tick) => tick.value);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    expect(geometry.low).toBe(values[0]);
    expect(geometry.high).toBe(values.at(-1));
    expect(geometry.low).toBeLessThanOrEqual(77.9);
    expect(geometry.high).toBeGreaterThanOrEqual(79.2);
    expect(geometry.high - geometry.low).toBeGreaterThanOrEqual(2);
    // The lowest guide line is the bottom of the box and the highest the top
    expect(geometry.ticks[0]!.y).toBe(box.height);
    expect(geometry.ticks.at(-1)!.y).toBe(0);
    const gaps = geometry.ticks.slice(1).map((tick, index) => Math.round((geometry.ticks[index]!.y - tick.y) * 10) / 10);
    for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0]!, 0);
  });

  it("has no guide lines when the axis is not asked for, and no value below zero when it is", () => {
    expect(lineGeometry([point("2026-10-01", 80), point("2026-10-02", 81)], { box, minRange: 2, axis: false })!.ticks).toEqual([]);
    const low = lineGeometry([point("2026-10-01", 0.5), point("2026-10-02", 1)], { box, minRange: 2, axis: true })!;
    for (const tick of low.ticks) expect(tick.value).toBeGreaterThanOrEqual(0);
  });

  it("follows the calendar when it has a first and a last day, and spaces the points evenly when it does not", () => {
    const points = [point("2026-10-01", 80), point("2026-10-02", 81), point("2026-11-01", 80)];
    const calendar = lineGeometry(points, { box, minRange: 2, axis: false, from: "2026-10-01", to: "2026-11-01" })!;
    expect(calendar.dots.map((dot) => dot.x)).toEqual([0, 32.3, 1000]);
    const even = lineGeometry(points, { box, minRange: 2, axis: false })!;
    expect(even.dots.map((dot) => dot.x)).toEqual([0, 500, 1000]);
  });

  it("keeps a day outside the period inside the box instead of drawing it outside", () => {
    const geometry = lineGeometry([point("2026-09-01", 80), point("2026-12-30", 81)], { box, minRange: 2, axis: false, from: "2026-10-01", to: "2026-11-01" })!;
    expect(geometry.dots.map((dot) => dot.x)).toEqual([0, 1000]);
  });

  it("closes the area down to the baseline, from the last point to the first", () => {
    const geometry = lineGeometry([point("2026-10-01", 80), point("2026-10-02", 81)], { box, minRange: 2, axis: true, from: "2026-10-01", to: "2026-10-02" })!;
    expect(geometry.area.startsWith(geometry.path)).toBe(true);
    expect(geometry.area.endsWith(`L1000 300 L0 300 Z`)).toBe(true);
  });

  it("keeps every coordinate inside the box for any real values", () => {
    const geometry = lineGeometry([point("2026-10-01", 20), point("2026-10-05", 500), point("2026-10-09", 250.5)], { box, minRange: 2, axis: true, from: "2026-10-01", to: "2026-10-09" })!;
    for (const dot of geometry.dots) {
      expect(dot.x).toBeGreaterThanOrEqual(0);
      expect(dot.x).toBeLessThanOrEqual(1000);
      expect(dot.y).toBeGreaterThanOrEqual(0);
      expect(dot.y).toBeLessThanOrEqual(300);
    }
  });
});

describe("axisDays", () => {
  it("spreads days evenly from the first to the last, both included", () => {
    expect(axisDays("2026-08-07", "2026-11-04", 4)).toEqual(["2026-08-07", "2026-09-06", "2026-10-05", "2026-11-04"]);
    expect(axisDays("2026-10-06", "2026-11-04", 4)).toHaveLength(4);
  });
});

describe("the weeks", () => {
  it("runs Monday to Sunday, and starts the chart seven weeks before the Monday of this one", () => {
    expect(mondayOf("2026-11-04")).toBe("2026-11-02");
    expect(mondayOf("2026-11-08")).toBe("2026-11-02");
    expect(mondayOf("2026-11-09")).toBe("2026-11-09");
    expect(weeksStart("2026-11-04")).toBe("2026-09-14");
  });

  it("counts finished workouts per week, oldest first, marks the week in progress and leaves out days that do not belong", () => {
    const weeks = workoutsPerWeek(["2026-11-03", "2026-11-02", "2026-10-30", "2026-10-28", "2026-10-20", "2026-09-15", "2026-11-05", "2026-09-13", "2026-12-01"], "2026-11-04");
    expect(weeks).toHaveLength(WEEKS_SHOWN);
    expect(weeks.map((week) => week.count)).toEqual([1, 0, 0, 0, 0, 1, 2, 2]);
    expect(weeks.map((week) => week.current)).toEqual([false, false, false, false, false, false, false, true]);
    expect(weeks[0]!.start).toBe("2026-09-14");
    expect(weeks[7]!.start).toBe("2026-11-02");
  });

  it("is eight empty weeks with no workouts", () => {
    expect(workoutsPerWeek([], "2026-11-04").every((week) => week.count === 0)).toBe(true);
  });

  it("counts the month of today up to today", () => {
    expect(finishedThisMonth(["2026-11-03", "2026-11-01", "2026-10-31", "2026-11-05", "2025-11-02"], "2026-11-04")).toBe(2);
    expect(finishedThisMonth([], "2026-11-04")).toBe(0);
  });

  it("scales to six at least, or to the busiest week", () => {
    expect(weeksScale([{ start: "x", count: 2, current: false }])).toBe(6);
    expect(weeksScale([{ start: "x", count: 9, current: false }])).toBe(9);
  });
});

describe("exerciseLoad", () => {
  let n = 0;
  const set = (day: string, loadKg: number | null, over: Partial<HistorySet> = {}): HistorySet => ({
    id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
    day,
    createdAt: `${day}T10:00:00Z`,
    setNumber: 1,
    measure: "reps",
    reps: 5,
    loadKg,
    enteredValue: loadKg,
    enteredUnit: loadKg === null ? null : "kg",
    rpe: null,
    loadRule: "total",
    perSide: false,
    ...over,
  });

  it("gives the heaviest set of each of the last five sessions, oldest first", () => {
    const sets = ["2026-09-01", "2026-09-08", "2026-09-15", "2026-09-22", "2026-09-29", "2026-10-06", "2026-10-13"].map((day, index) => set(day, 60 + index * 5));
    const load = exerciseLoad(sets, "kg")!;
    expect(load.metric).toBe("load");
    expect(load.points).toHaveLength(LOAD_SESSIONS);
    expect(load.points.map((p) => p.value)).toEqual([70, 75, 80, 85, 90]);
    expect(load.points.at(-1)!.day).toBe("2026-10-13");
  });

  it("takes the heaviest set of a day, not the last one", () => {
    const load = exerciseLoad([set("2026-10-01", 100), set("2026-10-01", 80), set("2026-10-08", 90)], "kg")!;
    expect(load.points.map((p) => p.value)).toEqual([100, 90]);
  });

  it("shows pounds, typed pounds as typed", () => {
    const load = exerciseLoad([set("2026-10-01", 45.36, { enteredValue: 100, enteredUnit: "lb" }), set("2026-10-08", 100, { enteredValue: null, enteredUnit: null })], "lb")!;
    expect(load.points.map((p) => p.value)).toEqual([100, 220.5]);
  });

  it("follows the way of reading the load that was trained most recently, never mixing two", () => {
    const load = exerciseLoad([set("2026-09-01", 100, { loadRule: "total" }), set("2026-09-08", 100, { loadRule: "total" }), set("2026-10-01", 20, { loadRule: "per_dumbbell" })], "kg")!;
    expect(load.points.map((p) => p.value)).toEqual([20]);
  });

  it("follows the best repetitions, seconds or meters when there is no load", () => {
    const seconds = exerciseLoad([set("2026-10-01", null, { measure: "seconds", reps: 30 }), set("2026-10-08", null, { measure: "seconds", reps: 45 })], "kg")!;
    expect(seconds.metric).toBe("value");
    expect(seconds.measure).toBe("seconds");
    expect(seconds.points.map((p) => p.value)).toEqual([30, 45]);
    const bodyweight = exerciseLoad([set("2026-10-01", null, { reps: 8 }), set("2026-10-08", null, { reps: 12 })], "kg")!;
    expect(bodyweight.metric).toBe("value");
    expect(bodyweight.measure).toBe("reps");
  });

  it("is null without sets, or with sets that hold nothing", () => {
    expect(exerciseLoad([], "kg")).toBeNull();
    expect(exerciseLoad([set("2026-10-01", null, { reps: null })], "kg")).toBeNull();
  });

  it("has a wider minimum range for loads than for weights", () => {
    expect(LOAD_MIN_RANGE.kg).toBeGreaterThan(WEIGHT_MIN_RANGE.kg);
    expect(LOAD_MIN_RANGE.lb).toBeGreaterThan(WEIGHT_MIN_RANGE.lb);
  });
});

describe("progressHref", () => {
  it("names the weight period always and the sleep period only when it is not the default", () => {
    expect(progressHref({ period: "1m", sleep: "3m" }, "weight")).toBe("/app/progress?period=1m");
    expect(progressHref({ period: "3m", sleep: "1y" }, "weight")).toBe("/app/progress?period=3m&sleep=1y");
  });
  it("names the sleep period always, jumps to its section and keeps a weight period that is not the default", () => {
    expect(progressHref({ period: "3m", sleep: "6m" }, "sleep")).toBe("/app/progress?sleep=6m#sleep");
    expect(progressHref({ period: "1y", sleep: "3m" }, "sleep")).toBe("/app/progress?period=1y&sleep=3m#sleep");
  });
});
