import { describe, expect, it } from "vitest";
import { arrangeGroups, groupOf, planRounds, type GroupMember } from "./program-group-rounds";

// The order the screens use for groups of exercises done back to back (issue 146): lines arranged into groups, and rounds that walk a
// group set by set. Everything is made up.

type Line = { id: string; group: GroupMember | null };
const g = (label: string, position: number, rounds = 3, restSeconds: number | null = 90): GroupMember => ({ label, position, rounds, restSeconds });
const line = (id: string, group: GroupMember | null = null): Line => ({ id, group });
const arrange = (lines: Line[]) => arrangeGroups(lines, (item) => item.group);
const shape = (lines: Line[]) => arrange(lines).map((entry) => (entry.kind === "line" ? entry.item.id : `${entry.label}:${entry.name}:${entry.items.map((item) => item.id).join("+")}`));

describe("groupOf", () => {
  it("reads the four columns, and nothing when the line is not in a group", () => {
    expect(groupOf({ group_label: "A", group_position: 2, group_rounds: 3, group_rest_seconds: 90 })).toEqual({ label: "A", position: 2, rounds: 3, restSeconds: 90 });
    expect(groupOf({ group_label: "A", group_position: 1, group_rounds: 3, group_rest_seconds: null })).toEqual({ label: "A", position: 1, rounds: 3, restSeconds: null });
    expect(groupOf({})).toBeNull();
    expect(groupOf({ group_label: null, group_position: null, group_rounds: null, group_rest_seconds: null })).toBeNull();
    expect(groupOf({ group_label: "A", group_position: null, group_rounds: 3 })).toBeNull();
  });
});

describe("arrangeGroups", () => {
  it("keeps plain lines as they are and puts the consecutive lines of a group together, in order", () => {
    expect(shape([line("x"), line("a1", g("A", 1)), line("a2", g("A", 2)), line("y"), line("b1", g("B", 1)), line("b2", g("B", 2)), line("b3", g("B", 3)), line("z")])).toEqual([
      "x",
      "A:biset:a1+a2",
      "y",
      "B:triset:b1+b2+b3",
      "z",
    ]);
  });

  it("names a group of four or more a circuit and carries the rounds and the rest", () => {
    const [entry] = arrange([line("a", g("C", 1, 4, 45)), line("b", g("C", 2, 4, 45)), line("c", g("C", 3, 4, 45)), line("d", g("C", 4, 4, 45))]);
    expect(entry).toMatchObject({ kind: "group", label: "C", name: "circuit", rounds: 4, restSeconds: 45 });
  });

  it("starts a new group when the letter changes, even with no line between", () => {
    expect(shape([line("a1", g("A", 1)), line("a2", g("A", 2)), line("b1", g("B", 1)), line("b2", g("B", 2))])).toEqual(["A:biset:a1+a2", "B:biset:b1+b2"]);
  });

  it("does not hide a line that lost its partner: a group of one is a plain line", () => {
    expect(shape([line("a1", g("A", 1)), line("x")])).toEqual(["a1", "x"]);
    expect(shape([line("a1", g("A", 1)), line("x"), line("a2", g("A", 2))])).toEqual(["a1", "x", "a2"]);
  });

  it("handles an empty list and keeps every line exactly once", () => {
    expect(arrange([])).toEqual([]);
    const lines = [line("a", g("A", 1)), line("b", g("A", 2)), line("c"), line("d", g("D", 1)), line("e", g("D", 2)), line("f", g("D", 3))];
    const flat = arrange(lines).flatMap((entry) => (entry.kind === "line" ? [entry.item.id] : entry.items.map((item) => item.id)));
    expect(flat).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  it("keeps a rest of null and a rest of 0 apart", () => {
    const [none] = arrange([line("a", g("A", 1, 2, null)), line("b", g("A", 2, 2, null))]);
    const [zero] = arrange([line("a", g("A", 1, 2, 0)), line("b", g("A", 2, 2, 0))]);
    expect(none).toMatchObject({ restSeconds: null });
    expect(zero).toMatchObject({ restSeconds: 0 });
  });
});

describe("planRounds", () => {
  const items = ["A1", "A2", "A3"];
  const sets = (counts: number[]) => (item: string) => Array.from({ length: counts[items.indexOf(item)] ?? 0 }, (_, i) => `${item}#${i + 1}`);
  const states = (plan: ReturnType<typeof planRounds<string, string>>) => plan.rounds.map((round) => round.cells.map((cell) => cell.state[0]).join(""));

  it("has the rounds of the plan, one set of each exercise in order, and starts at the first exercise of the first round", () => {
    const plan = planRounds(items, 3, sets([0, 0, 0]));
    expect(plan.rounds.map((round) => round.number)).toEqual([1, 2, 3]);
    expect(plan.rounds[0]!.cells.map((cell) => [cell.item, cell.position])).toEqual([["A1", 1], ["A2", 2], ["A3", 3]]);
    expect(states(plan)).toEqual(["nnn", "lll", "lll"]);
    expect(plan.current).toEqual({ round: 1, position: 1 });
  });

  it("moves through the round exercise by exercise, then to the next round", () => {
    expect(planRounds(items, 2, sets([1, 0, 0])).current).toEqual({ round: 1, position: 2 });
    expect(planRounds(items, 2, sets([1, 1, 0])).current).toEqual({ round: 1, position: 3 });
    const plan = planRounds(items, 2, sets([1, 1, 1]));
    expect(plan.current).toEqual({ round: 2, position: 1 });
    expect(plan.rounds[0]!.complete).toBe(true);
    expect(plan.rounds[1]!.complete).toBe(false);
    expect(states(plan)).toEqual(["ddd", "nnn"]);
  });

  it("returns the set of each cell, in the order it was recorded", () => {
    const plan = planRounds(items, 2, sets([2, 1, 0]));
    expect(plan.rounds[0]!.cells.map((cell) => cell.set)).toEqual(["A1#1", "A2#1", null]);
    expect(plan.rounds[1]!.cells.map((cell) => cell.set)).toEqual(["A1#2", null, null]);
    expect(plan.current).toEqual({ round: 1, position: 3 });
  });

  it("ends with no current set when every round is complete", () => {
    const plan = planRounds(items, 2, sets([2, 2, 2]));
    expect(plan.current).toBeNull();
    expect(plan.rounds.every((round) => round.complete)).toBe(true);
  });

  it("shows sets beyond the plan as extra rounds, so no performed set is hidden", () => {
    const plan = planRounds(items, 2, sets([4, 2, 3]));
    expect(plan.rounds).toHaveLength(4);
    expect(plan.rounds.map((round) => round.extra)).toEqual([false, false, true, true]);
    const recorded = plan.rounds.flatMap((round) => round.cells.map((cell) => cell.set)).filter((set) => set !== null);
    expect(recorded).toHaveLength(4 + 2 + 3);
    expect(plan.current).toBeNull();
  });

  it("never takes an extra round as the current one", () => {
    const plan = planRounds(["a", "b"], 1, (item) => (item === "a" ? ["a1", "a2"] : ["b1"]));
    expect(plan.rounds.map((round) => round.extra)).toEqual([false, true]);
    expect(plan.current).toBeNull();
  });

  it("marks an exercise whose set is missing from an earlier round as later, not next", () => {
    // A2 has 1 set and A1 has 3: in round 3 A2 is not the next set of A2 (it still owes round 2)
    const plan = planRounds(["A1", "A2"], 3, (item) => (item === "A1" ? ["1", "2", "3"] : ["1"]));
    expect(plan.rounds[1]!.cells.map((cell) => cell.state)).toEqual(["done", "next"]);
    expect(plan.rounds[2]!.cells.map((cell) => cell.state)).toEqual(["done", "later"]);
    expect(plan.current).toEqual({ round: 2, position: 2 });
  });

  describe("free text lines inside a group (instructions)", () => {
    const isText = (item: string) => item === "A2";

    it("never makes a text line next or pending, and the round counts as complete without it", () => {
      const plan = planRounds(items, 2, sets([1, 0, 1]), isText);
      expect(states(plan)).toEqual(["dtd", "ntn"]);
      expect(plan.rounds[0]!.complete).toBe(true);
      expect(plan.rounds[1]!.complete).toBe(false);
      expect(plan.rounds[0]!.cells[1]!.state).toBe("text");
    });

    it("moves the current set past a text line", () => {
      expect(planRounds(items, 2, sets([1, 0, 0]), isText).current).toEqual({ round: 1, position: 3 });
      expect(planRounds(items, 2, sets([1, 0, 1]), isText).current).toEqual({ round: 2, position: 1 });
    });

    it("ends with no current set when only the text line has nothing, and every round is complete", () => {
      const plan = planRounds(items, 2, sets([2, 0, 2]), isText);
      expect(plan.current).toBeNull();
      expect(plan.rounds.every((round) => round.complete)).toBe(true);
    });

    it("works for a group made only of text lines: complete, nothing to record", () => {
      const plan = planRounds(["a", "b"], 3, () => [], () => true);
      expect(plan.current).toBeNull();
      expect(plan.rounds).toHaveLength(3);
      expect(plan.rounds.every((round) => round.complete && round.cells.every((cell) => cell.state === "text"))).toBe(true);
    });

    it("never hides a set that was recorded against a text line: it shows as done in its round", () => {
      const plan = planRounds(items, 2, sets([0, 1, 0]), isText);
      expect(plan.rounds[0]!.cells[1]).toMatchObject({ state: "done", set: "A2#1" });
      expect(plan.rounds[1]!.cells[1]!.state).toBe("text");
    });

    it("behaves as before when no line is an instruction", () => {
      expect(planRounds(items, 2, sets([1, 0, 0])).current).toEqual({ round: 1, position: 2 });
    });
  });

  it("works for a plan of one round and for a group with no sets and one round", () => {
    expect(planRounds(["a", "b"], 1, () => []).rounds).toHaveLength(1);
    expect(planRounds([], 3, () => []).rounds.every((round) => round.cells.length === 0)).toBe(true);
  });
});
