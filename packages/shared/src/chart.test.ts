import { describe, expect, it } from "vitest";
import { dayNumber, estimateTextWidth, layoutChart, niceTicks, seriesStats, type ChartLayout } from "./chart";

const layout: ChartLayout = { width: 320, height: 180, margin: { top: 10, right: 10, bottom: 30, left: 40 } };

describe("dayNumber", () => {
  it("counts days from 1970 and rejects what is not a day", () => {
    expect(dayNumber("1970-01-02")).toBe(1);
    expect(dayNumber("2026-11-04") - dayNumber("2026-11-01")).toBe(3);
    expect(Number.isNaN(dayNumber("nope"))).toBe(true);
  });

  it("rejects impossible dates instead of rolling them over", () => {
    expect(Number.isNaN(dayNumber("2026-02-31"))).toBe(true);
    expect(Number.isNaN(dayNumber("2026-13-01"))).toBe(true);
    expect(Number.isNaN(dayNumber("2026-00-10"))).toBe(true);
    expect(Number.isNaN(dayNumber("2026-04-31"))).toBe(true);
    expect(Number.isNaN(dayNumber("2025-02-29"))).toBe(true);
    expect(dayNumber("2024-02-29")).toBeGreaterThan(0);
  });
});

describe("niceTicks", () => {
  it("returns round steps that cover the range", () => {
    expect(niceTicks(100, 120)).toEqual([100, 105, 110, 115, 120]);
    expect(niceTicks(0, 1000)).toEqual([0, 500, 1000]);
  });

  it("gives a flat series room on both sides", () => {
    const ticks = niceTicks(100, 100);
    expect(ticks[0]).toBeLessThan(100);
    expect(ticks[ticks.length - 1]).toBeGreaterThan(100);
  });

  it("copes with a flat zero without a guide line below zero", () => {
    const ticks = niceTicks(0, 0);
    expect(ticks.length).toBeGreaterThan(1);
    expect(Math.min(...ticks)).toBe(0);
    expect(Math.min(...niceTicks(1, 1))).toBeGreaterThanOrEqual(0);
    // a series that really is negative keeps its negative range
    expect(Math.min(...niceTicks(-5, -5))).toBeLessThan(0);
  });

  it("uses whole numbers only for counts", () => {
    for (const ticks of [niceTicks(0, 0, 4, { integer: true }), niceTicks(30, 31, 4, { integer: true }), niceTicks(10, 10, 4, { integer: true })]) {
      expect(ticks.every((tick) => Number.isInteger(tick))).toBe(true);
    }
    expect(niceTicks(0, 0, 4, { integer: true })).toEqual([0, 1]);
  });

  it("handles bad input", () => {
    expect(niceTicks(Number.NaN, 1)).toEqual([]);
    expect(niceTicks(5, 1)).toEqual([]);
  });

  it("has no floating point noise", () => {
    expect(niceTicks(0.1, 0.5)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5]);
  });
});

describe("layoutChart", () => {
  it("is empty for no points and ignores bad ones", () => {
    expect(layoutChart([], layout).points).toEqual([]);
    expect(layoutChart([{ day: "bad", value: 1 }, { day: "2026-11-01", value: Number.NaN }], layout).path).toBe("");
  });

  it("puts a single point in the middle and draws no line", () => {
    const geometry = layoutChart([{ day: "2026-11-01", value: 100 }], layout);
    expect(geometry.points).toHaveLength(1);
    expect(geometry.points[0]?.x).toBe(175);
    expect(geometry.path).toBe("");
  });

  it("places points by calendar, higher values higher on the screen", () => {
    const geometry = layoutChart(
      [
        { day: "2026-11-01", value: 100 },
        { day: "2026-11-02", value: 110 },
        { day: "2026-11-11", value: 120 },
      ],
      layout,
    );
    const [a, b, c] = geometry.points;
    expect(a?.x).toBe(40);
    expect(c?.x).toBe(310);
    // One day out of ten is a tenth of the width, not a half
    expect(b?.x).toBe(67);
    expect(a!.y).toBeGreaterThan(b!.y);
    expect(b!.y).toBeGreaterThan(c!.y);
    expect(geometry.path.startsWith("M40")).toBe(true);
    expect(geometry.path.match(/L/g)).toHaveLength(2);
  });

  it("keeps every point and guide line inside the plot area", () => {
    const geometry = layoutChart(
      [
        { day: "2026-01-01", value: 87.3 },
        { day: "2026-06-01", value: 143.9 },
      ],
      layout,
    );
    for (const item of [...geometry.points, ...geometry.yTicks]) {
      expect(item.y).toBeGreaterThanOrEqual(10);
      expect(item.y).toBeLessThanOrEqual(150);
    }
    expect(geometry.domain.min).toBeLessThanOrEqual(87.3);
    expect(geometry.domain.max).toBeGreaterThanOrEqual(143.9);
  });
});

describe("seriesStats", () => {
  it("is null for no points", () => {
    expect(seriesStats([])).toBeNull();
  });

  it("reports start, end, extremes and change", () => {
    const stats = seriesStats([
      { day: "2026-11-01", value: 100 },
      { day: "2026-11-08", value: 90 },
      { day: "2026-11-15", value: 110.5 },
    ]);
    expect(stats?.count).toBe(3);
    expect(stats?.first.value).toBe(100);
    expect(stats?.last.value).toBe(110.5);
    expect(stats?.min.day).toBe("2026-11-08");
    expect(stats?.max.day).toBe("2026-11-15");
    expect(stats?.change).toBe(10.5);
  });
});

describe("layoutChart with a flat series at zero", () => {
  it("keeps every guide line at or above zero", () => {
    const geometry = layoutChart([{ day: "2026-11-01", value: 0 }], layout, { integer: true });
    expect(geometry.domain.min).toBe(0);
    expect(geometry.yTicks.every((tick) => tick.value >= 0 && Number.isInteger(tick.value))).toBe(true);
  });
});

describe("estimateTextWidth", () => {
  it("grows with the text and the font, bold is wider, and errs on the wide side", () => {
    expect(estimateTextWidth("12,000 kg", 11)).toBeGreaterThan(estimateTextWidth("12 kg", 11));
    expect(estimateTextWidth("12 kg", 22)).toBeGreaterThan(estimateTextWidth("12 kg", 11));
    expect(estimateTextWidth("12 kg", 11, true)).toBeGreaterThanOrEqual(estimateTextWidth("12 kg", 11));
    // 9 characters of 11 px text are at least 55 units wide
    expect(estimateTextWidth("12,000 kg", 11)).toBeGreaterThanOrEqual(55);
  });
});
