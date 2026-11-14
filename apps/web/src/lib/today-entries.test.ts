import { describe, expect, it } from "vitest";
import { selectTodayEntries } from "./today-entries";

type Line = { id: string; note?: boolean; group_label?: string; group_position?: number; group_rounds?: number; group_rest_seconds?: number | null };
const plain = (id: string, note = false): Line => ({ id, note });
const grouped = (id: string, label: string, position: number, rounds = 3, rest: number | null = 90, note = false): Line => ({ id, note, group_label: label, group_position: position, group_rounds: rounds, group_rest_seconds: rest });
const isNote = (line: Line) => line.note === true;
const ids = (entries: ReturnType<typeof selectTodayEntries<Line>>["entries"]) => entries.map((entry) => (entry.kind === "line" ? entry.line.id : entry.lines.map((line) => line.id).join("+")));

describe("selectTodayEntries", () => {
  it("lists up to the budget of plain lines, as before groups existed", () => {
    const result = selectTodayEntries([[plain("a"), plain("b"), plain("c"), plain("d")]], isNote, 3);
    expect(ids(result.entries)).toEqual(["a", "b", "c"]);
    expect(result.shown).toBe(3);
    expect(result.groups).toBe(0);
  });

  it("skips plain notes when there is an exercise, and keeps them when there is nothing else", () => {
    expect(ids(selectTodayEntries([[plain("n", true), plain("a")]], isNote, 3).entries)).toEqual(["a"]);
    expect(ids(selectTodayEntries([[plain("n", true), plain("m", true)]], isNote, 3).entries)).toEqual(["n", "m"]);
  });

  it("gathers the lines of a group with its label, rounds, rest and derived name", () => {
    const result = selectTodayEntries([[plain("a"), grouped("b", "A", 1), grouped("c", "A", 2)]], isNote, 3);
    expect(ids(result.entries)).toEqual(["a", "b+c"]);
    expect(result.entries[1]).toMatchObject({ kind: "group", group: { label: "A", rounds: 3, restSeconds: 90, name: "biset" } });
    expect(result.shown).toBe(3);
    expect(result.groups).toBe(1);
  });

  it("names a triset and keeps a null rest as null", () => {
    const result = selectTodayEntries([[grouped("a", "B", 1, 2, null), grouped("b", "B", 2, 2, null), grouped("c", "B", 3, 2, null)]], isNote, 3);
    expect(result.entries[0]).toMatchObject({ kind: "group", group: { name: "triset", restSeconds: null } });
  });

  it("never cuts a group: one that does not fit stops the list, and the first entry is always listed", () => {
    const stops = selectTodayEntries([[plain("a"), plain("b"), grouped("c", "A", 1), grouped("d", "A", 2)]], isNote, 3);
    expect(ids(stops.entries)).toEqual(["a", "b"]);
    expect(stops.groups).toBe(1);
    const first = selectTodayEntries([[grouped("c", "A", 1), grouped("d", "A", 2), grouped("e", "A", 3), grouped("f", "A", 4)]], isNote, 3);
    expect(ids(first.entries)).toEqual(["c+d+e+f"]);
    expect(first.shown).toBe(4);
  });

  it("keeps a free text line that is inside a group", () => {
    const result = selectTodayEntries([[grouped("a", "A", 1), grouped("n", "A", 2, 3, 60, true)]], isNote, 3);
    expect(ids(result.entries)).toEqual(["a+n"]);
  });

  it("arranges one block at a time: the same letter in two blocks is two groups", () => {
    const result = selectTodayEntries([[grouped("a", "A", 1), grouped("b", "A", 2)], [grouped("c", "A", 1), grouped("d", "A", 2)]], isNote, 4);
    expect(ids(result.entries)).toEqual(["a+b", "c+d"]);
    expect(result.groups).toBe(2);
  });

  it("leaves a group of one line as a plain line, so nothing is hidden", () => {
    const result = selectTodayEntries([[grouped("a", "A", 1)]], isNote, 3);
    expect(result.entries).toEqual([{ kind: "line", line: expect.objectContaining({ id: "a" }) }]);
    expect(result.groups).toBe(0);
  });

  it("returns nothing for a session with no lines", () => {
    expect(selectTodayEntries<Line>([[]], isNote, 3)).toEqual({ entries: [], shown: 0, groups: 0 });
  });
});
