import { describe, expect, it } from "vitest";
import {
  defaultsForKeys,
  expandParsedImport,
  parseRoutineText,
  ownExerciseInputSchema,
  prepareImport,
  readExerciseDefaults,
  resolveLineDefaults,
  type CatalogExercise,
  type ExerciseDefaultValues,
} from "./index";

const base = { nameEs: "Plancha", nameEn: "Plank", descriptionEs: "", descriptionEn: "", category: "core", equipment: "" };

describe("resolveLineDefaults", () => {
  const plank: ExerciseDefaultValues = { measure: "seconds", loadRule: "per_dumbbell" };

  it("falls back to reps and total with no default", () => {
    expect(resolveLineDefaults({ loadType: "bodyweight" }, undefined)).toEqual({ measure: "reps", loadRule: "total" });
    expect(resolveLineDefaults({ loadType: "rpe" }, { measure: null, loadRule: null })).toEqual({ measure: "reps", loadRule: "total" });
  });

  it("fills only what was not said", () => {
    expect(resolveLineDefaults({ loadType: "rpe" }, plank)).toEqual({ measure: "seconds", loadRule: "per_dumbbell" });
    expect(resolveLineDefaults({ loadType: "rpe", measure: "reps" }, plank)).toEqual({ measure: "reps", loadRule: "per_dumbbell" });
    expect(resolveLineDefaults({ loadType: "rpe", loadRule: "total" }, plank)).toEqual({ measure: "seconds", loadRule: "total" });
    expect(resolveLineDefaults({ loadType: "rpe", measure: "meters", loadRule: "sled" }, plank)).toEqual({ measure: "meters", loadRule: "sled" });
  });

  it("reads a weight of the bar as the total and never lets a default override it", () => {
    expect(resolveLineDefaults({ loadType: "fixed_kg", hasBarKg: true }, plank).loadRule).toBe("total");
  });

  it("takes added to body weight from a default only when a weight is added to the body", () => {
    const pullUp: ExerciseDefaultValues = { measure: "reps", loadRule: "added_to_bodyweight" };
    expect(resolveLineDefaults({ loadType: "bodyweight" }, pullUp).loadRule).toBe("total");
    expect(resolveLineDefaults({ loadType: "rpe" }, pullUp).loadRule).toBe("total");
    expect(resolveLineDefaults({ loadType: "fixed_kg" }, pullUp).loadRule).toBe("added_to_bodyweight");
  });
});

describe("readExerciseDefaults", () => {
  it("keeps valid values and drops anything else to null", () => {
    expect(readExerciseDefaults({ default_measure: "seconds", default_load_rule: "sled" })).toEqual({ measure: "seconds", loadRule: "sled" });
    expect(readExerciseDefaults({ default_measure: "minutes", default_load_rule: 3 })).toEqual({ measure: null, loadRule: null });
    expect(readExerciseDefaults({})).toEqual({ measure: null, loadRule: null });
  });
});

describe("the form of an own exercise", () => {
  it("accepts no default at all, which is how old forms send it", () => {
    const parsed = ownExerciseInputSchema.parse(base);
    expect(parsed.defaultMeasure).toBeNull();
    expect(parsed.defaultLoadRule).toBeNull();
  });

  it("accepts a value of each list and turns empty into null", () => {
    expect(ownExerciseInputSchema.parse({ ...base, defaultMeasure: "seconds", defaultLoadRule: "combined" })).toMatchObject({ defaultMeasure: "seconds", defaultLoadRule: "combined" });
    expect(ownExerciseInputSchema.parse({ ...base, defaultMeasure: "", defaultLoadRule: "" })).toMatchObject({ defaultMeasure: null, defaultLoadRule: null });
  });

  it("refuses a value outside the lists", () => {
    expect(ownExerciseInputSchema.safeParse({ ...base, defaultMeasure: "minutes" }).success).toBe(false);
    expect(ownExerciseInputSchema.safeParse({ ...base, defaultLoadRule: "heavy" }).success).toBe(false);
  });
});

// A made up routine with one line
const file = (line: Record<string, unknown>) =>
  JSON.stringify({
    version: 1,
    name: "Defaults",
    weeks: 1,
    phases: [],
    progressions: { p: [{ sets: 3, reps: 30, rpe: 7 }] },
    sessions: [{ weekday: 1, title: "Day", kind: "gym", sections: [{ label: "Main", kind: "strength", exercises: [line] }] }],
  });

const ids = { plank: "00000000-0000-4000-8000-000000000001", carry: "00000000-0000-4000-8000-000000000002", plain: "00000000-0000-4000-8000-000000000003" };
const catalog: CatalogExercise[] = [
  { id: ids.plank, slug: "plank", names: ["Plank"], own: false, defaults: { measure: "seconds", loadRule: "total" } },
  { id: ids.carry, slug: "carry", names: ["Carry"], own: false, defaults: { measure: "meters", loadRule: "combined" } },
  { id: ids.plain, slug: "plain", names: ["Plain"], own: true },
];

function lineOf(line: Record<string, unknown>) {
  const prepared = prepareImport(file(line), "en", catalog, {});
  if (!prepared.ok) throw new Error(JSON.stringify(prepared));
  return JSON.parse(JSON.stringify(prepared.payload)).weeks[0].workouts[0].sections[0].exercises[0] as Record<string, unknown>;
}

describe("the importer and the defaults of the library", () => {
  it("keeps the old result when the exercise has no default", () => {
    const line = lineOf({ exercise: "plain", loadType: "bodyweight", progression: "p" });
    expect(line.measure).toBe("reps");
    expect(line.load_rule).toBe("total");
  });

  it("starts a line the file does not say from the default of the matched exercise", () => {
    expect(lineOf({ exercise: "plank", loadType: "bodyweight", progression: "p" }).measure).toBe("seconds");
    const carry = lineOf({ exercise: "carry", loadType: "rpe", progression: "p" });
    expect(carry.measure).toBe("meters");
    expect(carry.load_rule).toBe("combined");
  });

  it("never replaces what the file says", () => {
    const line = lineOf({ exercise: "carry", loadType: "rpe", measure: "reps", loadRule: "total", progression: "p" });
    expect(line.measure).toBe("reps");
    expect(line.load_rule).toBe("total");
  });

  it("a weight of the bar keeps the total even when the exercise default says otherwise", () => {
    const line = lineOf({ exercise: "carry", loadType: "rpe", barKg: 20, progression: "p" });
    expect(line.load_rule).toBe("total");
    expect(line.measure).toBe("meters");
  });

  it("builds the defaults only for keys that resolved to an exercise that has them", () => {
    const map = defaultsForKeys(new Map([["plank", ids.plank], ["plain", ids.plain], ["ghost", "00000000-0000-4000-8000-0000000000ff"]]), catalog);
    expect([...map.keys()]).toEqual(["plank"]);
  });

  it("marks a line when the measure or the load rule came from the default and not from the file, and keeps the mark out of the saved payload", () => {
    const parsed = parseRoutineText(file({ exercise: "carry", loadType: "rpe", progression: "p" }), "en");
    if (!parsed.ok) throw new Error("must parse");
    const defaults = defaultsForKeys(new Map([["carry", ids.carry]]), catalog);
    const planned = (doc: typeof parsed.doc) => expandParsedImport(doc, defaults).plan.weeks[0]!.workouts[0]!.sections[0]!.exercises[0]!;
    expect(planned(parsed.doc).fromDefault).toEqual({ measure: true, loadRule: true });
    expect(expandParsedImport(parsed.doc).plan.weeks[0]!.workouts[0]!.sections[0]!.exercises[0]!.fromDefault).toBeUndefined();
    // Said by the file: no mark. The usual reps and total: no mark either
    const said = parseRoutineText(file({ exercise: "carry", loadType: "rpe", measure: "meters", loadRule: "combined", progression: "p" }), "en");
    if (!said.ok) throw new Error("must parse");
    expect(planned(said.doc).fromDefault).toBeUndefined();
    expect(JSON.stringify(prepareImport(file({ exercise: "carry", loadType: "rpe", progression: "p" }), "en", catalog, {}))).not.toContain("fromDefault");
  });

  it("refuses 300 reps with no measure and tells how to write time or distance, in both languages", () => {
    const text = JSON.stringify(JSON.parse(file({ exercise: "plank", loadType: "bodyweight", progression: "p" })), null, 2).replace('"reps": 30,', '"reps": 300,');
    for (const [locale, hint] of [["en", "write measure: seconds or meters"], ["es", "escribe measure: seconds o meters"]] as const) {
      const parsed = parseRoutineText(text, locale);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.errors.map((e) => e.message).join(" ")).toContain(hint);
    }
  });
});
