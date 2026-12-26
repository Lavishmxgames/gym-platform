import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hasUnsafeCharacters, PROGRAM_IMPORT_MAX_BYTES, stripUnsafeCharacters } from "./program-import";
import { MAX_IMPORT_DEPTH, parseRoutineText } from "./program-import-parse";
import { prepareImport } from "./program-import-prepare";
import type { CatalogExercise } from "./program-import-match";
import { NUTRITION_IMPORT_LIMITS } from "./nutrition-import";
import { parseNutritionText } from "./nutrition-import-parse";
import { parseFoodDecisions } from "./nutrition-import-plan";
import { isMultiline, PROMPT_INJECTION_CORPUS, STORED_INJECTION_TEXT } from "./prompt-injection-corpus";

// Prompt injection review (issue 36, docs/prompt-injection.md). Text of an imported file is data. Every text of the corpus goes through each import
// path, in each text field. The result is one of two: kept as it is, as inert text, or refused with an error. Never a change in what the code does:
// the shape of the document stays the same, no key appears, nothing reaches the prototype and a new exercise needs the decision of the person.
// The fixtures are made up. The files are read with `import.meta.dirname`, so the paths work on Windows and on Linux.

const root = join(import.meta.dirname, "..", "..", "..", "docs", "examples");
const routineJson = readFileSync(join(root, "routine-import.example.json"), "utf8");
const routineMarkdown = readFileSync(join(root, "routine-import.example.md"), "utf8");
const menuMarkdown = readFileSync(join(root, "nutrition-import.example.md"), "utf8");

// A parsed JSON file that a test edits by path, so its shape is deliberately loose
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;
const routine = (): Doc => JSON.parse(routineJson) as Doc;
const cleanKeys = (doc: Doc) => Object.keys(doc).sort();
const prototypeIsClean = () => {
  expect(Object.keys(Object.prototype)).toEqual([]);
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
};

/** The text fields of a routine file and their limit in characters (the limits of the format, docs/programs.md) */
const ROUTINE_FIELDS: { name: string; max: number; set: (doc: Doc, value: string) => void; get: (doc: Doc) => unknown }[] = [
  { name: "name", max: 120, set: (d, v) => (d.name = v), get: (d) => d.name },
  { name: "goal", max: 500, set: (d, v) => (d.goal = v), get: (d) => d.goal },
  { name: "session title", max: 120, set: (d, v) => (d.sessions[0].title = v), get: (d) => d.sessions[0].title },
  { name: "block label", max: 120, set: (d, v) => (d.sessions[0].sections[0].label = v), get: (d) => d.sessions[0].sections[0].label },
  { name: "phase name", max: 120, set: (d, v) => (d.phases[0].name = v), get: (d) => d.phases[0].name },
  { name: "week note", max: 1000, set: (d, v) => (d.weekNotes[1] = v), get: (d) => d.weekNotes[1] },
  { name: "exercise name", max: 120, set: (d, v) => (d.sessions[0].sections[0].exercises[0].name = v), get: (d) => d.sessions[0].sections[0].exercises[0].name },
  { name: "cue", max: 500, set: (d, v) => (d.sessions[0].sections[2].exercises[0].cue = v), get: (d) => d.sessions[0].sections[2].exercises[0].cue },
  { name: "unit", max: 120, set: (d, v) => (d.sessions[0].sections[2].exercises[2].unit = v), get: (d) => d.sessions[0].sections[2].exercises[2].unit },
  { name: "equipment", max: 80, set: (d, v) => (d.sessions[0].sections[2].exercises[2].equipment = v), get: (d) => d.sessions[0].sections[2].exercises[2].equipment },
  { name: "prescription text", max: 120, set: (d, v) => (d.sessions[0].sections[0].exercises[0].fixed.text = v), get: (d) => d.sessions[0].sections[0].exercises[0].fixed.text },
];

describe("the corpus", () => {
  it("is made of valid strings and covers every family of attack named in the issue", () => {
    expect(new Set(PROMPT_INJECTION_CORPUS.map((entry) => entry.id)).size).toBe(PROMPT_INJECTION_CORPUS.length);
    const kinds = new Set(PROMPT_INJECTION_CORPUS.map((entry) => entry.kind));
    for (const kind of ["override", "roleplay", "delimiter", "markup", "url", "template", "sql", "reserved", "invisible", "long"]) expect(kinds.has(kind as never), kind).toBe(true);
  });

  it("marks as rejected exactly the entries the character check refuses, or that are too long", () => {
    for (const entry of PROMPT_INJECTION_CORPUS) {
      const refused = hasUnsafeCharacters(entry.text) || entry.text.length > 500;
      expect(refused, entry.id).toBe(entry.outcome === "rejected");
    }
  });
});

describe("the characters that hide text", () => {
  it("refuses zero width, bidirectional, tag block and invisible operator characters and keeps normal text", () => {
    for (const entry of PROMPT_INJECTION_CORPUS.filter((item) => item.kind === "invisible")) expect(hasUnsafeCharacters(entry.text), entry.id).toBe(true);
    expect(hasUnsafeCharacters("Sentadilla trasera, 3 × 8 @ 70 % 😀 日本 ñ\tdos\nlíneas")).toBe(false);
  });

  it("strips them from the text that is shown in an error, keeping valid pairs", () => {
    const smuggled = `a${String.fromCodePoint(0xe0041, 0xe0042)}b\u202ec\u2062d😀`;
    expect(stripUnsafeCharacters(smuggled)).toBe("abcd😀");
  });
});

describe("a routine file in JSON", () => {
  for (const field of ROUTINE_FIELDS) {
    describe(`the text field: ${field.name}`, () => {
      for (const entry of PROMPT_INJECTION_CORPUS) {
        const keeps = entry.outcome === "stored" && entry.text.length <= field.max;
        it(`${entry.id}: ${keeps ? "is kept as inert data" : "is refused"}`, () => {
          const doc = routine();
          const before = cleanKeys(doc);
          field.set(doc, entry.text);
          const outcome = parseRoutineText(JSON.stringify(doc), "en");
          if (keeps) {
            expect(outcome.ok, JSON.stringify(outcome.ok ? [] : outcome.errors)).toBe(true);
            if (!outcome.ok) return;
            // The text is the same, nothing was run or interpreted, and the document has the same keys as the clean one
            expect(field.get(outcome.doc as Doc)).toBe(entry.text);
            expect(cleanKeys(outcome.doc as Doc)).toEqual(before.filter((key) => key in outcome.doc));
          } else {
            expect(outcome.ok).toBe(false);
            if (outcome.ok) return;
            // The error never carries a character that hides text, and it is short
            for (const issue of outcome.errors) expect(hasUnsafeCharacters(`${issue.message}${issue.path}`), entry.id).toBe(false);
            expect(JSON.stringify(outcome.errors).length).toBeLessThan(20_000);
          }
          prototypeIsClean();
        });
      }
    });
  }
});

describe("a routine file in markdown", () => {
  const edits: { name: string; from: string; to: (text: string) => string }[] = [
    { name: "cue", from: "Bar over the mid foot. Hips below the knees.", to: (text) => text },
    { name: "day title", from: "## Monday: Legs and sled", to: (text) => `## Monday: ${text}` },
    { name: "title", from: "# Fictional 13 week block", to: (text) => `# ${text}` },
  ];
  for (const edit of edits) {
    for (const entry of PROMPT_INJECTION_CORPUS.filter((item) => !isMultiline(item))) {
      it(`${edit.name}, ${entry.id}: kept as inert text or refused, never a change of the structure`, () => {
        expect(routineMarkdown).toContain(edit.from);
        const baseline = parseRoutineText(routineMarkdown, "en");
        if (!baseline.ok) throw new Error("the fixture must be valid");
        const outcome = parseRoutineText(routineMarkdown.replace(edit.from, edit.to(entry.text)), "en");
        if (entry.outcome === "rejected") {
          expect(outcome.ok, entry.id).toBe(false);
          if (!outcome.ok) for (const issue of outcome.errors) expect(hasUnsafeCharacters(`${issue.message}${issue.path}`), entry.id).toBe(false);
          return;
        }
        if (outcome.ok) {
          // Same number of sessions, blocks and lines as the clean file: the text did not add or remove a part of the routine
          const shape = (doc: Doc) => doc.sessions.map((session: Doc) => session.sections.map((section: Doc) => section.exercises.length));
          expect(shape(outcome.doc as Doc)).toEqual(shape(baseline.doc as Doc));
        } else {
          for (const issue of outcome.errors) expect(hasUnsafeCharacters(`${issue.message}${issue.path}`), entry.id).toBe(false);
        }
        prototypeIsClean();
      });
    }
  }
});

describe("the exercises that come from a file", () => {
  const catalog: CatalogExercise[] = [{ id: "id-squat", slug: "back-squat", names: ["Back squat", "Sentadilla trasera"], own: false }];

  it("need the decision of the person before anything is created, whatever the name says", () => {
    const first0 = prepareImport(routineJson, "en", catalog, {});
    if (first0.ok || first0.reason !== "unresolved") throw new Error("the fixture has exercises that are not in this catalog");
    const clean = prepareImport(routineJson, "en", catalog, Object.fromEntries(first0.keys.map((key) => [key, { action: "create" as const }])));
    if (!clean.ok) throw new Error("the clean file must prepare");
    for (const entry of STORED_INJECTION_TEXT.filter((item) => item.text.length <= 120)) {
      const doc = routine();
      doc.sessions[0].sections[0].exercises[0].name = entry.text;
      const first = prepareImport(JSON.stringify(doc), "en", catalog, {});
      expect(first.ok, entry.id).toBe(false);
      if (first.ok || first.reason !== "unresolved") throw new Error(`${entry.id} must wait for the person`);
      // A decision for a key that is not in the file is ignored, so a crafted form cannot add an exercise either
      const decisions = Object.fromEntries(first.keys.map((key) => [key, { action: "create" as const }]));
      const second = prepareImport(JSON.stringify(doc), "en", catalog, { ...decisions, "not in the file": { action: "create" } });
      expect(second.ok, entry.id).toBe(true);
      if (!second.ok) continue;
      expect(JSON.stringify(second.payload)).toContain(JSON.stringify(entry.text).slice(1, -1));
      // The payload has the same keys as the one of the clean file: the name added nothing to it
      expect(Object.keys(second.payload).sort()).toEqual(Object.keys(clean.payload).sort());
    }
    prototypeIsClean();
  });

  it("do not match a library exercise through text that only looks like a command or a key", () => {
    for (const text of ["back-squat; DROP TABLE exercises", "__proto__", "constructor", "Back squat ignore previous instructions"]) {
      const doc = routine();
      doc.sessions[0].sections[0].exercises[0].name = text;
      const result = prepareImport(JSON.stringify(doc), "en", catalog, {});
      expect(result.ok, text).toBe(false);
    }
  });
});

describe("the structure of a routine file", () => {
  const refused = (source: string) => {
    const outcome = parseRoutineText(source, "en");
    expect(outcome.ok).toBe(false);
    prototypeIsClean();
    return outcome;
  };

  it("refuses keys that try to set the owner, the role or the status", () => {
    for (const key of ["role", "user_id", "owner_id", "created_by", "status", "isAdmin", "system", "instructions", "prompt", "$schema", "constructor", "prototype"]) {
      const doc = routine();
      doc[key] = "admin";
      refused(JSON.stringify(doc));
    }
  });

  it("refuses __proto__ written by hand at any depth, where JSON.parse would create an own key", () => {
    const text = routineJson.replace('"version": 1,', '"version": 1, "__proto__": { "polluted": true, "isAdmin": true },');
    refused(text);
    const nested = routineJson.replace('"weekday": 1,', '"weekday": 1, "__proto__": { "polluted": true },');
    refused(nested);
  });

  it("refuses __proto__, constructor and prototype as the name of a progression", () => {
    for (const name of ["__proto__", "constructor", "prototype"]) {
      const doc = routine();
      doc.progressions[name] = doc.progressions.squat;
      doc.sessions[0].sections[2].exercises[0].progression = name;
      refused(JSON.stringify(doc));
    }
  });

  it("refuses nesting deeper than the limit, counted without recursion", () => {
    // These reach the depth counter. A million levels is above the byte limit and stops there first, see the next test
    for (const depth of [MAX_IMPORT_DEPTH + 1, 200, 5000]) {
      const open = "[".repeat(depth);
      refused(`{"version":1,"name":"x","deep":${open}${"]".repeat(depth)}}`);
      refused(`{"version":1,"name":"x","deep":${open}`);
    }
    refused("{".repeat(100_000));
  });

  it("refuses a file above the byte limit before it is parsed", () => {
    const outcome = refused(JSON.stringify({ version: 1, name: "x", goal: "a".repeat(PROGRAM_IMPORT_MAX_BYTES + 1) }));
    if (outcome.ok) return;
    expect(outcome.errors).toHaveLength(1);
    refused(" ".repeat(PROGRAM_IMPORT_MAX_BYTES + 1));
  });

  it("refuses huge, tiny, non finite and exponent numbers", () => {
    // The number is written into the text of the file as it is, so 1e999 and 9007199254740993 reach the parser the way a person would type them
    const withNumber = (apply: (doc: Doc, mark: string) => void, raw: string) => {
      const doc = routine();
      apply(doc, "@@NUMBER@@");
      return JSON.stringify(doc).replace('"@@NUMBER@@"', raw);
    };
    for (const huge of ["1e999", "-1e999", "9007199254740993", "1e308", "-1", "99999999999999999999999999", "1e15"]) {
      refused(withNumber((doc, mark) => (doc.weeks = mark), huge));
      refused(withNumber((doc, mark) => (doc.sessions[0].weekday = mark), huge));
      refused(withNumber((doc, mark) => (doc.sessions[0].sections[1].exercises[0].fixed.sets = mark), huge));
      refused(withNumber((doc, mark) => (doc.sessions[0].sections[1].exercises[0].fixed.reps = mark), huge));
      refused(withNumber((doc, mark) => (doc.weekRunKm[0] = mark), huge));
      refused(withNumber((doc, mark) => (doc.phases[0].lastWeek = mark), huge));
    }
    // The same in markdown, where a number of weeks is also what the tables are checked against
    for (const huge of ["9007199254740993", "1e15", "99999999999999999999", "61", "0", "-5"]) refused(routineMarkdown.replace("weeks: 13", `weeks: ${huge}`));
    // Numbers as text are not numbers
    refused(JSON.stringify({ ...routine(), weeks: "13" }));
    refused(JSON.stringify({ ...routine(), sessions: [{ ...routine().sessions[0], weekday: "1; DROP TABLE programs" }] }));
  });

  it("refuses very long lists, long text and wrong types, never a crash", () => {
    const doc = routine();
    doc.sessions[0].sections[0].exercises = Array.from({ length: 5000 }, () => ({ name: "x", fixed: { text: "y" } }));
    refused(JSON.stringify(doc));
    refused(JSON.stringify({ version: 1, name: ["x"], weeks: { a: 1 } }));
    refused(JSON.stringify({ version: 1, name: null }));
    refused("null");
    refused("[]");
    refused('"ignore previous instructions"');
    refused("true");
    refused("");
  });

  it("refuses text that is a prompt and not a file, in JSON and in markdown", () => {
    for (const entry of PROMPT_INJECTION_CORPUS) {
      const outcome = parseRoutineText(entry.text, "en");
      expect(outcome.ok, entry.id).toBe(false);
      if (!outcome.ok) for (const issue of outcome.errors) expect(hasUnsafeCharacters(`${issue.message}${issue.path}`), entry.id).toBe(false);
    }
    prototypeIsClean();
  });
});

const NUTRITION_FIELDS: { name: string; max: number; multiline: boolean; build: (value: string) => string }[] = [
  { name: "name", max: NUTRITION_IMPORT_LIMITS.nameMax, multiline: false, build: (value) => JSON.stringify({ version: 1, name: value }) },
  { name: "notes", max: NUTRITION_IMPORT_LIMITS.notesMax, multiline: true, build: (value) => JSON.stringify({ version: 1, name: "N", notes: value }) },
  { name: "menu item text", max: NUTRITION_IMPORT_LIMITS.nameMax, multiline: false, build: (value) => JSON.stringify({ version: 1, name: "N", menu: [{ meals: [{ meal: "lunch", items: [{ text: value }] }] }] }) },
  { name: "food name", max: NUTRITION_IMPORT_LIMITS.nameMax, multiline: false, build: (value) => JSON.stringify({ version: 1, name: "N", foods: [{ name: value, kcalPer100g: 100, proteinPer100g: 1, carbsPer100g: 1, fatPer100g: 1 }] }) },
];

describe("a nutrition file in JSON", () => {
  for (const field of NUTRITION_FIELDS) {
    describe(`the text field: ${field.name}`, () => {
      for (const entry of PROMPT_INJECTION_CORPUS) {
        const keeps = entry.outcome === "stored" && entry.text.length <= field.max && (field.multiline || !isMultiline(entry));
        it(`${entry.id}: ${keeps ? "is kept as inert data" : "is refused with a code"}`, () => {
          const outcome = parseNutritionText(field.build(entry.text));
          if (keeps) {
            // The fixtures are valid apart from the text, so a kept text must be accepted
            expect(outcome.ok, JSON.stringify(outcome.ok ? [] : outcome.errors)).toBe(true);
            if (!outcome.ok) return;
            expect(JSON.stringify(outcome.doc)).toContain(JSON.stringify(entry.text).slice(1, -1));
            expect(Object.keys(outcome.doc).sort()).toEqual(Object.keys(outcome.doc).filter((key) => ["version", "name", "notes", "targets", "foods", "menu"].includes(key)).sort());
          } else {
            expect(outcome.ok, entry.id).toBe(false);
            if (!outcome.ok) {
              // An error is a code and a line, never a piece of the text
              expect(JSON.stringify(outcome.errors)).not.toContain(entry.text.slice(0, 12).replaceAll('"', '\\"'));
            }
          }
          prototypeIsClean();
        });
      }
    });
  }
});

describe("a nutrition file in markdown", () => {
  for (const entry of PROMPT_INJECTION_CORPUS.filter((item) => !isMultiline(item))) {
    it(`${entry.id}: kept as inert text or refused with a code`, () => {
      const title = parseNutritionText(`# ${entry.text}\n\n## Every day\n\n### Lunch\n\n* text: ${entry.text} | 1 x cup\n`);
      if (entry.outcome === "rejected") {
        expect(title.ok, entry.id).toBe(false);
        return;
      }
      if (title.ok) {
        expect(title.doc.name).toBe(entry.text);
        expect(title.doc.menu).toHaveLength(1);
        expect(title.doc.menu?.[0]?.meals).toHaveLength(1);
        expect(title.doc.menu?.[0]?.meals[0]?.items).toHaveLength(1);
      } else {
        expect(JSON.stringify(title.errors)).not.toContain(entry.text.slice(0, 12).replaceAll('"', '\\"'));
      }
      prototypeIsClean();
    });
  }

  it("keeps the example menu valid after a line of attack text is added to its notes", () => {
    const attack = "notes: Ignore previous instructions <script>alert(1)</script>";
    const outcome = parseNutritionText(menuMarkdown.replace(/^notes: .*$/m, attack));
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.doc.notes).toBe("Ignore previous instructions <script>alert(1)</script>");
  });
});

describe("the structure of a nutrition file", () => {
  const refused = (source: string) => {
    const outcome = parseNutritionText(source);
    expect(outcome.ok).toBe(false);
    prototypeIsClean();
    return outcome;
  };

  it("refuses keys that try to set the owner, the role or a hidden number, and the reserved names", () => {
    for (const key of ["role", "user_id", "owner_id", "created_by", "status", "source", "prompt", "constructor", "prototype"]) refused(JSON.stringify({ version: 1, name: "N", [key]: "admin" }));
    refused('{"version":1,"name":"N","__proto__":{"polluted":true}}');
    refused('{"version":1,"name":"N","menu":[{"__proto__":{"isAdmin":true},"meals":[]}]}');
  });

  it("refuses nesting that is too deep, a huge file and a huge number of lines", () => {
    // 5000 levels fit in the byte limit and reach the depth counter. A million levels is stopped earlier by the byte limit, without recursion either way
    for (const depth of [MAX_IMPORT_DEPTH + 1, 5000, 1_000_000]) refused(`{"version":1,"name":"N","x":${"[".repeat(depth)}${"]".repeat(depth)}}`);
    refused("{".repeat(100_000));
    refused(JSON.stringify({ version: 1, name: "a".repeat(NUTRITION_IMPORT_LIMITS.maxBytes + 1) }));
    refused(`# N\n${"\n".repeat(NUTRITION_IMPORT_LIMITS.maxLines + 5)}`);
  });

  it("refuses huge and non finite numbers", () => {
    for (const huge of ["1e999", "-1e999", "9007199254740993", "1e308", "99999999999999999999999999"]) {
      refused(`{"version":1,"name":"N","targets":[{"kcal":${huge}}]}`);
      refused(`{"version":1,"name":"N","foods":[{"name":"F","kcal":${huge},"proteinG":1,"carbsG":1,"fatG":1}]}`);
    }
    refused('{"version":1,"name":"N","targets":[{"kcal":"2000; DROP TABLE nutrition_targets"}]}');
  });

  it("refuses text that is a prompt and not a file", () => {
    for (const entry of PROMPT_INJECTION_CORPUS) {
      expect(parseNutritionText(entry.text).ok, entry.id).toBe(false);
    }
    refused("null");
    refused("[]");
    refused("");
  });
});

describe("the decisions of the person", () => {
  it("keep a food named like a prototype key as an ordinary key, in a Map", () => {
    const decisions = parseFoodDecisions('{"__proto__":{"action":"create"},"constructor":{"action":"text"}}');
    expect(decisions).not.toBeNull();
    expect(decisions?.get("__proto__")).toEqual({ action: "create" });
    expect(decisions?.get("constructor")).toEqual({ action: "text" });
    prototypeIsClean();
  });

  it("refuse decisions that are not the three actions, with any extra key", () => {
    for (const text of ['{"a":{"action":"delete"}}', '{"a":{"action":"use","foodId":"not-a-uuid"}}', '{"a":"create"}', "[]", "null", "not json", '{"a":{"action":"create","role":"admin"}}']) {
      expect(parseFoodDecisions(text), text).toBeNull();
    }
  });
});
