import { describe, expect, it } from "vitest";
import { MAX_HISTORY_MONTHS, maxHistoryStart, maxesByExercise, monthBefore } from "./max-months";
import type { MaxRow } from "./maxes-data";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const squat = id(7);
const bench = id(8);
let counter = 0;
const row = (exercise: string, kg: number, day: string, extra: Partial<MaxRow> = {}): MaxRow => ({
  id: id(100 + counter++),
  exercise_id: exercise,
  value_kg: kg,
  entered_value: kg,
  entered_unit: "kg",
  bar_id: null,
  measured_on: day,
  source: "test",
  created_at: `${day}T10:00:00Z`,
  corrects_id: null,
  ...extra,
});

describe("monthBefore", () => {
  it("goes back across the year", () => {
    expect(monthBefore("2026-11-04", 0)).toBe("2026-11");
    expect(monthBefore("2026-11-04", 10)).toBe("2026-01");
    expect(monthBefore("2026-11-04", 11)).toBe("2025-12");
    expect(monthBefore("2026-01-31", 1)).toBe("2025-12");
    expect(monthBefore("2026-01-31", 13)).toBe("2024-12");
  });
  it("starts the history on the first of the oldest month", () => {
    expect(MAX_HISTORY_MONTHS).toBe(12);
    expect(maxHistoryStart("2026-11-04")).toBe("2025-12-01");
  });
});

describe("maxesByExercise", () => {
  const today = "2026-11-04";

  it("keeps the last max of each month, oldest month first, and does not invent empty months", () => {
    const rows = [row(squat, 80, "2026-08-03"), row(squat, 85, "2026-08-20"), row(squat, 100, "2026-10-12")];
    const [found] = maxesByExercise(rows, today);
    expect(found!.months.map((entry) => [entry.month, entry.row.value_kg])).toEqual([
      ["2026-08", 85],
      ["2026-10", 100],
    ]);
    expect(found!.current.value_kg).toBe(100);
  });

  it("leaves out a row that a correction replaces, from the months and from the current max", () => {
    const wrong = row(squat, 140, "2026-10-12");
    const fixed = row(squat, 104, "2026-10-12", { corrects_id: wrong.id, created_at: "2026-10-13T09:00:00Z" });
    const [found] = maxesByExercise([wrong, fixed, row(squat, 90, "2026-09-05")], today);
    expect(found!.months.map((entry) => entry.row.value_kg)).toEqual([90, 104]);
    expect(found!.current.id).toBe(fixed.id);
  });

  it("keeps the type of the row that wins its month, tested or estimated", () => {
    const rows = [row(squat, 100, "2026-10-02", { source: "test" }), row(squat, 105, "2026-10-20", { source: "estimated", entered_value: null, entered_unit: null })];
    const [found] = maxesByExercise(rows, today);
    expect(found!.months).toHaveLength(1);
    expect(found!.months[0]!.row.source).toBe("estimated");
    expect(found!.current.source).toBe("estimated");
  });

  it("separates exercises and lists the newest current max first", () => {
    const rows = [row(squat, 100, "2026-09-12"), row(bench, 70, "2026-10-30")];
    expect(maxesByExercise(rows, today).map((entry) => entry.exerciseId)).toEqual([bench, squat]);
  });

  it("drops months older than the window but still reports the current max", () => {
    const rows = [row(squat, 100, "2025-06-01")];
    const [found] = maxesByExercise(rows, today);
    expect(found!.months).toEqual([]);
    expect(found!.current.value_kg).toBe(100);
  });

  it("does not put a future day in the months", () => {
    const [found] = maxesByExercise([row(squat, 100, "2026-10-01"), row(squat, 120, "2026-12-01")], today);
    expect(found!.months.map((entry) => entry.row.value_kg)).toEqual([100]);
  });

  it("does not take the current max from a row dated after today", () => {
    const [found] = maxesByExercise([row(squat, 100, "2026-10-01"), row(squat, 120, "2026-12-01")], today);
    expect(found!.current.value_kg).toBe(100);
    expect(maxesByExercise([row(squat, 120, "2026-12-01")], today)).toEqual([]);
  });

  it("returns nothing without rows", () => {
    expect(maxesByExercise([], today)).toEqual([]);
  });
});
