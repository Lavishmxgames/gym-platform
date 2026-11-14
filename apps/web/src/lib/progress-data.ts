import { chartSeries, buildHistory, niceTicks, shiftDay, type ChartPoint, type HistorySet, type PrescriptionMeasure, type WeightUnit } from "@gym/shared";
import { weekdayOf } from "@/lib/dashboard-data";

// What the Progress dashboard decides without a database: the periods of the weight chart, the geometry of the lines, the
// weeks of the bar chart and the series of each exercise. Pure functions, tested on their own. The page reads the rows and
// words the text, the components only draw what these return. Nothing here judges: no goal, no change, no comparison.

/** The periods of the weight chart. The key goes in the query string, the days are what is read. Anything else is the default */
export const WEIGHT_PERIODS = [
  { key: "1m", days: 30 },
  { key: "3m", days: 90 },
  { key: "6m", days: 180 },
  { key: "1y", days: 365 },
] as const;
export type WeightPeriod = (typeof WEIGHT_PERIODS)[number];
export type WeightPeriodKey = WeightPeriod["key"];
export const DEFAULT_WEIGHT_PERIOD: WeightPeriod = WEIGHT_PERIODS[1];

/**
 * The period of `?period=`, validated against the whitelist. A missing value, an unknown one, a repeated parameter (an array)
 * or anything that is not exactly a key falls back to three months. The raw value is never echoed or used in a query.
 */
export function parseWeightPeriod(raw: unknown): WeightPeriod {
  return typeof raw === "string" ? (WEIGHT_PERIODS.find((period) => period.key === raw) ?? DEFAULT_WEIGHT_PERIOD) : DEFAULT_WEIGHT_PERIOD;
}

/** Most weight rows one period reads, newest first, so a long history cuts the oldest rows and never the latest. One a day is the normal case */
export const WEIGHT_PERIOD_LIMIT = 800;

/** Narrowest span of the vertical scale of a weight, so a small change never looks big: 2 kg or 4 lb */
export const WEIGHT_MIN_RANGE: Record<WeightUnit, number> = { kg: 2, lb: 4 };
/** The same for the loads of an exercise, where a step of a plate is small: 10 kg or 20 lb */
export const LOAD_MIN_RANGE: Record<WeightUnit, number> = { kg: 10, lb: 20 };
/** For repetitions, seconds or meters */
export const VALUE_MIN_RANGE = 4;

/** Size of a chart in SVG units. The picture is stretched to its box with non scaling strokes, so only the proportions of the points matter */
export type LineBox = { width: number; height: number };

export type LineGeometry = {
  /** The straight segments that join the real points, never smoothed */
  path: string;
  /** The same line closed down to the baseline, for the tint fill */
  area: string;
  dots: { day: string; value: number; x: number; y: number }[];
  /** Guide lines, evenly spaced, from the lowest to the highest. Empty when the axis was not asked for */
  ticks: { value: number; y: number }[];
  /** The values at the bottom and at the top of the box */
  low: number;
  high: number;
};

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * Places points in a box. The vertical scale is centred on the range of the values and is never narrower than `minRange`,
 * with a tenth of margin above and below (the span is 1.2 times the range), so a small change stays a small change. With
 * `axis` the box is widened to whole guide lines (round numbers) and they are returned. Horizontally the points follow the
 * calendar between `from` and `to` when both are given, or they are evenly spaced one per record when they are not. Every
 * point of the result is a real record: nothing is smoothed, filled in or averaged. Fewer than two usable points gives null.
 */
export function lineGeometry(points: readonly ChartPoint[], options: { box: LineBox; minRange: number; axis: boolean; from?: string; to?: string }): LineGeometry | null {
  const usable = points.filter((point) => Number.isFinite(point.value));
  if (usable.length < 2) return null;
  const { box } = options;
  const values = usable.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, options.minRange) * 1.2;
  const middle = (min + max) / 2;
  let low = middle - span / 2;
  let high = middle + span / 2;
  let tickValues: number[] = [];
  if (options.axis) {
    tickValues = niceTicks(low, high, 3).filter((value) => value >= 0);
    if (tickValues.length >= 2) {
      low = tickValues[0]!;
      high = tickValues[tickValues.length - 1]!;
    } else tickValues = [];
  }
  const y = (value: number) => round1(box.height * (1 - (value - low) / (high - low)));
  const first = options.from === undefined ? 0 : Date.parse(`${options.from}T00:00:00Z`);
  const last = options.to === undefined ? 0 : Date.parse(`${options.to}T00:00:00Z`);
  const calendar = options.from !== undefined && options.to !== undefined && Number.isFinite(first) && Number.isFinite(last) && last > first;
  const x = (point: ChartPoint, index: number) => {
    if (!calendar) return round1((box.width * index) / (usable.length - 1));
    const at = (Date.parse(`${point.day}T00:00:00Z`) - first) / (last - first);
    return round1(box.width * Math.min(1, Math.max(0, at)));
  };
  const dots = usable.map((point, index) => ({ day: point.day, value: point.value, x: x(point, index), y: y(point.value) }));
  const path = dots.map((dot, index) => `${index === 0 ? "M" : "L"}${dot.x} ${dot.y}`).join(" ");
  const end = dots[dots.length - 1]!;
  return {
    path,
    area: `${path} L${end.x} ${box.height} L${dots[0]!.x} ${box.height} Z`,
    dots,
    ticks: tickValues.map((value) => ({ value, y: y(value) })),
    low,
    high,
  };
}

/** The days written under a chart that follows the calendar: `count` days evenly spread from the first to the last, both included */
export function axisDays(from: string, to: string, count: number): string[] {
  const length = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
  return Array.from({ length: count }, (_, index) => shiftDay(from, Math.round((length * index) / (count - 1))));
}

/** Weeks the bar chart shows, the one in progress included */
export const WEEKS_SHOWN = 8;

export type WeekCount = { start: string; count: number; current: boolean };

/** Monday of the week of a day. Weeks run Monday to Sunday, like the program */
export function mondayOf(day: string): string {
  return shiftDay(day, -(weekdayOf(day) - 1));
}

/** First day the bar chart reads: the Monday of the oldest of the weeks shown */
export function weeksStart(today: string): string {
  return shiftDay(mondayOf(today), -7 * (WEEKS_SHOWN - 1));
}

/** Finished workouts per week for the last eight weeks, oldest first. Days outside the weeks and in the future are not counted */
export function workoutsPerWeek(days: readonly string[], today: string): WeekCount[] {
  const monday = mondayOf(today);
  const first = weeksStart(today);
  const counts = new Map<string, number>();
  for (const day of days) {
    if (day < first || day > today) continue;
    const start = mondayOf(day);
    counts.set(start, (counts.get(start) ?? 0) + 1);
  }
  return Array.from({ length: WEEKS_SHOWN }, (_, index) => {
    const start = shiftDay(first, 7 * index);
    return { start, count: counts.get(start) ?? 0, current: start === monday };
  });
}

/** Finished workouts of the month of `today`, up to today */
export function finishedThisMonth(days: readonly string[], today: string): number {
  return days.filter((day) => day.slice(0, 7) === today.slice(0, 7) && day <= today).length;
}

/** The highest bar of the chart: six at least, so a quiet week does not look like a busy one, or the busiest week */
export function weeksScale(weeks: readonly WeekCount[]): number {
  return Math.max(6, ...weeks.map((week) => week.count));
}

/** Sessions each small chart of an exercise shows, and exercises that get one */
export const LOAD_SESSIONS = 5;
export const LOAD_CARDS = 6;

export type ExerciseLoad = {
  /** A load in the unit of the person, or the best repetitions, seconds or meters of a day when the exercise has no load */
  metric: "load" | "value";
  measure: PrescriptionMeasure;
  /** The last sessions, oldest first. Their last point is the latest value */
  points: ChartPoint[];
};

/**
 * The heaviest set of each of the last sessions of an exercise, from its performed sets only (never the prescription). It
 * follows the way of reading the load that was trained most recently (total, per dumbbell, per side), so numbers that mean
 * different things are never put on the same line. An exercise with no load follows its best repetitions, seconds or meters.
 * Null when there is nothing to show.
 */
export function exerciseLoad(sets: readonly HistorySet[], unit: WeightUnit): ExerciseLoad | null {
  const variants = buildHistory(sets);
  const variant = [...variants].sort((a, b) => (b.sessions.at(-1)?.day ?? "").localeCompare(a.sessions.at(-1)?.day ?? "") || b.setCount - a.setCount)[0];
  if (!variant) return null;
  const all = chartSeries(variant, unit);
  const series = all.find((item) => item.id === "topLoad") ?? all.find((item) => item.id === "bestValue");
  if (!series || series.points.length === 0) return null;
  return { metric: series.id === "topLoad" ? "load" : "value", measure: variant.measure, points: series.points.slice(-LOAD_SESSIONS) };
}

/**
 * Link to Progress that keeps both period choices, the weight (`period`) and the sleep and effort view (`sleep`), so changing one
 * never resets the other. The weight link always names its period (as it always did), the sleep link always names its own and
 * jumps to its section. A choice that is the default is left out when it is not the one being changed. Keys come from the
 * fixed list, never from the request.
 */
export function progressHref(choice: { period: WeightPeriodKey; sleep: WeightPeriodKey }, focus: "weight" | "sleep"): string {
  const parts: string[] = [];
  if (focus === "weight" || choice.period !== DEFAULT_WEIGHT_PERIOD.key) parts.push(`period=${choice.period}`);
  if (focus === "sleep" || choice.sleep !== DEFAULT_WEIGHT_PERIOD.key) parts.push(`sleep=${choice.sleep}`);
  return `/app/progress?${parts.join("&")}${focus === "sleep" ? "#sleep" : ""}`;
}
