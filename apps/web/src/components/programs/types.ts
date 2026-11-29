import type { GroupMember } from "@gym/shared";
import type { Loaded, OpenWorkout } from "@/components/dashboard/types";
import type { CurrentWeek, TodayAction } from "@/lib/dashboard-data";
import type { ProgramDayStatus, ProgramProgress } from "@/lib/programs-view";

// What the Routines screens receive. The pages build these from the database and the components only draw them. Each block that
// can fail on its own is a `Loaded`: the screen draws an error state for it and the rest keeps working.

export type { Loaded };

export type ListProgram = {
  id: string;
  name: string;
  status: "draft" | "active" | "finished";
  /** How many weeks the program has */
  weeks: number;
  startsOn: string | null;
  endsOn: string | null;
  /** The day it was created, a calendar day */
  createdOn: string;
};

export type ActiveProgramModel = {
  program: ListProgram;
  week: CurrentWeek;
  /** Workouts done and the next one. Fails on its own: the card still shows the name and the week */
  progress: Loaded<ProgramProgress>;
};

export type ProgramListModel = {
  active: ActiveProgramModel | null;
  drafts: ListProgram[];
  finished: ListProgram[];
};

/** One week in the picker. `start` is the first day of the week, null when the program has no start date */
export type WeekChoice = { number: number; start: string | null; current: boolean };

/** One of the seven days of the strip */
export type DayCell = {
  weekday: number;
  /** The calendar day, null without a start date */
  day: string | null;
  /** Full name of the weekday, capitalised, and one letter for the strip */
  name: string;
  narrow: string;
  number: number | null;
  status: ProgramDayStatus;
  titles: string[];
  selected: boolean;
};

/** A block of a session, as the day card lists it: number, name and what it holds */
export type BlockSummary = { id: string; number: number; label: string; minutes: number | null; exercises: number; notes: number; /** Groups of exercises done back to back (issue 146) */ groups?: number };

export type SessionSummary = {
  id: string;
  title: string;
  blocks: BlockSummary[];
  /** Done, pending or not done, only when it is known from the finished workouts. Null for a draft or when the logs could not be read */
  state: "done" | "pending" | "missed" | null;
  canLog: boolean;
};

export type WeekContextModel = {
  /** The phase the week belongs to. Fails on its own: the note and the numbers still show */
  phase: Loaded<{ name: string; first: number; last: number } | null>;
  label: string | null;
  notes: string | null;
  runKm: number | null;
  coreLevel: number | null;
};

/** Everything read for the selected week. It fails as one block: without the week there are no days to show */
export type WeekModel = {
  number: number;
  /** The seven days in the order they come, with the selected one marked */
  days: DayCell[];
  /** The selected day: its full date (or the weekday name without a start date), whether it is today and its sessions */
  selected: { name: string; isToday: boolean; sessions: SessionSummary[] };
  /** The first and the last day of the week, null without a start date */
  range: { from: string; to: string } | null;
  context: WeekContextModel;
  /** The sessions of the week, to say how many days a week the program asks for */
  sessionsInWeek: number;
};

/** A free text line: a run, mobility or any line that has only a text. It has no number, so it is drawn apart from the lifts */
export type NoteKind = "text" | "mobility" | "run";

export type SessionLineModel =
  | {
      kind: "lift";
      id: string;
      name: string;
      /** The prescription as the big number (`3 x 6`), the same one Today shows. Empty when the line has no sets and reps */
      amount: string;
      /** The load and the text of the line, which need the unit of the person. Without the unit only the text of the line */
      detail: string;
      /** Equipment, the bar and the rest period, in one line */
      support: string;
      /** The cue of the line */
      cue: string | null;
      /** The group of exercises done back to back the line is in (issue 146), or null. Missing is the same as null */
      group?: GroupMember | null;
    }
  | { kind: "note"; id: string; note: NoteKind; name: string; text: string; group?: GroupMember | null };

export type SessionBlockModel = { id: string; number: number; label: string; minutes: number | null; lines: SessionLineModel[] };

/** What the start panel needs: the state comes from `todayAction`, the same rules as Today */
export type StartModel = {
  workoutId: string;
  programId: string;
  title: string;
  action: TodayAction;
  /** The workout that is open, wherever it was opened */
  open: OpenWorkout | null;
  finishedLogId: string | null;
  /** Set when the session is a past one that can be started: the person says which day it was done. Else null */
  past: PastSessionModel | null;
};

/** A day of the choice: the value (YYYY-MM-DD), written out for its radio and short for the button */
export type PastDay = { day: string; text: string; short: string };

export type PastSessionModel = {
  /** The day the program planned the session, the default */
  planned: PastDay;
  today: PastDay;
  /** The first day that can be chosen, the start of the routine, and both ends written out */
  min: string;
  minText: string;
  maxText: string;
};
