import type { ChartPoint } from "@gym/shared";
import type { CurrentWeek, DayStatus, LineState } from "@/lib/dashboard-data";

// What the dashboard screens receive. The page builds these from the database and from the translations of the data
// (prescribed text, set text), the components only draw them. Prescribed and performed stay in separate fields.

export type TodayLine = {
  id: string;
  name: string;
  /** The prescription as the program page words it, with the load from the current one rep max */
  prescribed: string;
  /** One text per performed set, in order. Empty when nothing was logged for the line */
  performed: string[];
  state: LineState;
  /** Sets performed and sets prescribed (null when the line prescribes no number) */
  done: number;
  planned: number | null;
};

export type TodayWorkout = {
  id: string;
  title: string;
  programId: string;
  /** Only gym sessions are logged with sets, see startPlannedWorkoutAction */
  canLog: boolean;
  /** The workout log of today for this session, when one exists */
  logId: string | null;
  lines: TodayLine[];
};

export type TodayModel = {
  program: { id: string; name: string } | null;
  week: CurrentWeek;
  workouts: TodayWorkout[];
};

export type CheckInModel = {
  done: boolean;
  /** Null when the person hides their weight: the reminder card is not drawn */
  weight: { due: boolean; last: { day: string; days: number; text: string } | null } | null;
};

export type MaxItem = { id: string; name: string; weight: string; day: string };

export type ProgressModel = {
  exerciseId: string;
  name: string;
  /** What the numbers are: the heaviest load of a session, or the best repetitions, seconds or meters */
  metric: "load" | "value";
  chart: ChartPoint[];
  /** The same values as text, oldest first */
  values: { day: string; text: string }[];
} | null;

export type WeekModel = {
  hasProgram: boolean;
  /** Set when the program starts in the future */
  startsOn?: string | null;
  days: { day: string; name: string; isToday: boolean; status: DayStatus; titles: string[] }[];
};

export type { LineState };

/** The small weight chart: geometry plus the same values as text. Only built with two or more weights. */
export type WeightTrendModel = {
  count: number;
  /** Lowest and highest weight of the window, with the unit */
  low: string;
  high: string;
  path: string;
  /** Empty when there are too many records for a dot each */
  dots: { day: string; x: number; y: number }[];
  /** Every weight as text, oldest first */
  rows: { day: string; text: string }[];
};

/** Three facts at the top of the dashboard. `ago` is whole days since the date, null when the date is in the future. */
export type KeyDataModel = {
  /** The person hides their weight (ADR 0017): the weight tile is not drawn and `weight` is null */
  hideWeight: boolean;
  weight: { value: string; day: string; ago: number | null; trend: WeightTrendModel | null } | null;
  workout: { last: { id: string; title: string | null; day: string; ago: number | null } | null; openId: string | null };
  checkIns: { count: number; total: number };
};
