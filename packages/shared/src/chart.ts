// Geometry of a small line chart, with no DOM and no chart library. The page draws the result as plain SVG,
// so the chart costs no client JavaScript and the same numbers can also be shown as text and as a table.

export type ChartPoint = { day: string; value: number };

export type ChartLayout = {
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
};

export type LaidOutPoint = ChartPoint & { x: number; y: number };

export type ChartGeometry = {
  points: LaidOutPoint[];
  /** The horizontal guide lines, from the lowest to the highest value */
  yTicks: { y: number; value: number }[];
  domain: { min: number; max: number };
  /** SVG path of the line, empty when there are fewer than two points */
  path: string;
};

/** Days since 1970-01-01 of a calendar day such as 2026-11-04. NaN when it is not a day. */
export function dayNumber(day: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return Number.NaN;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const dom = Number(match[3]);
  const time = Date.UTC(year, month - 1, dom);
  // 2026-02-31 would roll over to March: an impossible date is not a day
  const check = new Date(time);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== dom) return Number.NaN;
  return time / 86_400_000;
}

function cleanNumber(value: number): number {
  return Number(value.toFixed(6));
}

/**
 * Round values for the guide lines of an axis, such as 100, 110, 120. `target` is how many steps are wanted,
 * the real number can differ because the step is 1, 2 or 5 times a power of ten. A flat series gets some room
 * around it so the line is not drawn on the edge.
 */
export function niceTicks(min: number, max: number, target = 4, options: { integer?: boolean } = {}): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) return [];
  let low = min;
  let high = max;
  if (low === high) {
    const pad = Math.max(Math.abs(high) * 0.05, 1);
    low -= pad;
    high += pad;
  }
  // Data that is never negative (weights, seconds, meters, reps) must not get a guide line below zero
  if (min >= 0) low = Math.max(low, 0);
  const rough = (high - low) / Math.max(1, target);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const fraction = rough / magnitude;
  const niceStep = (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * magnitude;
  // Counts of seconds, meters or reps are whole numbers: a guide line at 0.5 s says nothing
  const step = options.integer ? Math.max(1, niceStep) : niceStep;
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  const ticks: number[] = [];
  for (let i = first; i <= last; i++) ticks.push(cleanNumber(i * step));
  return ticks;
}

function coordinate(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Places the points in the box of the chart. The horizontal position follows the calendar, so a gap of a month
 * looks like a gap and not like a neighbour. A single point sits in the middle. Points must come in day order.
 */
export function layoutChart(points: readonly ChartPoint[], layout: ChartLayout, options: { integer?: boolean } = {}): ChartGeometry {
  const valid = points.filter((point) => Number.isFinite(point.value) && Number.isFinite(dayNumber(point.day)));
  const { width, height, margin } = layout;
  const innerWidth = Math.max(1, width - margin.left - margin.right);
  const innerHeight = Math.max(1, height - margin.top - margin.bottom);
  if (valid.length === 0) return { points: [], yTicks: [], domain: { min: 0, max: 0 }, path: "" };

  const values = valid.map((point) => point.value);
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 4, options);
  const min = ticks[0] ?? 0;
  const max = ticks[ticks.length - 1] ?? 0;
  const span = max - min || 1;
  const yOf = (value: number) => coordinate(margin.top + innerHeight - ((value - min) / span) * innerHeight);

  const first = dayNumber(valid[0]!.day);
  const last = dayNumber(valid[valid.length - 1]!.day);
  const days = last - first;
  const xOf = (day: string) => coordinate(margin.left + (days > 0 ? ((dayNumber(day) - first) / days) * innerWidth : innerWidth / 2));

  const laidOut = valid.map((point) => ({ ...point, x: xOf(point.day), y: yOf(point.value) }));
  const path = laidOut.length < 2 ? "" : laidOut.map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`).join(" ");
  return { points: laidOut, yTicks: ticks.map((value) => ({ value, y: yOf(value) })), domain: { min, max }, path };
}

/**
 * Rough width of a text in SVG units, to leave room for it. Digits and most letters of a sans serif font are about
 * 0.6 of the font size wide, bold ones a bit more. It errs on the wide side so a label is never cut at the edge.
 */
export function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  return Math.ceil(text.length * fontSize * (bold ? 0.66 : 0.62));
}

export type SeriesStats = {
  count: number;
  first: ChartPoint;
  last: ChartPoint;
  min: ChartPoint;
  max: ChartPoint;
  /** Last value minus first value */
  change: number;
};

/** The numbers a text alternative needs: where it started, where it is, the extremes and the change. Null when empty. */
export function seriesStats(points: readonly ChartPoint[]): SeriesStats | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  let min = first;
  let max = first;
  for (const point of points) {
    if (point.value < min.value) min = point;
    if (point.value > max.value) max = point;
  }
  return { count: points.length, first, last, min, max, change: cleanNumber(last.value - first.value) };
}
