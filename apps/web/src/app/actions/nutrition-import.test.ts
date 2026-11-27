import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildImportedTargetRows, parseNutritionText, resolveMealPlan } from "@gym/shared";
import { makeSupabase, type Result } from "@/test-supabase";

// The three actions of the import from a file (issue 211). The consent comes first, then the release switch, then the preferences, and a failure is a
// fixed code: the message, detail and where of the driver never come out, and nothing is logged. All data is fictitious.

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  assertConsent: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false, hideWater: false } as { status: string; hideCalories: boolean; hideMacros: boolean; hideWater?: boolean },
}));

vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/lib/consent-gate", () => ({ assertConsent: () => mocks.assertConsent(), requireConsentForAction: async () => undefined }));
vi.mock("@/lib/nutrition-preferences", () => ({ loadNutritionPreferences: async () => mocks.prefs }));

import { previewNutritionImportAction, saveImportedMenuAction, saveImportedTargetsAction } from "./nutrition-import";

const ME = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FRAGMENT = "ZZ-SECRET-FRAGMENT";

const file = JSON.stringify({
  version: 1,
  name: "Example menu",
  targets: [{ kcal: 4321.87, proteinG: 91.11, waterMl: 2345 }, { weekday: 6, kcal: 4322.87 }],
  foods: [{ name: "Example oats", kcalPer100g: 876.54, portions: [{ label: "cup", grams: 90 }] }],
  menu: [{ meals: [{ meal: "breakfast", items: [{ food: "Example oats", amount: 1.5, unit: "portion", portion: "cup", kcal: 7777.77 }, { text: "Tea", amount: 1, unit: "cup_liquid" }, { food: "Mystery bread", amount: 50, unit: "g" }] }] }],
});
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const TEXT_DECISION = JSON.stringify({ "mystery bread": { action: "text" } });
const setup = (results: Record<string, Result | Result[]> = {}, user: { id: string } | null = { id: ME }) => {
  const supabase = makeSupabase({ "profiles.select": { data: { timezone: "UTC" } }, "foods.select": { data: [] }, ...results }, user);
  mocks.client = supabase.client;
  return supabase;
};
const logs = () => ["log", "info", "warn", "error", "debug"].map((method) => vi.spyOn(console, method as "log").mockImplementation(() => undefined));

beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  mocks.assertConsent.mockReset().mockResolvedValue(null);
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false, hideWater: false };
  setup();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const actions = [
  ["previewNutritionImportAction", (data: FormData) => previewNutritionImportAction({}, data)],
  ["saveImportedMenuAction", (data: FormData) => saveImportedMenuAction({}, data)],
  ["saveImportedTargetsAction", (data: FormData) => saveImportedTargetsAction({}, data)],
] as const;

describe.each(actions)("%s: the gates", (_name, run) => {
  const valid = form({ file, decisions: TEXT_DECISION, useTargets: "on", validFrom: "2026-11-15" });

  it("starts with the consent check and touches nothing when it refuses", async () => {
    for (const refusal of ["consent_required", "unavailable"]) {
      const supabase = setup();
      mocks.assertConsent.mockResolvedValueOnce(refusal);
      expect(await run(valid)).toEqual({ error: refusal });
      expect(supabase.calls).toEqual([]);
    }
  });

  it("refuses with feature_off before touching the database when the release switch is off, whatever the preferences say", async () => {
    for (const value of [undefined, "", "false", "TRUE", "1", " true"]) {
      vi.stubEnv("NUTRITION_ENABLED", value as string);
      const supabase = setup();
      expect(await run(valid)).toEqual({ error: "feature_off" });
      expect(supabase.calls).toEqual([]);
    }
  });

  it("writes and reads nothing for a person with nutrition off or preferences that cannot be read", async () => {
    for (const status of ["off", "error"]) {
      const supabase = setup();
      mocks.prefs = { status, hideCalories: true, hideMacros: true, hideWater: true };
      expect(await run(valid)).toEqual({ error: status === "off" ? "nutrition_off" : "unavailable" });
      expect(supabase.calls).toEqual([]);
    }
  });

  it("does nothing for a signed out request", async () => {
    const supabase = setup({}, null);
    expect(await run(valid)).toEqual({});
    expect(supabase.calls.filter((call) => call.method !== "getUser")).toEqual([]);
  });

  it("refuses a missing, empty or giant file without reading anything", async () => {
    for (const bad of [form({ useTargets: "on", validFrom: "2026-11-15" }), form({ file: "", useTargets: "on" }), form({ file: "x".repeat(200_000), useTargets: "on" })]) {
      const supabase = setup();
      const result = await run(bad);
      expect(["invalid_input", undefined]).toContain((result as { error?: string }).error);
      expect(supabase.on("foods", "select")).toEqual([]);
      expect(supabase.on("rpc", "create_meal_plan")).toEqual([]);
      expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
    }
  });
});

describe("previewNutritionImportAction", () => {
  it("answers with the preview and writes nothing", async () => {
    const supabase = setup();
    const result = await previewNutritionImportAction({}, form({ file }));
    expect(result.preview?.name).toBe("Example menu");
    expect(result.preview?.counts).toEqual({ items: 3, itemsWithoutAmount: 0, foodsToCreate: 1 });
    expect(supabase.on("rpc", "create_meal_plan")).toEqual([]);
    expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
    expect(supabase.on("foods", "insert")).toEqual([]);
  });

  it("reads the own foods with the id, the name and the portions only: never a kcal or a macro column", async () => {
    const supabase = setup();
    await previewNutritionImportAction({}, form({ file }));
    const selects = supabase.on("foods", "select");
    expect(selects).toHaveLength(1);
    expect(selects[0]?.args[0]).toBe("id, name, food_portions(label, grams)");
    expect(JSON.stringify(supabase.calls)).not.toMatch(/kcal_per_100g|protein_g|carbs_g|fat_g/);
    expect(supabase.on("foods", "eq")[0]?.args).toEqual(["created_by", ME]);
  });

  it("matches the own foods of the person by name and offers them where an answer is needed", async () => {
    setup({ "foods.select": { data: [{ id: id(5), name: "EXAMPLE OATS", food_portions: [{ label: "Cup", grams: "80.5" }] }, { id: id(6), name: "Pantry", food_portions: [] }] } });
    const { preview } = await previewNutritionImportAction({}, form({ file }));
    expect(preview?.foods.map((food) => [food.key, food.status])).toEqual([["example oats", "own"], ["mystery bread", "unknown"]]);
    expect(preview?.ownChoices).toEqual([{ id: id(5), name: "EXAMPLE OATS" }, { id: id(6), name: "Pantry" }]);
  });

  it("returns the problems of a bad file as lines and codes, reads nothing and repeats nothing of the text", async () => {
    const supabase = setup();
    const bad = `{\n"version": 1,\n"name": "${FRAGMENT}",\n"${FRAGMENT}": 1\n}`;
    const result = await previewNutritionImportAction({}, form({ file: bad }));
    expect(result).toEqual({ error: "invalid_file", issues: [{ line: 4, code: "unknown_key" }], truncated: 0 });
    expect(JSON.stringify(result)).not.toContain(FRAGMENT);
    expect(supabase.on("foods", "select")).toEqual([]);
  });

  describe("the numbers the person hides never leave the server", () => {
    const sentinels = ["4321.87", "4322.87", "876.54", "7777.77"];
    it("sends no calories with hide_calories on, and says so with a flag", async () => {
      mocks.prefs = { status: "on", hideCalories: true, hideMacros: false, hideWater: false };
      const result = await previewNutritionImportAction({}, form({ file }));
      for (const value of sentinels) expect(JSON.stringify(result), value).not.toContain(value);
      expect(JSON.stringify(result)).toContain("91.11");
      expect(result.preview?.hidden).toEqual({ kcal: true, macros: false, water: false });
    });

    it("sends no macros with hide_macros on", async () => {
      mocks.prefs = { status: "on", hideCalories: false, hideMacros: true, hideWater: false };
      const result = await previewNutritionImportAction({}, form({ file }));
      expect(JSON.stringify(result)).not.toContain("91.11");
      expect(JSON.stringify(result)).toContain("4321.87");
      expect(result.preview?.hidden).toEqual({ kcal: false, macros: true, water: false });
    });

    it("sends only the water with both on", async () => {
      mocks.prefs = { status: "on", hideCalories: true, hideMacros: true, hideWater: false };
      const result = await previewNutritionImportAction({}, form({ file }));
      for (const value of [...sentinels, "91.11"]) expect(JSON.stringify(result), value).not.toContain(value);
      expect(result.preview?.targets[0]?.values).toEqual({ waterMl: 2345 });
      expect(result.preview?.targets[1]).toEqual({ weekday: 6, values: {}, allHidden: true });
    });
  });
});

describe("saveImportedMenuAction", () => {
  const expectedPlan = (own: Parameters<typeof resolveMealPlan>[1] = []) => {
    const parsed = parseNutritionText(file);
    if (!parsed.ok) throw new Error("fixture");
    const resolved = resolveMealPlan(parsed.doc, own, new Map([["mystery bread", { action: "text" as const }]]));
    if (!resolved.ok) throw new Error("fixture");
    return resolved.payload;
  };

  it("makes ONE call to create_meal_plan with the payload of the shared builder, and nothing else", async () => {
    const supabase = setup({ "rpc.create_meal_plan": { data: id(9) } });
    const result = await saveImportedMenuAction({}, form({ file, decisions: TEXT_DECISION }));
    expect(result).toEqual({ saved: true });
    const calls = supabase.on("rpc", "create_meal_plan");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args[0]).toEqual({ p_plan: expectedPlan() });
    // The payload names no owner, no status and no id of a plan: the function decides them
    expect(JSON.stringify(calls[0]?.args[0])).not.toMatch(/user_id|"status"|owner/);
    // Never targets in the same step, never a direct write of a food or a plan
    expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
    expect(supabase.on("nutrition_targets", "select")).toEqual([]);
    expect(supabase.on("foods", "insert")).toEqual([]);
    expect(supabase.on("meal_plans", "insert")).toEqual([]);
  });

  it("stores the numbers as the file wrote them even when the person hides them (storage works as before)", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true, hideWater: false };
    const supabase = setup({ "rpc.create_meal_plan": { data: id(9) } });
    expect(await saveImportedMenuAction({}, form({ file, decisions: TEXT_DECISION }))).toEqual({ saved: true });
    const sent = JSON.stringify(supabase.on("rpc", "create_meal_plan")[0]?.args[0]);
    expect(sent).toContain("7777.77");
    expect(sent).toContain("876.54");
  });

  it("does not make a second draft of the same name made in the last 10 minutes, and reads ids only", async () => {
    const supabase = setup({ "meal_plans.select": { data: [{ id: id(3) }] }, "rpc.create_meal_plan": { data: id(9) } });
    expect(await saveImportedMenuAction({}, form({ file, decisions: TEXT_DECISION }))).toEqual({ error: "duplicate_draft" });
    expect(supabase.on("rpc", "create_meal_plan")).toEqual([]);
    const select = supabase.on("meal_plans", "select");
    expect(select[0]?.args[0]).toBe("id");
    const eq = supabase.on("meal_plans", "eq").map((call) => call.args);
    expect(eq).toEqual([["user_id", ME], ["source", "import"], ["name", "Example menu"]]);
    expect(supabase.on("meal_plans", "gte")[0]?.args[0]).toBe("created_at");
    expect(supabase.on("meal_plans", "gte")[0]?.args[1]).toBe("2026-11-15T11:50:00.000Z");
  });

  it("does not save while a food has no answer, and says so without touching the database more", async () => {
    const supabase = setup({ "rpc.create_meal_plan": { data: id(9) } });
    expect(await saveImportedMenuAction({}, form({ file }))).toEqual({ error: "unresolved" });
    expect(supabase.on("rpc", "create_meal_plan")).toEqual([]);
  });

  it("applies an answer that points to an own food, and refuses one that points to a food that is not the person's", async () => {
    const mine = [{ id: id(5), name: "Sourdough", food_portions: [] }];
    const decisions = (foodId: string) => JSON.stringify({ "mystery bread": { action: "use", foodId } });
    let supabase = setup({ "foods.select": { data: mine }, "rpc.create_meal_plan": { data: id(9) } });
    expect(await saveImportedMenuAction({}, form({ file, decisions: decisions(id(5)) }))).toEqual({ saved: true });
    expect(JSON.stringify(supabase.on("rpc", "create_meal_plan")[0]?.args[0])).toContain(`"food_id":"${id(5)}"`);
    supabase = setup({ "foods.select": { data: mine }, "rpc.create_meal_plan": { data: id(9) } });
    expect(await saveImportedMenuAction({}, form({ file, decisions: decisions(id(77)) }))).toEqual({ error: "unresolved" });
    expect(supabase.on("rpc", "create_meal_plan")).toEqual([]);
  });

  it("refuses malformed decisions and a file with no menu line", async () => {
    for (const decisions of ["not json", "[]", '{"a":{"action":"drop"}}', '{"a":{"action":"use","foodId":"x"}}']) {
      const supabase = setup();
      expect(await saveImportedMenuAction({}, form({ file, decisions }))).toEqual({ error: "invalid_input" });
      expect(supabase.on("rpc", "create_meal_plan")).toEqual([]);
    }
    const supabase = setup();
    expect(await saveImportedMenuAction({}, form({ file: JSON.stringify({ version: 1, name: "Only targets", targets: [{ kcal: 2000 }] }) }))).toEqual({ error: "invalid_input" });
    expect(supabase.on("rpc", "create_meal_plan")).toEqual([]);
  });

  it("asks first when an own food lacks the portion, then reports it with the line if the person still uses that food", async () => {
    const supabase = setup({ "foods.select": { data: [{ id: id(5), name: "Sourdough", food_portions: [] }] } });
    const portionFile = ["{", '  "version": 1,', '  "name": "N",', '  "menu": [{ "meals": [{ "meal": "lunch", "items": [', '    { "food": "Sourdough", "amount": 2, "unit": "portion", "portion": "slice" }', "  ] }] }]", "}"].join("\n");
    expect(await saveImportedMenuAction({}, form({ file: portionFile, decisions: "{}" }))).toEqual({ error: "unresolved" });
    const result = await saveImportedMenuAction({}, form({ file: portionFile, decisions: JSON.stringify({ sourdough: { action: "use", foodId: id(5) } }) }));
    expect(result).toEqual({ error: "invalid_file", issues: [{ line: 5, code: "portion_not_in_food" }] });
    expect(supabase.on("rpc", "create_meal_plan")).toEqual([]);
  });

  it.each([
    [{ code: "23514", message: "limit_reached: at most 20 menus per person" }, "limit_menus"],
    [{ code: "23514", message: "limit_reached: at most 500 own foods per person" }, "limit_foods"],
    [{ code: "23514", message: "limit_reached: too many foods" }, "limit_reached"],
    [{ code: "23514", message: "invalid_plan: name must be text" }, "rejected"],
    [{ code: "22P05", message: `unsupported Unicode escape sequence ${FRAGMENT}`, details: `\\u0000 cannot be converted to text. CONTEXT: JSON data, line 1: ${FRAGMENT}`, hint: FRAGMENT }, "rejected"],
    [{ code: "22P02", message: `invalid input syntax for type json ${FRAGMENT}`, details: FRAGMENT }, "rejected"],
    [{ code: "42501", message: "not signed in" }, "session_expired"],
    [{ code: "PGRST301", message: `JWT expired ${FRAGMENT}` }, "session_expired"],
    [{ code: "57014", message: FRAGMENT }, "unavailable"],
    [{ message: FRAGMENT }, "unavailable"],
  ])("maps the database failure %j to the fixed code %s, and returns and logs nothing of the driver", async (error, expected) => {
    const spies = logs();
    setup({ "rpc.create_meal_plan": { error } });
    const result = await saveImportedMenuAction({}, form({ file, decisions: TEXT_DECISION }));
    expect(result).toEqual({ error: expected });
    expect(JSON.stringify(result)).not.toContain(FRAGMENT);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("maps a request that never got an answer to unavailable, and a bad answer to save_failed", async () => {
    const spies = logs();
    setup({ "rpc.create_meal_plan": { throws: true } });
    expect(await saveImportedMenuAction({}, form({ file, decisions: TEXT_DECISION }))).toEqual({ error: "unavailable" });
    setup({ "rpc.create_meal_plan": { data: "not an id" } });
    expect(await saveImportedMenuAction({}, form({ file, decisions: TEXT_DECISION }))).toEqual({ error: "save_failed" });
    setup({ "rpc.create_meal_plan": { data: null } });
    expect(await saveImportedMenuAction({}, form({ file, decisions: TEXT_DECISION }))).toEqual({ error: "save_failed" });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("fails when the own foods cannot be read, and never guesses an empty list", async () => {
    const supabase = setup({ "foods.select": { error: { code: "57014" } } });
    expect(await saveImportedMenuAction({}, form({ file, decisions: TEXT_DECISION }))).toEqual({ error: "unavailable" });
    expect(supabase.on("rpc", "create_meal_plan")).toEqual([]);
    const full = setup({ "foods.select": { data: Array.from({ length: 501 }, (_, index) => ({ id: id(index + 1), name: `Food ${index}`, food_portions: [] })) } });
    expect(await saveImportedMenuAction({}, form({ file, decisions: TEXT_DECISION }))).toEqual({ error: "unavailable" });
    expect(full.on("rpc", "create_meal_plan")).toEqual([]);
  });
});

describe("saveImportedTargetsAction", () => {
  const valid = { file, useTargets: "on", validFrom: "2026-11-15" };
  const rows = (from: string) => {
    const parsed = parseNutritionText(file);
    if (!parsed.ok) throw new Error("fixture");
    return buildImportedTargetRows(ME, from, parsed.doc.targets ?? []);
  };

  it("inserts the group in ONE statement with source import and the values of the file, hidden ones included, and never calls the menu function", async () => {
    // Macros are hidden, and every row still has a visible number (calories), so the step is allowed and the hidden macros are stored as written
    mocks.prefs = { status: "on", hideCalories: false, hideMacros: true, hideWater: false };
    const supabase = setup();
    expect(await saveImportedTargetsAction({}, form(valid))).toEqual({ saved: true });
    const inserts = supabase.on("nutrition_targets", "insert");
    expect(inserts).toHaveLength(1);
    expect(inserts[0]?.args[0]).toEqual(rows("2026-11-15"));
    expect((inserts[0]?.args[0] as { source: string }[]).every((row) => row.source === "import")).toBe(true);
    expect(JSON.stringify(inserts[0]?.args[0])).toContain("4321.87");
    expect(JSON.stringify(inserts[0]?.args[0])).toContain("91.11");
    expect(supabase.on("rpc", "create_meal_plan")).toEqual([]);
    expect(supabase.on("meal_plans", "insert")).toEqual([]);
  });

  describe("a row whose numbers are all hidden cannot be used (reviewer decision 4)", () => {
    // The file has a row with calories only (Saturday): hiding calories hides it completely
    it.each([
      ["calories hidden", { hideCalories: true, hideMacros: false, hideWater: false }],
      ["calories and macros hidden", { hideCalories: true, hideMacros: true, hideWater: false }],
      ["everything hidden", { hideCalories: true, hideMacros: true, hideWater: true }],
    ])("refuses the whole step on the server with %s, and writes and reads nothing", async (_label, flags) => {
      mocks.prefs = { status: "on", ...flags };
      const supabase = setup();
      expect(await saveImportedTargetsAction({}, form(valid))).toEqual({ error: "targets_hidden" });
      expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
      expect(supabase.on("nutrition_targets", "select")).toEqual([]);
      expect(supabase.on("profiles", "select")).toEqual([]);
    });

    it("refuses a row of water only while the water is hidden, and allows it when the water shows again", async () => {
      const waterFile = JSON.stringify({ version: 1, name: "Water", targets: [{ waterMl: 2000 }, { weekday: 2, kcal: 1900 }] });
      mocks.prefs = { status: "on", hideCalories: false, hideMacros: false, hideWater: true };
      const refused = setup();
      expect(await saveImportedTargetsAction({}, form({ ...valid, file: waterFile }))).toEqual({ error: "targets_hidden" });
      expect(refused.on("nutrition_targets", "insert")).toEqual([]);
      // Hidden water with a row that has a visible number as well is allowed
      const mixedFile = JSON.stringify({ version: 1, name: "Mixed", targets: [{ kcal: 2000, waterMl: 2000 }] });
      setup();
      expect(await saveImportedTargetsAction({}, form({ ...valid, file: mixedFile }))).toEqual({ saved: true });
      mocks.prefs = { status: "on", hideCalories: false, hideMacros: false, hideWater: false };
      const allowed = setup();
      expect(await saveImportedTargetsAction({}, form({ ...valid, file: waterFile }))).toEqual({ saved: true });
      expect(allowed.on("nutrition_targets", "insert")).toHaveLength(1);
    });

    it("lets the row through when the matching flag is turned off, and keeps asking for the box first", async () => {
      mocks.prefs = { status: "on", hideCalories: false, hideMacros: true, hideWater: false };
      const supabase = setup();
      expect(await saveImportedTargetsAction({}, form(valid))).toEqual({ saved: true });
      expect(supabase.on("nutrition_targets", "insert")).toHaveLength(1);
      // Without the tick the answer is still not_confirmed, also for a hidden row
      mocks.prefs = { status: "on", hideCalories: true, hideMacros: true, hideWater: true };
      expect(await saveImportedTargetsAction({}, form({ file, validFrom: "2026-11-15" }))).toEqual({ error: "not_confirmed" });
    });
  });

  it("is off by default: nothing is written unless the box posts exactly `on`", async () => {
    for (const useTargets of [undefined, "", "off", "true", "ON", "1", "yes"]) {
      const supabase = setup();
      const data = form({ file, validFrom: "2026-11-15", ...(useTargets === undefined ? {} : { useTargets }) });
      expect(await saveImportedTargetsAction({}, data)).toEqual({ error: "not_confirmed" });
      expect(supabase.calls.filter((call) => call.table !== "")).toEqual([]);
    }
  });

  it("uses the date the person chose, up to today plus 366 days, in the time zone of the profile", async () => {
    let supabase = setup();
    expect(await saveImportedTargetsAction({}, form({ ...valid, validFrom: "2027-11-16" }))).toEqual({ saved: true });
    expect((supabase.on("nutrition_targets", "insert")[0]?.args[0] as { valid_from: string }[])[0]?.valid_from).toBe("2027-11-16");
    for (const [validFrom, code] of [["2026-11-14", "date_past"], ["2027-11-17", "date_far"], ["tomorrow", "date"], ["2026-02-30", "date"], ["", "date"]] as const) {
      supabase = setup();
      expect(await saveImportedTargetsAction({}, form({ ...valid, validFrom }))).toEqual({ error: "invalid_input", fieldErrors: { validFrom: code } });
      expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
    }
    // A time zone ahead of UTC moves "today"
    setup({ "profiles.select": { data: { timezone: "Pacific/Kiritimati" } } });
    expect(await saveImportedTargetsAction({}, form({ ...valid, validFrom: "2026-11-16" }))).toEqual({ saved: true });
    expect(await saveImportedTargetsAction({}, form({ ...valid, validFrom: "2026-11-15" }))).toEqual({ error: "invalid_input", fieldErrors: { validFrom: "date_past" } });
    setup({ "profiles.select": { data: { timezone: "Not/AZone" } } });
    expect(await saveImportedTargetsAction({}, form({ ...valid, validFrom: "2026-11-14" }))).toEqual({ error: "invalid_input", fieldErrors: { validFrom: "date_past" } });
  });

  it("refuses a group when one already starts that day, without writing, and tells a race (23505) apart from a policy refusal (42501)", async () => {
    const supabase = setup({ "nutrition_targets.select": { data: [{ id: id(3) }] } });
    expect(await saveImportedTargetsAction({}, form(valid))).toEqual({ error: "invalid_input", fieldErrors: { validFrom: "duplicate_group" } });
    expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
    // Only ids are read to decide, no value
    expect(supabase.on("nutrition_targets", "select")[0]?.args[0]).toBe("id");
    setup({ "nutrition_targets.insert": { error: { code: "23505", message: FRAGMENT } } });
    expect(await saveImportedTargetsAction({}, form(valid))).toEqual({ error: "invalid_input", fieldErrors: { validFrom: "duplicate_group" } });
    setup({ "nutrition_targets.insert": { error: { code: "42501", message: FRAGMENT } } });
    expect(await saveImportedTargetsAction({}, form(valid))).toEqual({ error: "invalid_input", fieldErrors: { validFrom: "date_past" } });
  });

  it("maps other failures to fixed codes, logs and returns nothing of the driver", async () => {
    const spies = logs();
    for (const [error, expected] of [[{ code: "23514", message: "limit_reached: at most 500 target rows per person" }, "limit_targets"], [{ code: "23514", message: `limit_reached: ${FRAGMENT}` }, "limit_reached"], [{ code: "23514", message: FRAGMENT }, "rejected"], [{ code: "57014", message: FRAGMENT }, "unavailable"], [{ code: "22021", message: FRAGMENT }, "rejected"]] as const) {
      setup({ "nutrition_targets.insert": { error } });
      const result = await saveImportedTargetsAction({}, form(valid));
      expect(result).toEqual({ error: expected });
      expect(JSON.stringify(result)).not.toContain(FRAGMENT);
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("answers `no_targets` for a file with no targets and writes nothing", async () => {
    const supabase = setup();
    expect(await saveImportedTargetsAction({}, form({ ...valid, file: JSON.stringify({ version: 1, name: "N", menu: [{ meals: [{ meal: "lunch", items: [{ text: "Tea" }] }] }] }) }))).toEqual({ error: "no_targets" });
    expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
  });

  it("returns the invalid file problems when the text is bad", async () => {
    const supabase = setup();
    const result = await saveImportedTargetsAction({}, form({ ...valid, file: "{ not json" }));
    expect(result).toEqual({ error: "invalid_file" });
    expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
  });
});
