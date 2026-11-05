import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import type { LineRow } from "./program-data";
import { prescriptionText, type Translate } from "./prescription";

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
    expect(prescriptionText(plank, null, "kg", say("en"))).toBe("3 sets of 60 s · bodyweight · rest 45 s");
    expect(prescriptionText(plank, null, "kg", say("es"))).toBe("3 series de 60 s · peso corporal · descanso 45 s");
  });

  it("reads a 6x40 m sprint", () => {
    const sprint = line({ sets: 6, measure: "meters", reps_min: 40, reps_max: 40, rest_seconds: 120 });
    expect(prescriptionText(sprint, null, "kg", say("en"))).toBe("6 sets of 40 m · bodyweight · rest 120 s");
    expect(prescriptionText(sprint, null, "kg", say("es"))).toBe("6 series de 40 m · peso corporal · descanso 120 s");
  });

  it("reads a farmer walk with the load as a sum", () => {
    const walk = line({ load_type: "fixed_kg", fixed_kg: 40, sets: 4, measure: "meters", reps_min: 30, reps_max: 30, load_rule: "combined" });
    expect(prescriptionText(walk, null, "kg", say("en"))).toBe("4 sets of 30 m · 40 kg (both dumbbells added)");
    expect(prescriptionText(walk, null, "kg", say("es"))).toBe("4 series de 30 m · 40 kg (suma de ambas mancuernas)");
  });

  it("reads a split squat per side", () => {
    const squat = line({ load_type: "rpe", target_rpe: 7, reps_min: 8, reps_max: 10, per_side: true, load_rule: "per_dumbbell" });
    expect(prescriptionText(squat, null, "kg", say("en"))).toBe("3 sets of 8-10 each side · effort 7 (per dumbbell)");
    expect(prescriptionText(squat, null, "kg", say("es"))).toBe("3 series de 8-10 por lado · esfuerzo 7 (por mancuerna)");
  });
});
