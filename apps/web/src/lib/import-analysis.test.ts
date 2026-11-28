import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import { analyzeImport, previewLineRow } from "./import-analysis";
import type { CatalogEntry } from "./import-catalog";
import { catalogName, toCatalog } from "./import-catalog";
import { equipmentText, prescriptionText, type Translate } from "./prescription";

const fixtureText = readFileSync(join(import.meta.dirname, "..", "..", "..", "..", "docs", "examples", "routine-import.example.json"), "utf8");

const user = "00000000-0000-4000-8000-0000000000a1";
const entry = (n: number, slug: string, en: string, es: string, createdBy: string | null = null) => ({
  id: `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`,
  slug,
  created_by: createdBy,
  exercise_translations: [{ locale: "en", name: en }, { locale: "es", name: es }],
});
const catalog: CatalogEntry[] = toCatalog(
  [
    entry(1, "back-squat", "Back squat", "Sentadilla trasera"),
    entry(2, "trap-bar-deadlift", "Trap bar deadlift", "Peso muerto con barra hexagonal"),
    entry(3, "incline-bench-press", "Incline bench press", "Press inclinado"),
    entry(4, "pull-up", "Pull-up", "Dominada"),
    entry(5, "box-jump", "Box jump", "Salto al cajon"),
    entry(6, "sled-push", "Sled push", "Empuje de trineo"),
    entry(7, "leg-press", "Leg press", "Prensa de piernas", user),
  ],
  user,
);

const say = (locale: "en" | "es"): Translate => {
  const translator = createTranslator({ locale, messages: locale === "en" ? en : es, namespace: "Programs" });
  return (key, values) => (translator as unknown as (k: string, v?: Record<string, string | number>) => string)(key, values);
};

describe("the library as the importer sees it", () => {
  it("keeps the names in both languages and marks the own exercises", () => {
    expect(catalog.find((item) => item.slug === "leg-press")).toMatchObject({ own: true });
    expect(catalog.find((item) => item.slug === "back-squat")).toMatchObject({ own: false, labels: { en: "Back squat", es: "Sentadilla trasera" } });
    expect(catalogName(catalog[0]!, "es")).toBe("Sentadilla trasera");
    expect(catalogName({ slug: "x", labels: { en: "Only English" } }, "es")).toBe("Only English");
    expect(catalogName({ slug: "x", labels: {} }, "en")).toBe("x");
  });

  it("refuses rows that are not rows of the library", () => {
    expect(() => toCatalog([{ id: "nope" }], user)).toThrow();
  });
});

describe("analyzeImport", () => {
  it("reports the problems of a file with the line, and nothing else", () => {
    const analysis = analyzeImport("{\n  \"version\": 2\n}", "es", catalog, {}, new Set());
    expect(analysis.ok).toBe(false);
    if (!analysis.ok) expect(analysis.errors).toContainEqual(expect.objectContaining({ line: 2, path: "version" }));
  });

  it("matches what it can and lists the rest for the person to answer", () => {
    const analysis = analyzeImport(fixtureText, "en", catalog, {}, new Set());
    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;
    expect(analysis.matched.get("back-squat")).toBe(catalog[0]!.id);
    expect(analysis.matched.get("name:leg press")).toBe(catalog[6]!.id);
    expect(analysis.unknown.length).toBeGreaterThan(20);
    expect(analysis.resolution.unresolved).toHaveLength(analysis.unknown.length);
    // Nothing is created without an answer
    expect(analysis.resolution.newExercises).toEqual([]);
    expect(analysis.preview.totals.lines).toBeGreaterThan(500);
  });

  it("applies the answers of the person", () => {
    const first = analyzeImport(fixtureText, "en", catalog, {}, new Set());
    if (!first.ok) throw new Error("must parse");
    const decisions = Object.fromEntries(first.unknown.map((item) => [item.key, { action: "create" as const }]));
    const answered = analyzeImport(fixtureText, "en", catalog, decisions, new Set());
    if (!answered.ok) throw new Error("must parse");
    expect(answered.resolution.unresolved).toEqual([]);
    expect(answered.resolution.newExercises).toHaveLength(first.unknown.length);
    expect(answered.preview.warnings).toContainEqual({ code: "new_exercises", count: first.unknown.length });
  });

  it("warns about the exercises with a percent and no recorded 1RM, and stops warning once it is recorded", () => {
    const without = analyzeImport(fixtureText, "en", catalog, {}, new Set());
    const withMax = analyzeImport(fixtureText, "en", catalog, {}, new Set([catalog[0]!.id, catalog[1]!.id, catalog[2]!.id]));
    if (!without.ok || !withMax.ok) throw new Error("must parse");
    expect(without.preview.warnings.find((warning) => warning.code === "missing_one_rep_max")).toMatchObject({ names: ["back-squat", "trap-bar-deadlift", "incline-bench-press"] });
    expect(withMax.preview.warnings.find((warning) => warning.code === "missing_one_rep_max")).toBeUndefined();
  });
});

describe("the defaults of the library in an import (ADR 0028)", () => {
  const withDefaults = toCatalog(
    [
      { ...entry(1, "plank", "Plank", "Plancha"), default_measure: "seconds", default_load_rule: "total" },
      { ...entry(2, "farmer-walk", "Farmer walk", "Paseo del granjero"), default_measure: "meters", default_load_rule: "combined" },
      { ...entry(3, "back-squat", "Back squat", "Sentadilla trasera"), default_measure: "not-a-measure", default_load_rule: null },
    ],
    user,
  );
  const text = (lines: object[]) =>
    JSON.stringify({
      version: 1,
      name: "D",
      weeks: 1,
      phases: [],
      progressions: { p: [{ sets: 3, reps: 30, rpe: 7 }] },
      sessions: [{ weekday: 1, title: "Day", kind: "gym", sections: [{ label: "Main", kind: "strength", exercises: lines }] }],
    });
  const planned = (lines: object[]) => {
    const analysis = analyzeImport(text(lines), "en", withDefaults, {}, new Set());
    if (!analysis.ok) throw new Error(JSON.stringify(analysis.errors));
    return analysis.plan.weeks[0]!.workouts[0]!.sections[0]!.exercises;
  };

  it("reads the default measure and load rule of each library exercise and drops a value that is not on the lists", () => {
    expect(withDefaults.map((item) => item.defaults)).toEqual([
      { measure: "seconds", loadRule: "total" },
      { measure: "meters", loadRule: "combined" },
      { measure: null, loadRule: null },
    ]);
  });

  it("starts a line the file does not say from the matched exercise, and keeps reps and total without a default", () => {
    const lines = planned([
      { exercise: "plank", loadType: "rpe", progression: "p" },
      { exercise: "farmer-walk", loadType: "rpe", progression: "p" },
      { exercise: "back-squat", loadType: "rpe", progression: "p" },
    ]);
    expect(lines.map((item) => [item.measure, item.loadRule])).toEqual([["seconds", "total"], ["meters", "combined"], ["reps", "total"]]);
  });

  it("never overrides what the file says", () => {
    const [line] = planned([{ exercise: "farmer-walk", loadType: "rpe", measure: "reps", loadRule: "total", progression: "p" }]);
    expect([line!.measure, line!.loadRule]).toEqual(["reps", "total"]);
  });
});

describe("how a line of the preview reads", () => {
  const analysis = analyzeImport(fixtureText, "en", catalog, {}, new Set());
  if (!analysis.ok) throw new Error("must parse");
  const week = (n: number) => analysis.plan.weeks[n - 1]!;
  const line = (n: number, day: number, section: number, index: number) => previewLineRow(week(n).workouts[day]!.sections[section]!.exercises[index]!, "id");

  it("shows the main lift of the week with its load, from the recorded 1RM", () => {
    expect(prescriptionText(line(1, 0, 2, 0), undefined, 140, "kg", say("en"))).toBe("5 sets of 5 · 65% of 1RM, 90 kg · rest 180 s");
    expect(prescriptionText(line(1, 0, 2, 0), undefined, 140, "kg", say("es"))).toBe("5 series de 5 · 65% del 1RM, 90 kg · descanso 180 s");
    expect(prescriptionText(line(12, 0, 2, 0), undefined, null, "kg", say("en"))).toBe("3 sets of 1 · 87.5% of 1RM, record your 1RM to see the weight · rest 240 s");
  });

  it("shows a free text line as the person wrote it, with no sets and no 'bodyweight'", () => {
    expect(prescriptionText(line(1, 0, 0, 0), undefined, null, "kg", say("en"))).toBe("10 min");
    expect(prescriptionText(line(1, 5, 1, 0), undefined, null, "kg", say("es"))).toBe("Long run, zone 2, 10 km");
  });

  it("shows the unit, the equipment and the weight of the bar", () => {
    expect(prescriptionText(line(1, 0, 2, 1), undefined, null, "kg", say("en"))).toBe("3 sets of 6-8 each side · effort 8 (per dumbbell) · per leg");
    expect(equipmentText(line(1, 3, 2, 0), "kg", say("en"))).toBe("Hex bar · bar 27.5 kg, the load is the total with the bar");
    expect(equipmentText(line(1, 3, 2, 0), "lb", say("es"))).toBe("Hex bar · barra de 60.63 lb, la carga es el total con la barra");
    expect(equipmentText(line(1, 0, 3, 0), "kg", say("en"))).toBe("");
  });

  it("shows a load added to the body in the weeks that have it", () => {
    expect(prescriptionText(line(1, 4, 1, 1), undefined, null, "kg", say("en"))).toBe("4 sets of 5-8 · bodyweight · extra load on a belt");
    expect(prescriptionText(line(3, 4, 1, 1), undefined, null, "kg", say("en"))).toBe("4 sets of 5-8 · 5 kg (added to body weight) · extra load on a belt");
  });

  it("shows the sled with the plates and the rule", () => {
    expect(prescriptionText(line(1, 0, 4, 0), undefined, null, "kg", say("en"))).toBe("5 sets of 40 m · 80 kg (sled load) · plates only, without the empty sled · rest 120 s");
    expect(prescriptionText(line(9, 0, 4, 0), undefined, null, "kg", say("en"))).toBe("as available · plates only, without the empty sled");
  });
});
