import { arrangeGroups, groupOf, type ArrangedGroup, type GroupColumns } from "@gym/shared";

// Which lines the Today card lists (issue 132, ADR 0022). The lines of a block are arranged into the groups done back to back
// (superset, triset, circuit) by the shared `arrangeGroups`, one block at a time because the letter of a group names it only
// inside its block. The card lists a few entries: a group is told whole, never cut in the middle, so its rounds and rest are not
// said over a half of its exercises. Nothing is stored or scored here, it only orders what is prescribed.

export type TodayEntry<L> = { kind: "line"; line: L } | { kind: "group"; group: Omit<ArrangedGroup<L>, "kind" | "items">; lines: L[] };

export type TodaySelection<L> = {
  entries: TodayEntry<L>[];
  /** Lines the entries list, groups included */
  shown: number;
  /** Groups of the whole session, listed or not, for the summary line */
  groups: number;
};

/**
 * `sections` are the lines of each block, each already in the order of the program. A plain note (free text with no sets) is left out
 * of the main lines when the session has an exercise, as before; a note inside a group stays, it is part of the round. `budget` is
 * how many lines to list: a group that does not fit the rest of the budget stops the list, except as the first entry, which is
 * always listed so a session never opens on "and N more".
 */
export function selectTodayEntries<L extends GroupColumns>(sections: readonly (readonly L[])[], isNote: (line: L) => boolean, budget: number): TodaySelection<L> {
  const arranged = sections.flatMap((lines) => arrangeGroups(lines, groupOf));
  const hasExercise = arranged.some((entry) => entry.kind === "group" || !isNote(entry.item));
  const entries: TodayEntry<L>[] = [];
  let shown = 0;
  for (const entry of arranged) {
    if (entry.kind === "line" && hasExercise && isNote(entry.item)) continue;
    const size = entry.kind === "group" ? entry.items.length : 1;
    if (entries.length > 0 && shown + size > budget) break;
    entries.push(entry.kind === "group" ? { kind: "group", group: { label: entry.label, rounds: entry.rounds, restSeconds: entry.restSeconds, name: entry.name }, lines: entry.items } : { kind: "line", line: entry.item });
    shown += size;
    if (shown >= budget) break;
  }
  return { entries, shown, groups: arranged.filter((entry) => entry.kind === "group").length };
}
