import { groupKind, type GroupKind } from "./program-groups";

// How the screens read a group of exercises done back to back (issue 146, ADR 0022): the lines of a block are arranged into groups,
// and the log walks a group by ROUNDS. A round is one set of each exercise of the group, in the order of the group (A1, A2, A1, A2),
// and the one rest of the group comes after each round. Nothing here stores or scores anything: it only orders what is prescribed
// and what was performed, and the two are never merged.

/** The group a line says it is in, as the screens receive it (the four columns of the line, or of the saved copy) */
export type GroupMember = { label: string; position: number; rounds: number; restSeconds: number | null };

/** The four columns of a line or of its saved copy, as the database returns them */
export type GroupColumns = {
  group_label?: string | null | undefined;
  group_position?: number | null | undefined;
  group_rounds?: number | null | undefined;
  group_rest_seconds?: number | null | undefined;
};

/** The group of a row, or null when it is not in one. A row with only some of the columns is not read as a group */
export function groupOf(row: GroupColumns): GroupMember | null {
  if (row.group_label == null || row.group_position == null || row.group_rounds == null) return null;
  return { label: row.group_label, position: row.group_position, rounds: row.group_rounds, restSeconds: row.group_rest_seconds ?? null };
}

export type ArrangedLine<T> = { kind: "line"; item: T };
export type ArrangedGroup<T> = {
  kind: "group";
  /** The letter, A to Z */
  label: string;
  rounds: number;
  /** The one rest after each round, seconds. Null when the plan gives none */
  restSeconds: number | null;
  /** biset, triset or circuit, derived from the number of lines */
  name: GroupKind;
  items: T[];
};
export type Arranged<T> = ArrangedLine<T> | ArrangedGroup<T>;

/**
 * The lines of a block in order, with the consecutive lines of one group together. A group with fewer than two lines in the block is
 * not a group (it would be a line that lost its partner), so its line stays a plain line and nothing is hidden. The order of the
 * lines never changes.
 */
export function arrangeGroups<T>(items: readonly T[], memberOf: (item: T) => GroupMember | null): Arranged<T>[] {
  const out: Arranged<T>[] = [];
  let open: { member: GroupMember; items: T[] } | null = null;
  const close = () => {
    if (!open) return;
    const name = groupKind(open.items.length);
    if (name === null) for (const item of open.items) out.push({ kind: "line", item });
    else out.push({ kind: "group", label: open.member.label, rounds: open.member.rounds, restSeconds: open.member.restSeconds, name, items: open.items });
    open = null;
  };
  for (const item of items) {
    const member = memberOf(item);
    if (member === null) {
      close();
      out.push({ kind: "line", item });
    } else if (open && open.member.label === member.label) open.items.push(item);
    else {
      close();
      open = { member, items: [item] };
    }
  }
  close();
  return out;
}

export type RoundState =
  /** A set was recorded for this exercise in this round */
  | "done"
  /** The next set of this exercise is the one of this round */
  | "next"
  /** An earlier set of this exercise is still missing */
  | "later"
  /** A free text line of the group: an instruction with no set to record. It is never next, never pending, and never blocks a round */
  | "text";

export type RoundCell<T, S> = { item: T; /** 1 based place in the group (A1 is 1) */ position: number; state: RoundState; set: S | null };
export type Round<T, S> = {
  /** 1 based */
  number: number;
  /** Past the rounds the plan says: sets that were recorded beyond it, shown so none is hidden */
  extra: boolean;
  cells: RoundCell<T, S>[];
  /** Every exercise has its set of this round */
  complete: boolean;
};
export type RoundPlan<T, S> = {
  rounds: Round<T, S>[];
  /** The next set to record in the order of the group (round by round, exercise by exercise), or null when every round is complete */
  current: { round: number; position: number } | null;
};

/**
 * The rounds of a group, for the log. `setsOf` gives the sets recorded for a line IN THE ORDER they were recorded: the n-th set of an
 * exercise belongs to round n. There are as many rounds as the plan says, plus as many more as the most that were recorded, so a set
 * beyond the plan still shows (as an extra round) and performed data is never hidden.
 */
export function planRounds<T, S>(items: readonly T[], plannedRounds: number, setsOf: (item: T) => readonly S[], isInstruction: (item: T) => boolean = () => false): RoundPlan<T, S> {
  const done = items.map((item) => setsOf(item));
  const total = Math.max(plannedRounds, ...done.map((sets) => sets.length), 0);
  const rounds: Round<T, S>[] = [];
  let current: RoundPlan<T, S>["current"] = null;
  for (let number = 1; number <= total; number++) {
    const cells = items.map((item, index): RoundCell<T, S> => {
      const sets = done[index] ?? [];
      const set = sets[number - 1] ?? null;
      // A free text line is an instruction (an easy bike, mobility): it has no set to wait for, so it is neither next nor pending
      const state: RoundState = set !== null ? "done" : isInstruction(item) ? "text" : sets.length === number - 1 ? "next" : "later";
      return { item, position: index + 1, state, set };
    });
    const extra = number > plannedRounds;
    if (current === null && !extra) {
      const first = cells.find((cell) => cell.state === "next");
      if (first) current = { round: number, position: first.position };
    }
    rounds.push({ number, extra, cells, complete: cells.every((cell) => cell.state === "done" || cell.state === "text") });
  }
  return { rounds, current };
}
