import type { CurrentWeek, DayStatus, TodayAction } from "@/lib/dashboard-data";
import type { FinishSummary } from "@/lib/finish-summary";
import type { GroupHeading } from "@/lib/group-text";

// What the Today screens receive. The page builds these from the database and from the translations of the data
// (prescribed text), the components only draw them. Prescribed and performed stay in separate fields: the Today card
// lists only what the program prescribes, and of an open workout only counts what was performed. The sets live in the log.

/** A block that can fail on its own: the page draws an error state for it and the rest of the screen still works */
export type Loaded<T> = { ok: true; value: T } | { ok: false };

export type TodayLine = {
  id: string;
  name: string;
  /** The prescription as a number, `3 × 6`. Empty for a line with no sets, such as a free text note */
  amount: string;
  /** The load and the text of the line, with the load from the current one rep max, as the program page words it */
  detail: string;
  /** Place inside its group (A1, A2), only for a line that is in a group of the session */
  position?: { label: string; position: number };
};

/** What the card lists: a plain line, or a group of lines done back to back with its rounds and rest (ADR 0022) */
export type TodayEntry = { kind: "line"; line: TodayLine } | { kind: "group"; group: GroupHeading; lines: TodayLine[] };

export type TodayWorkout = {
  id: string;
  title: string;
  programId: string;
  /** What the session holds, for the line under the title */
  counts: { blocks: number; exercises: number; notes: number; groups: number };
  /** Up to three main lines, a group counted by its lines and always whole */
  entries: TodayEntry[];
  /** Lines of the session that are not listed */
  more: number;
};

/** A workout log that has not been finished, wherever it was opened */
export type OpenWorkout = {
  id: string;
  /** Title of the planned session, null for a free workout */
  title: string | null;
  today: boolean;
  /** The log is dated before the day it was opened (a past session): the card names its day, not when it was opened */
  backdated: boolean;
  day: string;
  time: string;
  /** Exercises of the open session with sets logged, and how many there are. Only when it is today's session */
  started: number;
  total: number;
  /** Sets logged in this workout, of any exercise. Shown on the card, and decides whether discarding asks for a confirmation */
  sets: number;
  /** What the confirmation to finish tells. Only for the session of the card, the one that can be finished from Today */
  finish?: FinishSummary | null;
};

export type TodayModel = {
  program: { id: string; name: string } | null;
  week: CurrentWeek;
  /** The session the card is about: the open one, else the first not finished, else the first of the day */
  workout: TodayWorkout | null;
  /** Titles of the other sessions of the day, told in a line, with no button of their own */
  also: string[];
  open: OpenWorkout | null;
  action: TodayAction;
  /** The finished log of the session, when the action is `finished` */
  finishedLogId: string | null;
};

export type TodoModel = {
  /** Each row fails on its own: the weight read failing never takes the check-in row down */
  checkIn: Loaded<boolean>;
  /** Null when the person hides their weight: the weight reminder is not drawn nor read. Only a reminder that is due is listed */
  weight: Loaded<{ due: boolean; last: { day: string; days: number } | null }> | null;
};

export type WeekModel = {
  hasProgram: boolean;
  programId: string | null;
  /** Set when the program starts in the future */
  startsOn?: string | null;
  days: { day: string; name: string; narrow: string; number: number; isToday: boolean; status: DayStatus; titles: string[] }[];
};

/** Three facts under the week. `ago` is whole days since the date, null when the date is in the future. */
export type KeyDataModel = {
  /** Null when the person hides their weight (ADR 0017): the tile is not drawn at all. Inside, null is no weight yet. Only the value and its date: no change, goal, chart or colour */
  weight: Loaded<{ value: string; day: string; ago: number | null } | null> | null;
  workout: Loaded<{ id: string; title: string | null; day: string; ago: number | null } | null>;
  checkIns: Loaded<{ count: number; total: number }>;
};

export type { CurrentWeek, DayStatus, TodayAction };
