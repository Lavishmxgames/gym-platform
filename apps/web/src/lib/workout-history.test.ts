import { describe, expect, it } from "vitest";
import { durationMinutes, historyHref, groupByMonth, monthsByYear, pageCount, pageWindow, splitWindow, summarizeSeries } from "./workout-history";

describe("pageWindow and splitWindow", () => {
  it("reads one row before and one after the page, and none before the first page", () => {
    expect(pageWindow(1)).toEqual({ from: 0, to: 20 });
    expect(pageWindow(2)).toEqual({ from: 19, to: 40 });
    expect(pageWindow(7)).toEqual({ from: 119, to: 140 });
  });

  it("splits the rows of the window into the neighbours and the page", () => {
    const rows = Array.from({ length: 22 }, (_, index) => index);
    expect(splitWindow(rows.slice(0, 21), 1)).toEqual({ previous: null, items: rows.slice(0, 20), next: 20 });
    expect(splitWindow(rows, 2)).toEqual({ previous: 0, items: rows.slice(1, 21), next: 21 });
    // The last page: a short window with nothing after
    expect(splitWindow([0, 1, 2], 2)).toEqual({ previous: 0, items: [1, 2], next: null });
    expect(splitWindow([], 1)).toEqual({ previous: null, items: [], next: null });
  });

  it("counts pages with at least one", () => {
    expect([0, 1, 20, 21, 40, 41].map(pageCount)).toEqual([1, 1, 1, 2, 2, 3]);
  });
});

describe("groupByMonth", () => {
  const row = (performed_on: string) => ({ performed_on });

  it("groups consecutive rows by the month of the calendar day", () => {
    const groups = groupByMonth([row("2026-11-09"), row("2026-11-02"), row("2026-10-31"), row("2026-10-01"), row("2026-09-30")], null, null);
    expect(groups.map((group) => [group.month, group.items.length])).toEqual([["2026-11", 2], ["2026-10", 2], ["2026-09", 1]]);
    expect(groups.every((group) => !group.fromPrevious && !group.toNext)).toBe(true);
  });

  it("marks the first month as continued from the page before and the last as continued on the next", () => {
    const groups = groupByMonth([row("2026-10-04"), row("2026-10-03"), row("2026-09-30"), row("2026-09-29")], row("2026-10-05"), row("2026-09-28"));
    expect(groups.map((group) => [group.month, group.fromPrevious, group.toNext])).toEqual([["2026-10", true, false], ["2026-09", false, true]]);
  });

  it("is one group that continues both ways when a month fills the page", () => {
    const groups = groupByMonth([row("2026-10-04"), row("2026-10-03")], row("2026-10-05"), row("2026-10-02"));
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ fromPrevious: true, toNext: true });
  });

  it("does not continue a month into a different one, and an empty page has no groups", () => {
    const groups = groupByMonth([row("2026-10-04")], row("2026-11-01"), row("2026-09-01"));
    expect(groups[0]).toMatchObject({ fromPrevious: false, toNext: false });
    expect(groupByMonth([], row("2026-10-05"), null)).toEqual([]);
  });

  it("uses the day of the person: the end in UTC never moves a row to another month", () => {
    // The columns that differ in UTC are not part of the input at all
    const late = { performed_on: "2026-10-31", ended_at: "2026-11-01T09:00:00Z" };
    expect(groupByMonth([late], null, null)[0]?.month).toBe("2026-10");
  });
});

describe("summarizeSeries", () => {
  const line = (id: string, sets: number | null) => ({ workout_exercise_id: id, sets });
  const done = (...lines: (string | null)[]) => lines.map((planned_line_id) => ({ planned_line_id }));

  it("counts the sets done out of the sets prescribed, as numbers and nothing else", () => {
    expect(summarizeSeries(done("a", "a", "b"), [line("a", 3), line("b", 3)])).toEqual({ kind: "of", done: 3, total: 6 });
  });

  it("caps a line at the sets it prescribed and ignores sets of no line of the copy", () => {
    expect(summarizeSeries(done("a", "a", "a", "a", "z", null), [line("a", 3)])).toEqual({ kind: "of", done: 3, total: 3 });
  });

  it("counts the sets of a workout with no copy or no sets prescribed, and says none with the notes it holds", () => {
    expect(summarizeSeries(done(null, null, null), [])).toEqual({ kind: "count", count: 3 });
    expect(summarizeSeries([], [])).toEqual({ kind: "none", notes: 0 });
    expect(summarizeSeries([], [line("a", null), line("b", null)])).toEqual({ kind: "none", notes: 2 });
    expect(summarizeSeries(done("a"), [line("a", null)])).toEqual({ kind: "count", count: 1 });
  });

  it("shows zero done of the prescribed when a workout was finished without sets", () => {
    expect(summarizeSeries([], [line("a", 3)])).toEqual({ kind: "of", done: 0, total: 3 });
  });
});

describe("durationMinutes", () => {
  it("rounds to whole minutes and is null for a missing or reversed range", () => {
    expect(durationMinutes("2026-11-04T10:00:00Z", "2026-11-04T10:58:29Z")).toBe(58);
    expect(durationMinutes("2026-11-04T10:00:00Z", "2026-11-04T10:58:31Z")).toBe(59);
    expect(durationMinutes(null, "2026-11-04T10:58:00Z")).toBeNull();
    expect(durationMinutes("2026-11-04T10:00:00Z", null)).toBeNull();
    expect(durationMinutes("2026-11-04T11:00:00Z", "2026-11-04T10:00:00Z")).toBeNull();
    expect(durationMinutes("nope", "2026-11-04T10:00:00Z")).toBeNull();
  });
});

describe("monthsByYear", () => {
  it("groups the months of the filter by year, keeping the order", () => {
    expect(monthsByYear(["2026-02", "2026-01", "2025-12", "2025-11"])).toEqual([
      { year: "2026", months: ["2026-02", "2026-01"] },
      { year: "2025", months: ["2025-12", "2025-11"] },
    ]);
    expect(monthsByYear([])).toEqual([]);
  });
});

const routine = "11111111-1111-4111-8111-111111111111";
describe("historyHref", () => {
  const query = { month: "2026-10", routine, page: 4 };
  it("writes only what is set and goes back to page one", () => {
    expect(historyHref({ month: null, routine: null, page: 1 })).toBe("/app/programs/history");
    expect(historyHref(query)).toBe(`/app/programs/history?mes=2026-10&rutina=${routine}`);
    expect(historyHref(query, { page: 2 })).toBe(`/app/programs/history?mes=2026-10&rutina=${routine}&pagina=2`);
    expect(historyHref(query, { month: null })).toBe(`/app/programs/history?rutina=${routine}`);
  });
});
