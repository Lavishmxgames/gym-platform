// What the Progress blocks receive. The page builds these from the database, the components only draw them.
import type { LineBox, LineGeometry, WeightPeriodKey } from "@/lib/progress-data";

/** A block that can fail on its own: the page draws an error state for it and the rest of the screen still works */
export type Loaded<T> = { ok: true; value: T } | { ok: false };

/** The large weight chart: geometry plus the same values as text. Only built with two or more weights in the period. */
export type WeightChartModel = {
  geometry: LineGeometry;
  box: LineBox;
  /** Numbers of the vertical axis, top to bottom */
  yLabels: string[];
  /** Four dates under the picture, from the first day of the period to today */
  xLabels: string[];
  /** The dates carry a year, so on a phone only the first and the last fit */
  longDates: boolean;
  /** Lowest and highest weight of the period, with the unit */
  low: string;
  high: string;
  /** Every weight of the period as text, newest first: the same points that are drawn */
  rows: { day: string; text: string }[];
};

/**
 * The latest weight as a value and its date (`ago` is null when the date is in the future), and the chart of the chosen
 * period. `count` is how many days of the period have a weight, `chart` is null with fewer than two. `truncated` is true
 * when the read hit its limit, so older rows of the period are not in the chart.
 */
export type WeightModel = {
  value: string;
  day: string;
  ago: number | null;
  period: WeightPeriodKey;
  /** The period chosen for sleep and effort, kept in the links of this one */
  sleepPeriod: WeightPeriodKey;
  count: number;
  truncated: boolean;
  unit: string;
  /** The size of the narrowest scale, written in the note: "2 kg" or "4 lb" */
  minRange: string;
  chart: WeightChartModel | null;
};

export type MaxItem = { id: string; name: string; weight: string; day: string };

/** One card of the summary row. The colour comes from the position in the row, never from the value */
export type SummaryModel = {
  /** Undefined when the weight is hidden or the profile cannot be read: the card is not drawn and the weight was not read */
  weight?: Loaded<{ value: string; day: string } | null> | undefined;
  /** Undefined when the profile cannot be read: the day of the person is unknown, so no count by day is shown */
  workouts?: Loaded<{ count: number; month: string }> | undefined;
  checkIns?: Loaded<{ count: number; total: number }> | undefined;
  /** Undefined when the unit is unknown: no load is shown with a guessed unit */
  load?: Loaded<{ value: string; name: string; day: string } | null> | undefined;
};

/** Finished workouts per week, oldest first. `height` of each bar is computed by the component from `scale` */
export type WeeksModel = {
  weeks: { label: string; count: number; current: boolean }[];
  scale: number;
  /** The text equivalent, written by the page: every count and which week is in progress */
  summary: string;
};

/** The small chart of one exercise: its own scale, the last value and date, and the last sessions as text */
export type LoadItem = {
  id: string;
  name: string;
  value: string;
  day: string;
  geometry: LineGeometry | null;
  box: LineBox;
  /** The text equivalent of the chart: the last sessions, oldest first, written out */
  summary: string;
};

/** An exercise the person has trained, for the full list that keeps every exercise page one link away */
export type ExerciseRow = { id: string; name: string; sets: number; day: string };

/** The loads block: a small chart for the exercises trained most recently, and the list of all of them */
/** `truncatedAt`: how many sets were read when older ones are missing, `null` when the history is complete */
export type LoadsModel = { items: LoadItem[]; all: ExerciseRow[]; truncatedAt: number | null };

/** The maxes of one exercise by month: the current one with its date and type, a small line and the months written out */
export type MaxMonthsItem = {
  id: string;
  name: string;
  /** The current max as the person typed it */
  value: string;
  /** Type and date of the current max, such as "Tested, Oct 20, 2026" */
  meta: string;
  /** Null with fewer than two months that have a max */
  geometry: LineGeometry | null;
  box: LineBox;
  /** The accessible name of the picture */
  chartLabel: string;
  /** The same values as text, oldest first, with the type of each. Or the line that says there are none or only one */
  summary: string;
};

/** `more` is true when there are more exercises with a max than cards, `shown` is how many cards there are */
export type MaxMonthsModel = { items: MaxMonthsItem[]; truncated: boolean; limit: number; more: boolean; shown: number };

/** One line of sleep or effort over a period. Only built with two or more values of it in the period */
export type SleepMetricModel = {
  /** The latest value as text and its date */
  value: string;
  day: string;
  geometry: LineGeometry;
  box: LineBox;
  chartLabel: string;
  /** The same values as text: count, lowest and highest */
  range: string;
};

export type SleepRowModel = { day: string; hours: string; quality: string; effort: string };

/**
 * Sleep and effort from the check-in of the person. With fewer than two days with a value in the period the view is not drawn
 * at all (`ready` is false). A metric with fewer than two values has no line and is named in `missing`, already worded.
 */
export type SleepModel = {
  period: WeightPeriodKey;
  ready: boolean;
  hours: SleepMetricModel | null;
  effort: SleepMetricModel | null;
  missing: string[];
  rows: SleepRowModel[];
};
