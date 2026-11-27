import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase, type Result } from "@/test-supabase";

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  assertConsent: vi.fn(),
  requireConsentForAction: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false } as { status: string; hideCalories: boolean; hideMacros: boolean; hideWater?: boolean },
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/lib/consent-gate", () => ({ assertConsent: () => mocks.assertConsent(), requireConsentForAction: () => mocks.requireConsentForAction() }));
vi.mock("@/lib/nutrition-preferences", () => ({ loadNutritionPreferences: async () => mocks.prefs }));

import { addWaterAction, deleteLogEntryAction, deleteWaterAction, saveLogEntryAction, updateLogEntryAction } from "./nutrition-log";

// The actions of the daily food log and the water (issue 210). Fictitious data only. The database is a recorder: it answers with the results
// registered per `table.operation` and keeps every call, so the tests can read what was asked and what was sent.

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";
const FOOD = "33333333-3333-4333-8333-333333333333";
const PORTION = "44444444-4444-4444-8444-444444444444";
const ENTRY = "55555555-5555-4555-8555-555555555555";
const TODAY = "2026-11-15";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const setup = (results: Record<string, Result | Result[]> = {}, user: { id: string } | null = { id: ME }) => {
  const supabase = makeSupabase({ "profiles.select": { data: { timezone: "UTC" } }, ...results }, user);
  mocks.client = supabase.client;
  return supabase;
};
const inserted = (supabase: ReturnType<typeof makeSupabase>, table = "food_logs") => supabase.on(table, "insert")[0]?.args[0] as Record<string, unknown>;
const updated = (supabase: ReturnType<typeof makeSupabase>, table = "food_logs") => supabase.on(table, "update")[0]?.args[0] as Record<string, unknown>;

const oats = { id: FOOD, name: "Rolled oats", kcal_per_100g: 389, protein_g: 17, carbs_g: 66, fat_g: 7 };
const quick = { day: TODAY, meal: "lunch", name: "Rice with beans" };

beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  mocks.redirect.mockReset();
  mocks.assertConsent.mockReset().mockResolvedValue(null);
  mocks.requireConsentForAction.mockReset().mockResolvedValue(undefined);
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false };
  setup();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("every action starts with the consent check, then the release switch, and touches nothing when either refuses", () => {
  const all: [string, (data: FormData) => Promise<unknown>][] = [
    ["saveLogEntryAction", (data) => saveLogEntryAction({}, data)],
    ["updateLogEntryAction", (data) => updateLogEntryAction({}, data)],
    ["addWaterAction", (data) => addWaterAction({}, data)],
  ];
  it.each(all)("%s refuses without consent", async (_name, run) => {
    const supabase = setup();
    mocks.assertConsent.mockResolvedValue("consent_required");
    expect(await run(form(quick))).toEqual({ error: "consent_required" });
    expect(supabase.calls).toEqual([]);
  });

  it.each(all)("%s refuses with feature_off before the database, for every value that is not exactly true", async (_name, run) => {
    for (const value of [undefined, "", "false", "TRUE", "1", " true"]) {
      vi.stubEnv("NUTRITION_ENABLED", value as string);
      const supabase = setup();
      expect(await run(form(quick))).toEqual({ error: "feature_off" });
      expect(supabase.calls).toEqual([]);
    }
  });

  it("the void actions redirect and touch nothing when the switch is off", async () => {
    vi.stubEnv("NUTRITION_ENABLED", "false");
    const supabase = setup();
    await deleteLogEntryAction(form({ entryId: ENTRY }));
    await deleteWaterAction(form({ waterId: ENTRY }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app", locale: "en" });
    expect(supabase.calls).toEqual([]);
  });

  it("writes nothing when nutrition is off or the preferences cannot be read", async () => {
    for (const status of ["off", "error"]) {
      const supabase = setup();
      mocks.prefs = { status, hideCalories: true, hideMacros: true };
      expect(await saveLogEntryAction({}, form(quick))).toEqual({ error: status === "off" ? "nutrition_off" : "unavailable" });
      expect(await addWaterAction({}, form({ day: TODAY, amount: "250", unit: "ml" }))).toEqual({ error: status === "off" ? "nutrition_off" : "unavailable" });
      expect(supabase.calls).toEqual([]);
    }
  });

  it("refuses to add water while the water is hidden and writes nothing, also with calories and macros visible (reviewer decision 2)", async () => {
    mocks.prefs = { status: "on", hideCalories: false, hideMacros: false, hideWater: true };
    const supabase = setup();
    expect(await addWaterAction({}, form({ day: TODAY, amount: "250", unit: "ml" }))).toEqual({ error: "invalid_input" });
    expect(supabase.on("water_logs", "insert")).toEqual([]);
    expect(mocks.redirect).not.toHaveBeenCalled();
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true, hideWater: false };
    const open = setup();
    await addWaterAction({}, form({ day: TODAY, amount: "250", unit: "ml" }));
    expect(open.on("water_logs", "insert")).toHaveLength(1);
  });

  it("sends a request without a session to log in and touches nothing", async () => {
    const supabase = setup({}, null);
    await saveLogEntryAction({}, form(quick));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(supabase.on("food_logs", "insert")).toEqual([]);
  });
});

describe("saveLogEntryAction", () => {
  it("saves a quick entry that is only a name, with no numbers, for the owner of the session, with one plain insert", async () => {
    const supabase = setup();
    expect(await saveLogEntryAction({}, form({ ...quick, user_id: OTHER, logged_on: "2020-01-01", source: "coach", plan_item_id: OTHER, created_at: "2020-01-01" }))).toEqual({ saved: true });
    expect(supabase.on("food_logs", "insert")).toHaveLength(1);
    expect(inserted(supabase)).toEqual({
      user_id: ME,
      logged_on: TODAY,
      meal: "lunch",
      name: "Rice with beans",
      food_id: null,
      entered_value: null,
      entered_unit: null,
      portion_label: null,
      grams: null,
      ml: null,
      kcal: null,
      protein_g: null,
      carbs_g: null,
      fat_g: null,
    });
    expect(supabase.calls.some((call) => call.method === "upsert")).toBe(false);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/nutrition/log?day=${TODAY}&saved=1`, locale: "en" });
  });

  it("keeps the amount as typed with its unit and stores the canonical value", async () => {
    const supabase = setup();
    await saveLogEntryAction({}, form({ ...quick, name: "Grilled chicken", amount: "6", unit: "oz", kcal: "280", proteinG: "52", carbsG: "0", fatG: "6,5" }));
    expect(inserted(supabase)).toMatchObject({ entered_value: 6, entered_unit: "oz", grams: 170.1, ml: null, kcal: 280, protein_g: 52, carbs_g: 0, fat_g: 6.5 });
    const water = setup();
    await saveLogEntryAction({}, form({ ...quick, name: "Orange juice", amount: "8", unit: "fl_oz" }));
    expect(inserted(water)).toMatchObject({ entered_value: 8, entered_unit: "fl_oz", grams: null, ml: 236.59 });
  });

  it("treats an empty number as not given and a typed zero as zero", async () => {
    const supabase = setup();
    await saveLogEntryAction({}, form({ ...quick, kcal: "", proteinG: "0" }));
    expect(inserted(supabase)).toMatchObject({ kcal: null, protein_g: 0, carbs_g: null });
  });

  it("copies an own food at write time: its name, its values for the amount, and no values from the form unless typed", async () => {
    const supabase = setup({ "foods.select": { data: oats } });
    await saveLogEntryAction({}, form({ day: TODAY, meal: "breakfast", foodId: FOOD, name: "ignored name", amount: "40", unit: "g", kcal: "155.6", proteinG: "6.8", carbsG: "26.4", fatG: "2.8" }));
    expect(inserted(supabase)).toMatchObject({ name: "Rolled oats", food_id: FOOD, entered_value: 40, entered_unit: "g", grams: 40, kcal: 155.6, protein_g: 6.8, carbs_g: 26.4, fat_g: 2.8 });
    // The food was asked for by id and by creator: another person's food id finds nothing
    const read = supabase.on("foods", "eq").map((call) => call.args);
    expect(read).toEqual([["id", FOOD], ["created_by", ME]]);
  });

  it("never overwrites a typed number: an edited prefilled value is stored as typed, and an emptied one as null", async () => {
    const supabase = setup({ "foods.select": { data: oats } });
    await saveLogEntryAction({}, form({ day: TODAY, meal: "breakfast", foodId: FOOD, amount: "40", unit: "g", kcal: "200", proteinG: "", carbsG: "26.4", fatG: "2.8" }));
    expect(inserted(supabase)).toMatchObject({ kcal: 200, protein_g: null, carbs_g: 26.4 });
  });

  it("copies the grams of a portion from the database, not from the form", async () => {
    const supabase = setup({ "foods.select": { data: oats }, "food_portions.select": { data: { id: PORTION, label: "cup", grams: "80.00" } } });
    await saveLogEntryAction({}, form({ day: TODAY, meal: "breakfast", foodId: FOOD, portionId: PORTION, portionGrams: "9999", portionLabel: "tricked", amount: "1.5", unit: "portion", kcal: "", proteinG: "", carbsG: "", fatG: "" }));
    expect(inserted(supabase)).toMatchObject({ entered_value: 1.5, entered_unit: "portion", portion_label: "cup", grams: 120, ml: null });
    expect(supabase.on("food_portions", "eq").map((call) => call.args)).toEqual([["id", PORTION], ["food_id", FOOD]]);
  });

  it("refuses a portion that the food does not have", async () => {
    const supabase = setup({ "foods.select": { data: oats }, "food_portions.select": { data: null } });
    const result = await saveLogEntryAction({}, form({ day: TODAY, meal: "breakfast", foodId: FOOD, portionId: PORTION, amount: "1", unit: "portion" }));
    expect(result).toMatchObject({ error: "invalid_input", fieldErrors: { portion: "portion_missing" } });
    expect(supabase.on("food_logs", "insert")).toEqual([]);
  });

  it("refuses a food that is not the person's, and a food id that is not an id", async () => {
    let supabase = setup({ "foods.select": { data: null } });
    expect(await saveLogEntryAction({}, form({ day: TODAY, meal: "lunch", foodId: FOOD, amount: "10", unit: "g" }))).toMatchObject({ fieldErrors: { food: "food_missing" } });
    expect(supabase.on("food_logs", "insert")).toEqual([]);
    supabase = setup();
    expect(await saveLogEntryAction({}, form({ day: TODAY, meal: "lunch", foodId: "not-an-id", amount: "10", unit: "g" }))).toMatchObject({ fieldErrors: { food: "food_missing" } });
    expect(supabase.on("foods", "select")).toEqual([]);
  });

  it("refuses a volume with a food and offers the way out with a field error on the unit", async () => {
    setup({ "foods.select": { data: oats } });
    for (const unit of ["ml", "fl_oz", "cup_liquid"]) {
      expect(await saveLogEntryAction({}, form({ day: TODAY, meal: "lunch", foodId: FOOD, amount: "1", unit }))).toMatchObject({ error: "invalid_input", fieldErrors: { unit: "food_unit" } });
    }
  });

  it("refuses a portion with no food", async () => {
    const supabase = setup();
    expect(await saveLogEntryAction({}, form({ ...quick, amount: "1", unit: "portion" }))).toMatchObject({ fieldErrors: { unit: "portion_needs_food" } });
    expect(supabase.on("food_logs", "insert")).toEqual([]);
  });

  it("copies the values of the food into the hidden columns and never reads them from the form", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    const supabase = setup({ "foods.select": { data: oats } });
    await saveLogEntryAction({}, form({ day: TODAY, meal: "lunch", foodId: FOOD, amount: "100", unit: "g", kcal: "1", proteinG: "1", carbsG: "1", fatG: "1" }));
    expect(inserted(supabase)).toMatchObject({ kcal: 389, protein_g: 17, carbs_g: 66, fat_g: 7 });
  });

  it("with calories hidden stores the copy of kcal, and the typed macros stay as typed", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: false };
    const supabase = setup({ "foods.select": { data: oats } });
    await saveLogEntryAction({}, form({ day: TODAY, meal: "lunch", foodId: FOOD, amount: "100", unit: "g", kcal: "5", proteinG: "10", carbsG: "", fatG: "2" }));
    expect(inserted(supabase)).toMatchObject({ kcal: 389, protein_g: 10, carbs_g: null, fat_g: 2 });
  });

  it("with no food, hidden values are null: a crafted kcal in the form is ignored", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    const supabase = setup();
    expect(await saveLogEntryAction({}, form({ ...quick, kcal: "abc", proteinG: "99999", carbsG: "-3", fatG: "x" }))).toEqual({ saved: true });
    expect(inserted(supabase)).toMatchObject({ kcal: null, protein_g: null, carbs_g: null, fat_g: null });
  });

  it("stores no value that is outside the range when the copy of a hidden value is too big", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    const supabase = setup({ "foods.select": { data: { ...oats, kcal_per_100g: 1000 } } });
    await saveLogEntryAction({}, form({ day: TODAY, meal: "lunch", foodId: FOOD, amount: "900", unit: "g" }));
    expect(inserted(supabase)).toMatchObject({ grams: 900, kcal: null });
  });

  it.each([
    ["an empty name", { name: "   " }, "name_required"],
    ["a name with a control character", { name: "a\u0000b" }, "name_invalid"],
    ["a name of invisible spaces", { name: "​ㅤ" }, "name_invalid"],
    ["a name that is too long", { name: "a".repeat(121) }, "name_invalid"],
  ])("refuses %s", async (_label, patch, code) => {
    const supabase = setup();
    expect(await saveLogEntryAction({}, form({ ...quick, ...patch }))).toMatchObject({ error: "invalid_input", fieldErrors: { name: code } });
    expect(supabase.on("food_logs", "insert")).toEqual([]);
  });

  it.each([
    ["a letter", { amount: "abc" }, { amount: "number" }],
    ["zero", { amount: "0", unit: "g" }, { amount: "range" }],
    ["too many decimals", { amount: "1.2345", unit: "g" }, { amount: "number" }],
    ["an amount above 5000 g", { amount: "5001", unit: "g" }, { amount: "range" }],
    ["an unknown unit", { amount: "1", unit: "stone" }, { unit: "unit" }],
    ["a kcal above 8000", { kcal: "8001" }, { kcal: "range" }],
    ["a negative kcal", { kcal: "-1" }, { kcal: "number" }],
    ["a protein above 1000", { proteinG: "1001" }, { proteinG: "range" }],
    ["a carbs that is text", { carbsG: "lots" }, { carbsG: "number" }],
  ])("refuses %s on its own field", async (_label, patch, fieldErrors) => {
    const supabase = setup();
    expect(await saveLogEntryAction({}, form({ ...quick, ...patch }))).toEqual({ error: "invalid_input", fieldErrors });
    expect(supabase.on("food_logs", "insert")).toEqual([]);
  });

  it("refuses an unknown meal, a day outside the window and a day that is not a day", async () => {
    setup();
    expect(await saveLogEntryAction({}, form({ ...quick, meal: "brunch" }))).toMatchObject({ fieldErrors: { meal: "meal" } });
    for (const day of ["2026-11-16", "2026-10-31", "2026-02-30", "junk", ""]) {
      expect(await saveLogEntryAction({}, form({ ...quick, day })), day).toMatchObject({ fieldErrors: { day: "day_window" } });
    }
    // The edge of the window is a day that works
    expect(await saveLogEntryAction({}, form({ ...quick, day: "2026-11-01" }))).toEqual({ saved: true });
  });

  it("uses the time zone of the profile for today", async () => {
    vi.setSystemTime(new Date("2026-11-15T23:30:00Z"));
    setup({ "profiles.select": { data: { timezone: "Pacific/Kiritimati" } } });
    expect(await saveLogEntryAction({}, form({ ...quick, day: "2026-11-16" }))).toEqual({ saved: true });
    setup({ "profiles.select": { data: { timezone: "Etc/GMT+12" } } });
    expect(await saveLogEntryAction({}, form({ ...quick, day: "2026-11-16" }))).toMatchObject({ fieldErrors: { day: "day_window" } });
  });

  it("maps the failures of the database to fixed codes and never returns its text", async () => {
    const cases: [{ code?: string; message?: string }, unknown][] = [
      [{ code: "23514", message: "limit_reached: at most 100 food entries per person and day" }, { error: "limit_reached" }],
      [{ code: "42501", message: "new row violates row-level security policy for table food_logs" }, { error: "invalid_input", fieldErrors: { day: "day_window" } }],
      [{ code: "23514", message: 'new row for relation "food_logs" violates check constraint "food_logs_kcal_range" Failing row contains (Rice, 5000)' }, { error: "save_failed" }],
      [{ code: "08006", message: "secret host name db.internal" }, { error: "save_failed" }],
      [{ code: "57P01", message: "terminating connection" }, { error: "unavailable" }],
      [{ message: "fetch failed to secret.example" }, { error: "unavailable" }],
    ];
    for (const [error, expected] of cases) {
      setup({ "food_logs.insert": { error } });
      const result = await saveLogEntryAction({}, form(quick));
      expect(result).toEqual(expected);
      expect(JSON.stringify(result)).not.toMatch(/secret|Failing row|policy|constraint/);
    }
    expect(mocks.redirect).not.toHaveBeenCalledWith(expect.objectContaining({ href: expect.stringContaining("saved=1") }));
  });

  it("does not log anything", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
    setup({ "food_logs.insert": { error: { code: "XX000", message: "Rice with beans 250 kcal" } } });
    await saveLogEntryAction({}, form({ ...quick, kcal: "250" }));
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    for (const spy of spies) spy.mockRestore();
  });
});

describe("updateLogEntryAction", () => {
  const existing = { id: ENTRY, logged_on: TODAY, food_id: null, entered_value: 100, entered_unit: "g", portion_label: null, grams: 100 };
  const edit = { entryId: ENTRY, meal: "dinner", name: "Soup", amount: "300", unit: "g" };

  it("edits by id with an UPDATE that has no owner, no day, no food link and no source, and never an upsert", async () => {
    const supabase = setup({ "food_logs.select": { data: existing }, "food_logs.update": { data: [{ id: ENTRY }] } });
    expect(await updateLogEntryAction({}, form({ ...edit, user_id: OTHER, logged_on: "2020-01-01", food_id: FOOD, source: "coach", kcal: "90", proteinG: "3", carbsG: "10", fatG: "1" }))).toEqual({ saved: true });
    expect(updated(supabase)).toEqual({ meal: "dinner", name: "Soup", entered_value: 300, entered_unit: "g", portion_label: null, grams: 300, ml: null, kcal: 90, protein_g: 3, carbs_g: 10, fat_g: 1 });
    expect(supabase.on("food_logs", "eq").map((call) => call.args)).toEqual([["id", ENTRY], ["user_id", ME], ["id", ENTRY], ["user_id", ME]]);
    expect(supabase.calls.some((call) => call.method === "upsert")).toBe(false);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/nutrition/log?day=${TODAY}&saved=1`, locale: "en" });
  });

  it("leaves a hidden value out of the statement: it is neither read from the form nor changed", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: false };
    const supabase = setup({ "food_logs.select": { data: existing }, "food_logs.update": { data: [{ id: ENTRY }] } });
    await updateLogEntryAction({}, form({ ...edit, kcal: "9999", proteinG: "7" }));
    expect(Object.keys(updated(supabase))).not.toContain("kcal");
    expect(updated(supabase)).toMatchObject({ protein_g: 7 });
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    const none = setup({ "food_logs.select": { data: existing }, "food_logs.update": { data: [{ id: ENTRY }] } });
    await updateLogEntryAction({}, form({ ...edit, kcal: "1", proteinG: "1", carbsG: "1", fatG: "1" }));
    expect(Object.keys(updated(none))).toEqual(["meal", "name", "entered_value", "entered_unit", "portion_label", "grams", "ml"]);
  });

  it("names only the visible value columns when it reads the entry, so a hidden one is never selected", async () => {
    for (const [prefs, forbidden] of [
      [{ status: "on", hideCalories: true, hideMacros: false }, /kcal/],
      [{ status: "on", hideCalories: false, hideMacros: true }, /protein_g|carbs_g|fat_g/],
      [{ status: "on", hideCalories: true, hideMacros: true }, /kcal|protein_g|carbs_g|fat_g/],
    ] as const) {
      mocks.prefs = prefs;
      const supabase = setup({ "food_logs.select": { data: existing }, "food_logs.update": { data: [{ id: ENTRY }] } });
      await updateLogEntryAction({}, form(edit));
      expect(String(supabase.on("food_logs", "select")[0]?.args[0])).not.toMatch(forbidden);
    }
  });

  it("refuses an entry outside the window without writing, and an entry that is not found", async () => {
    let supabase = setup({ "food_logs.select": { data: { ...existing, logged_on: "2026-10-30" } } });
    expect(await updateLogEntryAction({}, form(edit))).toEqual({ error: "not_editable" });
    expect(supabase.on("food_logs", "update")).toEqual([]);
    supabase = setup({ "food_logs.select": { data: null } });
    expect(await updateLogEntryAction({}, form(edit))).toEqual({ error: "not_editable" });
    expect(supabase.on("food_logs", "update")).toEqual([]);
  });

  it("says not editable when the database changed no row (the policy hides it), and refuses a bad id", async () => {
    setup({ "food_logs.select": { data: existing }, "food_logs.update": { data: [] } });
    expect(await updateLogEntryAction({}, form(edit))).toEqual({ error: "not_editable" });
    const supabase = setup();
    expect(await updateLogEntryAction({}, form({ ...edit, entryId: "nope" }))).toEqual({ error: "invalid_input" });
    expect(supabase.on("food_logs", "select")).toEqual([]);
  });

  it("keeps the portion of an entry and recomputes the grams from the portion it had", async () => {
    const supabase = setup({
      "food_logs.select": { data: { ...existing, food_id: FOOD, entered_value: "1.500", entered_unit: "portion", portion_label: "cup", grams: "120.00" } },
      "food_logs.update": { data: [{ id: ENTRY }] },
    });
    await updateLogEntryAction({}, form({ ...edit, amount: "2", unit: "portion" }));
    expect(updated(supabase)).toMatchObject({ entered_value: 2, entered_unit: "portion", portion_label: "cup", grams: 160, ml: null });
  });

  it("does not let an entry with a food change to a volume", async () => {
    setup({ "food_logs.select": { data: { ...existing, food_id: FOOD } } });
    expect(await updateLogEntryAction({}, form({ ...edit, amount: "250", unit: "ml" }))).toMatchObject({ error: "invalid_input", fieldErrors: { unit: "food_unit" } });
  });

  it("clears the amount when the field is emptied", async () => {
    const supabase = setup({ "food_logs.select": { data: existing }, "food_logs.update": { data: [{ id: ENTRY }] } });
    await updateLogEntryAction({}, form({ ...edit, amount: "" }));
    expect(updated(supabase)).toMatchObject({ entered_value: null, entered_unit: null, portion_label: null, grams: null, ml: null });
  });

  it("validates the name, the numbers and the meal like a new entry", async () => {
    setup({ "food_logs.select": { data: existing } });
    expect(await updateLogEntryAction({}, form({ ...edit, name: "", meal: "x", amount: "abc", kcal: "8001" }))).toEqual({ error: "invalid_input", fieldErrors: { name: "name_required", meal: "meal", amount: "number", kcal: "range" } });
  });
});

describe("updateLogEntryAction when the amount of an entry from a food changes (stale numbers)", () => {
  const fromFood = { id: ENTRY, logged_on: TODAY, food_id: FOOD, entered_value: 100, entered_unit: "g", portion_label: null, grams: 100, kcal: 389, protein_g: 17, carbs_g: 66, fat_g: 7 };
  const change = { entryId: ENTRY, meal: "lunch", name: "Rolled oats", amount: "200", unit: "g" };
  const run = async (results: Record<string, Result | Result[]>, fields: Record<string, string>) => {
    const supabase = setup({ "food_logs.select": { data: fromFood }, "food_logs.update": { data: [{ id: ENTRY }] }, ...results });
    await updateLogEntryAction({}, form({ ...change, ...fields }));
    return supabase;
  };

  it("rewrites ALL the numbers from the food times the new grams, the hidden ones too", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: false };
    const supabase = await run({ "foods.select": { data: oats } }, { proteinG: "17", carbsG: "66", fatG: "7" });
    expect(updated(supabase)).toMatchObject({ grams: 200, kcal: 778, protein_g: 34, carbs_g: 132, fat_g: 14 });
    // The food was asked for by id and creator, and the hidden kcal never came from the form
    expect(supabase.on("foods", "eq").map((call) => call.args)).toEqual([["id", FOOD], ["created_by", ME]]);
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    const none = await run({ "foods.select": { data: oats } }, { kcal: "1", proteinG: "1" });
    expect(updated(none)).toMatchObject({ kcal: 778, protein_g: 34, carbs_g: 132, fat_g: 14 });
  });

  it("keeps what the person typed for a visible column they edited in the same save, and rewrites the visible ones they left alone", async () => {
    const supabase = await run({ "foods.select": { data: oats } }, { kcal: "389", proteinG: "99", carbsG: "66", fatG: "7" });
    expect(updated(supabase)).toMatchObject({ kcal: 778, protein_g: 99, carbs_g: 132, fat_g: 14 });
    const emptied = await run({ "foods.select": { data: oats } }, { kcal: "", proteinG: "17", carbsG: "66", fatG: "7" });
    expect(updated(emptied)).toMatchObject({ kcal: null, protein_g: 34 });
  });

  it("sets the derived numbers to null when the food no longer exists, never a stale number", async () => {
    const supabase = await run({ "foods.select": { data: null } }, { kcal: "389", proteinG: "17", carbsG: "5", fatG: "7" });
    expect(updated(supabase)).toMatchObject({ grams: 200, kcal: null, protein_g: null, carbs_g: 5, fat_g: null });
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    const hidden = await run({ "foods.select": { data: null } }, {});
    expect(updated(hidden)).toMatchObject({ kcal: null, protein_g: null, carbs_g: null, fat_g: null });
  });

  it("does not touch the numbers when the amount did not change, and reads no food", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: false };
    const supabase = await run({}, { amount: "100", proteinG: "18" });
    expect(updated(supabase)).not.toHaveProperty("kcal");
    expect(updated(supabase)).toMatchObject({ protein_g: 18 });
    expect(supabase.on("foods", "select")).toEqual([]);
  });

  it("keeps the typed numbers of a free text entry and reads no food", async () => {
    mocks.prefs = { status: "on", hideCalories: false, hideMacros: true };
    const supabase = await run({ "food_logs.select": { data: { ...fromFood, food_id: null } } }, { kcal: "250" });
    expect(updated(supabase)).toMatchObject({ grams: 200, kcal: 250 });
    expect(Object.keys(updated(supabase))).not.toContain("protein_g");
    expect(supabase.on("foods", "select")).toEqual([]);
  });

  it("leaves a copy that is outside the range of the CHECK as null", async () => {
    const supabase = await run({ "foods.select": { data: { ...oats, kcal_per_100g: 1000 } } }, { amount: "900", kcal: "389" });
    expect(updated(supabase)).toMatchObject({ grams: 900, kcal: null });
  });

  it("reads the portion again by its label, so the grams do not drift, and falls back to the grams it had", async () => {
    const portionEntry = { ...fromFood, entered_value: "0.333", entered_unit: "portion", portion_label: "cup", grams: "3.33" };
    const supabase = await run({ "food_logs.select": { data: portionEntry }, "food_portions.select": { data: { id: PORTION, label: "cup", grams: "10.00" } }, "foods.select": { data: oats } }, { amount: "3", unit: "portion" });
    expect(updated(supabase)).toMatchObject({ entered_unit: "portion", portion_label: "cup", grams: 30 });
    expect(supabase.on("food_portions", "eq").map((call) => call.args)).toEqual([["food_id", FOOD], ["label", "cup"]]);
    const gone = await run({ "food_logs.select": { data: { ...portionEntry, grams: "3.30" } }, "food_portions.select": { data: null }, "foods.select": { data: oats } }, { amount: "3", unit: "portion" });
    // 3.30 / 0.333 is 9.91 a portion, and the drift is exactly what the re-read avoids when the food still has the portion
    expect(updated(gone)).toMatchObject({ grams: 29.73 });
  });
});

describe("deleteLogEntryAction", () => {
  it("removes the entry of the session by id, and it is allowed for a day outside the window", async () => {
    const supabase = setup({ "food_logs.delete": { data: [{ id: ENTRY }] } });
    await deleteLogEntryAction(form({ entryId: ENTRY, day: "2026-09-01" }));
    expect(supabase.on("food_logs", "eq").map((call) => call.args)).toEqual([["id", ENTRY], ["user_id", ME]]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/log?day=2026-09-01&removed=1", locale: "en" });
    // Nothing of the window is asked: no profile read, no read of the entry
    expect(supabase.on("profiles", "select")).toEqual([]);
  });

  it("goes back with an error when nothing was removed or the id is not an id, and with no day when the day is junk", async () => {
    setup({ "food_logs.delete": { data: [] } });
    await deleteLogEntryAction(form({ entryId: ENTRY, day: "junk" }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/log?error=remove", locale: "en" });
    const supabase = setup();
    await deleteLogEntryAction(form({ entryId: "nope", day: TODAY }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: `/app/nutrition/log?day=${TODAY}&error=remove`, locale: "en" });
    expect(supabase.on("food_logs", "delete")).toEqual([]);
  });

  it("starts with the consent check, and when the preference cannot be read it goes to the welcome screen and removes nothing", async () => {
    mocks.requireConsentForAction.mockRejectedValue(new Error("refused"));
    const supabase = setup();
    await expect(deleteLogEntryAction(form({ entryId: ENTRY }))).rejects.toThrow("refused");
    expect(supabase.calls).toEqual([]);
    mocks.requireConsentForAction.mockResolvedValue(undefined);
    mocks.prefs = { status: "error", hideCalories: true, hideMacros: true };
    const after = setup({ "food_logs.delete": { data: [{ id: ENTRY }] } });
    await deleteLogEntryAction(form({ entryId: ENTRY }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition", locale: "en" });
    expect(after.on("food_logs", "delete")).toEqual([]);
  });

  it("still removes the entry when nutrition is OFF (issue 226), ignores the day, and lands on the neutral page", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    const supabase = setup({ "food_logs.delete": { data: [{ id: ENTRY }] } });
    await deleteLogEntryAction(form({ entryId: ENTRY, day: "2026-09-01" }));
    expect(supabase.on("food_logs", "eq").map((call) => call.args)).toEqual([["id", ENTRY], ["user_id", ME]]);
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/saved-data?removed=1", locale: "en" });
    setup({ "food_logs.delete": { data: [] } });
    await deleteLogEntryAction(form({ entryId: ENTRY }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/saved-data?error=remove", locale: "en" });
  });
});

describe("water", () => {
  const water = { day: TODAY, amount: "250", unit: "ml" };
  const waterRow = (supabase: ReturnType<typeof makeSupabase>) => inserted(supabase, "water_logs");

  it("adds one row per amount for the owner of the session, as typed, with the canonical ml", async () => {
    let supabase = setup();
    expect(await addWaterAction({}, form({ ...water, user_id: OTHER, ml: "99999" }))).toEqual({ saved: true });
    expect(waterRow(supabase)).toEqual({ user_id: ME, logged_on: TODAY, entered_value: 250, entered_unit: "ml", ml: 250 });
    supabase = setup();
    await addWaterAction({}, form({ ...water, amount: "2", unit: "cup_liquid" }));
    expect(waterRow(supabase)).toMatchObject({ entered_value: 2, entered_unit: "cup_liquid", ml: 480 });
    supabase = setup();
    await addWaterAction({}, form({ ...water, amount: "16", unit: "fl_oz" }));
    expect(waterRow(supabase)).toMatchObject({ entered_unit: "fl_oz", ml: 473.18 });
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: `/app/nutrition/log?day=${TODAY}&water=1`, locale: "en" });
  });

  it("does not depend on any hide flag: water is written whatever the preferences say", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    const supabase = setup();
    expect(await addWaterAction({}, form(water))).toEqual({ saved: true });
    expect(waterRow(supabase)).toBeDefined();
  });

  it.each([
    ["no amount", { amount: "" }, { amount: "number" }],
    ["a letter", { amount: "x" }, { amount: "number" }],
    ["zero", { amount: "0" }, { amount: "range" }],
    ["above 5000 ml", { amount: "5001" }, { amount: "range" }],
    ["a mass unit", { unit: "g" }, { unit: "unit" }],
    ["a portion", { unit: "portion" }, { unit: "unit" }],
    ["no unit", { unit: "" }, { unit: "unit" }],
  ])("refuses %s", async (_label, patch, fieldErrors) => {
    const supabase = setup();
    expect(await addWaterAction({}, form({ ...water, ...patch }))).toEqual({ error: "invalid_input", fieldErrors });
    expect(supabase.on("water_logs", "insert")).toEqual([]);
  });

  it("refuses a day outside the window", async () => {
    setup();
    expect(await addWaterAction({}, form({ ...water, day: "2026-10-31" }))).toMatchObject({ fieldErrors: { day: "day_window" } });
    expect(await addWaterAction({}, form({ ...water, day: "2026-11-16" }))).toMatchObject({ fieldErrors: { day: "day_window" } });
  });

  it("maps the cap and the failures to fixed codes", async () => {
    setup({ "water_logs.insert": { error: { code: "23514", message: "limit_reached: at most 50 water additions per person and day" } } });
    expect(await addWaterAction({}, form(water))).toEqual({ error: "limit_reached" });
    setup({ "water_logs.insert": { error: { code: "XX000", message: "250 ml of secret" } } });
    expect(await addWaterAction({}, form(water))).toEqual({ error: "save_failed" });
  });

  it("removes one addition by id for the owner, outside the window too", async () => {
    const supabase = setup({ "water_logs.delete": { data: [{ id: ENTRY }] } });
    await deleteWaterAction(form({ waterId: ENTRY, day: "2026-09-01" }));
    expect(supabase.on("water_logs", "eq").map((call) => call.args)).toEqual([["id", ENTRY], ["user_id", ME]]);
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/log?day=2026-09-01&removedWater=1", locale: "en" });
    setup({ "water_logs.delete": { data: [] } });
    await deleteWaterAction(form({ waterId: ENTRY, day: TODAY }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: `/app/nutrition/log?day=${TODAY}&error=remove`, locale: "en" });
  });

  it("still removes an addition when nutrition is OFF (issue 226), and refuses when the preference cannot be read", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    const supabase = setup({ "water_logs.delete": { data: [{ id: ENTRY }] } });
    await deleteWaterAction(form({ waterId: ENTRY }));
    expect(supabase.on("water_logs", "eq").map((call) => call.args)).toEqual([["id", ENTRY], ["user_id", ME]]);
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/saved-data?removed=1", locale: "en" });
    mocks.prefs = { status: "error", hideCalories: true, hideMacros: true };
    const closed = setup({ "water_logs.delete": { data: [{ id: ENTRY }] } });
    await deleteWaterAction(form({ waterId: ENTRY }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition", locale: "en" });
    expect(closed.on("water_logs", "delete")).toEqual([]);
  });
});
