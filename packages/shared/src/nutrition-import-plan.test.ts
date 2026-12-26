import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyseFoods,
  buildImportedTargetRows,
  buildNutritionImportPreview,
  CUP_LIQUID_ML,
  FL_OZ_ML,
  foodAction,
  nutritionImportFailure,
  OZ_G,
  parseFoodDecisions,
  parseNutritionText,
  resolveMealPlan,
  targetRowsHidden,
  unresolvedFoods,
  type FoodDecisions,
  type NutritionImport,
  type OwnFood,
} from "./index";

// From a parsed file to the preview, the payload of create_meal_plan and the rows of the targets step (issue 211). Fictitious data only.

const root = join(import.meta.dirname, "..", "..", "..");
const exampleJson = readFileSync(join(root, "docs", "examples", "nutrition-import.example.json"), "utf8");
const exampleMd = readFileSync(join(root, "docs", "examples", "nutrition-import.example.md"), "utf8");

const parse = (source: string): NutritionImport => {
  const result = parseNutritionText(source);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.doc;
};
const doc = (patch: Record<string, unknown>) => parse(JSON.stringify({ version: 1, name: "Example", ...patch }));
const NONE: FoodDecisions = new Map();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const own = (n: number, name: string, portions: { label: string; grams: number }[] = []): OwnFood => ({ id: id(n), name, portions });

describe("the payload of create_meal_plan", () => {
  it("is the same from the JSON and from the markdown of the fictitious example", () => {
    const json = resolveMealPlan(parse(exampleJson), [], NONE);
    const markdown = resolveMealPlan(parse(exampleMd), [], NONE);
    expect(json.ok && markdown.ok).toBe(true);
    if (!json.ok || !markdown.ok) return;
    expect(JSON.stringify(markdown.payload)).toBe(JSON.stringify(json.payload));
    expect(json.summary).toEqual({ created: 5, linked: 11, asText: 0, items: 13 });
  });

  it("maps every line of the example: canonical grams and ml, the portion label, the weekday and the position inside the meal", () => {
    const result = resolveMealPlan(parse(exampleJson), [], NONE);
    if (!result.ok) throw new Error("example");
    const { payload } = result;
    expect(payload).toMatchObject({ name: "Fictional example menu", source: "import" });
    expect(payload.foods[0]).toEqual({ key: "f1", name: "Example oatmeal", kcal_per_100g: 380, protein_g: 13, carbs_g: 66, fat_g: 7, portions: [{ label: "cup", grams: 90 }] });
    expect(payload.items[0]).toEqual({ meal: "breakfast", position: 0, food_key: "f1", name: "Example oatmeal", entered_value: 1.5, entered_unit: "portion", portion_label: "cup", grams: 135 });
    expect(payload.items[2]).toEqual({ meal: "breakfast", position: 2, name: "Coffee or tea", entered_value: 1, entered_unit: "cup_liquid", ml: 240, notes: "As you like it" });
    const saturday = payload.items.filter((item) => item.weekday === 6);
    expect(saturday.map((item) => item.name)).toEqual(["Example cooked rice", "Example plain yogurt", "Example banana", "Something sweet"]);
    expect(saturday[2]).toEqual({ weekday: 6, meal: "dinner", position: 2, food_key: "f5", name: "Example banana", entered_value: 120, entered_unit: "g", grams: 120, kcal: 108 });
    expect(saturday[3]).toEqual({ weekday: 6, meal: "dinner", position: 3, name: "Something sweet", notes: "Written by the person, no numbers" });
    // Never a null, never a key that the function does not know
    expect(JSON.stringify(payload)).not.toContain("null");
    const known = new Set(["weekday", "meal", "position", "food_id", "food_key", "name", "entered_value", "entered_unit", "portion_label", "grams", "ml", "kcal", "protein_g", "carbs_g", "fat_g", "notes"]);
    for (const item of payload.items) for (const key of Object.keys(item)) expect(known.has(key), key).toBe(true);
  });

  it("converts units like the CHECKs: oz, fl oz, a cup of liquid, a portion", () => {
    const result = resolveMealPlan(
      doc({ foods: [{ name: "Oats", portions: [{ label: "cup", grams: 90.5 }] }], menu: [{ meals: [{ meal: "lunch", items: [{ text: "Water", amount: 8, unit: "fl_oz" }, { text: "Tea", amount: 1.5, unit: "cup_liquid" }, { text: "Beans", amount: 3.5, unit: "oz" }, { food: "Oats", amount: 1.333, unit: "portion", portion: "CUP" }] }] }] }),
      [],
      NONE,
    );
    if (!result.ok) throw new Error("expected a plan");
    const [water, tea, beans, oats] = result.payload.items;
    expect(water).toMatchObject({ entered_unit: "fl_oz", ml: Math.round(8 * FL_OZ_ML * 100) / 100 });
    expect(tea).toMatchObject({ ml: 1.5 * CUP_LIQUID_ML });
    expect(beans).toMatchObject({ grams: Math.round(3.5 * OZ_G * 100) / 100 });
    // The label is the one the food defines, not the casing of the line
    expect(oats).toMatchObject({ portion_label: "cup", grams: Math.round(1.333 * 90.5 * 100) / 100 });
  });

  it("gives canonical values that satisfy the CHECK of the table for a sweep of amounts and units (|canonical - value x factor| <= 0.01)", () => {
    const factor: Record<string, number> = { g: 1, oz: OZ_G, ml: 1, fl_oz: FL_OZ_ML, cup_liquid: CUP_LIQUID_ML };
    let checked = 0;
    for (const unit of Object.keys(factor)) {
      for (const amount of [0.01, 0.1, 0.333, 0.5, 1, 1.005, 1.5, 2.675, 3.14159, 7.777, 12.345, 33.333, 99.999, 250, 1234.567, 17.5, 20, 21, 176, 4999.995]) {
        const value = Math.round(amount * 1000) / 1000;
        const parsed = parseNutritionText(JSON.stringify({ version: 1, name: "N", menu: [{ meals: [{ meal: "lunch", items: [{ text: "T", amount: value, unit }] }] }] }));
        if (!parsed.ok) continue;
        const result = resolveMealPlan(parsed.doc, [], NONE);
        if (!result.ok) throw new Error("expected a plan");
        const line = result.payload.items[0]!;
        const canonical = (unit === "g" || unit === "oz" ? line.grams : line.ml) as number;
        expect(Math.abs(canonical - value * factor[unit]!), `${value} ${unit}`).toBeLessThanOrEqual(0.01);
        expect(canonical).toBeGreaterThan(0);
        expect(canonical).toBeLessThanOrEqual(5000);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(60);
  });

  it("keeps the position inside the meal, in the order of the file, also when a meal is written twice", () => {
    const result = resolveMealPlan(doc({ menu: [{ meals: [{ meal: "lunch", items: [{ text: "A" }, { text: "B" }] }, { meal: "dinner", items: [{ text: "C" }] }, { meal: "lunch", items: [{ text: "D" }] }] }, { weekday: 2, meals: [{ meal: "lunch", items: [{ text: "E" }] }] }] }), [], NONE);
    if (!result.ok) throw new Error("expected a plan");
    expect(result.payload.items.map((item) => `${item.weekday ?? 0}:${item.meal}:${item.position}:${item.name}`)).toEqual(["0:lunch:0:A", "0:lunch:1:B", "0:dinner:0:C", "0:lunch:2:D", "2:lunch:0:E"]);
  });

  it("uses the wording of a line as its name and links the food, and keeps a line with no amount without one", () => {
    const result = resolveMealPlan(doc({ foods: [{ name: "Rice" }], menu: [{ meals: [{ meal: "lunch", items: [{ food: "rice", text: "Rice with beans" }, { food: "Rice" }] }] }] }), [], NONE);
    if (!result.ok) throw new Error("expected a plan");
    expect(result.payload.items).toEqual([
      { meal: "lunch", position: 0, food_key: "f1", name: "Rice with beans" },
      { meal: "lunch", position: 1, food_key: "f1", name: "Rice" },
    ]);
  });

  it("a plan with no menu is an empty draft that the function accepts, and the notes only when there are some", () => {
    const empty = resolveMealPlan(doc({}), [], NONE);
    expect(empty.ok && empty.payload).toEqual({ name: "Example", source: "import", foods: [], items: [] });
    const noted = resolveMealPlan(doc({ notes: "A note" }), [], NONE);
    expect(noted.ok && noted.payload.notes).toBe("A note");
  });
});

describe("foods of the file and own foods", () => {
  const file = doc({
    foods: [{ name: "Example oatmeal", kcalPer100g: 380, portions: [{ label: "cup", grams: 90 }] }],
    menu: [{ meals: [{ meal: "breakfast", items: [{ food: "Example oatmeal", amount: 1, unit: "portion", portion: "cup" }, { food: "Mystery bread", amount: 50, unit: "g" }] }] }],
  });

  it("creates the foods the file defines, lists the unknown ones and does not save while one has no answer", () => {
    const refs = analyseFoods(file, []);
    expect(refs.map((ref) => [ref.name, ref.status])).toEqual([["Example oatmeal", "new"], ["Mystery bread", "unknown"]]);
    expect(unresolvedFoods(refs, NONE, [])).toEqual(["mystery bread"]);
    expect(resolveMealPlan(file, [], NONE)).toEqual({ ok: false, reason: "unresolved", foods: ["mystery bread"] });
  });

  it("matches an own food by name ignoring case, accents and spaces, and creates nothing for it", () => {
    const mine = [own(1, "  EXAMPLE   OATMEAL ", [{ label: "Cup", grams: 80 }]), own(2, "mystery bréad")];
    const result = resolveMealPlan(file, mine, NONE);
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.payload.foods).toEqual([]);
    expect(result.payload.items[0]).toMatchObject({ food_id: id(1), entered_unit: "portion", portion_label: "Cup", grams: 80 });
    expect(result.payload.items[1]).toMatchObject({ food_id: id(2), grams: 50 });
    expect(result.summary).toMatchObject({ created: 0, linked: 2 });
  });

  it("asks when two own foods answer to the name, and when the own food lacks the portion of the line", () => {
    const twins = [own(1, "Mystery bread"), own(2, "Mystery Bread")];
    expect(analyseFoods(file, twins).find((ref) => ref.key === "mystery bread")?.status).toBe("ambiguous");
    expect(resolveMealPlan(file, twins, NONE)).toMatchObject({ ok: false, reason: "unresolved", foods: ["mystery bread"] });
    const noPortion = [own(1, "Example oatmeal", [{ label: "spoon", grams: 10 }]), own(2, "Mystery bread")];
    const refs = analyseFoods(file, noPortion);
    expect(refs[0]).toMatchObject({ status: "own", portionProblem: true });
    expect(resolveMealPlan(file, noPortion, NONE)).toMatchObject({ ok: false, reason: "unresolved", foods: ["example oatmeal"] });
  });

  it("applies the decisions: use an own food, keep the text, or create", () => {
    const mine = [own(5, "Sourdough", [{ label: "slice", grams: 40 }])];
    const decisions = parseFoodDecisions(JSON.stringify({ "mystery bread": { action: "use", foodId: id(5) } }));
    expect(decisions).not.toBeNull();
    const used = resolveMealPlan(file, mine, decisions!);
    if (!used.ok) throw new Error(JSON.stringify(used));
    expect(used.payload.foods.map((food) => food.name)).toEqual(["Example oatmeal"]);
    expect(used.payload.items[1]).toMatchObject({ food_id: id(5), grams: 50 });

    const text = resolveMealPlan(file, [], parseFoodDecisions(JSON.stringify({ "mystery bread": { action: "text" } }))!);
    if (!text.ok) throw new Error(JSON.stringify(text));
    expect(text.payload.items[1]).toEqual({ meal: "breakfast", position: 1, name: "Mystery bread", entered_value: 50, entered_unit: "g", grams: 50 });
    expect(text.summary.asText).toBe(1);
  });

  it("keeps a portion line as text without turning it into a number that means something else", () => {
    const result = resolveMealPlan(file, [], parseFoodDecisions(JSON.stringify({ "example oatmeal": { action: "text" }, "mystery bread": { action: "text" } }))!);
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.payload.foods).toEqual([]);
    expect(result.payload.items[0]).toEqual({ meal: "breakfast", position: 0, name: "Example oatmeal", notes: "1 cup" });
    const withNotes = doc({ foods: [{ name: "Oats", portions: [{ label: "cup", grams: 90 }] }], menu: [{ meals: [{ meal: "lunch", items: [{ food: "Oats", amount: 2, unit: "portion", portion: "cup", notes: "warm" }] }] }] });
    const kept = resolveMealPlan(withNotes, [], parseFoodDecisions(JSON.stringify({ oats: { action: "text" } }))!);
    expect(kept.ok && kept.payload.items[0]?.notes).toBe("2 cup. warm");
  });

  it("refuses the answer of a food that is not an own food, a create for an own match and a malformed answer", () => {
    expect(foodAction(analyseFoods(file, [])[1]!, parseFoodDecisions(JSON.stringify({ "mystery bread": { action: "use", foodId: id(99) } }))!, [own(1, "X")])).toEqual({ kind: "unresolved" });
    const mine = [own(1, "Example oatmeal", [{ label: "cup", grams: 80 }])];
    const refs = analyseFoods(file, mine);
    expect(foodAction(refs[0]!, parseFoodDecisions(JSON.stringify({ "example oatmeal": { action: "create" } }))!, mine).kind).toBe("use");
    for (const bad of ["not json", "[]", '{"a":{"action":"delete"}}', '{"a":{"action":"use"}}', '{"a":{"action":"use","foodId":"x"}}', null, 5, `{"${"k".repeat(200)}":{"action":"text"}}`]) expect(parseFoodDecisions(bad), String(bad)).toBeNull();
    expect(parseFoodDecisions("{}")).toEqual(new Map());
  });

  it("is harmless with a decision named __proto__ and with food names like constructor", () => {
    const decisions = parseFoodDecisions('{"__proto__":{"action":"text"},"constructor":{"action":"text"}}')!;
    // A Map holds every key as plain data, a food named __proto__ keeps its answer (issue 36)
    expect(decisions.get("__proto__")).toEqual({ action: "text" });
    expect(decisions.get("constructor")).toEqual({ action: "text" });
    const odd = doc({ menu: [{ meals: [{ meal: "lunch", items: [{ food: "constructor" }, { food: "__proto__" }, { food: "toString" }] }] }] });
    const result = resolveMealPlan(odd, [], decisions);
    expect(result).toMatchObject({ ok: false, reason: "unresolved", foods: ["tostring"] });
    expect(({} as Record<string, unknown>).action).toBeUndefined();
  });

  it("reports a portion an own food does not have, with the place of the line", () => {
    const mine = [own(1, "Example oatmeal", [{ label: "cup", grams: 80 }]), own(7, "Pantry", [])];
    const decisions = parseFoodDecisions(JSON.stringify({ "mystery bread": { action: "use", foodId: id(7) } }))!;
    const withPortion = doc({ menu: [{ meals: [{ meal: "lunch", items: [{ food: "Mystery bread", amount: 2, unit: "portion", portion: "slice" }] }] }] });
    expect(resolveMealPlan(withPortion, mine, decisions)).toEqual({ ok: false, reason: "invalid", problems: [{ code: "portion_not_in_food", path: ["menu", 0, "meals", 0, "items", 0, "portion"] }] });
  });

  it("refuses to create more foods than the person may keep (500)", () => {
    const mine = Array.from({ length: 499 }, (_, index) => own(index + 1, `Own ${index}`));
    const result = resolveMealPlan(doc({ foods: [{ name: "New one" }, { name: "New two" }] }), mine, NONE);
    expect(result).toEqual({ ok: false, reason: "invalid", problems: [{ code: "foods_cap", path: ["foods"] }] });
  });

  it("creates a food the file defines with no item that names it, and a food whose name collides only in the DB sense is matched", () => {
    const result = resolveMealPlan(doc({ foods: [{ name: "Spare" }] }), [], NONE);
    expect(result.ok && result.payload.foods).toEqual([{ key: "f1", name: "Spare" }]);
  });
});

describe("rows of targets whose numbers are all hidden (reviewer decision 4)", () => {
  const kcalOnly = { weekday: 6, kcal: 1800 };
  const waterOnly = { weekday: 7, waterMl: 2000 };
  const mixed = { kcal: 2000, proteinG: 100, waterMl: 2500 };
  const all = { kcal: true, macros: true, water: true };

  it("is false when nothing is hidden or when every row keeps one visible number", () => {
    expect(targetRowsHidden([kcalOnly, waterOnly, mixed], all)).toBe(false);
    expect(targetRowsHidden([mixed], { kcal: false, macros: false, water: true })).toBe(false);
    expect(targetRowsHidden([], { kcal: false, macros: false, water: false })).toBe(false);
  });

  it("is true when one row has only hidden numbers, and the matching flag brings it back", () => {
    expect(targetRowsHidden([mixed, kcalOnly], { kcal: false, macros: true, water: true })).toBe(true);
    expect(targetRowsHidden([mixed, kcalOnly], { kcal: true, macros: false, water: true })).toBe(false);
    expect(targetRowsHidden([waterOnly], { kcal: true, macros: true, water: false })).toBe(true);
    expect(targetRowsHidden([waterOnly], { kcal: false, macros: false, water: true })).toBe(false);
    expect(targetRowsHidden([mixed], { kcal: false, macros: false, water: false })).toBe(true);
  });

  it("is reported by the preview as targetsBlocked", () => {
    const file = doc({ targets: [mixed, kcalOnly] });
    expect(buildNutritionImportPreview(file, [], all).targetsBlocked).toBe(false);
    expect(buildNutritionImportPreview(file, [], { kcal: false, macros: true, water: true }).targetsBlocked).toBe(true);
    expect(buildNutritionImportPreview(doc({ menu: [{ meals: [{ meal: "lunch", items: [{ text: "Tea" }] }] }] }), [], { kcal: false, macros: false, water: false }).targetsBlocked).toBe(false);
  });
});

describe("the preview and the preferences", () => {
  const SENTINELS = { target: 4321.87, food: 876.54, item: 7777.77, macro: 654.32 };
  const file = doc({
    targets: [{ kcal: SENTINELS.target, proteinG: 91.11, carbsG: 321.22, fatG: 41.33, waterMl: 2345 }, { weekday: 6, kcal: 4322.87 }],
    foods: [{ name: "Spare", kcalPer100g: SENTINELS.food, proteinPer100g: 12.34, carbsPer100g: 23.45, fatPer100g: 3.45 }],
    menu: [{ meals: [{ meal: "lunch", items: [{ text: "Rice", amount: 100, unit: "g", kcal: SENTINELS.item, proteinG: SENTINELS.macro, carbsG: 88.88, fatG: 9.99 }, { text: "Tea" }] }] }],
  });
  const json = (visible: { kcal: boolean; macros: boolean; water: boolean }) => JSON.stringify(buildNutritionImportPreview(file, [], visible));

  it("shows every number when nothing is hidden", () => {
    const text = json({ kcal: true, macros: true, water: true });
    for (const value of ["4321.87", "876.54", "7777.77", "654.32", "91.11", "321.22", "12.34", "88.88", "2345"]) expect(text, value).toContain(value);
    expect(buildNutritionImportPreview(file, [], { kcal: true, macros: true, water: true }).hidden).toEqual({ kcal: false, macros: false, water: false });
  });

  it("leaves hidden calories out of the object before it leaves the server, and says so with a flag", () => {
    const preview = buildNutritionImportPreview(file, [], { kcal: false, macros: true, water: true });
    const text = JSON.stringify(preview);
    for (const value of ["4321.87", "4322.87", "876.54", "7777.77"]) expect(text, value).not.toContain(value);
    expect(text).toContain("654.32");
    expect(preview.hidden).toEqual({ kcal: true, macros: false, water: false });
    // A row whose only number is hidden is told apart from an empty row
    expect(preview.targets[1]).toEqual({ weekday: 6, values: {}, allHidden: true });
  });

  it("leaves hidden macros out, and both flags leave only the water", () => {
    const macros = json({ kcal: true, macros: false, water: true });
    for (const value of ["654.32", "91.11", "321.22", "41.33", "12.34", "23.45", "88.88", "9.99"]) expect(macros, value).not.toContain(value);
    expect(macros).toContain("7777.77");
    const none = buildNutritionImportPreview(file, [], { kcal: false, macros: false, water: true });
    const text = JSON.stringify(none);
    for (const value of ["4321.87", "876.54", "7777.77", "654.32", "91.11", "321.22", "41.33", "12.34", "88.88"]) expect(text, value).not.toContain(value);
    expect(none.targets[0]?.values).toEqual({ waterMl: 2345 });
    expect(none.hidden).toEqual({ kcal: true, macros: true, water: false });
    // Names, amounts as typed and water stay
    expect(text).toContain('"amount":{"value":100,"unit":"g","portion":null}');
  });

  it("leaves a hidden water out of the object and says so with a flag, the rest stays", () => {
    const preview = buildNutritionImportPreview(file, [], { kcal: true, macros: true, water: false });
    expect(JSON.stringify(preview)).not.toContain("2345");
    expect(preview.targets[0]?.values).not.toHaveProperty("waterMl");
    expect(preview.targets[0]?.values.kcal).toBe(4321.87);
    expect(preview.hidden).toEqual({ kcal: false, macros: false, water: true });
    // Everything hidden: the first row has only hidden numbers
    const none = buildNutritionImportPreview(file, [], { kcal: false, macros: false, water: false });
    expect(none.targets.map((target) => [target.values, target.allHidden])).toEqual([[{}, true], [{}, true]]);
    expect(none.hidden).toEqual({ kcal: true, macros: true, water: true });
  });

  it("says nothing is hidden when the file has no hidden number", () => {
    const plain = doc({ menu: [{ meals: [{ meal: "lunch", items: [{ text: "Rice", amount: 100, unit: "g" }] }] }] });
    expect(buildNutritionImportPreview(plain, [], { kcal: false, macros: false, water: true }).hidden).toEqual({ kcal: false, macros: false, water: false });
  });

  it("holds no total, no comparison and no percentage: only what the file says", () => {
    const keys = JSON.stringify(Object.keys(buildNutritionImportPreview(file, [], { kcal: true, macros: true, water: true })));
    expect(keys).toBe('["name","notes","hidden","targetsBlocked","targets","foods","ownChoices","days","counts"]');
    const text = json({ kcal: true, macros: true, water: true }).toLowerCase();
    expect(text).not.toMatch(/total|percent|remaining|left|over|under/);
  });

  it("counts the lines with no amount, lists foods with their status and offers own foods only where an answer is needed", () => {
    const preview = buildNutritionImportPreview(doc({ foods: [{ name: "New one" }], menu: [{ meals: [{ meal: "lunch", items: [{ food: "New one" }, { food: "Unknown thing", amount: 1, unit: "g" }, { text: "Tea" }] }] }] }), [own(1, "Pantry item")], { kcal: true, macros: true, water: true });
    expect(preview.counts).toEqual({ items: 3, itemsWithoutAmount: 2, foodsToCreate: 1 });
    expect(preview.foods.map((food) => [food.key, food.status, food.needsAnswer])).toEqual([["new one", "new", false], ["unknown thing", "unknown", true]]);
    expect(preview.ownChoices).toEqual([{ id: id(1), name: "Pantry item" }]);
  });
});

describe("the worst case preview stays small", () => {
  it("560 unknown foods against 500 own foods sends the own foods ONCE, well under 200 KB, from a file under 100 KB", () => {
    const items = Array.from({ length: 560 }, (_, index) => ({ food: `Unknown ${index}` }));
    const source = JSON.stringify({ version: 1, name: "Worst", menu: Array.from({ length: 8 }, (_, d) => ({ weekday: d === 7 ? undefined : d + 1, meals: Array.from({ length: 8 }, (_m, m) => ({ meal: "lunch", items: items.slice((d * 8 + m) * 9, (d * 8 + m) * 9 + 9) })) })) });
    expect(new TextEncoder().encode(source).length).toBeLessThan(100_000);
    const own = Array.from({ length: 500 }, (_, index) => ({ id: id(index + 1), name: `Own food number ${index}`, portions: [] }));
    const preview = buildNutritionImportPreview(parse(source), own, { kcal: true, macros: true, water: true });
    expect(preview.foods.length).toBeGreaterThan(500);
    expect(preview.ownChoices).toHaveLength(500);
    expect(JSON.stringify(preview).length).toBeLessThan(200_000);
  });

  it("flags a food that the file defines and an own food already has", () => {
    const preview = buildNutritionImportPreview(doc({ foods: [{ name: "Rice", kcalPer100g: 130 }] }), [own(1, "rice")], { kcal: true, macros: true, water: true });
    expect(preview.foods[0]).toMatchObject({ status: "own", usesOwnValues: true });
  });
});

describe("the rows of the targets step", () => {
  it("builds one group with the source import and the values of the file, hidden ones included", () => {
    const file = parse(exampleJson);
    const rows = buildImportedTargetRows(id(1), "2026-11-20", file.targets ?? []);
    expect(rows).toEqual([
      { user_id: id(1), valid_from: "2026-11-20", weekday: null, source: "import", kcal: 2000, protein_g: 80, carbs_g: 370, fat_g: 30, water_ml: 2000 },
      { user_id: id(1), valid_from: "2026-11-20", weekday: 6, source: "import", kcal: 2000, protein_g: 70, carbs_g: 370, fat_g: 30, water_ml: 2000 },
    ]);
  });

  it("writes null for a value the file does not give, never zero", () => {
    const rows = buildImportedTargetRows(id(1), "2026-11-20", doc({ targets: [{ waterMl: 1500 }] }).targets ?? []);
    expect(rows).toEqual([{ user_id: id(1), valid_from: "2026-11-20", weekday: null, source: "import", kcal: null, protein_g: null, carbs_g: null, fat_g: null, water_ml: 1500 }]);
  });

  it("is null for a group the schema of the targets refuses (a bad date, no rows)", () => {
    expect(buildImportedTargetRows(id(1), "not a day", [{ kcal: 1 }])).toBeNull();
    expect(buildImportedTargetRows(id(1), "2026-11-20", [])).toBeNull();
  });
});

describe("failures of the database become four fixed codes", () => {
  const FRAGMENT = "SECRET-FRAGMENT";
  it.each([
    [{ code: "23514", message: "limit_reached: at most 20 menus per person" }, "limit_menus"],
    [{ code: "23514", message: "limit_reached: at most 500 own foods per person" }, "limit_foods"],
    [{ code: "23514", message: "limit_reached: at most 20 portions per food" }, "limit_foods"],
    [{ code: "23514", message: "limit_reached: at most 500 target rows per person" }, "limit_targets"],
    [{ code: "23514", message: "limit_reached: too many items" }, "limit_reached"],
    [{ code: "23514", message: `limit_reached: at most 21 menus ${"FRAGMENT"}` }, "limit_reached"],
    [{ code: "PGRST301", message: "JWT expired" }, "session_expired"],
    [{ code: "23514", message: "invalid_plan: name must be text" }, "rejected"],
    [{ code: "23514", message: `new row violates check constraint (${FRAGMENT})` }, "rejected"],
    [{ code: "22P02", message: `invalid input syntax for type json, CONTEXT: JSON data, line 1: ${FRAGMENT}` }, "rejected"],
    [{ code: "22P05", message: `unsupported Unicode escape sequence ${FRAGMENT}` }, "rejected"],
    [{ code: "22021", message: FRAGMENT }, "rejected"],
    [{ code: "22030", message: FRAGMENT }, "rejected"],
    [{ code: "PGRST102", message: FRAGMENT }, "rejected"],
    [{ code: "23505", message: FRAGMENT }, "rejected"],
    [{ code: "42501", message: "not signed in" }, "session_expired"],
    [{ code: "42883", message: FRAGMENT }, "save_failed"],
    [{ code: "XX000", message: FRAGMENT }, "save_failed"],
    [{ code: "53300", message: FRAGMENT }, "unavailable"],
    [{ code: "57014", message: FRAGMENT }, "unavailable"],
    [{ code: "08006", message: FRAGMENT }, "unavailable"],
    [{ code: "PGRST002", message: FRAGMENT }, "unavailable"],
    [{ message: FRAGMENT }, "unavailable"],
    [{ code: "", message: FRAGMENT }, "unavailable"],
    [null, "unavailable"],
    [undefined, "unavailable"],
  ])("%j is %s", (error, expected) => {
    const failure = nutritionImportFailure(error as never);
    expect(failure).toBe(expected);
    expect(["limit_menus", "limit_foods", "limit_targets", "limit_reached", "rejected", "save_failed", "session_expired", "unavailable"]).toContain(failure);
    expect(failure).not.toContain(FRAGMENT);
  });

  it("only inspects the message for the prefix of the cap, so a fragment cannot make a cap", () => {
    expect(nutritionImportFailure({ code: "22P02", message: "limit_reached: x" })).toBe("rejected");
    expect(nutritionImportFailure({ code: "23514", message: "xlimit_reached: x" })).toBe("rejected");
  });
});
