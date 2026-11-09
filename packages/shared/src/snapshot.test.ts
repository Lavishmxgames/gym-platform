import { describe, expect, it } from "vitest";
import { compareSnapshot, comparisonSource, prescriptionSnapshotSchema, SNAPSHOT_COLUMNS, snapshotLoadInUnit, sortSnapshots, type PrescriptionSnapshot } from "./snapshot";
import { toKg } from "./weight";

const row = {
  workout_exercise_id: "00000000-0000-4000-8000-000000000001",
  exercise_id: "00000000-0000-4000-8000-000000000002",
  line_order: 1,
  sets: 5,
  reps_min: 5,
  reps_max: 8,
  measure: "reps",
  per_side: false,
  load_rule: "total",
  load_type: "percent_1rm",
  percent_1rm: "80.00",
  fixed_kg: null,
  target_rpe: null,
  one_rep_max_kg: "115.000",
  prescribed_load_kg: "92.500",
};

const snapshot = (overrides: Record<string, unknown> = {}): PrescriptionSnapshot => prescriptionSnapshotSchema.parse({ ...row, ...overrides });

describe("prescriptionSnapshotSchema", () => {
  it("turns the numerics of the database into numbers", () => {
    expect(snapshot()).toMatchObject({ percent_1rm: 80, one_rep_max_kg: 115, prescribed_load_kg: 92.5, sets: 5 });
  });

  it("keeps empty loads empty and refuses a shape that does not fit", () => {
    expect(snapshot({ prescribed_load_kg: null, one_rep_max_kg: null })).toMatchObject({ prescribed_load_kg: null, one_rep_max_kg: null });
    expect(() => snapshot({ load_rule: "barbell" })).toThrow();
    expect(() => snapshot({ workout_exercise_id: "x" })).toThrow();
    expect(() => snapshot({ measure: "minutes" })).toThrow();
  });
});

describe("the free text columns of migration 0029 (issue 142)", () => {
  it("accepts a row from before the migration, without the four columns, and one with them null", () => {
    expect(snapshot()).not.toHaveProperty("prescription_text");
    expect(snapshot({ prescription_text: null, unit_text: null, equipment: null, bar_kg: null })).toMatchObject({ prescription_text: null, bar_kg: null });
  });

  it("reads the text, the equipment and the bar of a free text line", () => {
    const saved = snapshot({ sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", percent_1rm: null, prescribed_load_kg: null, prescription_text: "10 min easy bike", unit_text: "zone 2", equipment: "assault bike", bar_kg: "20.00" });
    expect(saved).toMatchObject({ prescription_text: "10 min easy bike", unit_text: "zone 2", equipment: "assault bike", bar_kg: 20 });
  });

  it("asks for the four columns", () => {
    for (const column of ["prescription_text", "unit_text", "equipment", "bar_kg"]) expect(SNAPSHOT_COLUMNS).toContain(column);
  });
});

describe("sortSnapshots", () => {
  it("orders by the line of the session without touching the input", () => {
    const rows = [snapshot({ line_order: 3 }), snapshot({ line_order: 1 }), snapshot({ line_order: 2 })];
    expect(sortSnapshots(rows).map((r) => r.line_order)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.line_order)).toEqual([3, 1, 2]);
  });
});

describe("snapshotLoadInUnit", () => {
  it("shows the saved load in the unit of the person, two decimals", () => {
    expect(snapshotLoadInUnit(snapshot(), "kg")).toBe(92.5);
    expect(snapshotLoadInUnit(snapshot({ prescribed_load_kg: String(toKg(205, "lb")) }), "lb")).toBe(205);
  });

  it("is null when the line had no load", () => {
    expect(snapshotLoadInUnit(snapshot({ prescribed_load_kg: null }), "kg")).toBeNull();
  });
});

describe("compareSnapshot", () => {
  it("compares against the saved load, not against a load recomputed today", () => {
    // Today the 1RM would give another load, the snapshot says 92.5 kg
    const result = compareSnapshot(snapshot(), [{ reps: 5, load_kg: 92.5 }, { reps: 4, load_kg: 80 }, { reps: 9, load_kg: 100 }], "kg");
    expect(result.prescribedSets).toBe(5);
    expect(result.performedSets).toBe(3);
    expect(result.remainingSets).toBe(2);
    expect(result.sets.map((s) => [s.reps, s.load])).toEqual([
      ["within", "within"],
      ["below", "below"],
      ["above", "above"],
    ]);
  });

  it("has no load standing when the snapshot has no load, and does not compare other measures", () => {
    const noLoad = compareSnapshot(snapshot({ prescribed_load_kg: null }), [{ reps: 5, load_kg: 100 }], "kg");
    expect(noLoad.sets[0]?.load).toBe("unknown");
    const seconds = compareSnapshot(snapshot({ measure: "seconds" }), [{ reps: 5, load_kg: 92.5, measure: "reps" }], "kg");
    expect(seconds.sets[0]?.reps).toBe("unknown");
  });
});

describe("comparisonSource", () => {
  const ids = (...names: string[]) => names;

  it("uses the snapshot of a finished workout, whatever the program says now", () => {
    expect(comparisonSource({ finished: true, snapshotLineIds: ids("a", "b", "c"), liveLineIds: ids("a", "b", "c") })).toBe("snapshot");
    expect(comparisonSource({ finished: true, snapshotLineIds: ids("a", "b", "c"), liveLineIds: [] })).toBe("snapshot");
  });

  it("does not call a complete snapshot partial because a line was added to the program afterwards", () => {
    expect(comparisonSource({ finished: true, snapshotLineIds: ids("a", "b"), liveLineIds: ids("a", "b", "c") })).toBe("snapshot");
    expect(comparisonSource({ finished: true, snapshotLineIds: ids("a", "b"), liveLineIds: ids("c", "b", "a", "d") })).toBe("snapshot");
  });

  it("calls a snapshot partial when it holds a line the session no longer has, even when the counts match", () => {
    expect(comparisonSource({ finished: true, snapshotLineIds: ids("a", "b", "c"), liveLineIds: ids("a", "b") })).toBe("partial");
    // Same number of lines, a different set of lines
    expect(comparisonSource({ finished: true, snapshotLineIds: ids("a", "b"), liveLineIds: ids("a", "c") })).toBe("partial");
  });

  it("detects a snapshot that misses a row through the sets that answered it", () => {
    expect(comparisonSource({ finished: true, snapshotLineIds: ids("a"), liveLineIds: ids("a", "b"), performedLineIds: ids("a", "b") })).toBe("partial");
    // Also when the program is gone, the sets still name the line
    expect(comparisonSource({ finished: true, snapshotLineIds: ids("a"), liveLineIds: [], performedLineIds: ids("b") })).toBe("partial");
    expect(comparisonSource({ finished: true, snapshotLineIds: ids("a", "b"), liveLineIds: ids("a", "b"), performedLineIds: ids("a", "a", "b") })).toBe("snapshot");
  });

  it("never calls an open workout partial, and uses the live program only while it is open", () => {
    expect(comparisonSource({ finished: false, snapshotLineIds: ids("a", "b"), liveLineIds: ids("a", "c") })).toBe("live");
    expect(comparisonSource({ finished: false, snapshotLineIds: [], liveLineIds: ids("a") })).toBe("live");
  });

  it("flags a finished workout without a snapshot as legacy, and nothing to compare as none", () => {
    expect(comparisonSource({ finished: true, snapshotLineIds: [], liveLineIds: ids("a") })).toBe("legacy");
    expect(comparisonSource({ finished: true, snapshotLineIds: [], liveLineIds: [] })).toBe("none");
    expect(comparisonSource({ finished: false, snapshotLineIds: [], liveLineIds: [] })).toBe("none");
  });
});
