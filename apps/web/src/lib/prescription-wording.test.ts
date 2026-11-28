import type { PrescriptionSnapshot } from "@gym/shared";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import type { LineRow } from "./program-data";
import { prescriptionText, snapshotParts, snapshotText, type Translate } from "./prescription";

// The real es and en messages, so the wording of a plank, a sprint, a carry and a split squat is checked as written.

const line = (overrides: Partial<LineRow>): LineRow => ({
  id: "00000000-0000-4000-8000-000000000001",
  exercise_id: "00000000-0000-4000-8000-000000000002",
  position: 1,
  sets: 3,
  reps_min: 5,
  reps_max: 5,
  measure: "reps",
  per_side: false,
  load_rule: "total",
  load_type: "bodyweight",
  percent_1rm: null,
  fixed_kg: null,
  target_rpe: null,
  rest_seconds: null,
  tempo: null,
  notes: null,
  ...overrides,
});

const say = (locale: "en" | "es"): Translate => {
  const translator = createTranslator({ locale, messages: locale === "en" ? en : es, namespace: "Programs" });
  return (key, values) => (translator as unknown as (k: string, v?: Record<string, string | number>) => string)(key, values);
};

describe("wording of measured lines", () => {
  it("reads a 60 second plank", () => {
    const plank = line({ measure: "seconds", reps_min: 60, reps_max: 60, rest_seconds: 45 });
    expect(prescriptionText(plank, undefined, null, "kg", say("en"))).toBe("3 sets of 60 s · bodyweight · rest 45 s");
    expect(prescriptionText(plank, undefined, null, "kg", say("es"))).toBe("3 series de 60 s · peso corporal · descanso 45 s");
  });

  it("reads a 6x40 m sprint", () => {
    const sprint = line({ sets: 6, measure: "meters", reps_min: 40, reps_max: 40, rest_seconds: 120 });
    expect(prescriptionText(sprint, undefined, null, "kg", say("en"))).toBe("6 sets of 40 m · bodyweight · rest 120 s");
    expect(prescriptionText(sprint, undefined, null, "kg", say("es"))).toBe("6 series de 40 m · peso corporal · descanso 120 s");
  });

  it("reads a farmer walk with the load as a sum", () => {
    const walk = line({ load_type: "fixed_kg", fixed_kg: 40, sets: 4, measure: "meters", reps_min: 30, reps_max: 30, load_rule: "combined" });
    expect(prescriptionText(walk, undefined, null, "kg", say("en"))).toBe("4 sets of 30 m · 40 kg (both dumbbells added)");
    expect(prescriptionText(walk, undefined, null, "kg", say("es"))).toBe("4 series de 30 m · 40 kg (suma de ambas mancuernas)");
  });

  it("reads a split squat per side", () => {
    const squat = line({ load_type: "rpe", target_rpe: 7, reps_min: 8, reps_max: 10, per_side: true, load_rule: "per_dumbbell" });
    expect(prescriptionText(squat, undefined, null, "kg", say("en"))).toBe("3 sets of 8-10 each side · effort 7 (per dumbbell)");
    expect(prescriptionText(squat, undefined, null, "kg", say("es"))).toBe("3 series de 8-10 por lado · esfuerzo 7 (por mancuerna)");
  });
});

describe("a line with no weight given (issue 315)", () => {
  const press = { equipment: "machine" };
  const deadlift = { equipment: "barbell", default_bar_id: "00000000-0000-4000-8000-000000000003" };
  const pullUp = { equipment: "bodyweight", default_load_rule: "added_to_bodyweight" };
  const saved = (overrides: Partial<LineRow> = {}): PrescriptionSnapshot => ({
    ...line(overrides),
    workout_exercise_id: "00000000-0000-4000-8000-000000000001",
    line_order: 1,
    one_rep_max_kg: null,
    prescribed_load_kg: null,
  });

  it.each([["en", "3 sets of 5 · rest 90 s"], ["es", "3 series de 5 · descanso 90 s"]] as const)("shows no load on an externally loaded exercise, live and saved (%s)", (locale, expected) => {
    for (const exercise of [press, deadlift]) {
      expect(prescriptionText(line({ rest_seconds: 90 }), exercise, null, "kg", say(locale))).toBe(expected);
      expect(snapshotParts(saved(), exercise, "kg", say(locale)).detail).toEqual([]);
      expect(snapshotText(saved(), exercise, "kg", say(locale))).not.toMatch(/bodyweight|peso corporal/);
    }
  });

  it.each([["en", "3 sets of 5 · bodyweight"], ["es", "3 series de 5 · peso corporal"]] as const)("reads a bodyweight exercise as before (%s)", (locale, expected) => {
    expect(prescriptionText(line({}), pullUp, null, "kg", say(locale))).toBe(expected);
    expect(snapshotText(saved(), pullUp, "kg", say(locale))).toBe(expected);
  });

  it.each([
    ["per_dumbbell", "per dumbbell", "por mancuerna"],
    ["combined", "both dumbbells added", "suma de ambas mancuernas"],
    ["sled", "sled load", "carga del trineo"],
  ] as const)("shows no load but keeps the rule %s, live and saved, in both languages", (load_rule, english, spanish) => {
    for (const [locale, expected] of [["en", `3 sets of 5 · ${english}`], ["es", `3 series de 5 · ${spanish}`]] as const) {
      // The rule of the line is enough, with or without exercise data
      for (const exercise of [undefined, press]) expect(prescriptionText(line({ load_rule }), exercise, null, "kg", say(locale))).toBe(expected);
      expect(snapshotText(saved({ load_rule }), press, "kg", say(locale))).toBe(expected);
    }
  });

  it("keeps a given load and a load added to the body", () => {
    expect(prescriptionText(line({ load_type: "fixed_kg", fixed_kg: 100 }), press, null, "kg", say("en"))).toBe("3 sets of 5 · 100 kg");
    expect(prescriptionText(line({ load_rule: "added_to_bodyweight" }), press, null, "kg", say("en"))).toBe("3 sets of 5 · bodyweight (added to body weight)");
  });
});
