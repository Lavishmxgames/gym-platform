import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase, type Result } from "@/test-supabase";

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  assertConsent: vi.fn(),
  requireConsentForAction: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false } as { status: string; hideCalories: boolean; hideMacros: boolean },
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/lib/consent-gate", () => ({ assertConsent: () => mocks.assertConsent(), requireConsentForAction: () => mocks.requireConsentForAction() }));
vi.mock("@/lib/nutrition-preferences", () => ({ loadNutritionPreferences: async () => mocks.prefs }));

import { createFoodAction, deleteFoodAction, updateFoodAction } from "./nutrition-foods";

// The actions of own foods (issue 210). Fictitious data only.

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";
const FOOD = "33333333-3333-4333-8333-333333333333";
const P1 = "44444444-4444-4444-8444-444444444441";
const P2 = "44444444-4444-4444-8444-444444444442";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const setup = (results: Record<string, Result | Result[]> = {}, user: { id: string } | null = { id: ME }) => {
  const supabase = makeSupabase({ "foods.insert": { data: [{ id: FOOD }] }, ...results }, user);
  mocks.client = supabase.client;
  return supabase;
};
const sent = (supabase: ReturnType<typeof makeSupabase>, table: string, method: string, nth = 0) => supabase.on(table, method)[nth]?.args[0];

const oats = { name: "Rolled oats", kcal: "389", proteinG: "17", carbsG: "66", fatG: "7" };

beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  mocks.redirect.mockReset();
  mocks.assertConsent.mockReset().mockResolvedValue(null);
  mocks.requireConsentForAction.mockReset().mockResolvedValue(undefined);
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false };
  setup();
});
afterEach(() => vi.unstubAllEnvs());

describe("the gate of the food actions", () => {
  const all: [string, (data: FormData) => Promise<unknown>][] = [
    ["createFoodAction", (data) => createFoodAction({}, data)],
    ["updateFoodAction", (data) => updateFoodAction({}, data)],
  ];
  it.each(all)("%s starts with the consent check", async (_name, run) => {
    const supabase = setup();
    mocks.assertConsent.mockResolvedValue("consent_required");
    expect(await run(form(oats))).toEqual({ error: "consent_required" });
    expect(supabase.calls).toEqual([]);
  });
  it.each(all)("%s refuses with feature_off before the database", async (_name, run) => {
    for (const value of [undefined, "", "false", "TRUE"]) {
      vi.stubEnv("NUTRITION_ENABLED", value as string);
      const supabase = setup();
      expect(await run(form(oats))).toEqual({ error: "feature_off" });
      expect(supabase.calls).toEqual([]);
    }
  });
  it.each(all)("%s writes nothing with nutrition off or unreadable", async (_name, run) => {
    for (const status of ["off", "error"]) {
      mocks.prefs = { status, hideCalories: true, hideMacros: true };
      const supabase = setup();
      expect(await run(form(oats))).toEqual({ error: status === "off" ? "nutrition_off" : "unavailable" });
      expect(supabase.calls).toEqual([]);
    }
  });
  it("deleteFoodAction redirects and touches nothing when the release switch is off", async () => {
    vi.stubEnv("NUTRITION_ENABLED", "false");
    const supabase = setup();
    await deleteFoodAction(form({ foodId: FOOD }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app", locale: "en" });
    expect(supabase.calls).toEqual([]);
  });
  it("deleteFoodAction still removes the own food when nutrition is OFF (issue 226) and lands on the neutral page", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    const supabase = setup({ "foods.delete": { data: [{ id: FOOD }] } });
    await deleteFoodAction(form({ foodId: FOOD }));
    expect(supabase.on("foods", "eq").map((call) => call.args)).toEqual([["id", FOOD], ["created_by", ME]]);
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/saved-data?removed=1", locale: "en" });
    setup({ "foods.delete": { data: [] } });
    await deleteFoodAction(form({ foodId: FOOD }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/saved-data?error=remove", locale: "en" });
  });
  it("deleteFoodAction fails closed when the preference cannot be read, and without a session it does nothing", async () => {
    mocks.prefs = { status: "error", hideCalories: true, hideMacros: true };
    let supabase = setup({ "foods.delete": { data: [{ id: FOOD }] } });
    await deleteFoodAction(form({ foodId: FOOD }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition", locale: "en" });
    expect(supabase.on("foods", "delete")).toEqual([]);
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    mocks.redirect.mockClear();
    supabase = setup({ "foods.delete": { data: [{ id: FOOD }] } }, null);
    await deleteFoodAction(form({ foodId: FOOD }));
    expect(supabase.on("foods", "delete")).toEqual([]);
  });
});

describe("createFoodAction", () => {
  it("saves a food with a name only: a food with no values is valid", async () => {
    const supabase = setup();
    expect(await createFoodAction({}, form({ name: "Sliced bread" }))).toEqual({ saved: true });
    expect(sent(supabase, "foods", "insert")).toEqual({ name: "Sliced bread", kcal_per_100g: null, protein_g: null, carbs_g: null, fat_g: null, created_by: ME });
    expect(supabase.on("food_portions", "insert")).toEqual([]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/foods?saved=1", locale: "en" });
  });

  it("saves the values per 100 g and the portions, for the creator of the session, never from the form", async () => {
    const supabase = setup();
    await createFoodAction({}, form({ ...oats, created_by: OTHER, source: "usda", portion_0_label: "cup", portion_0_grams: "80", portion_1_label: "spoon", portion_1_grams: "10,5", portion_5_label: "", portion_5_grams: "" }));
    expect(sent(supabase, "foods", "insert")).toEqual({ name: "Rolled oats", kcal_per_100g: 389, protein_g: 17, carbs_g: 66, fat_g: 7, created_by: ME });
    expect(sent(supabase, "food_portions", "insert")).toEqual([
      { food_id: FOOD, label: "cup", grams: 80 },
      { food_id: FOOD, label: "spoon", grams: 10.5 },
    ]);
    expect(supabase.calls.some((call) => call.method === "upsert")).toBe(false);
  });

  it("does not put a hidden value in the statement even when it is sent", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: false };
    let supabase = setup();
    await createFoodAction({}, form(oats));
    expect(Object.keys(sent(supabase, "foods", "insert") as object)).toEqual(["name", "protein_g", "carbs_g", "fat_g", "created_by"]);
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    supabase = setup();
    expect(await createFoodAction({}, form({ ...oats, kcal: "abc", proteinG: "9999" }))).toEqual({ saved: true });
    expect(Object.keys(sent(supabase, "foods", "insert") as object)).toEqual(["name", "created_by"]);
  });

  it.each([
    ["kcal 1001", { kcal: "1001" }, { kcal: "range" }],
    ["negative kcal", { kcal: "-1" }, { kcal: "number" }],
    ["protein 101", { proteinG: "101", carbsG: "", fatG: "" }, { proteinG: "range" }],
    ["fat letters", { fatG: "x" }, { fatG: "number" }],
    ["the sum above 105", { proteinG: "40", carbsG: "40", fatG: "26" }, { macros: "macro_sum" }],
    ["an empty name", { name: " " }, { name: "name_required" }],
    ["a name with NUL", { name: "a\u0000" }, { name: "name_invalid" }],
    ["a name above 120", { name: "n".repeat(121) }, { name: "name_invalid" }],
    ["a portion with grams and no label", { portion_0_label: "", portion_0_grams: "5" }, { portion_0_label: "portion_label" }],
    ["a portion with a label and no grams", { portion_0_label: "cup", portion_0_grams: "" }, { portion_0_grams: "portion_grams" }],
    ["a portion of 0 g", { portion_0_label: "cup", portion_0_grams: "0" }, { portion_0_grams: "portion_grams" }],
    ["a portion above 5000 g", { portion_0_label: "cup", portion_0_grams: "5001" }, { portion_0_grams: "portion_grams" }],
    ["a portion label above 60", { portion_0_label: "c".repeat(61), portion_0_grams: "5" }, { portion_0_label: "portion_label" }],
    ["two portions with the same label ignoring case", { portion_0_label: "Cup", portion_0_grams: "5", portion_1_label: "cup", portion_1_grams: "6" }, { portion_1_label: "duplicate_portion" }],
  ])("refuses %s on its own field and writes nothing", async (_label, patch, fieldErrors) => {
    const supabase = setup();
    expect(await createFoodAction({}, form({ ...oats, ...patch }))).toEqual({ error: "invalid_input", fieldErrors });
    expect(supabase.on("foods", "insert")).toEqual([]);
  });

  it("accepts the edges: kcal 1000, a macro sum of 105, 20 portions", async () => {
    const supabase = setup();
    const portions = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [[`portion_${index}_label`, `p${index}`], [`portion_${index}_grams`, "10"]]).flat());
    expect(await createFoodAction({}, form({ name: "Edge", kcal: "1000", proteinG: "35", carbsG: "35", fatG: "35", ...portions }))).toEqual({ saved: true });
    expect((sent(supabase, "food_portions", "insert") as unknown[]).length).toBe(20);
  });

  it("says the name exists when the database reports a duplicate, and does not echo its text", async () => {
    setup({ "foods.insert": { error: { code: "23505", message: 'duplicate key value violates unique constraint "foods_name_unique" Key (lower(name))=(oats)' } } });
    const result = await createFoodAction({}, form(oats));
    expect(result).toEqual({ error: "invalid_input", fieldErrors: { name: "duplicate_name" } });
    expect(JSON.stringify(result)).not.toMatch(/constraint|Key/);
  });

  it("maps the cap, and the other failures, to fixed codes", async () => {
    setup({ "foods.insert": { error: { code: "23514", message: "limit_reached: at most 500 own foods" } } });
    expect(await createFoodAction({}, form(oats))).toEqual({ error: "limit_reached" });
    setup({ "foods.insert": { error: { code: "XX000", message: "Rolled oats" } } });
    expect(await createFoodAction({}, form(oats))).toEqual({ error: "save_failed" });
    setup({ "foods.insert": { error: { message: "fetch failed" } } });
    expect(await createFoodAction({}, form(oats))).toEqual({ error: "unavailable" });
  });

  it("takes the food back when the portions fail, so no half saved food stays", async () => {
    const supabase = setup({ "food_portions.insert": { error: { code: "23514", message: "limit_reached: at most 20 portions" } } });
    expect(await createFoodAction({}, form({ ...oats, portion_0_label: "cup", portion_0_grams: "80" }))).toEqual({ error: "limit_reached" });
    expect(supabase.on("foods", "delete")).toHaveLength(1);
    expect(supabase.on("foods", "eq").map((call) => call.args)).toEqual([["id", FOOD], ["created_by", ME]]);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

describe("createFoodAction when a save fails half way", () => {
  const withPortion = { ...oats, portion_0_label: "cup", portion_0_grams: "80" };
  const dup = { error: { code: "23505", message: "duplicate key" } };

  it("says the food was saved without its portions when taking it back fails too", async () => {
    const supabase = setup({ "food_portions.insert": { error: { code: "XX000", message: "boom" } }, "foods.delete": { error: { code: "XX000", message: "boom" } } });
    expect(await createFoodAction({}, form(withPortion))).toEqual({ error: "created_without_portions" });
    expect(supabase.on("foods", "delete")).toHaveLength(1);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("completes the food that a failed save left without portions, instead of a confusing duplicate error", async () => {
    const supabase = setup({ "foods.insert": dup, "foods.select": { data: [{ id: FOOD }] }, "food_portions.select": { data: [] }, "foods.update": { data: [{ id: FOOD }] } });
    expect(await createFoodAction({}, form(withPortion))).toEqual({ saved: true });
    expect(sent(supabase, "foods", "update")).toEqual({ name: "Rolled oats", kcal_per_100g: 389, protein_g: 17, carbs_g: 66, fat_g: 7 });
    expect(sent(supabase, "food_portions", "insert")).toEqual([{ food_id: FOOD, label: "cup", grams: 80 }]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/foods?saved=1", locale: "en" });
  });

  it("never deletes the food it is completing, and says so when completing fails too", async () => {
    const supabase = setup({ "foods.insert": dup, "foods.select": { data: [{ id: FOOD }] }, "food_portions.select": { data: [] }, "foods.update": { data: [{ id: FOOD }] }, "food_portions.insert": { error: { code: "XX000", message: "boom" } } });
    expect(await createFoodAction({}, form(withPortion))).toEqual({ error: "created_without_portions" });
    expect(supabase.on("foods", "delete")).toEqual([]);
  });

  it("is a duplicate name when the existing food has portions, when the form has none, and when the lookup is not exactly one food", async () => {
    for (const [results, fields] of [
      [{ "foods.insert": dup, "foods.select": { data: [{ id: FOOD }] }, "food_portions.select": { data: [{ id: P1 }] } }, withPortion],
      [{ "foods.insert": dup, "foods.select": { data: [{ id: FOOD }] } }, oats],
      [{ "foods.insert": dup, "foods.select": { data: [{ id: FOOD }, { id: OTHER }] } }, withPortion],
      [{ "foods.insert": dup, "foods.select": { data: null, error: { code: "57014" } } }, withPortion],
    ] as [Record<string, Result>, Record<string, string>][]) {
      const supabase = setup(results);
      expect(await createFoodAction({}, form(fields))).toEqual({ error: "invalid_input", fieldErrors: { name: "duplicate_name" } });
      expect(supabase.on("foods", "update")).toEqual([]);
    }
  });

  it("looks for the same name as text: the wildcards of a LIKE pattern are escaped, and only own foods are searched", async () => {
    const supabase = setup({ "foods.insert": dup, "foods.select": { data: [] } });
    await createFoodAction({}, form({ ...withPortion, name: "100% oats_" }));
    expect(supabase.on("foods", "ilike").map((call) => call.args)).toEqual([["name", "100\\% oats\\_"]]);
    expect(supabase.on("foods", "eq").map((call) => call.args)).toEqual([["created_by", ME]]);
  });
});

describe("updateFoodAction", () => {
  const current = [{ id: P1, label: "cup", grams: "80.00" }, { id: P2, label: "spoon", grams: "10.00" }];
  const base = { ...oats, foodId: FOOD };
  const keep = { portion_0_id: P1, portion_0_label: "cup", portion_0_grams: "80", portion_1_id: P2, portion_1_label: "spoon", portion_1_grams: "10" };
  const ok = { "foods.select": { data: { id: FOOD } }, "food_portions.select": { data: current }, "foods.update": { data: [{ id: FOOD }] } };
  const boom = { error: { code: "XX000", message: "secret text of the database" } };
  const writes = (supabase: ReturnType<typeof makeSupabase>) => supabase.calls.filter((call) => ["insert", "update", "delete"].includes(call.method)).map((call) => `${call.table}.${call.method}`);
  const labels = (supabase: ReturnType<typeof makeSupabase>) => supabase.on("food_portions", "update").map((call) => (call.args[0] as { label: string }).label);

  it("updates the food by id and creator, with the name and the visible values only, never an upsert, and writes nothing to the portions when they did not change", async () => {
    const supabase = setup(ok);
    expect(await updateFoodAction({}, form({ ...base, created_by: OTHER, ...keep }))).toEqual({ saved: true });
    expect(sent(supabase, "foods", "update")).toEqual({ name: "Rolled oats", kcal_per_100g: 389, protein_g: 17, carbs_g: 66, fat_g: 7 });
    expect(writes(supabase)).toEqual(["foods.update"]);
    expect(supabase.calls.some((call) => call.method === "upsert" || call.table === "food_logs")).toBe(false);
  });

  it("checks that the food is the person's and reads the snapshot BEFORE it writes anything", async () => {
    const supabase = setup(ok);
    await updateFoodAction({}, form({ ...base, ...keep }));
    const firstWrite = supabase.calls.findIndex((call) => ["insert", "update", "delete"].includes(call.method));
    const snapshot = supabase.calls.findIndex((call) => call.table === "food_portions" && call.method === "select");
    expect(snapshot).toBeGreaterThanOrEqual(0);
    expect(snapshot).toBeLessThan(firstWrite);
    expect(supabase.on("foods", "eq").slice(0, 2).map((call) => call.args)).toEqual([["id", FOOD], ["created_by", ME]]);
  });

  it("does the portion work BEFORE the destructive update of the food", async () => {
    const supabase = setup(ok);
    await updateFoodAction({}, form({ ...base, name: "Renamed", portion_0_id: P1, portion_0_label: "big cup", portion_0_grams: "95,5", portion_3_label: "piece", portion_3_grams: "50" }));
    expect(writes(supabase)).toEqual(["food_portions.delete", "food_portions.update", "food_portions.update", "food_portions.insert", "foods.update"]);
  });

  it("swaps two labels through temporary labels, so there is no false duplicate", async () => {
    const supabase = setup(ok);
    expect(await updateFoodAction({}, form({ ...base, portion_0_id: P1, portion_0_label: "spoon", portion_0_grams: "80", portion_1_id: P2, portion_1_label: "cup", portion_1_grams: "10" }))).toEqual({ saved: true });
    const sentLabels = labels(supabase);
    expect(sentLabels).toHaveLength(4);
    // First both rows move to labels that nobody types and that are unique, then each gets its final label
    expect(sentLabels[0]).toMatch(/^~/);
    expect(sentLabels[1]).toMatch(/^~/);
    expect(sentLabels[0]).not.toBe(sentLabels[1]);
    expect(sentLabels.slice(2)).toEqual(["spoon", "cup"]);
    expect(sent(supabase, "food_portions", "update", 2)).toEqual({ label: "spoon", grams: 80 });
  });

  it("renames in a chain (A to B while B becomes C) the same way", async () => {
    const supabase = setup(ok);
    await updateFoodAction({}, form({ ...base, portion_0_id: P1, portion_0_label: "spoon", portion_0_grams: "80", portion_1_id: P2, portion_1_label: "ladle", portion_1_grams: "10" }));
    expect(labels(supabase).slice(0, 2).every((label) => label.startsWith("~"))).toBe(true);
    expect(labels(supabase).slice(2)).toEqual(["spoon", "ladle"]);
  });

  it("does not move a portion to a temporary label when only its grams change, and frees the label of a removed portion first", async () => {
    let supabase = setup(ok);
    await updateFoodAction({}, form({ ...base, portion_0_id: P1, portion_0_label: "cup", portion_0_grams: "90", portion_1_id: P2, portion_1_label: "spoon", portion_1_grams: "10" }));
    expect(supabase.on("food_portions", "update").map((call) => call.args[0])).toEqual([{ label: "cup", grams: 90 }]);
    supabase = setup(ok);
    await updateFoodAction({}, form({ ...base, portion_1_id: P2, portion_1_label: "cup", portion_1_grams: "10" }));
    expect(writes(supabase)).toEqual(["food_portions.delete", "food_portions.update", "food_portions.update", "foods.update"]);
  });

  it("leaves a hidden per 100 g value out of the statement", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    const supabase = setup({ ...ok, "food_portions.select": { data: [] } });
    await updateFoodAction({}, form({ ...base, name: "Renamed" }));
    expect(sent(supabase, "foods", "update")).toEqual({ name: "Renamed" });
  });

  it("says not editable and writes nothing when the food is not the person's or the id is not an id, and refuses a portion id the food does not have", async () => {
    let supabase = setup({ "foods.select": { data: null } });
    expect(await updateFoodAction({}, form(base))).toEqual({ error: "not_editable" });
    expect(supabase.on("food_portions", "select")).toEqual([]);
    expect(writes(supabase)).toEqual([]);
    supabase = setup(ok);
    const result = await updateFoodAction({}, form({ ...base, portion_0_id: "55555555-5555-4555-8555-555555555555", portion_0_label: "x", portion_0_grams: "5" }));
    expect(result).toMatchObject({ error: "invalid_input", fieldErrors: { portion_0_label: "portion_unknown" } });
    expect(writes(supabase)).toEqual([]);
    expect(await updateFoodAction({}, form({ ...base, foodId: "nope" }))).toEqual({ error: "invalid_input" });
  });

  it("validates the whole form before it writes: a bad second portion stops everything", async () => {
    const supabase = setup(ok);
    const result = await updateFoodAction({}, form({ ...base, ...keep, portion_1_grams: "0", name: "Renamed" }));
    expect(result).toMatchObject({ error: "invalid_input", fieldErrors: { portion_1_grams: "portion_grams" } });
    expect(supabase.calls).toEqual([]);
  });

  describe("a failure at each step is taken back and reported honestly", () => {
    const form1 = { ...base, name: "Renamed", portion_0_id: P1, portion_0_label: "spoon", portion_0_grams: "80", portion_1_id: P2, portion_1_label: "cup", portion_1_grams: "10", portion_4_label: "piece", portion_4_grams: "50" };
    const changedState = [{ id: P1, label: "spoon", grams: "80.00" }, { id: P2, label: "cup", grams: "10.00" }];

    it("a removal fails: the food is as it was", async () => {
      const supabase = setup({ ...ok, "food_portions.delete": boom });
      const result = await updateFoodAction({}, form({ ...base, portion_1_id: P2, portion_1_label: "spoon", portion_1_grams: "10" }));
      expect(result).toEqual({ error: "restored" });
      expect(supabase.on("foods", "update")).toEqual([]);
      expect(JSON.stringify(result)).not.toContain("secret");
      expect(mocks.redirect).not.toHaveBeenCalled();
    });

    it("a temporary label fails: the food is as it was", async () => {
      const supabase = setup({ ...ok, "food_portions.update": [boom, {}] });
      expect(await updateFoodAction({}, form(form1))).toEqual({ error: "restored" });
      expect(supabase.on("foods", "update")).toEqual([]);
    });

    it("a final label hits a duplicate: the portion field says so and the food is put back", async () => {
      const supabase = setup({ ...ok, "food_portions.update": [{}, {}, { error: { code: "23505", message: "dup" } }, {}, {}] });
      const result = await updateFoodAction({}, form(form1));
      expect(result).toMatchObject({ error: "invalid_input", fieldErrors: { portion_0_label: "duplicate_portion" } });
      expect(supabase.on("foods", "update")).toEqual([]);
    });

    it("an insert fails: the portions that were added are removed again by their label, and the others are put back", async () => {
      const supabase = setup({ ...ok, "food_portions.insert": [boom], "food_portions.select": [{ data: current }, { data: changedState }] });
      expect(await updateFoodAction({}, form(form1))).toEqual({ error: "restored" });
      expect(supabase.on("food_portions", "delete").length).toBe(1);
      expect(supabase.on("food_portions", "eq").map((call) => call.args)).toContainEqual(["label", "piece"]);
      // The two swapped rows go through temporary labels and back to cup and spoon
      const back = supabase.on("food_portions", "update").map((call) => call.args[0] as { label: string; grams?: number }).slice(-4);
      expect(back[0]?.label).toMatch(/^~/);
      expect(back[1]?.label).toMatch(/^~/);
      expect(back.slice(2)).toEqual([{ label: "cup", grams: 80 }, { label: "spoon", grams: 10 }]);
      expect(supabase.on("foods", "update")).toEqual([]);
    });

    it("the cap on portions stops the insert and says so, with the food put back", async () => {
      setup({ ...ok, "food_portions.insert": { error: { code: "23514", message: "limit_reached: at most 20 portions per food" } }, "food_portions.select": [{ data: current }, { data: current }] });
      expect(await updateFoodAction({}, form(form1))).toEqual({ error: "limit_reached" });
    });

    it("the update of the food fails: the portions are restored from the snapshot, a removed one is inserted again", async () => {
      const supabase = setup({ ...ok, "foods.update": boom, "food_portions.select": [{ data: current }, { data: [changedState[0]] }] });
      const result = await updateFoodAction({}, form({ ...form1, portion_1_id: "", portion_1_label: "", portion_1_grams: "" }));
      expect(result).toEqual({ error: "restored" });
      expect(supabase.on("food_portions", "insert").some((call) => JSON.stringify(call.args[0]).includes('"spoon"'))).toBe(true);
    });

    it("the update of the food hits a duplicate name: the name field says so and the portions are put back", async () => {
      const supabase = setup({ ...ok, "foods.update": { error: { code: "23505", message: "dup" } }, "food_portions.select": [{ data: current }, { data: changedState }] });
      expect(await updateFoodAction({}, form(form1))).toEqual({ error: "invalid_input", fieldErrors: { name: "duplicate_name" } });
      expect(supabase.on("food_portions", "update").length).toBeGreaterThan(4);
    });

    it("the food row is not changed by the database (no row back): the portions are put back and it says not editable", async () => {
      setup({ ...ok, "foods.update": { data: [] }, "food_portions.select": [{ data: current }, { data: changedState }] });
      expect(await updateFoodAction({}, form(form1))).toEqual({ error: "not_editable" });
    });

    it("when putting the portions back fails too, it says the food may be half changed, never that nothing changed", async () => {
      for (const results of [
        { "food_portions.insert": [boom], "food_portions.delete": boom },
        { "foods.update": boom, "food_portions.select": [{ data: current }, { data: null, error: { code: "57014" } }] },
        { "foods.update": boom, "food_portions.select": [{ data: current }, { data: changedState }], "food_portions.update": [{}, {}, {}, {}, boom] },
        { "foods.update": { data: [] }, "food_portions.select": [{ data: current }, { data: changedState }], "food_portions.update": [{}, {}, {}, {}, boom] },
      ] as Record<string, Result | Result[]>[]) {
        setup({ ...ok, ...results });
        const result = await updateFoodAction({}, form(form1));
        expect(result).toEqual({ error: "partial" });
        expect(JSON.stringify(result)).not.toContain("secret");
      }
      expect(mocks.redirect).not.toHaveBeenCalled();
    });
  });
});

describe("deleteFoodAction", () => {
  it("removes the own food by id and creator, and does not touch the log: its entries keep their copied values", async () => {
    const supabase = setup({ "foods.delete": { data: [{ id: FOOD }] } });
    await deleteFoodAction(form({ foodId: FOOD }));
    expect(supabase.on("foods", "eq").map((call) => call.args)).toEqual([["id", FOOD], ["created_by", ME]]);
    expect(supabase.calls.some((call) => call.table === "food_logs")).toBe(false);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/foods?removed=1", locale: "en" });
  });

  it("goes back with an error when nothing was removed or the id is not an id", async () => {
    setup({ "foods.delete": { data: [] } });
    await deleteFoodAction(form({ foodId: FOOD }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/foods?error=remove", locale: "en" });
    const supabase = setup();
    await deleteFoodAction(form({ foodId: "nope" }));
    expect(supabase.on("foods", "delete")).toEqual([]);
  });

  it("starts with the consent check", async () => {
    mocks.requireConsentForAction.mockRejectedValue(new Error("refused"));
    const supabase = setup();
    await expect(deleteFoodAction(form({ foodId: FOOD }))).rejects.toThrow("refused");
    expect(supabase.calls).toEqual([]);
  });
});
