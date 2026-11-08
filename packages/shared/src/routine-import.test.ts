import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { programPlanPayload, planSlugs } from "./program";
import type { CatalogExercise, Decisions } from "./program-import-match";
import { exerciseRefs, matchExercises, resolveExercises, slugFromName } from "./program-import-match";
import { ROUTINE_FORMAT_EXAMPLE } from "./program-import-example";
import { importMessages, locateLines, MAX_IMPORT_DEPTH, nestingDepth, parseRoutineText } from "./program-import-parse";
import { buildImportPreview } from "./program-import-preview";
import type { ProgramImport } from "./program-import";
import { expandParsedImport, hasUnsafeCharacters, normalizeName, PROGRAM_IMPORT_MAX_BYTES, programImportSchema, stripUnsafeCharacters } from "./program-import";

// The canonical routine format of issue 140, part A. The fixture is made up: every number in it is fictional.

const fixtureText = readFileSync(join(import.meta.dirname, "..", "..", "..", "docs", "examples", "routine-import.example.json"), "utf8");
const fixture = JSON.parse(fixtureText) as Record<string, unknown>;
// A parsed JSON file that a test edits by path, so its shape is deliberately loose
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;
const copy = () => structuredClone(fixture) as Doc;

function parsed(): ProgramImport {
  const outcome = parseRoutineText(fixtureText, "en");
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.errors));
  return outcome.doc;
}

const catalog: CatalogExercise[] = [
  { id: "id-squat", slug: "back-squat", names: ["Back squat", "Sentadilla trasera"], own: false },
  { id: "id-hex", slug: "trap-bar-deadlift", names: ["Trap bar deadlift", "Peso muerto con barra hexagonal"], own: false },
  { id: "id-incline", slug: "incline-bench-press", names: ["Incline bench press", "Press inclinado"], own: false },
  { id: "id-pullup", slug: "pull-up", names: ["Pull-up", "Dominadas"], own: false },
  { id: "id-box", slug: "box-jump", names: ["Box jump", "Salto al cajón"], own: false },
  { id: "id-leg-press", slug: "leg-press", names: ["Leg press", "Prensa de piernas"], own: false },
];

describe("the fictional fixture", () => {
  it("is marked as fictional and holds no personal data", () => {
    expect(fixture.goal).toMatch(/made up/i);
    expect(fixtureText).not.toMatch(/oneRepMax|one_rep_max|bodyWeightKg|birth|@/i);
  });

  it("parses with 13 weeks and 7 days from Monday to Sunday", () => {
    const doc = parsed();
    expect(doc.weeks).toBe(13);
    expect(doc.sessions.map((session) => session.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(doc.weekLabels).toHaveLength(13);
  });

  it("is far below the size limit of the importer", () => {
    expect(fixtureText.length).toBeLessThan(PROGRAM_IMPORT_MAX_BYTES / 4);
  });
});

describe("expansion", () => {
  const { plan } = expandParsedImport(parsed());
  const week = (n: number) => plan.weeks[n - 1]!;
  const lineOf = (n: number, weekdayIndex: number, section: number, line: number) => week(n).workouts[weekdayIndex]!.sections[section]!.exercises[line]!;

  it("drives the main lifts with the percent of the week and the sets x reps of the week", () => {
    expect(lineOf(1, 0, 2, 0)).toMatchObject({ slug: "back-squat", sets: 5, repsMin: 5, repsMax: 5, loadType: "percent_1rm", percent1rm: 65, fixedKg: null, restSeconds: 180 });
    expect(lineOf(12, 0, 2, 0)).toMatchObject({ sets: 3, repsMin: 1, repsMax: 1, percent1rm: 87.5 });
    // The percent is relative to the 1RM of the person, so no weight in kilograms is ever computed here
  });

  it("skips a main lift in the week where its table has null (the test week)", () => {
    const names = week(13).workouts[0]!.sections.flatMap((section) => section.exercises.map((line) => line.slug));
    expect(names).not.toContain("back-squat");
  });

  it("stores free text prescriptions with no sets and reps, and no invented rest", () => {
    const bike = lineOf(1, 0, 0, 0);
    expect(bike).toMatchObject({ slug: "name:easy bike with ankle mobility", sets: null, repsMin: null, repsMax: null, prescriptionText: "10 min", restSeconds: null });
  });

  it("keeps cue, unit, equipment and the weight of the bar on the line", () => {
    expect(lineOf(1, 0, 2, 0)).toMatchObject({ notes: "Bar over the mid foot. Hips below the knees.", equipment: "Barbell", barKg: 20 });
    expect(lineOf(1, 0, 2, 1)).toMatchObject({ unitText: "per leg", perSide: true, loadRule: "per_dumbbell" });
    // The bar of the hex bar is configurable in the file
    expect(lineOf(1, 3, 2, 0)).toMatchObject({ slug: "trap-bar-deadlift", equipment: "Hex bar", barKg: 27.5 });
  });

  it("stores a load added to the body on a bodyweight exercise, only in the weeks that have it", () => {
    const dips = (n: number) => lineOf(n, 4, 1, 1);
    expect(dips(1)).toMatchObject({ loadType: "bodyweight", fixedKg: null, loadRule: "total" });
    expect(dips(3)).toMatchObject({ loadType: "fixed_kg", fixedKg: 5, loadRule: "added_to_bodyweight" });
  });

  it("stores the sled as a fixed load with the sled rule, and a text where the file says so", () => {
    expect(lineOf(1, 0, 4, 0)).toMatchObject({ slug: "sled-push", loadType: "fixed_kg", fixedKg: 80, loadRule: "sled", measure: "meters", sets: 5, repsMin: 40 });
    expect(lineOf(9, 0, 4, 0)).toMatchObject({ prescriptionText: "as available", sets: null, fixedKg: null });
  });

  it("drops the sessions and the blocks that do not apply to a week, and keeps the order", () => {
    // Weeks 8 and 9 are the holiday: no speed day and no Saturday session
    expect(week(4).workouts.map((w) => w.weekday)).toEqual([1, 2, 4, 5, 7]);
    expect(week(1).workouts.map((w) => w.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // The repeat sprints block is only in the power and peak weeks
    const labels = (n: number) => week(n).workouts[2]?.sections.map((section) => section.label);
    expect(labels(1)).not.toContain("Repeat sprints, only in build and peak");
    expect(labels(5)).toContain("Repeat sprints, only in build and peak");
    expect(week(5).workouts[2]!.sections.map((section) => section.position)).toEqual([1, 2, 3, 4, 5]);
  });

  it("carries the label, the note, the running kilometers, the core level and the phase of each week", () => {
    expect(week(1)).toMatchObject({ label: "Jan 6-12", runKm: 18, coreLevel: 1, phaseIndex: 0 });
    expect(week(4)).toMatchObject({ phaseIndex: 1, notes: expect.stringContaining("Deload") });
    expect(week(13)).toMatchObject({ phaseIndex: 5, coreLevel: null });
  });

  it("stays under the lines cap of the database", () => {
    const lines = plan.weeks.reduce((total, w) => total + w.workouts.reduce((n, d) => n + d.sections.reduce((m, s) => m + s.exercises.length, 0), 0), 0);
    expect(lines).toBeGreaterThan(500);
    expect(lines).toBeLessThanOrEqual(3000);
  });
});

describe("the schema", () => {
  const bad = (change: (doc: Doc) => void, code: RegExp) => {
    const doc = copy();
    change(doc);
    const result = programImportSchema.safeParse(doc);
    expect(result.success).toBe(false);
    if (!result.success) expect(JSON.stringify(result.error.issues)).toMatch(code);
  };

  it("needs an exercise or a name on every line", () => {
    bad((doc) => delete doc.sessions[0].sections[1].exercises[0].exercise, /line_needs_exercise/);
  });

  it("needs exactly one of progression and fixed", () => {
    bad((doc) => (doc.sessions[0].sections[2].exercises[0].fixed = { sets: 1, reps: 1 }), /line_needs_one_source/);
    bad((doc) => delete doc.sessions[0].sections[2].exercises[1].fixed, /line_needs_one_source/);
  });

  it("needs sets and reps together, or a text", () => {
    bad((doc) => (doc.sessions[0].sections[1].exercises[0].fixed = { sets: 3 }), /sets_reps_together/);
    bad((doc) => (doc.sessions[0].sections[1].exercises[0].fixed = { percent1rm: 50 }), /step_empty/);
  });

  it("allows the weight of a bar only with the total load rule", () => {
    bad((doc) => (doc.sessions[0].sections[2].exercises[1].barKg = 20), /bar_needs_total/);
    bad((doc) => (doc.sessions[0].sections[2].exercises[0].barKg = 0), /too_small|greater/i);
    bad((doc) => (doc.sessions[0].sections[2].exercises[0].barKg = 101), /too_big/);
  });

  it("refuses weeks outside the program in a session or a block", () => {
    bad((doc) => (doc.sessions[2].weeks = [1, 14]), /week_after_last/);
    bad((doc) => (doc.sessions[2].weeks = [1, 1]), /weeks_repeated/);
  });

  it("reports the lines cap on its own when the weekdays are fine", () => {
    const doc = copy();
    const many = Array.from({ length: 30 }, () => ({ name: "Filler", fixed: { text: "1 min" } }));
    doc.sessions = Array.from({ length: 7 }, (_, i) => ({ weekday: i + 1, title: `Day ${i}`, sections: Array.from({ length: 12 }, (_, s) => ({ label: `B${s}`, kind: "strength", exercises: many })) }));
    const result = programImportSchema.safeParse(doc);
    expect(result.success).toBe(false);
    if (!result.success) expect(JSON.stringify(result.error.issues)).toContain("too_many_lines");
  });

  it("keeps the files of version 1 that were valid before", () => {
    const old = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "docs", "examples", "program-import.example.json"), "utf8"));
    expect(programImportSchema.safeParse(old).success).toBe(true);
  });
});

describe("parseRoutineText", () => {
  it("accepts the fixture and the example of the prompt", () => {
    expect(parseRoutineText(fixtureText, "es").ok).toBe(true);
    const example = parseRoutineText(ROUTINE_FORMAT_EXAMPLE, "es");
    expect(example.ok).toBe(true);
  });

  it("accepts a byte order mark in front of the text", () => {
    expect(parseRoutineText(String.fromCharCode(0xfeff) + fixtureText, "en").ok).toBe(true);
  });

  it("answers with the line of the problem, in Spanish and in English", () => {
    const text = fixtureText.replace('"weeks": 13,', '"weeks": "13",');
    const line = text.split("\n").findIndex((row) => row.includes('"weeks": "13"')) + 1;
    const es = parseRoutineText(text, "es");
    const en = parseRoutineText(text, "en");
    expect(es.ok || en.ok).toBe(false);
    if (!es.ok && !en.ok) {
      expect(es.errors[0]).toMatchObject({ line, path: "weeks" });
      expect(es.errors[0]!.message).toBe("Se esperaba número");
      expect(en.errors[0]!.message).toBe("Expected a number");
    }
  });

  it("points to the line of a value deep in the file", () => {
    const text = fixtureText.replace('"kind": "strength",\n          "exercises": [\n            {\n              "exercise": "back-squat"', '"kind": "strength",\n          "exercises": [\n            {\n              "exercise": "Back Squat!"');
    const outcome = parseRoutineText(text, "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      const issue = outcome.errors.find((entry) => entry.path.endsWith("exercise"));
      expect(issue?.path).toBe("sessions[0].sections[2].exercises[0].exercise");
      expect(text.split("\n")[issue!.line! - 1]).toContain("Back Squat!");
    }
  });

  it("names the unknown field and the line it is on", () => {
    const text = fixtureText.replace('"version": 1,', '"version": 1,\n  "oneRepMaxes": 1,');
    const outcome = parseRoutineText(text, "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]).toMatchObject({ line: 3, message: "Unknown field: oneRepMaxes" });
  });

  it("explains an invalid JSON with a line and no crash", () => {
    const outcome = parseRoutineText('{\n  "version": 1,\n  "name": }', "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]).toMatchObject({ line: 3, path: "(file)" });
  });

  it("lists at most 30 problems and says how many more there are", () => {
    const doc = copy();
    doc.sessions = Array.from({ length: 14 }, (_, i) => ({ weekday: 9 + i, title: "", kind: "nope", sections: [] }));
    const outcome = parseRoutineText(JSON.stringify(doc, null, 1), "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.errors.length).toBeLessThanOrEqual(30);
      expect(outcome.truncated).toBeGreaterThan(0);
    }
  });

  it("has the same messages in Spanish and in English", () => {
    expect(Object.keys(importMessages.es).sort()).toEqual(Object.keys(importMessages.en).sort());
    for (const key of Object.keys(importMessages.es) as (keyof typeof importMessages.es)[]) {
      expect(importMessages.es[key].match(/\{\w+\}/g)?.sort()).toEqual(importMessages.en[key].match(/\{\w+\}/g)?.sort());
    }
  });

  it("reports every code that the schema can raise in both languages", () => {
    // A custom problem without a text in the dictionary would show a generic message
    const source = readFileSync(join(import.meta.dirname, "program-import.ts"), "utf8");
    const codes = source
      .split("\n")
      .filter((row) => row.includes("problem(ctx"))
      .flatMap((row) => [...row.matchAll(/"([a-z0-9_]+)", [`"]/g)].map((match) => match[1]!));
    expect(codes.length).toBeGreaterThan(15);
    for (const code of new Set(codes)) expect(Object.keys(importMessages.es), code).toContain(code);
  });
});

describe("hostile input", () => {
  it("refuses a file above the size limit without parsing it", () => {
    const huge = `{"version":1,"name":"${"x".repeat(PROGRAM_IMPORT_MAX_BYTES)}"}`;
    const outcome = parseRoutineText(huge, "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]!.message).toMatch(/limit is 200 KB/);
  });

  it("counts bytes and not characters", () => {
    // 70000 characters of three bytes each are 210000 bytes
    const outcome = parseRoutineText(`"${"€".repeat(70_000)}"`, "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]!.message).toMatch(/KB/);
  });

  it("refuses an empty file, a file that is not an object and a deeply nested file", () => {
    for (const text of ["", "   \n", "[]", "42", "null", '"text"']) expect(parseRoutineText(text, "en").ok).toBe(false);
    const deep = `${"[".repeat(10_000)}${"]".repeat(10_000)}`;
    const outcome = parseRoutineText(deep, "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]!.message).toMatch(/nested/);
    expect(nestingDepth(deep)).toBeGreaterThan(MAX_IMPORT_DEPTH);
  });

  it("does not count brackets inside strings as depth", () => {
    expect(nestingDepth('{"a":"[[[[[[[[[[[[[[[[[[[[","b":"\\"[[["}')).toBe(1);
  });

  it("refuses wrong types everywhere with a message and not a crash", () => {
    const wrong: [string, unknown][] = [
      ["name", 5],
      ["weeks", "13"],
      ["phases", {}],
      ["sessions", "all"],
      ["progressions", []],
      ["weekNotes", "note"],
    ];
    for (const [key, value] of wrong) {
      const doc = copy();
      doc[key] = value;
      const outcome = parseRoutineText(JSON.stringify(doc), "en");
      expect(outcome.ok, key).toBe(false);
    }
    const nulls = copy();
    nulls.sessions[0].sections[1].exercises[0] = null;
    expect(parseRoutineText(JSON.stringify(nulls), "en").ok).toBe(false);
  });

  it("keeps script strings as plain text, which the screens escape", () => {
    const doc = copy();
    doc.name = '<script>alert("x")</script>';
    doc.sessions[0].sections[1].exercises[0].cue = '<img src=x onerror="alert(1)">';
    const outcome = parseRoutineText(JSON.stringify(doc), "en");
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      // Stored and shown as data. Nothing in the pipeline interprets it
      const plan = expandParsedImport(outcome.doc).plan;
      expect(plan.weeks[0]!.workouts[0]!.sections[1]!.exercises[0]!.notes).toBe('<img src=x onerror="alert(1)">');
    }
  });

  it("refuses characters that cannot be stored or that hide what a line says", () => {
    for (const bad of ["nul\u0000char", "bell\u0007", "line separator", "flip‮evil", "isolate⁦x", "c1\u0085control", "bom﻿inside"]) {
      expect(hasUnsafeCharacters(bad), JSON.stringify(bad)).toBe(true);
      const doc = copy();
      doc.sessions[0].title = bad;
      const outcome = parseRoutineText(JSON.stringify(doc), "en");
      expect(outcome.ok, JSON.stringify(bad)).toBe(false);
      if (!outcome.ok) expect(outcome.errors[0]!.message).toMatch(/characters that are not accepted/);
    }
    expect(hasUnsafeCharacters("tab\tnew\nline and accents áéíóúñ ü 日本 😀")).toBe(false);
  });

  it("refuses names that touch the prototype, as table names and as references", () => {
    for (const name of ["__proto__", "constructor", "prototype"]) {
      const doc = copy();
      const table = doc.progressions;
      Object.defineProperty(table, name, { value: table.squat, enumerable: true, configurable: true, writable: true });
      expect(parseRoutineText(JSON.stringify(doc), "en").ok, name).toBe(false);
      const ref = copy();
      ref.sessions[0].sections[2].exercises[0].progression = name;
      expect(parseRoutineText(JSON.stringify(ref), "en").ok, name).toBe(false);
    }
  });

  it("does not let a __proto__ key in the file change the objects of the program", () => {
    const text = fixtureText.replace('"version": 1,', '"version": 1,\n  "__proto__": {"polluted": true},');
    expect(parseRoutineText(text, "en").ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("refuses values outside the ranges of the database", () => {
    const changes: [string, (doc: Doc) => void][] = [
      ["percent", (doc) => (doc.progressions.squat[0].percent1rm = 500)],
      ["sets", (doc) => (doc.progressions.squat[0].sets = 1000)],
      ["rest", (doc) => (doc.progressions.squat[0].restSeconds = 99999)],
      ["weekday", (doc) => (doc.sessions[0].weekday = 0)],
      ["weeks", (doc) => (doc.weeks = 61)],
      ["km", (doc) => (doc.weekRunKm[0] = 501)],
      ["label", (doc) => (doc.weekLabels[0] = "x".repeat(61))],
      ["cue", (doc) => (doc.sessions[0].sections[2].exercises[0].cue = "x".repeat(501))],
      ["text", (doc) => (doc.progressions.run[0].text = "x".repeat(121))],
    ];
    for (const [label, change] of changes) {
      const doc = copy();
      change(doc);
      expect(parseRoutineText(JSON.stringify(doc), "en").ok, label).toBe(false);
    }
  });
});

describe("locateLines", () => {
  it("finds the line of keys, values and array items", () => {
    const text = '{\n  "a": 1,\n  "b": [\n    {"c": "x"},\n    {\n      "d": true\n    }\n  ]\n}';
    const lines = locateLines(text);
    expect(lines.get("a")).toBe(2);
    expect(lines.get("b")).toBe(3);
    expect(lines.get(["b", "0", "c"].join("\u0001"))).toBe(4);
    expect(lines.get(["b", "1"].join("\u0001"))).toBe(5);
    expect(lines.get(["b", "1", "d"].join("\u0001"))).toBe(6);
  });

  it("handles escaped quotes and keys with unicode escapes", () => {
    const text = '{\n  "q\\"uote": "a \\" } ]",\n  "\\u00e9": 2\n}';
    const lines = locateLines(text);
    expect(lines.get('q"uote')).toBe(2);
    expect(lines.get("é")).toBe(3);
  });
});

describe("exercise matching", () => {
  const doc = parsed();
  const refs = exerciseRefs(doc);

  it("lists each exercise once with how it is used", () => {
    const squat = refs.find((ref) => ref.key === "back-squat");
    expect(squat).toMatchObject({ slug: "back-squat", usesPercent: true, category: "strength" });
    expect(new Set(refs.map((ref) => ref.key)).size).toBe(refs.length);
    const mobility = refs.find((ref) => ref.label === "Mobility flow");
    expect(mobility!.lines).toBeGreaterThan(1);
  });

  it("matches slugs and names without asking, ignoring case and accents", () => {
    const { matched } = matchExercises(refs, catalog);
    expect(matched.get("back-squat")).toBe("id-squat");
    expect(matched.get("name:leg press")).toBe("id-leg-press");
    const spanish = matchExercises([{ key: "name:dominadas", label: "Dominadas", slug: null, category: "strength", lines: 1, usesPercent: false }], catalog);
    expect(spanish.matched.get("name:dominadas")).toBe("id-pullup");
    const accents = matchExercises([{ key: "name:salto al cajon", label: "Salto al cajon", slug: null, category: "plyometric", lines: 1, usesPercent: false }], catalog);
    expect(accents.matched.get("name:salto al cajon")).toBe("id-box");
  });

  it("lists what is not in the library instead of inventing it, with suggestions to confirm", () => {
    const { matched, unknown } = matchExercises(refs, catalog);
    const names = unknown.map((entry) => entry.label);
    expect(names).toContain("Easy bike with ankle mobility");
    expect(names).toContain("Mobility flow");
    expect(matched.has("name:mobility flow")).toBe(false);
    // A name close to a library one is only a suggestion
    const close = matchExercises([{ key: "name:front back squat", label: "Front back squat", slug: null, category: "strength", lines: 1, usesPercent: true }], catalog);
    expect(close.matched.size).toBe(0);
    expect(close.unknown[0]!.suggestions[0]).toMatchObject({ id: "id-squat" });
  });

  it("prefers the own exercise of the person when two answer to the same name", () => {
    const withOwn: CatalogExercise[] = [...catalog, { id: "id-own", slug: "my-squat", names: ["Back squat"], own: true }];
    const { matched } = matchExercises(refs.filter((ref) => ref.label === "Back squat" || ref.slug === "back-squat"), withOwn);
    expect(matched.get("back-squat")).toBe("id-squat");
    const byName = matchExercises([{ key: "name:back squat", label: "Back squat", slug: null, category: "strength", lines: 1, usesPercent: true }], withOwn);
    expect(byName.matched.get("name:back squat")).toBe("id-own");
  });

  it("resolves a decision to use an exercise or to create one, and nothing else", () => {
    const { matched, unknown } = matchExercises(refs, catalog);
    const first = unknown[0]!;
    const second = unknown[1]!;
    const decisions: Decisions = { [first.key]: { action: "create" }, [second.key]: { action: "use", exerciseId: "id-box" } };
    const result = resolveExercises(unknown, matched, decisions, catalog);
    expect(result.newExercises.map((entry) => entry.key)).toEqual([first.key]);
    expect(result.ids.get(second.key)).toBe("id-box");
    expect(result.unresolved).toHaveLength(unknown.length - 2);
  });

  it("refuses to use an exercise the person cannot see", () => {
    const { matched, unknown } = matchExercises(refs, catalog);
    const result = resolveExercises(unknown.slice(0, 1), matched, { [unknown[0]!.key]: { action: "use", exerciseId: "someone-elses-exercise" } }, catalog);
    expect(result.unresolved).toEqual([unknown[0]!.key]);
    expect(result.ids.has(unknown[0]!.key)).toBe(false);
  });

  it("ignores decisions for keys that are not in the file and keys that are properties of every object", () => {
    const { matched, unknown } = matchExercises(refs, catalog);
    const decisions = JSON.parse('{"__proto__": {"action":"create"}, "constructor": {"action":"create"}, "nope": {"action":"create"}}') as Decisions;
    const result = resolveExercises(unknown, matched, decisions, catalog);
    expect(result.newExercises).toHaveLength(0);
    expect(result.unresolved).toHaveLength(unknown.length);
  });

  it("makes safe unique slugs for the exercises it creates", () => {
    const refsWithTwins = [
      { key: "name:mobility flow", label: "Mobility flow", slug: null, category: "mobility" as const, lines: 1, usesPercent: false, suggestions: [] },
      { key: "name:mobility-flow", label: "Mobility-flow!", slug: null, category: "mobility" as const, lines: 1, usesPercent: false, suggestions: [] },
      { key: "name:x", label: "<script>alert(1)</script>", slug: null, category: "core" as const, lines: 1, usesPercent: false, suggestions: [] },
    ];
    const decisions: Decisions = Object.fromEntries(refsWithTwins.map((ref) => [ref.key, { action: "create" as const }]));
    const taken: CatalogExercise[] = [{ id: "a", slug: "mobility-flow", names: ["Other"], own: false }];
    const { newExercises } = resolveExercises(refsWithTwins, new Map(), decisions, taken);
    expect(newExercises.map((entry) => entry.slug)).toEqual(["mobility-flow-2", "mobility-flow-3", "script-alert-1-script"]);
    expect(newExercises.every((entry) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(entry.slug))).toBe(true);
    // The name is kept as written, it is data and the screens escape it
    expect(newExercises[2]!.nameEn).toBe("<script>alert(1)</script>");
  });

  it("makes slugs and normal names", () => {
    expect(slugFromName("Peso muerto rumano (RDL)")).toBe("peso-muerto-rumano-rdl");
    expect(slugFromName("!!!")).toBe("exercise");
    expect(normalizeName("  Bíceps  Femoral!! ")).toBe("biceps femoral");
  });
});

describe("the preview", () => {
  const doc = parsed();
  const refs = exerciseRefs(doc);
  const { matched, unknown } = matchExercises(refs, catalog);

  it("counts what will be created", () => {
    const preview = buildImportPreview(doc, { refs, creating: new Set(), ids: matched, withOneRepMax: new Set() });
    expect(preview.weeks).toBe(13);
    expect(preview.phases).toHaveLength(6);
    expect(preview.sessions).toHaveLength(7);
    expect(preview.totals.sessions).toBe(13 * 7 - 4);
    expect(preview.totals.lines).toBeGreaterThan(500);
    expect(preview.sessions[0]!.blocks.map((block) => block.label)[0]).toBe("Warm up, 10 min");
  });

  it("warns about a missing 1RM for each exercise with a percent, and not when it is recorded", () => {
    const without = buildImportPreview(doc, { refs, creating: new Set(), ids: matched, withOneRepMax: new Set() });
    const warning = without.warnings.find((entry) => entry.code === "missing_one_rep_max");
    expect(warning).toMatchObject({ names: expect.arrayContaining(["back-squat", "trap-bar-deadlift"]) });
    const withMax = buildImportPreview(doc, { refs, creating: new Set(), ids: matched, withOneRepMax: new Set(["id-squat", "id-hex", "id-incline"]) });
    expect(withMax.warnings.find((entry) => entry.code === "missing_one_rep_max")).toBeUndefined();
  });

  it("warns about lines without sets and about the exercises that will be created", () => {
    const creating = new Set(unknown.slice(0, 3).map((entry) => entry.key));
    const preview = buildImportPreview(doc, { refs, creating, ids: matched, withOneRepMax: new Set(["id-squat", "id-hex", "id-incline"]) });
    expect(preview.warnings).toContainEqual({ code: "new_exercises", count: 3 });
    expect(preview.warnings.find((entry) => entry.code === "text_only_lines")).toBeDefined();
  });
});

describe("the payload", () => {
  it("sends the new keys only when there is something to send, and creates exercises with their own key", () => {
    const doc = parsed();
    const { plan } = expandParsedImport(doc);
    const refs = exerciseRefs(doc);
    const { matched, unknown } = matchExercises(refs, catalog);
    const decisions: Decisions = Object.fromEntries(unknown.map((entry) => [entry.key, { action: "create" as const }]));
    const resolution = resolveExercises(unknown, matched, decisions, catalog);
    expect(resolution.unresolved).toHaveLength(0);

    const payload = programPlanPayload(plan, resolution.ids, resolution.newExercises);
    expect(payload.new_exercises!.length).toBe(unknown.length);
    const lines = payload.weeks.flatMap((week) => week.workouts.flatMap((w) => w.sections.flatMap((s) => s.exercises)));
    expect(lines.every((line) => (line.exercise_id === undefined) !== (line.new_exercise_key === undefined))).toBe(true);
    expect(payload.weeks[0]).toMatchObject({ label: "Jan 6-12", run_km: 18, core_level: 1 });
    expect(payload.weeks[0]!.workouts[0]!.sections[2]!.exercises[0]).toMatchObject({ exercise_id: "id-squat", bar_kg: 20, notes: expect.any(String) });
    // No key of the owner, the origin or the status can come from the file
    expect(JSON.stringify(payload)).not.toMatch(/user_id|origin|created_by|"status"/);
    expect(planSlugs(plan).every((key) => resolution.ids.has(key) || resolution.newExercises.some((entry) => entry.key === key))).toBe(true);
  });

  it("refuses a plan that points to an exercise nobody resolved", () => {
    const { plan } = expandParsedImport(parsed());
    expect(() => programPlanPayload(plan, new Map())).toThrow(/missing exercise/);
  });

  it("refuses new exercises with a bad slug or too many", () => {
    const { plan } = expandParsedImport(parsed());
    expect(() => programPlanPayload(plan, new Map(), [{ key: "k", slug: "Bad Slug", category: "core", nameEs: "x", nameEn: "x" }])).toThrow();
    const many = Array.from({ length: 201 }, (_, i) => ({ key: `k${i}`, slug: `s${i}`, category: "core" as const, nameEs: "x", nameEn: "x" }));
    expect(() => programPlanPayload(plan, new Map(), many)).toThrow();
  });
});

describe("review fixes", () => {
  const outcomeOf = (change: (doc: Doc) => void) => {
    const doc = copy();
    change(doc);
    return parseRoutineText(JSON.stringify(doc), "en");
  };

  it("keeps the sets and the text of a step together in the plan", () => {
    const outcome = outcomeOf((doc) => (doc.sessions[0].sections[2].exercises[1].fixed = { sets: 3, reps: 5, rpe: 8, text: "heavy single at the end" }));
    if (!outcome.ok) throw new Error("must parse");
    const line = expandParsedImport(outcome.doc).plan.weeks[0]!.workouts[0]!.sections[2]!.exercises[1]!;
    expect(line).toMatchObject({ sets: 3, repsMin: 5, prescriptionText: "heavy single at the end" });
  });

  it("refuses barKg on a bodyweight line and with another load rule", () => {
    expect(outcomeOf((doc) => Object.assign(doc.sessions[0].sections[1].exercises[0], { loadType: "bodyweight", barKg: 20 })).ok).toBe(false);
    expect(outcomeOf((doc) => Object.assign(doc.sessions[0].sections[2].exercises[1], { barKg: 20 })).ok).toBe(false);
    expect(outcomeOf((doc) => Object.assign(doc.sessions[0].sections[2].exercises[0], { barKg: 25 })).ok).toBe(true);
  });

  it("refuses a name that has no letters or numbers", () => {
    for (const name of ["!!!", "   -- ", "***", "\t"]) {
      const outcome = outcomeOf((doc) => (doc.sessions[0].sections[0].exercises[0].name = name));
      expect(outcome.ok, name).toBe(false);
      if (!outcome.ok) expect(outcome.errors.map((issue) => issue.message)).toEqual(expect.arrayContaining([expect.stringMatching(/needs letters or numbers|At least 1/)]));
    }
    const named = outcomeOf((doc) => (doc.sessions[0].sections[0].exercises[0].name = "!!!"));
    if (!named.ok) expect(named.errors.some((issue) => issue.message === "The name needs letters or numbers")).toBe(true);
  });

  it("refuses the invisible characters and lone surrogates", () => {
    const cases = ["a‎b", "a‏b", "a؜b", "a​b", "a‌b", "a‍b", "a⁠b", "lone\ud800high", "lone\udc00low", "end\ud83d"];
    for (const value of cases) {
      expect(hasUnsafeCharacters(value), JSON.stringify(value)).toBe(true);
      expect(outcomeOf((doc) => (doc.sessions[0].title = value)).ok, JSON.stringify(value)).toBe(false);
    }
    expect(hasUnsafeCharacters("emoji 😀 and é and 日本")).toBe(false);
  });

  it("strips them from what is shown in a message or a place", () => {
    expect(stripUnsafeCharacters("a‮b​c\ud800d‎")).toBe("abcd");
    expect(stripUnsafeCharacters("tab\tline\nok 😀")).toBe("tab\tline\nok 😀");
    const outcome = parseRoutineText(JSON.stringify({ version: 1, ["x‮y​"]: 1 }), "en");
    if (outcome.ok) throw new Error("must fail");
    expect(outcome.errors.every((issue) => !new RegExp("[\u202e\u200b]").test(`${issue.path}${issue.message}`))).toBe(true);
    expect(outcome.errors.map((issue) => issue.message)).toContain("Unknown field: xy");
  });
});
