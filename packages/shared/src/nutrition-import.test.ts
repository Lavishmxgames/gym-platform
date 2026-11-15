import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NUTRITION_IMPORT_CODES, NUTRITION_IMPORT_LIMITS, importTextIsBlank, importTextIsUnsafe, normalizeFoodName, nutritionImportSchema, parseNutritionText, readImportNumber, type NutritionImportCode } from "./index";

// The parser and validator of the nutrition import (issue 211, ADR 0030). Fictitious fixtures only: the examples of docs/examples and small documents
// written here. Hostile input is part of the contract: huge, deep, NUL, bidirectional controls, repeated names, wrong units, numbers as text.

const root = join(import.meta.dirname, "..", "..", "..");
const exampleJson = readFileSync(join(root, "docs", "examples", "nutrition-import.example.json"), "utf8");
const exampleMd = readFileSync(join(root, "docs", "examples", "nutrition-import.example.md"), "utf8");
const migration = readFileSync(join(root, "packages", "db", "drizzle", "0039_meal_plans_and_create_meal_plan.sql"), "utf8");

const SECRET = "ZZ-SECRET-FRAGMENT";
const doc = (patch: Record<string, unknown> = {}) => JSON.stringify({ version: 1, name: "Example", ...patch });
const item = (patch: Record<string, unknown> = {}) => ({ text: "Example item", ...patch });
const menuWith = (...items: Record<string, unknown>[]) => ({ menu: [{ meals: [{ meal: "lunch", items }] }] });
const codes = (source: string): NutritionImportCode[] => {
  const result = parseNutritionText(source);
  return result.ok ? [] : result.errors.map((error) => error.code);
};
const first = (source: string) => {
  const result = parseNutritionText(source);
  if (result.ok) throw new Error("expected errors");
  return result.errors[0]!;
};
/** A menu of `total` text items in as many days and meals as the limits need */
const bigMenu = (total: number) => {
  const days = [];
  let left = total;
  for (let d = 0; d < 8 && left > 0; d++) {
    const meals = [];
    for (let m = 0; m < 8 && left > 0; m++) {
      const count = Math.min(30, left);
      meals.push({ meal: "lunch", items: Array.from({ length: count }, () => item()) });
      left -= count;
    }
    days.push({ weekday: d === 7 ? undefined : d + 1, meals });
  }
  return days;
};

describe("the fictitious examples", () => {
  it("are valid in JSON and in markdown, and both read to the same document", () => {
    const json = parseNutritionText(exampleJson);
    const markdown = parseNutritionText(exampleMd);
    expect(json.ok && markdown.ok).toBe(true);
    if (!json.ok || !markdown.ok) return;
    expect(markdown.doc).toEqual(json.doc);
    expect(json.doc.targets).toHaveLength(2);
    expect(json.doc.foods).toHaveLength(5);
    expect(json.doc.menu).toHaveLength(2);
  });

  it("hold the arithmetic of docs/examples/README.md: 2073 kcal every day, against a target of 2000", () => {
    const parsed = parseNutritionText(exampleJson);
    if (!parsed.ok) throw new Error("example");
    const foods = new Map((parsed.doc.foods ?? []).map((food) => [food.name, food]));
    const kcal = (name: string, portion: string, amount: number) => {
      const food = foods.get(name)!;
      return (food.kcalPer100g! * food.portions!.find((entry) => entry.label === portion)!.grams * amount) / 100;
    };
    const everyDay =
      kcal("Example oatmeal", "cup", 1.5) + kcal("Example plain yogurt", "jar", 1) + kcal("Example cooked rice", "cup", 2) + kcal("Example lentil stew", "bowl", 1) +
      kcal("Example banana", "piece", 2) + kcal("Example plain yogurt", "jar", 1) + kcal("Example cooked rice", "cup", 1) + kcal("Example lentil stew", "bowl", 1);
    expect(everyDay).toBe(2073);
  });

  it("keep working with a byte order mark, Windows line breaks and a lone carriage return", () => {
    expect(parseNutritionText(`\uFEFF${exampleJson}`).ok).toBe(true);
    expect(parseNutritionText(exampleMd.replace(/\n/g, "\r\n")).ok).toBe(true);
    expect(parseNutritionText(exampleMd.replace(/\n/g, "\r")).ok).toBe(true);
  });

  it("accept a file made of a name only, in both formats (a file valid in version 1 stays valid)", () => {
    expect(parseNutritionText(doc()).ok).toBe(true);
    expect(parseNutritionText("# Only a name").ok).toBe(true);
  });
});

describe("limits, checked before the work grows", () => {
  it("refuses a file above 100 KB in bytes, counting multi byte characters", () => {
    expect(codes("x".repeat(NUTRITION_IMPORT_LIMITS.maxBytes + 1))).toEqual(["file_too_large"]);
    // 40 000 three byte characters are 120 000 bytes but only 40 000 characters
    expect(codes(`# ${"€".repeat(40_000)}`)).toEqual(["file_too_large"]);
  });

  it("refuses an empty file and one with only white space", () => {
    expect(codes("")).toEqual(["file_empty"]);
    expect(codes("  \n\t \n")).toEqual(["file_empty"]);
  });

  it("refuses too many lines before reading them, also when the breaks are lone carriage returns", () => {
    expect(codes("# A\n".repeat(NUTRITION_IMPORT_LIMITS.maxLines + 1))).toEqual(["too_many_lines"]);
    expect(codes(`# A${"\r".repeat(NUTRITION_IMPORT_LIMITS.maxLines + 2)}x`)).toEqual(["too_many_lines"]);
    expect(codes("\n".repeat(NUTRITION_IMPORT_LIMITS.maxLines + 5))).toEqual(["file_empty"]);
  });

  it("refuses a markdown line above 4000 characters", () => {
    expect(first(`# Name\n\nnotes: ${"a".repeat(4001)}`)).toMatchObject({ code: "line_too_long", line: 3 });
  });

  it("refuses JSON nested deeper than 8 levels without recursing into it", () => {
    expect(codes(`{"a":${"[".repeat(9)}${"]".repeat(9)}}`)).toEqual(["json_too_deep"]);
    expect(codes(`{"a":${'{"b":'.repeat(40)}1${"}".repeat(40)}}`)).toEqual(["json_too_deep"]);
    // A bomb of brackets is stopped by the size, a short one by the depth
    expect(codes(`{"a":${"[".repeat(50_000)}${"]".repeat(50_000)}}`)).toEqual(["file_too_large"]);
    expect(codes(`{"a":${"[".repeat(5_000)}${"]".repeat(5_000)}}`)).toEqual(["json_too_deep"]);
    // The deepest legal file (the menu) is 7 levels
    expect(parseNutritionText(doc(menuWith(item()))).ok).toBe(true);
  });

  it.each([
    ["targets rows", { targets: Array.from({ length: 15 }, (_, index) => ({ weekday: (index % 7) + 1, kcal: 1000 })) }],
    ["foods", { foods: Array.from({ length: 201 }, (_, index) => ({ name: `Food ${index}` })) }],
    ["portions of a food", { foods: [{ name: "F", portions: Array.from({ length: 11 }, (_, index) => ({ label: `p${index}`, grams: 10 })) }] }],
    ["days of the menu", { menu: Array.from({ length: 9 }, (_, index) => ({ weekday: (index % 7) + 1, meals: [] })) }],
    ["meals of a day", { menu: [{ meals: Array.from({ length: 9 }, () => ({ meal: "snack", items: [] })) }] }],
    ["items of a meal", menuWith(...Array.from({ length: 31 }, () => item()))],
  ] as [string, Record<string, unknown>][])("refuses too many %s", (_name, patch) => {
    expect(codes(doc(patch))).toContain("too_many");
  });

  it("accepts the edges: 200 foods, 10 portions, 8 days, 8 meals, 30 items, and 600 items in all", () => {
    const foods = Array.from({ length: 200 }, (_, index) => ({ name: `Food ${index}`, portions: index === 0 ? Array.from({ length: 10 }, (_p, p) => ({ label: `p${p}`, grams: 10 })) : undefined }));
    expect(codes(doc({ foods }))).toEqual([]);
    expect(codes(doc({ menu: bigMenu(600) }))).toEqual([]);
    expect(codes(doc({ menu: bigMenu(601) }))).toEqual(["too_many_items"]);
    expect(codes(doc({ menu: bigMenu(240) }))).toEqual([]);
  });

  it("limits the markdown tables to 60 rows, and the foods can come from several tables", () => {
    const rows = (count: number, from = 0) => Array.from({ length: count }, (_, index) => `| Food ${from + index} | 100 | 1 | 1 | 1 | |`).join("\n");
    const header = "| food | kcal | protein | carbs | fat | portions |\n| --- | --- | --- | --- | --- | --- |";
    expect(codes(`# N\n\n## Foods\n\n${header}\n${rows(60)}`)).toEqual([]);
    expect(codes(`# N\n\n## Foods\n\n${header}\n${rows(61)}`)).toEqual(["md_table_too_long"]);
    const two = parseNutritionText(`# N\n\n## Foods\n\n${header}\n${rows(60)}\n\n${header}\n${rows(60, 60)}`);
    expect(two.ok && two.doc.foods?.length).toBe(120);
  });
});

describe("text hygiene, exactly like create_meal_plan", () => {
  it.each([
    ["NUL escaped", "A\\u0000B"],
    ["a control character", "A\\u0001B"],
    ["a tab", "A\\tB"],
    ["a line feed", "A\\nB"],
    ["a carriage return", "A\\rB"],
    ["vertical tab", "A\\u000bB"],
    ["DEL", "A\\u007fB"],
    ["a C1 control", "A\\u0085B"],
    ["a line separator", "A\\u2028B"],
    ["a paragraph separator", "A\\u2029B"],
    ["a right to left override", "A\\u202eB"],
    ["a bidirectional isolate", "A\\u2066B"],
    ["a zero width space", "A\\u200bB"],
    ["a left to right mark", "A\\u200eB"],
    ["a byte order mark inside", "A\\ufeffB"],
    ["a lone high surrogate", "A\\ud800B"],
    ["a lone low surrogate", "A\\udc00B"],
  ])("refuses %s in a name", (_label, name) => {
    expect(codes(`{"version":1,"name":"${name}"}`)).toEqual(["text_unsafe"]);
  });

  it("refuses a tab or a line break at the edge of a name instead of trimming it away", () => {
    expect(codes('{"version":1,"name":"\\tAbc"}')).toEqual(["text_unsafe"]);
    expect(codes('{"version":1,"name":"Abc\\n"}')).toEqual(["text_unsafe"]);
  });

  it("refuses a name made only of invisible spaces, but keeps one with a letter", () => {
    for (const name of ["\u00A0", "\u00AD", "\u2800", "\u3164", "\u115F", "\u1160", "\u180E", "\u2003", "\u205F", "\u3000", "   ", "\u00A0\u2800 \u3164"]) {
      expect(codes(JSON.stringify({ version: 1, name })), JSON.stringify(name)).not.toEqual([]);
    }
    expect(codes(JSON.stringify({ version: 1, name: "\u00A0A\u2800" }))).toEqual([]);
  });

  it("allows tab and line breaks in notes, and refuses the rest", () => {
    expect(codes(JSON.stringify({ version: 1, name: "N", notes: "line one\n\tline two\r\nline three" }))).toEqual([]);
    expect(codes(JSON.stringify({ version: 1, name: "N", notes: "bad\u000b" }))).toEqual(["text_unsafe"]);
    expect(codes(doc(menuWith(item({ notes: "a\u202Eb" }))))).toEqual(["text_unsafe"]);
    expect(codes(doc(menuWith(item({ notes: "a\nb" }))))).toEqual([]);
  });

  it("counts characters like the CHECK: 120 emoji are 120, 121 are not", () => {
    expect(codes(JSON.stringify({ version: 1, name: "😀".repeat(120) }))).toEqual([]);
    expect(codes(JSON.stringify({ version: 1, name: "😀".repeat(121) }))).toEqual(["text_too_long"]);
    expect(codes(JSON.stringify({ version: 1, name: "a".repeat(121) }))).toEqual(["text_too_long"]);
    expect(codes(doc({ notes: "n".repeat(500) }))).toEqual([]);
    expect(codes(doc({ notes: "n".repeat(501) }))).toEqual(["text_too_long"]);
    expect(codes(doc(menuWith(item({ notes: "n".repeat(200) }))))).toEqual([]);
    expect(codes(doc(menuWith(item({ notes: "n".repeat(201) }))))).toEqual(["text_too_long"]);
    expect(codes(doc({ foods: [{ name: "F", portions: [{ label: "p".repeat(61), grams: 10 }] }] }))).toEqual(["text_too_long"]);
  });

  it("trims a name, so the same text gives the same payload from both formats", () => {
    const parsed = parseNutritionText(JSON.stringify({ version: 1, name: "  Padded name  " }));
    expect(parsed.ok && parsed.doc.name).toBe("Padded name");
  });

  it("refuses an empty name and an empty text", () => {
    expect(codes(JSON.stringify({ version: 1, name: "" }))).toEqual(["text_empty"]);
    expect(codes(doc(menuWith({ text: "" })))).toEqual(["text_empty"]);
  });
});

describe("parity with the character classes of the function in migration 0039", () => {
  // The classes are read from the SQL itself, so a change of the migration breaks this test. [[:space:]] is \s in JavaScript
  const constant = (name: string) => {
    const at = migration.indexOf(`${name} constant text := '`);
    const text = migration.slice(at, migration.indexOf("';", at)).split("'")[1]!;
    return new RegExp(text.replaceAll("[:space:]", "\\s"), "u");
  };
  const badText = constant("c_bad_text");
  const badNote = constant("c_bad_note");
  const blank = constant("c_blank");

  const refusesName = (text: string) => !parseNutritionText(JSON.stringify({ version: 1, name: text })).ok;
  const refusesNote = (text: string) => !parseNutritionText(JSON.stringify({ version: 1, name: "N", notes: text })).ok;

  it("refuses every character of the Basic Multilingual Plane that the function refuses in a name and in a note", () => {
    let checked = 0;
    for (let code = 0; code <= 0xffff; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const sample = `a${String.fromCharCode(code)}b`;
      if (badText.test(sample)) expect(refusesName(sample), `name U+${code.toString(16)}`).toBe(true);
      if (badNote.test(sample)) expect(refusesNote(sample), `note U+${code.toString(16)}`).toBe(true);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(60_000);
  });

  it("refuses every single character that the function calls empty (white space and invisible characters)", () => {
    let blanks = 0;
    for (let code = 1; code <= 0xffff; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const sample = String.fromCharCode(code);
      if (blank.test(sample)) {
        blanks += 1;
        expect(refusesName(sample), `blank U+${code.toString(16)}`).toBe(true);
      }
    }
    expect(blanks).toBeGreaterThan(20);
  });

  it("agrees on the helpers the screens use", () => {
    expect(importTextIsUnsafe("a\u2028b", "name")).toBe(true);
    expect(importTextIsUnsafe("a\tb", "name")).toBe(true);
    expect(importTextIsUnsafe("a\tb", "note")).toBe(false);
    expect(importTextIsBlank("\u00A0\u2800")).toBe(true);
    expect(importTextIsBlank("a")).toBe(false);
  });
});

describe("the shape of the JSON", () => {
  it("refuses a file that is not valid JSON with the line, and never quotes it", () => {
    const error = first(`{\n  "version": 1,\n  "name": "${SECRET}",\n}`);
    expect(error).toMatchObject({ code: "json_syntax", line: 4 });
    expect(JSON.stringify(error)).not.toContain(SECRET);
    expect(codes('{"version": 1, "name": "A\\q"}')).toEqual(["json_syntax"]);
    expect(codes('{"version": 1, "name": "raw\u0000nul"}')).toEqual(["json_syntax"]);
    expect(codes("{")).toEqual(["json_syntax"]);
  });

  it("treats anything that does not start with { as markdown, so an array is not JSON", () => {
    expect(codes("[]")).toEqual(["md_missing_title"]);
    expect(codes("null")).toEqual(["md_missing_title"]);
  });

  it("refuses unknown keys everywhere (strict) and does not name them", () => {
    const patches = [{ extra: 1 }, { targets: [{ kcal: 1, extra: 1 }] }, { foods: [{ name: "F", brand: "X" }] }, { foods: [{ name: "F", portions: [{ label: "a", grams: 1, extra: 1 }] }] }, { menu: [{ meals: [], extra: 1 }] }, { menu: [{ meals: [{ meal: "lunch", items: [], extra: 1 }] }] }, menuWith(item({ extra: 1 })), menuWith(item({ weight: 70 }))];
    for (const patch of patches) expect(codes(doc(patch))).toEqual(["unknown_key"]);
    expect(JSON.stringify(parseNutritionText(doc({ [SECRET]: 1 })))).not.toContain(SECRET);
  });

  it("refuses __proto__, constructor and prototype as keys anywhere, with the line", () => {
    for (const key of ["__proto__", "constructor", "prototype"]) {
      expect(first(`{\n"version": 1,\n"name": "N",\n"${key}": {"x": 1}\n}`)).toMatchObject({ code: "reserved_key", line: 4 });
      expect(codes(`{"version":1,"name":"N","menu":[{"meals":[{"meal":"lunch","items":[{"text":"A","${key}":1}]}]}]}`)).toEqual(["reserved_key"]);
    }
    // Written with an escape, JSON.parse still makes the key
    expect(codes('{"version":1,"name":"N","\\u005f_proto__":{}}')).toEqual(["reserved_key"]);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  it("refuses a key that an object repeats, because JSON.parse would keep the last one without a word", () => {
    expect(first('{\n"version": 1,\n"name": "A",\n"name": "B"\n}')).toMatchObject({ code: "duplicate_key", line: 4 });
  });

  it("refuses wrong types, including numbers written as text", () => {
    expect(codes(JSON.stringify({ version: "1", name: "N" }))).toContain("bad_version");
    expect(codes(JSON.stringify({ version: 2, name: "N" }))).toContain("bad_version");
    expect(codes(JSON.stringify({ name: "N" }))).toContain("bad_version");
    expect(codes(JSON.stringify({ version: 1, name: 5 }))).toEqual(["wrong_type"]);
    expect(codes(JSON.stringify({ version: 1, name: null }))).toEqual(["wrong_type"]);
    expect(codes(doc({ targets: { kcal: 1 } }))).toEqual(["wrong_type"]);
    expect(codes(doc({ targets: [{ kcal: "2000" }] }))).toEqual(["wrong_type"]);
    expect(codes(doc(menuWith(item({ amount: "100", unit: "g" }))))).toEqual(["wrong_type"]);
    expect(codes(doc(menuWith(item({ kcal: "100" }))))).toEqual(["wrong_type"]);
    expect(codes(doc(menuWith(item({ kcal: null }))))).toEqual(["wrong_type"]);
    // 1e999 is Infinity for JSON.parse, which is not a number a column can hold
    expect(codes('{"version":1,"name":"N","targets":[{"kcal":1e999}]}')).not.toEqual([]);
  });

  it("refuses an unknown meal, an unknown unit and a weekday out of range", () => {
    expect(codes(doc({ menu: [{ meals: [{ meal: "brunch", items: [] }] }] }))).toEqual(["bad_value"]);
    expect(codes(doc(menuWith(item({ amount: 1, unit: "cups" }))))).toEqual(["bad_value"]);
    expect(codes(doc(menuWith(item({ amount: 1, unit: "G" }))))).toEqual(["bad_value"]);
    for (const weekday of [0, 8, -1, 1.5]) {
      expect(codes(doc({ menu: [{ weekday, meals: [] }] })), String(weekday)).not.toEqual([]);
      expect(codes(doc({ targets: [{ weekday, kcal: 1000 }] })), String(weekday)).not.toEqual([]);
    }
  });

  it("refuses a repeated day, a repeated target day, a repeated food and a repeated portion", () => {
    expect(codes(doc({ menu: [{ weekday: 1, meals: [] }, { weekday: 1, meals: [] }] }))).toEqual(["day_repeated"]);
    expect(codes(doc({ menu: [{ meals: [] }, { meals: [] }] }))).toEqual(["day_repeated"]);
    expect(codes(doc({ targets: [{ kcal: 1000 }, { kcal: 1100 }] }))).toEqual(["target_day_repeated"]);
    expect(codes(doc({ targets: [{ weekday: 2, kcal: 1000 }, { weekday: 2, kcal: 1100 }] }))).toEqual(["target_day_repeated"]);
    expect(codes(doc({ foods: [{ name: "Rice" }, { name: "rice" }] }))).toEqual(["food_repeated"]);
    expect(codes(doc({ foods: [{ name: "Árbol" }, { name: "ARBOL" }] }))).toEqual(["food_repeated"]);
    expect(codes(doc({ foods: [{ name: "Rice" }, { name: "  Rice  " }] }))).toEqual(["food_repeated"]);
    expect(codes(doc({ foods: [{ name: "F", portions: [{ label: "Cup", grams: 1 }, { label: "cup", grams: 2 }] }] }))).toEqual(["portion_repeated"]);
    expect(normalizeFoodName("  ÁRBOL  de   Pan ")).toBe("arbol de pan");
  });
});

describe("number and unit sanity, the ranges of ADR 0030", () => {
  it.each([
    [{ kcal: 10000 }, true],
    [{ kcal: 10001 }, false],
    [{ kcal: 0 }, false],
    [{ kcal: -1 }, false],
    [{ proteinG: 500 }, true],
    [{ proteinG: 500.01 }, false],
    [{ fatG: 500 }, true],
    [{ fatG: 501 }, false],
    [{ carbsG: 1500 }, true],
    [{ carbsG: 1501 }, false],
    [{ waterMl: 10000 }, true],
    [{ waterMl: 10001 }, false],
    [{ kcal: 2000.55 }, true],
    [{ kcal: 2000.555 }, false],
  ] as [Record<string, number>, boolean][])("a target %j is accepted: %s", (patch, valid) => {
    expect(parseNutritionText(doc({ targets: [patch] })).ok).toBe(valid);
  });

  it("refuses a target row with no value", () => {
    expect(codes(doc({ targets: [{}] }))).toEqual(["target_empty"]);
    expect(codes(doc({ targets: [{ weekday: 3 }] }))).toEqual(["target_empty"]);
  });

  it.each([
    [{ kcalPer100g: 1000 }, true],
    [{ kcalPer100g: 1001 }, false],
    [{ kcalPer100g: 0 }, true],
    [{ proteinPer100g: 100 }, true],
    [{ proteinPer100g: 101 }, false],
    [{ proteinPer100g: 50, carbsPer100g: 50, fatPer100g: 5 }, true],
    [{ proteinPer100g: 50, carbsPer100g: 50, fatPer100g: 5.01 }, false],
    [{ proteinPer100g: -1 }, false],
  ] as [Record<string, number>, boolean][])("a food %j is accepted: %s", (patch, valid) => {
    expect(parseNutritionText(doc({ foods: [{ name: "F", ...patch }] })).ok).toBe(valid);
  });

  it.each([
    [{ amount: 100000, unit: "g" }, false],
    [{ amount: 5000, unit: "g" }, true],
    [{ amount: 5000.01, unit: "g" }, false],
    [{ amount: 0, unit: "g" }, false],
    [{ amount: -5, unit: "g" }, false],
    [{ amount: 0.001, unit: "g" }, false],
    [{ amount: 0.01, unit: "g" }, true],
    [{ amount: 1.2345, unit: "g" }, false],
    [{ amount: 176, unit: "oz" }, true],
    [{ amount: 177, unit: "oz" }, false],
    [{ amount: 169, unit: "fl_oz" }, true],
    [{ amount: 170, unit: "fl_oz" }, false],
    [{ amount: 20, unit: "cup_liquid" }, true],
    [{ amount: 21, unit: "cup_liquid" }, false],
    [{ amount: 5000, unit: "ml" }, true],
    [{ amount: 5001, unit: "ml" }, false],
    [{ amount: 100, unit: "ml", kcal: 8000 }, true],
    [{ kcal: 8001 }, false],
    [{ kcal: 0 }, true],
    [{ proteinG: 1000, carbsG: 1000, fatG: 1000 }, true],
    [{ proteinG: 1001 }, false],
    [{ carbsG: -0.01 }, false],
  ] as [Record<string, unknown>, boolean][])("a text item %j is accepted: %s", (patch, valid) => {
    expect(parseNutritionText(doc(menuWith({ text: "T", ...patch }))).ok).toBe(valid);
  });

  it("holds the unit rules: a portion needs a food and a label, a label needs the unit portion, a volume has no food", () => {
    expect(codes(doc(menuWith(item({ amount: 1, unit: "portion", portion: "cup" }))))).toEqual(["portion_needs_food"]);
    expect(codes(doc(menuWith({ food: "F", amount: 1, unit: "portion" })))).toEqual(["portion_label_mismatch"]);
    expect(codes(doc(menuWith({ food: "F", amount: 1, unit: "g", portion: "cup" })))).toEqual(["portion_label_mismatch"]);
    expect(codes(doc(menuWith({ food: "F", amount: 100, unit: "ml" })))).toEqual(["food_unit"]);
    expect(codes(doc(menuWith({ food: "F", amount: 1, unit: "cup_liquid" })))).toEqual(["food_unit"]);
    expect(codes(doc(menuWith({ food: "F", amount: 1, unit: "fl_oz" })))).toEqual(["food_unit"]);
    expect(codes(doc(menuWith({ food: "F", amount: 100 })))).toEqual(["amount_with_unit"]);
    expect(codes(doc(menuWith({ food: "F", unit: "g" })))).toEqual(["amount_with_unit"]);
    expect(codes(doc(menuWith({ amount: 1, unit: "g" })))).toEqual(["item_needs_name"]);
    expect(codes(doc(menuWith({})))).toEqual(["item_needs_name"]);
    expect(codes(doc(menuWith({ food: "F" })))).toEqual([]);
    expect(codes(doc(menuWith({ food: "F", text: "Wording", amount: 2, unit: "oz" })))).toEqual([]);
  });

  it("checks a portion item against the portions of the food in the file, and the grams it makes", () => {
    const foods = [{ name: "Rice", portions: [{ label: "Cup", grams: 160 }] }];
    expect(codes(doc({ foods, ...menuWith({ food: "rice", amount: 2, unit: "portion", portion: "cup" }) }))).toEqual([]);
    expect(codes(doc({ foods, ...menuWith({ food: "Rice", amount: 2, unit: "portion", portion: "bowl" }) }))).toEqual(["portion_unknown"]);
    // 40 cups of 160 g are 6400 g, above the 5000 g of the CHECK
    expect(codes(doc({ foods, ...menuWith({ food: "Rice", amount: 40, unit: "portion", portion: "cup" }) }))).toEqual(["amount_range"]);
    // A food that the file does not define is checked later, against the own foods
    expect(codes(doc({ foods, ...menuWith({ food: "Other", amount: 2, unit: "portion", portion: "bowl" }) }))).toEqual([]);
  });

  it("limits a portion to 5000 g and two decimals", () => {
    expect(codes(doc({ foods: [{ name: "F", portions: [{ label: "big", grams: 5000 }] }] }))).toEqual([]);
    expect(codes(doc({ foods: [{ name: "F", portions: [{ label: "big", grams: 5001 }] }] }))).toEqual(["number_range"]);
    expect(codes(doc({ foods: [{ name: "F", portions: [{ label: "none", grams: 0 }] }] }))).toEqual(["number_range"]);
    expect(codes(doc({ foods: [{ name: "F", portions: [{ label: "x", grams: 10.123 }] }] }))).toEqual(["number_decimals"]);
  });
});

describe("the markdown format", () => {
  const md = (body: string) => `# Example menu\n\n${body}`;

  it("reads comma and dot decimals the same", () => {
    const dot = parseNutritionText(md("## Every day\n\n### Lunch\n\n* Rice | 1.5 x cup | kcal: 100.5\n* text: Tea | 0.25 cup\n"));
    const comma = parseNutritionText(md("## Every day\n\n### Lunch\n\n* Rice | 1,5 x cup | kcal: 100,5\n* text: Tea | 0,25 cup\n"));
    expect(dot.ok && comma.ok).toBe(true);
    if (dot.ok && comma.ok) expect(comma.doc).toEqual(dot.doc);
    expect(readImportNumber("1,5", "amount")).toEqual({ ok: true, value: 1.5 });
    expect(readImportNumber("0,125", "amount")).toEqual({ ok: true, value: 0.125 });
  });

  it("refuses a number that could be a thousands separator, and any other form", () => {
    for (const text of ["1,500", "1.500", "12,345"]) expect(readImportNumber(text, "amount"), text).toEqual({ ok: false, code: "md_number_ambiguous" });
    for (const text of ["", "-1", "+1", "1e3", "1.2.3", "1,2,3", "٣", "１２", "1 000", "0x10", "NaN", "Infinity", ".5", "5.", "1,2345", "1234567"]) expect(readImportNumber(text, "amount"), text).toEqual({ ok: false, code: "md_number_format" });
    expect(readImportNumber("1,000", "value")).toEqual({ ok: false, code: "md_number_format" });
    expect(readImportNumber("12345.67", "value")).toEqual({ ok: true, value: 12345.67 });
    expect(codes(md("## Every day\n\n### Lunch\n\n* Rice | 1,500 g\n"))).toEqual(["md_number_ambiguous"]);
  });

  it("accepts the Spanish words next to the English ones and reads the same document", () => {
    const es = `# Menu de ejemplo

notas: Texto

## Objetivos

| dia | calorias | proteina | carbohidratos | grasa | agua |
| --- | --- | --- | --- | --- | --- |
| todos los dias | 2000 | 80 | 370 | 30 | 2000 |
| Sábado | 2000 | 70 | 370 | 30 | 2000 |

## Alimentos

| alimento | kcal | proteina | carbohidratos | grasa | porciones |
| --- | --- | --- | --- | --- | --- |
| Avena de ejemplo | 380 | 13 | 66 | 7 | taza=90 |

## Todos los dias

### Desayuno

* Avena de ejemplo | 1,5 x taza
* texto: Café o té | 1 taza | notas: Como quieras

## Sábado

### Cena

* Avena de ejemplo | 120 g | calorias: 108
`;
    const en = `# Menu de ejemplo

notes: Texto

## Targets

| day | kcal | protein | carbs | fat | water |
| --- | --- | --- | --- | --- | --- |
| every day | 2000 | 80 | 370 | 30 | 2000 |
| Saturday | 2000 | 70 | 370 | 30 | 2000 |

## Foods

| food | kcal | protein | carbs | fat | portions |
| --- | --- | --- | --- | --- | --- |
| Avena de ejemplo | 380 | 13 | 66 | 7 | taza=90 |

## Every day

### Breakfast

* Avena de ejemplo | 1.5 x taza
* text: Café o té | 1 cup | notes: Como quieras

## Saturday

### Dinner

* Avena de ejemplo | 120 g | kcal: 108
`;
    const a = parseNutritionText(es);
    const b = parseNutritionText(en);
    if (!a.ok) throw new Error(JSON.stringify(a.errors));
    if (!b.ok) throw new Error(JSON.stringify(b.errors));
    expect(a.doc).toEqual(b.doc);
  });

  it("maps a cup with no food to a cup of liquid and a cup of a food to a portion, and refuses `1 cup` on a food", () => {
    const ok = parseNutritionText(md("## Every day\n\n### Snack\n\n* text: Tea | 2 cup\n"));
    expect(ok.ok && ok.doc.menu?.[0]?.meals[0]?.items[0]).toMatchObject({ amount: 2, unit: "cup_liquid" });
    expect(first(md("## Every day\n\n### Snack\n\n* Oats | 1 cup\n"))).toMatchObject({ code: "md_cup_with_food", line: 7 });
  });

  it("gives the line of every kind of error", () => {
    const cases: [string, NutritionImportCode, number][] = [
      ["Just prose\n", "md_missing_title", 1],
      ["# A\n\nProse that is not a line of the format\n", "md_line_unexpected", 3],
      ["# A\n\n#### Deep\n", "md_heading_deep", 3],
      ["# A\n\n# Second\n", "md_second_title", 3],
      ["# A\n\n## Mystery\n\ntext\n", "md_section_unknown", 3],
      ["# A\n\n## Every day\n\n### Brunch\n", "md_meal_unknown", 5],
      ["# A\n\n## Every day\n\n* Rice\n", "md_item_outside_meal", 5],
      ["# A\n\nflavour: sweet\n", "md_key_unknown", 3],
      ["# A\n\n## Targets\n\nnotes: x\n", "md_key_misplaced", 5],
      ["# A\nnotes: x\nnotes: y\n", "md_key_repeated", 3],
      ["# A\n\n## Every day\n\n### Lunch\n\n* Rice\n  * nested\n", "md_list_nested", 8],
      ["# A\n\n| a | b |\n", "md_table_unexpected", 3],
      ["# A\n\n## Targets\n\n| day | sodium |\n| --- | --- |\n", "md_column_unknown", 5],
      ["# A\n\n## Targets\n\n| day | kcal | kcal |\n| --- | --- | --- |\n", "md_column_repeated", 5],
      ["# A\n\n## Targets\n\n| kcal |\n| --- |\n| 100 |\n", "md_column_missing", 5],
      ["# A\n\n## Targets\n\n| day | kcal |\n| --- | --- |\n| every day | 1 | 2 |\n", "md_row_cells", 7],
      ["# A\n\n## Targets\n\n| day | kcal |\n| --- | --- |\n| noday | 100 |\n", "md_day_unknown", 7],
      ["# A\n\n## Targets\n\n| day | kcal |\n| --- | --- |\n| every day | many |\n", "md_number_format", 7],
      ["# A\n\n## Foods\n\n| food | portions |\n| --- | --- |\n| Rice | cup |\n", "md_portions_format", 7],
      ["# A\n\n## Every day\n\n### Lunch\n\n* Rice | whatever\n", "md_part_unknown", 7],
      ["# A\n\n## Every day\n\n### Lunch\n\n* Rice | 1 g | 2 g\n", "md_amount_repeated", 7],
      ["# A\n\n## Every day\n\n### Lunch\n\n* Rice | kcal: 1 | kcal: 2\n", "md_key_repeated", 7],
      ["# A\n\n## Every day\n\n### Lunch\n\n* Rice || 1 g\n", "md_part_empty", 7],
      ["# A\n\n## Every day\n\n### Lunch\n\n*\n", "md_item_empty", 7],
    ];
    for (const [text, code, line] of cases) {
      const result = parseNutritionText(text);
      expect(result.ok, text).toBe(false);
      if (!result.ok) expect(result.errors.some((error) => error.code === code && error.line === line), `${code} in ${JSON.stringify(text)}: ${JSON.stringify(result.errors)}`).toBe(true);
    }
  });

  it("reports the schema problems of a markdown file on its line", () => {
    expect(first(md("## Every day\n\n### Lunch\n\n* Rice | 99999 g\n"))).toMatchObject({ code: "amount_range", line: 7 });
    expect(first(md("## Targets\n\n| day | kcal |\n| --- | --- |\n| every day | 99999 |\n"))).toMatchObject({ code: "number_range", line: 7 });
    expect(first(md("## Foods\n\n| food | kcal |\n| --- | --- |\n| Rice | 100 |\n| rice | 100 |\n"))).toMatchObject({ code: "food_repeated", line: 8 });
    expect(first(md("## Every day\n\n### Lunch\n\n* Rice\n\n## Every day\n"))).toMatchObject({ code: "day_repeated", line: 9 });
  });

  it("does not interpret HTML, links, images, code fences or scripts: they are plain characters or an error", () => {
    const hostile = md("## Every day\n\n### Lunch\n\n* <script>alert(1)</script> | notes: [x](javascript:alert(1)) ![i](http://x/y.png)\n");
    const result = parseNutritionText(hostile);
    expect(result.ok && result.doc.menu?.[0]?.meals[0]?.items[0]?.food).toBe("<script>alert(1)</script>");
    expect(codes(md("```\ncode\n```\n"))).toContain("md_line_unexpected");
    expect(codes(md("<div>html</div>\n"))).toEqual(["md_line_unexpected"]);
    expect(codes(md("> quote\n"))).toEqual(["md_line_unexpected"]);
  });

  it("stops reading the content of an unknown section, so one mistake is one error", () => {
    expect(codes(md("## Mystery\n\nprose\nmore prose\n| a |\n* item\n\n## Every day\n\n### Lunch\n\n* Rice\n"))).toEqual(["md_section_unknown"]);
  });

  it("refuses hostile characters on a markdown line before reading it, with the line", () => {
    expect(first(md("## Every day\n\n### Lunch\n\n* Rice\u202E | 1 g\n"))).toMatchObject({ code: "text_unsafe", line: 7 });
    expect(first(md("## Every day\n\n### Lunch\n\n* Ri\u0000ce\n"))).toMatchObject({ code: "text_unsafe", line: 7 });
    expect(first(`# Name\u2028x`)).toMatchObject({ code: "text_unsafe" });
  });

  it("reads `\\|` as a bar inside a value, and keeps a colon inside a note", () => {
    const ok = parseNutritionText(md("## Every day\n\n### Lunch\n\n* Rice \\| beans | 100 g | notes: ratio 1:2 and more\\|less\n"));
    expect(ok.ok && ok.doc.menu?.[0]?.meals[0]?.items[0]).toMatchObject({ food: "Rice | beans", notes: "ratio 1:2 and more|less" });
    expect(codes(md("## Every day\n\n### Lunch\n\n* Rice | 100 g | notes: more | less\n"))).toEqual(["md_part_unknown"]);
  });

  it("keeps the order of repeated meals and accepts the three list markers", () => {
    const result = parseNutritionText(md("## Every day\n\n### Lunch\n\n* A\n- B\n+ C\n\n### Lunch\n\n* D\n"));
    expect(result.ok && result.doc.menu?.[0]?.meals.map((meal) => meal.items.map((entry) => entry.food))).toEqual([["A", "B", "C"], ["D"]]);
  });

  it("is fast on lines made to make a pattern slow", () => {
    const started = Date.now();
    for (const line of [`* ${"1".repeat(3900)} x`, `* a | ${"1,".repeat(1900)}g`, `* a | ${"1 ".repeat(1900)}x`, `* ${"a|".repeat(1900)}`, `| ${"| ".repeat(1900)}`, `# ${"#".repeat(3900)}`]) {
      parseNutritionText(`# A\n\n## Every day\n\n### Lunch\n\n${line}\n`);
    }
    expect(Date.now() - started).toBeLessThan(1500);
  });
});

describe("errors never carry the text of the file", () => {
  const sources = [
    `{"version":1,"name":"${SECRET}","extra${SECRET}":1}`,
    `{"version":1,"name":"${SECRET}\\u0000"}`,
    `{"version":1,"name":"N","menu":[{"meals":[{"meal":"${SECRET}","items":[]}]}]}`,
    `{"version":1,"name":"N","menu":[{"meals":[{"meal":"lunch","items":[{"food":"${SECRET}","amount":1,"unit":"${SECRET}"}]}]}]}`,
    `{"version":1,"name":"N","foods":[{"name":"${SECRET}"},{"name":"${SECRET.toLowerCase()}"}]}`,
    `{"version":1,"name":"${SECRET}",}`,
    `{"version":1,"${SECRET}":1,"${SECRET}":2}`,
    `# ${SECRET}\n\nprose ${SECRET}\n## ${SECRET}\n### ${SECRET}\nkey${SECRET}: v\n| ${SECRET} |\n* ${SECRET} | ${SECRET}\n`,
    `# N\n\n## Targets\n\n| day | ${SECRET} |\n| --- | --- |\n| ${SECRET} | ${SECRET} |\n`,
    `# N\n\n## Every day\n\n### Lunch\n\n* ${SECRET} | ${SECRET}: ${SECRET} | 1,${SECRET}\n`,
  ];

  it.each(sources.map((source, index) => [index, source] as const))("source %i gives errors without the text of the file", (_index, source) => {
    const result = parseNutritionText(source);
    expect(result.ok).toBe(false);
    const text = JSON.stringify(result);
    expect(text.toLowerCase()).not.toContain(SECRET.toLowerCase());
    if (!result.ok) {
      for (const error of result.errors) {
        expect(NUTRITION_IMPORT_CODES).toContain(error.code);
        expect(Object.keys(error).sort()).toEqual(["code", "line", "path"]);
      }
    }
  });

  it("shows at most 30 problems and counts the rest", () => {
    const items = Array.from({ length: 30 }, () => item({ kcal: -1 }));
    const result = parseNutritionText(doc({ menu: [{ meals: [{ meal: "lunch", items }, { meal: "dinner", items }] }] }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toHaveLength(30);
      expect(result.truncated).toBe(30);
    }
  });

  it("gives the line of a JSON problem", () => {
    const text = `{\n  "version": 1,\n  "name": "N",\n  "menu": [\n    {\n      "meals": [\n        { "meal": "lunch", "items": [\n          { "text": "A" },\n          { "text": "B", "kcal": -5 }\n        ] }\n      ]\n    }\n  ]\n}`;
    expect(first(text)).toMatchObject({ code: "number_range", line: 9 });
  });
});

describe("the schema on its own", () => {
  it("is exported and strict", () => {
    expect(nutritionImportSchema.safeParse({ version: 1, name: "N" }).success).toBe(true);
    expect(nutritionImportSchema.safeParse({ version: 1, name: "N", other: 1 }).success).toBe(false);
  });
});
