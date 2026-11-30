import { describe, expect, it } from "vitest";
import type { LineRow } from "./program-data";
import { loadText, prescriptionParts, prescriptionText, repsText, snapshotText, targetText } from "./prescription";

// Keys with their values, so the test reads what the page would say
const t = (key: string, values?: Record<string, string | number>) => (values ? `${key}:${Object.values(values).join("|")}` : key);

const line = (overrides: Partial<LineRow> = {}): LineRow => ({
  id: "00000000-0000-4000-8000-000000000001",
  exercise_id: "00000000-0000-4000-8000-000000000002",
  position: 1,
  sets: 4,
  reps_min: 5,
  reps_max: 5,
  measure: "reps",
  per_side: false,
  load_rule: "total",
  load_type: "percent_1rm",
  percent_1rm: 75,
  fixed_kg: null,
  target_rpe: null,
  rest_seconds: null,
  tempo: null,
  notes: null,
  ...overrides,
});

describe("a bike or a rope, and the load rule of a text line (issue 338)", () => {
  const free = { load_type: "bodyweight", percent_1rm: null } as const;

  it("says no word about a load on a bike or a rope with no weight", () => {
    for (const equipment of ["bike", "jump_rope", "battle_rope"]) {
      expect(loadText(line(free), { equipment }, null, "kg", t)).toBeNull();
    }
    expect(loadText(line(free), { equipment: "bodyweight" }, null, "kg", t)).toBe("bodyweight");
  });

  it("keeps a weight or a rule that was written on such a line", () => {
    expect(loadText(line({ load_type: "fixed_kg", percent_1rm: null, fixed_kg: 5 }), { equipment: "battle_rope" }, null, "kg", t)).toBe("5 kg");
    expect(loadText(line({ ...free, load_rule: "added_to_bodyweight" }), { equipment: "jump_rope" }, null, "kg", t)).toBe("bodyweight (loadRules.added_to_bodyweight)");
  });

  it("shows how a weight is read next to a text, without the word bodyweight", () => {
    for (const load_rule of ["per_dumbbell", "added_to_bodyweight"] as const) {
      const text = prescriptionText(line({ ...free, load_rule, prescription_text: "heavy" }), { equipment: "dumbbell" }, null, "kg", t);
      expect(text).toContain(`loadRules.${load_rule}`);
      expect(text).not.toContain("bodyweight ");
    }
    expect(prescriptionText(line({ ...free, prescription_text: "heavy" }), { equipment: "dumbbell" }, null, "kg", t)).not.toContain("loadRules");
  });
});

describe("a line with a free text (issue 140)", () => {
  it("shows the sets and the text together, and the unit after the load", () => {
    expect(prescriptionText(line({ prescription_text: "heavy single at the end", unit_text: "per leg", rest_seconds: 90 }), undefined, 100, "kg", t)).toBe(
      "setsReps:4|measureValue.reps:5 · heavy single at the end · percentLoad:75|75 kg · per leg · rest:90",
    );
  });

  it("shows the text alone, without a bodyweight label, when the line has no sets", () => {
    const text = line({ sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", percent_1rm: null, prescription_text: "10 min easy bike" });
    expect(prescriptionText(text, undefined, null, "kg", t)).toBe("10 min easy bike");
  });
});

describe("repsText and targetText", () => {
  it("writes a single number, a range, or nothing", () => {
    expect(repsText(line())).toBe("5");
    expect(repsText(line({ reps_min: 5, reps_max: 8 }))).toBe("5-8");
    expect(repsText(line({ reps_min: null, reps_max: null }))).toBe("");
  });

  it("adds the measure and the side", () => {
    expect(targetText(line(), t)).toBe("measureValue.reps:5");
    expect(targetText(line({ measure: "seconds", reps_min: 30, reps_max: 60 }), t)).toBe("measureValue.seconds:30-60");
    expect(targetText(line({ measure: "meters", per_side: true, reps_min: 20, reps_max: 20 }), t)).toBe("measureValue.meters:20 perSide");
    expect(targetText(line({ reps_min: null, reps_max: null }), t)).toBe("");
  });
});

describe("loadText", () => {
  it("rounds a percent load to the plates of the unit", () => {
    // 75% of 100 kg is 75 kg, 75% of 101 kg is 75.75 and rounds to 75 kg in steps of 2.5
    expect(loadText(line(), undefined, 100, "kg", t)).toBe("percentLoad:75|75 kg");
    expect(loadText(line(), undefined, 100, "lb", t)).toBe("percentLoad:75|165 lb");
  });

  it("shows only the percent without a recorded max", () => {
    expect(loadText(line(), undefined, null, "kg", t)).toBe("percentNoMax:75");
  });

  it("says how the load is read when it is not the plain total", () => {
    expect(loadText(line({ load_type: "fixed_kg", percent_1rm: null, fixed_kg: 24, load_rule: "per_dumbbell" }), undefined, null, "kg", t)).toBe("24 kg (loadRules.per_dumbbell)");
    expect(loadText(line({ load_type: "bodyweight", percent_1rm: null, load_rule: "added_to_bodyweight" }), undefined, null, "kg", t)).toBe("bodyweight (loadRules.added_to_bodyweight)");
  });

  it("shows the target effort and bodyweight", () => {
    expect(loadText(line({ load_type: "rpe", percent_1rm: null, target_rpe: 8 }), undefined, null, "kg", t)).toBe("rpe:8");
    expect(loadText(line({ load_type: "bodyweight", percent_1rm: null }), undefined, null, "kg", t)).toBe("bodyweight");
  });
});

describe("prescriptionText", () => {
  it("joins sets, load and rest", () => {
    expect(prescriptionText(line({ rest_seconds: 180 }), undefined, 100, "kg", t)).toBe("setsReps:4|measureValue.reps:5 · percentLoad:75|75 kg · rest:180");
  });

  it("leaves out what the line does not prescribe", () => {
    expect(prescriptionText(line({ sets: null, load_type: "bodyweight", percent_1rm: null }), undefined, null, "kg", t)).toBe("bodyweight");
  });
});

describe("snapshotText", () => {
  const saved = (overrides: Partial<Parameters<typeof snapshotText>[0]> = {}): Parameters<typeof snapshotText>[0] => ({
    workout_exercise_id: "00000000-0000-4000-8000-000000000001",
    exercise_id: "00000000-0000-4000-8000-000000000002",
    line_order: 1,
    sets: 4,
    reps_min: 5,
    reps_max: 5,
    measure: "reps",
    per_side: false,
    load_rule: "total",
    load_type: "percent_1rm",
    percent_1rm: 75,
    fixed_kg: null,
    target_rpe: null,
    one_rep_max_kg: 100,
    prescribed_load_kg: 75,
    ...overrides,
  });

  it("shows the saved load of a percent line, never one computed with the 1RM of today", () => {
    expect(snapshotText(saved(), undefined, "kg", t)).toBe("setsReps:4|measureValue.reps:5 · percentLoad:75|75 kg");
    // The same line read live with a bigger max would say something else, the saved text does not move
    expect(loadText(line(), undefined, 200, "kg", t)).not.toBe(loadText(line(), undefined, 200, "kg", t, 75));
    expect(loadText(line(), undefined, 200, "kg", t, 75)).toBe("percentLoad:75|75 kg");
  });

  it("shows only the percent when no 1RM existed that day", () => {
    expect(snapshotText(saved({ prescribed_load_kg: null, one_rep_max_kg: null }), undefined, "kg", t)).toBe("setsReps:4|measureValue.reps:5 · percentNoMax:75");
  });

  it("shows the other load types and the rule", () => {
    expect(snapshotText(saved({ load_type: "fixed_kg", percent_1rm: null, fixed_kg: 20, prescribed_load_kg: 20, load_rule: "per_dumbbell" }), undefined, "kg", t)).toContain("(loadRules.per_dumbbell)");
    expect(snapshotText(saved({ load_type: "bodyweight", percent_1rm: null, prescribed_load_kg: null }), undefined, "kg", t)).toContain("bodyweight");
  });

  describe("free text lines saved with migration 0029 (issue 142)", () => {
    const free = { sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", percent_1rm: null, prescribed_load_kg: null, one_rep_max_kg: null } as const;

    it("shows the text of a line that has no sets and reps, as the program page words it", () => {
      expect(snapshotText(saved({ ...free, prescription_text: "10 min easy bike" }), undefined, "kg", t)).toBe("10 min easy bike");
      expect(snapshotText(saved({ ...free, prescription_text: "6 x 40 m @ 130 kg", unit_text: "rest 2-3 min" }), undefined, "kg", t)).toBe("6 x 40 m @ 130 kg · rest 2-3 min");
    });

    it("keeps the order of the live line: sets and reps, text, load, how the amount is read", () => {
      expect(snapshotText(saved({ prescription_text: "heavy single at the end", unit_text: "each leg" }), undefined, "kg", t)).toBe(
        "setsReps:4|measureValue.reps:5 · heavy single at the end · percentLoad:75|75 kg · each leg",
      );
    });

    it("says no word about bodyweight next to a text, and still does on a line without one", () => {
      expect(snapshotText(saved({ ...free, prescription_text: "Z2 4 km" }), undefined, "kg", t)).not.toContain("bodyweight");
      expect(snapshotText(saved({ ...free }), undefined, "kg", t)).toBe("bodyweight");
    });

    it("matches the live line for the same data", () => {
      const live = line({ ...free, prescription_text: "10 min easy bike", unit_text: "zone 2" });
      expect(snapshotText(saved({ ...free, prescription_text: "10 min easy bike", unit_text: "zone 2" }), undefined, "kg", t)).toBe(prescriptionText(live, undefined, null, "kg", t));
    });

    it("reads a copy saved before the migration (no text, null or missing) as it always did", () => {
      const old = saved();
      expect(snapshotText(old, undefined, "kg", t)).toBe("setsReps:4|measureValue.reps:5 · percentLoad:75|75 kg");
      expect(snapshotText(saved({ prescription_text: null, unit_text: null, equipment: null, bar_kg: null }), undefined, "kg", t)).toBe(snapshotText(old, undefined, "kg", t));
    });
  });
});

describe("prescriptionParts", () => {
  it("splits the amount from the load, and joins back into the same text the program page shows", () => {
    const row = line({ sets: 3, reps_min: 6, reps_max: 6, load_type: "fixed_kg", fixed_kg: 90, percent_1rm: null, rest_seconds: 120 });
    const parts = prescriptionParts(row, undefined, null, "kg", t);
    expect(parts.sets).toBe(3);
    expect(parts.target).toBe("measureValue.reps:6");
    expect(parts.amount).toBe("setsReps:3|measureValue.reps:6");
    expect(parts.detail).toEqual(["90 kg"]);
    expect(parts.rest).toBe("rest:120");
    expect(prescriptionText(row, undefined, null, "kg", t)).toBe("setsReps:3|measureValue.reps:6 · 90 kg · rest:120");
  });

  it("has no amount for a free text line, and keeps the text and the unit as the detail", () => {
    const parts = prescriptionParts(line({ sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", percent_1rm: null, prescription_text: "10 min easy bike", unit_text: "zone 2" }), undefined, null, "kg", t);
    expect(parts.sets).toBeNull();
    expect(parts.amount).toBe("");
    expect(parts.detail).toEqual(["10 min easy bike", "zone 2"]);
  });
});
