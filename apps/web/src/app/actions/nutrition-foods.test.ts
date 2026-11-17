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
  // One call to public.update_food_with_portions (migration 0041): the database does the whole edit in ONE transaction. The behaviour of the function
  // (swaps, chains, rollback, limits) is tested under real roles in packages/db/src/update-food-with-portions.test.ts
  const base = { ...oats, foodId: FOOD };
  const keep = { portion_0_id: P1, portion_0_label: "cup", portion_0_grams: "80", portion_1_id: P2, portion_1_label: "spoon", portion_1_grams: "10" };
  const rpc = (supabase: ReturnType<typeof makeSupabase>) => supabase.on("rpc", "update_food_with_portions");
  const payload = (supabase: ReturnType<typeof makeSupabase>) => rpc(supabase)[0]?.args[0] as { p_food: Record<string, unknown> };
  const writes = (supabase: ReturnType<typeof makeSupabase>) => supabase.calls.filter((call) => ["insert", "update", "delete", "upsert"].includes(call.method));
  const ok = { "rpc.update_food_with_portions": { data: FOOD } };
  const fails = (code: string, message: string) => ({ "rpc.update_food_with_portions": { error: { code, message } } });

  it("makes ONE call to the function and no other statement: no read, no insert, no update, no delete, no upsert, no food_logs", async () => {
    const supabase = setup(ok);
    expect(await updateFoodAction({}, form({ ...base, created_by: OTHER, ...keep }))).toEqual({ saved: true });
    expect(rpc(supabase)).toHaveLength(1);
    expect(supabase.calls.filter((call) => call.table !== "rpc")).toEqual([]);
    expect(writes(supabase)).toEqual([]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/foods?saved=1", locale: "en" });
  });

  it("sends the food id, the name, the visible values and the complete list of portions, with an id only for a portion that exists, and no owner", async () => {
    const supabase = setup(ok);
    await updateFoodAction({}, form({ ...base, created_by: OTHER, user_id: OTHER, portion_0_id: P1, portion_0_label: "big cup", portion_0_grams: "95,5", portion_3_label: "piece", portion_3_grams: "50" }));
    expect(payload(supabase)).toEqual({
      p_food: { food_id: FOOD, name: "Rolled oats", kcal_per_100g: 389, protein_g: 17, carbs_g: 66, fat_g: 7, portions: [{ id: P1, label: "big cup", grams: 95.5 }, { label: "piece", grams: 50 }] },
    });
    expect(JSON.stringify(payload(supabase))).not.toContain(OTHER);
  });

  it("sends a swap and a chain of renames as they are: the function orders the writes, the app has no temporary labels", async () => {
    const supabase = setup(ok);
    await updateFoodAction({}, form({ ...base, portion_0_id: P1, portion_0_label: "spoon", portion_0_grams: "80", portion_1_id: P2, portion_1_label: "cup", portion_1_grams: "10" }));
    expect(payload(supabase).p_food.portions).toEqual([{ id: P1, label: "spoon", grams: 80 }, { id: P2, label: "cup", grams: 10 }]);
    expect(JSON.stringify(supabase.calls)).not.toContain("~");
  });

  it("sends an empty list when every portion row is empty (the function removes the portions that are not listed)", async () => {
    const supabase = setup(ok);
    await updateFoodAction({}, form(base));
    expect(payload(supabase).p_food.portions).toEqual([]);
  });

  it("leaves a hidden per 100 g value out of the payload, so the function does not read or change it", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    const supabase = setup(ok);
    await updateFoodAction({}, form({ ...base, name: "Renamed" }));
    expect(payload(supabase).p_food).toEqual({ food_id: FOOD, name: "Renamed", portions: [] });
  });

  it("sends a value that was cleared as null (not given), different from one that is hidden", async () => {
    const supabase = setup(ok);
    await updateFoodAction({}, form({ name: "Plain", foodId: FOOD, kcal: "", proteinG: "", carbsG: "", fatG: "" }));
    expect(payload(supabase).p_food).toEqual({ food_id: FOOD, name: "Plain", kcal_per_100g: null, protein_g: null, carbs_g: null, fat_g: null, portions: [] });
  });

  it("validates the whole form before the call: a bad id, a bad second portion or a repeated label send nothing", async () => {
    let supabase = setup(ok);
    expect(await updateFoodAction({}, form({ ...base, foodId: "nope" }))).toEqual({ error: "invalid_input" });
    expect(supabase.calls).toEqual([]);
    supabase = setup(ok);
    expect(await updateFoodAction({}, form({ ...base, ...keep, portion_1_grams: "0", name: "Renamed" }))).toMatchObject({ error: "invalid_input", fieldErrors: { portion_1_grams: "portion_grams" } });
    expect(supabase.calls).toEqual([]);
    supabase = setup(ok);
    expect(await updateFoodAction({}, form({ ...base, ...keep, portion_1_label: "CUP" }))).toMatchObject({ error: "invalid_input", fieldErrors: { portion_1_label: "duplicate_portion" } });
    expect(supabase.calls).toEqual([]);
    supabase = setup(ok);
    expect(await updateFoodAction({}, form({ ...base, portion_0_id: "not-an-id", portion_0_label: "x", portion_0_grams: "5" }))).toMatchObject({ error: "invalid_input", fieldErrors: { portion_0_label: "portion_unknown" } });
    expect(supabase.calls).toEqual([]);
  });

  describe("the answers of the function", () => {
    const run = (results: Record<string, Result | Result[]>, extra: Record<string, string> = {}) => {
      const supabase = setup(results);
      return updateFoodAction({}, form({ ...base, ...keep, ...extra })).then((result) => ({ result, supabase }));
    };

    it("P0002 (the food of somebody else, a missing one or one that is not custom) is not editable", async () => {
      const { result } = await run(fails("P0002", "food_not_found"));
      expect(result).toEqual({ error: "not_editable" });
      expect(mocks.redirect).not.toHaveBeenCalled();
    });

    it("a repeated name is a problem of the name field, a repeated label (only possible after a change made elsewhere) highlights no field", async () => {
      expect((await run(fails("23514", "duplicate_food_name: another food already has that name"))).result).toEqual({ error: "invalid_input", fieldErrors: { name: "duplicate_name" } });
      expect((await run(fails("23514", "duplicate_portion_label: two portions have the same label"))).result).toEqual({ error: "invalid_input" });
    });

    it("an unknown portion points at its field only when exactly one portion has an id, otherwise no field is highlighted", async () => {
      const unknown = fails("23514", "portion_unknown: a portion does not belong to this food");
      const one = await run(unknown, { portion_0_id: "", portion_0_label: "", portion_0_grams: "" });
      expect(one.result).toEqual({ error: "invalid_input", fieldErrors: { portion_1_label: "portion_unknown" } });
      expect((await run(unknown)).result).toEqual({ error: "invalid_input" });
    });

    it("a NUL in the name or in a label is refused by the form check, so it is never sent to the jsonb parser", async () => {
      for (const fields of [{ name: "Oats\u0000" }, { portion_0_label: "cu\u0000p" }, { name: "\u0000" }]) {
        const supabase = setup(ok);
        const result = await updateFoodAction({}, form({ ...base, ...keep, ...fields }));
        expect(result).toMatchObject({ error: "invalid_input" });
        expect(supabase.calls).toEqual([]);
      }
    });

    it("the caps say limit_reached, the sum of macros is the macros field, any other refusal is invalid input", async () => {
      expect((await run(fails("23514", "limit_reached: at most 20 portions per food"))).result).toEqual({ error: "limit_reached" });
      expect((await run(fails("23514", "invalid_food: a value is out of range or not allowed (foods_macro_sum)"))).result).toEqual({ error: "invalid_input", fieldErrors: { macros: "macro_sum" } });
      expect((await run(fails("23514", "invalid_food: a value is out of range or not allowed (food_portions_grams_range)"))).result).toEqual({ error: "invalid_input" });
    });

    it("an outage, a lost session and a throw are fixed codes, and the text of the database is never returned", async () => {
      const secret = "secret text of the database";
      expect((await run(fails("57014", secret))).result).toEqual({ error: "unavailable" });
      expect((await run(fails("XX000", secret))).result).toEqual({ error: "save_failed" });
      expect((await run(fails("42501", secret))).result).toEqual({ error: "save_failed" });
      expect((await run(fails("22P02", secret))).result).toEqual({ error: "save_failed" });
      expect((await run({ "rpc.update_food_with_portions": { throws: true } })).result).toEqual({ error: "unavailable" });
      for (const code of ["P0002", "23514", "XX000", "42501"]) expect(JSON.stringify((await run(fails(code, secret))).result)).not.toContain("secret");
      expect(mocks.redirect).not.toHaveBeenCalled();
    });

    it("never reports a half changed food: the old states restored and partial do not exist any more", async () => {
      for (const results of [fails("XX000", "x"), fails("23514", "x"), fails("P0002", "x")]) {
        const { result } = await run(results);
        expect(result).not.toMatchObject({ error: expect.stringMatching(/^(restored|partial)$/) });
      }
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
