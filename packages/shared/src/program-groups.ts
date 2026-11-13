// Groups of exercises done back to back: biseries, triseries and circuits (issue 146, ADR 0022).
// A group lives on the lines of a block. Every line of the group carries the same label (A to Z), its own number inside the
// group (A1, A2), the rounds the group shares and the ONE rest after finishing a round. The same rules are enforced by the
// database (migration 0032: row checks and the trigger workout_exercises_group_check), this file is the early, readable copy
// for the plan that is sent to `create_program`.

export const GROUP_MAX_LINES = 10;
export const GROUP_MAX_ROUNDS = 100;
export const GROUP_MAX_REST_SECONDS = 7200;
export const GROUP_LABEL = /^[A-Z]$/;

export type PlannedGroup = {
  /** One capital letter, names the group inside its block */
  label: string;
  /** Number of the line inside the group, 1 to 10 (A1, A2) */
  position: number;
  /** The sets the lines of the group share */
  rounds: number;
  /** The one rest after finishing a round, in seconds. Null when the plan gives none */
  restSeconds: number | null;
};

export type GroupKind = "biset" | "triset" | "circuit";

/**
 * What a group of this size is called: two lines are a biserie, three a triserie, more a circuit. It is derived from the number of
 * lines and never stored, so it cannot disagree with them. Null for fewer than two lines, which is not a group.
 */
export function groupKind(lines: number): GroupKind | null {
  if (lines < 2) return null;
  return lines === 2 ? "biset" : lines === 3 ? "triset" : "circuit";
}

export type GroupProblemCode =
  | "group_too_small"
  | "group_too_big"
  | "group_positions"
  | "group_mixed_values"
  | "group_not_consecutive";

export type GroupProblem = { index: number; code: GroupProblemCode; label: string };

/**
 * The rules between the lines of one block, in the order of the lines: a group has at least two lines and at most 10, its numbers
 * are 1 to n in the order of the lines, rounds and rest are the same on all of them, and its lines are consecutive (no other line,
 * grouped or not, between them). `index` is the line of the block where the problem is shown.
 */
export function checkExerciseGroups(lines: readonly { group?: PlannedGroup | null | undefined }[]): GroupProblem[] {
  const problems: GroupProblem[] = [];
  const members = new Map<string, number[]>();
  lines.forEach((line, index) => {
    const label = line.group?.label;
    if (label === undefined) return;
    const list = members.get(label);
    if (list) list.push(index);
    else members.set(label, [index]);
  });

  for (const [label, indexes] of members) {
    const first = indexes[0]!;
    const last = indexes[indexes.length - 1]!;
    if (indexes.length < 2) problems.push({ index: first, code: "group_too_small", label });
    if (indexes.length > GROUP_MAX_LINES) problems.push({ index: indexes[GROUP_MAX_LINES]!, code: "group_too_big", label });
    if (last - first + 1 !== indexes.length) {
      // Report the first line that is not of the group inside its span
      const foreign = Array.from({ length: last - first + 1 }, (_, i) => first + i).find((i) => lines[i]!.group?.label !== label);
      problems.push({ index: foreign ?? first, code: "group_not_consecutive", label });
    }
    const groups = indexes.map((i) => lines[i]!.group!);
    if (groups.some((group, i) => group.position !== i + 1)) problems.push({ index: first, code: "group_positions", label });
    const head = groups[0]!;
    indexes.forEach((lineIndex, i) => {
      const group = groups[i]!;
      if (group.rounds !== head.rounds || group.restSeconds !== head.restSeconds) problems.push({ index: lineIndex, code: "group_mixed_values", label });
    });
  }
  return problems;
}
