import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase, type Result } from "@/test-supabase";

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  revalidatePath: vi.fn(),
  assertConsent: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false, hideWater: false } as { status: string; hideCalories: boolean; hideMacros: boolean; hideWater?: boolean },
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/consent-gate", () => ({ assertConsent: () => mocks.assertConsent(), requireConsentForAction: async () => undefined }));
vi.mock("@/lib/nutrition-preferences", () => ({ loadNutritionPreferences: async () => mocks.prefs }));

import { activateNutritionAction, saveNutritionPreferencesAction } from "./nutrition";

const ME = "11111111-1111-4111-8111-111111111111";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const setup = (results: Record<string, Result | Result[]> = {}, user: { id: string } | null = { id: ME }) => {
  const supabase = makeSupabase({ "nutrition_preferences.update": { data: [{ user_id: ME }] }, ...results }, user);
  mocks.client = supabase.client;
  return supabase;
};

beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  mocks.redirect.mockReset();
  mocks.revalidatePath.mockReset();
  mocks.assertConsent.mockReset().mockResolvedValue(null);
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false, hideWater: false };
});
afterEach(() => vi.unstubAllEnvs());

describe("the release switch (ADR 0029 addendum)", () => {
  it.each([undefined, "", "false", "TRUE", "True", "1", "yes", " true", "true ", "on"])("refuses every action before touching the database when NUTRITION_ENABLED is %j", async (value) => {
    if (value === undefined) vi.stubEnv("NUTRITION_ENABLED", undefined as unknown as string);
    else vi.stubEnv("NUTRITION_ENABLED", value);
    const supabase = setup();
    expect(await activateNutritionAction({}, form({ showCalories: "yes" }))).toEqual({ error: "feature_off" });
    expect(await saveNutritionPreferencesAction({}, form({ nutritionEnabled: "on" }))).toEqual({ error: "feature_off" });
    expect(supabase.calls).toEqual([]);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

describe("activateNutritionAction", () => {
  it("starts with the consent check and writes nothing when it refuses", async () => {
    const supabase = setup();
    mocks.assertConsent.mockResolvedValue("consent_required");
    expect(await activateNutritionAction({}, form({ showCalories: "yes" }))).toEqual({ error: "consent_required" });
    mocks.assertConsent.mockResolvedValue("unavailable");
    expect(await activateNutritionAction({}, form({ showCalories: "yes" }))).toEqual({ error: "unavailable" });
    expect(supabase.calls).toEqual([]);
  });

  it("turns nutrition on with calories AND macros hidden unless the answer is exactly yes", async () => {
    for (const answer of [undefined, "no", "", "on", "true", "YES"]) {
      const supabase = setup();
      await activateNutritionAction({}, form(answer === undefined ? {} : { showCalories: answer }));
      expect(supabase.on("nutrition_preferences", "update")[0]?.args[0], String(answer)).toEqual({ nutrition_enabled: true, hide_calories: true, hide_macros: true });
    }
  });

  it("shows calories but keeps the macros hidden when the person chose yes (reviewer decision 3)", async () => {
    const supabase = setup();
    await activateNutritionAction({}, form({ showCalories: "yes" }));
    expect(supabase.on("nutrition_preferences", "update")[0]?.args[0]).toEqual({ nutrition_enabled: true, hide_calories: false, hide_macros: true });
  });

  it("rewrites calories from the new answer and hides the macros again on a re-activation, and never writes the water flag", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true, hideWater: true };
    const supabase = setup();
    await activateNutritionAction({}, form({ showCalories: "yes", hideMacros: "", hideWater: "on", hide_macros: "false" }));
    const written = supabase.on("nutrition_preferences", "update")[0]?.args[0] as Record<string, unknown>;
    expect(written).toEqual({ nutrition_enabled: true, hide_calories: false, hide_macros: true });
    expect(written).not.toHaveProperty("hide_water");
  });

  it("updates by user_id taken from the session, never from the form, and goes to the targets", async () => {
    const supabase = setup();
    await activateNutritionAction({}, form({ showCalories: "no", user_id: "99999999-9999-4999-8999-999999999999", userId: "x" }));
    expect(supabase.on("nutrition_preferences", "eq")[0]?.args).toEqual(["user_id", ME]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/targets?activated=1", locale: "es" });
  });

  // A redirect alone keeps the layout the browser already has, and the navigation lives there (issue 346)
  it("refreshes the layout before it leaves, so the menu entry shows without a reload", async () => {
    setup();
    await activateNutritionAction({}, form({ showCalories: "no" }));
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(mocks.revalidatePath.mock.invocationCallOrder[0]!).toBeLessThan(mocks.redirect.mock.invocationCallOrder[0]!);
  });

  it("inserts the first row when there is none, with the owner from the session, and never an upsert", async () => {
    const supabase = setup({ "nutrition_preferences.update": { data: [] }, "nutrition_preferences.insert": { error: null } });
    await activateNutritionAction({}, form({ showCalories: "no" }));
    expect(supabase.on("nutrition_preferences", "insert")[0]?.args[0]).toEqual({ user_id: ME, nutrition_enabled: true, hide_calories: true, hide_macros: true });
    expect(supabase.calls.some((call) => call.method === "upsert")).toBe(false);
  });

  it("updates again when another request inserted the row first (23505)", async () => {
    const supabase = setup({ "nutrition_preferences.update": [{ data: [] }, { data: [{ user_id: ME }] }], "nutrition_preferences.insert": { error: { code: "23505" } } });
    expect(await activateNutritionAction({}, form({ showCalories: "no" }))).toEqual({});
    expect(supabase.on("nutrition_preferences", "update")).toHaveLength(2);
    expect(mocks.redirect).toHaveBeenCalled();
  });

  it("reports a failed write and does not move on", async () => {
    setup({ "nutrition_preferences.update": { data: null, error: { code: "42501" } } });
    expect(await activateNutritionAction({}, form({}))).toEqual({ error: "save_failed" });
    setup({ "nutrition_preferences.update": { data: null, error: { code: "57014" } } });
    expect(await activateNutritionAction({}, form({}))).toEqual({ error: "unavailable" });
    setup({ "nutrition_preferences.update": { data: [] }, "nutrition_preferences.insert": { error: { code: "42501" } } });
    expect(await activateNutritionAction({}, form({}))).toEqual({ error: "save_failed" });
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("sends a person without a session to log in and writes nothing", async () => {
    const supabase = setup({}, null);
    await activateNutritionAction({}, form({ showCalories: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(supabase.on("nutrition_preferences", "update")).toEqual([]);
  });
});

describe("saveNutritionPreferencesAction", () => {
  it("starts with the consent check", async () => {
    const supabase = setup();
    mocks.assertConsent.mockResolvedValue("consent_required");
    expect(await saveNutritionPreferencesAction({}, form({ nutritionEnabled: "on" }))).toEqual({ error: "consent_required" });
    expect(supabase.calls).toEqual([]);
  });

  it("writes the four switches, a missing checkbox is a no, and answers with a status instead of reloading the page", async () => {
    const supabase = setup();
    expect(await saveNutritionPreferencesAction({}, form({ nutritionEnabled: "on", hideCalories: "on" }))).toEqual({ saved: true });
    expect(supabase.on("nutrition_preferences", "update")[0]?.args[0]).toEqual({ nutrition_enabled: true, hide_calories: true, hide_macros: false, hide_water: false });
    // No redirect: a reload would throw away the unsaved edits of the profile form. The layout is refreshed for the navigation instead
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("turns nutrition off by writing only the flags, never deleting anything", async () => {
    const supabase = setup();
    expect(await saveNutritionPreferencesAction({}, form({ hideMacros: "on" }))).toEqual({ saved: true });
    expect(supabase.on("nutrition_preferences", "update")[0]?.args[0]).toEqual({ nutrition_enabled: false, hide_calories: false, hide_macros: true, hide_water: false });
    expect(supabase.calls.filter((call) => call.method === "delete")).toEqual([]);
    expect(supabase.calls.every((call) => call.table === "nutrition_preferences")).toBe(true);
  });

  it("NEVER turns nutrition on: a crafted POST is refused when it is off, and writes nothing", async () => {
    for (const status of ["off", "error"]) {
      mocks.prefs = { status, hideCalories: true, hideMacros: true, hideWater: true };
      const supabase = setup();
      const result = await saveNutritionPreferencesAction({}, form({ nutritionEnabled: "on", hideCalories: "on", hideMacros: "on" }));
      expect(result).toEqual({ error: status === "off" ? "nutrition_off" : "unavailable" });
      expect(supabase.calls).toEqual([]);
      // Only a state that is known to be off draws the layout again, an unreadable one changes nothing
      if (status === "off") expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
      else expect(mocks.revalidatePath).not.toHaveBeenCalled();
      mocks.revalidatePath.mockClear();
    }
  });

  it("also refuses any flag change while it is off, so the welcome screen is the only way in", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true, hideWater: true };
    const supabase = setup();
    expect(await saveNutritionPreferencesAction({}, form({ hideMacros: "on" }))).toEqual({ error: "nutrition_off" });
    expect(supabase.calls).toEqual([]);
  });

  it("only counts the exact value on of a checkbox", async () => {
    const supabase = setup();
    await saveNutritionPreferencesAction({}, form({ nutritionEnabled: "true", hideCalories: "1", hideMacros: "yes", hideWater: "true" }));
    expect(supabase.on("nutrition_preferences", "update")[0]?.args[0]).toEqual({ nutrition_enabled: false, hide_calories: false, hide_macros: false, hide_water: false });
  });

  it("hides the water with its own flag, alone or with the others, and shows it again when the box is off", async () => {
    const supabase = setup();
    await saveNutritionPreferencesAction({}, form({ nutritionEnabled: "on", hideWater: "on" }));
    expect(supabase.on("nutrition_preferences", "update")[0]?.args[0]).toEqual({ nutrition_enabled: true, hide_calories: false, hide_macros: false, hide_water: true });
    const again = setup();
    await saveNutritionPreferencesAction({}, form({ nutritionEnabled: "on", hideCalories: "on", hideMacros: "on" }));
    expect(again.on("nutrition_preferences", "update")[0]?.args[0]).toEqual({ nutrition_enabled: true, hide_calories: true, hide_macros: true, hide_water: false });
  });

  it("lets the person show the macros alone after the welcome screen hid them, and calories alone", async () => {
    const macros = setup();
    await saveNutritionPreferencesAction({}, form({ nutritionEnabled: "on", hideCalories: "on" }));
    expect(macros.on("nutrition_preferences", "update")[0]?.args[0]).toMatchObject({ hide_calories: true, hide_macros: false });
    const calories = setup();
    await saveNutritionPreferencesAction({}, form({ nutritionEnabled: "on", hideMacros: "on" }));
    expect(calories.on("nutrition_preferences", "update")[0]?.args[0]).toMatchObject({ hide_calories: false, hide_macros: true });
  });

  it("uses the owner of the session and ignores one in the form", async () => {
    const supabase = setup();
    await saveNutritionPreferencesAction({}, form({ nutritionEnabled: "on", user_id: "99999999-9999-4999-8999-999999999999" }));
    expect(supabase.on("nutrition_preferences", "eq")[0]?.args).toEqual(["user_id", ME]);
    expect(JSON.stringify(supabase.on("nutrition_preferences", "update")[0]?.args)).not.toContain("9999");
  });

  it("reports a failed write, and does not refresh anything", async () => {
    setup({ "nutrition_preferences.update": { data: null, error: { code: "42501" } } });
    expect(await saveNutritionPreferencesAction({}, form({ nutritionEnabled: "on" }))).toEqual({ error: "save_failed" });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
