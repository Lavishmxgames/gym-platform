import type { HistoryQuery } from "@gym/shared";
import type { Loaded } from "@/components/dashboard/types";
import type { RoutineOption, MonthGroup, SeriesSummary } from "@/lib/workout-history";

export type { Loaded };

/** One row of the list, already shaped for the screen. `title` is null for a free workout, `routine` for one that follows no routine */
export type HistoryRow = {
  id: string;
  /** The calendar day of the person, `YYYY-MM-DD` */
  performed_on: string;
  title: string | null;
  /** The log has no workout (its routine was deleted or replaced) but a saved copy of what it prescribed: it was not a free workout */
  removed: boolean;
  routine: string | null;
  week: number | null;
  /** Null while the sets of the page could not be read: the row then says nothing about sets */
  series: SeriesSummary | null;
  minutes: number | null;
};

export type HistoryList = {
  total: number;
  page: number;
  pages: number;
  /** Position of the first and the last row of the page among all of them, counted from 1 */
  first: number;
  last: number;
  groups: MonthGroup<HistoryRow>[];
};

/** The quiet row for the workout in progress. `time` is empty when the time zone could not be read */
export type OpenRow = { id: string; title: string | null; day: string; time: string | null; today: boolean; backdated: boolean; sets: number };

export type HistoryFilters = { months: string[]; routines: RoutineOption[] };

export type HistoryModel = {
  query: HistoryQuery;
  open: Loaded<OpenRow | null>;
  filters: Loaded<HistoryFilters>;
  list: Loaded<HistoryList>;
  /** False when the sets of this page could not be read, the rows then say nothing about sets and one line says why */
  seriesOk: boolean;
};
