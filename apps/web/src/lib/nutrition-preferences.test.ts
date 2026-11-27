import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase } from "@/test-supabase";

const mocks = vi.hoisted(() => ({ client: null as unknown, throwOnCreate: false }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    if (mocks.throwOnCreate) throw new Error("env missing");
    return mocks.client;
  },
}));
// The loader is wrapped in React cache(), which dedupes inside a request: each test needs a fresh read
vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), cache: <T>(fn: T) => fn }));

import { loadNutritionPreferences } from "./nutrition-preferences";

const row = (nutrition_enabled: boolean, hide_calories: boolean, hide_macros: boolean, hide_water = false) => ({ data: { nutrition_enabled, hide_calories, hide_macros, hide_water }, error: null });

beforeEach(() => {
  mocks.throwOnCreate = false;
});

describe("loadNutritionPreferences fails closed (ADR 0030)", () => {
  it("reads only the four flags of the own row", async () => {
    const supabase = makeSupabase({ "nutrition_preferences.select": row(true, false, true) });
    mocks.client = supabase.client;
    expect(await loadNutritionPreferences()).toEqual({ status: "on", hideCalories: false, hideMacros: true, hideWater: false });
    expect(supabase.on("nutrition_preferences", "select")[0]?.args).toEqual(["nutrition_enabled, hide_calories, hide_macros, hide_water"]);
    expect(supabase.on("nutrition_preferences", "eq")[0]?.args).toEqual(["user_id", "11111111-1111-4111-8111-111111111111"]);
    expect(supabase.calls.every((call) => call.table === "nutrition_preferences")).toBe(true);
  });

  it("is off with no row, and off with a row that has nutrition off", async () => {
    mocks.client = makeSupabase({ "nutrition_preferences.select": { data: null } }).client;
    expect(await loadNutritionPreferences()).toEqual({ status: "off", hideCalories: true, hideMacros: true, hideWater: true });
    mocks.client = makeSupabase({ "nutrition_preferences.select": row(false, false, false) }).client;
    expect(await loadNutritionPreferences()).toEqual({ status: "off", hideCalories: true, hideMacros: true, hideWater: true });
  });

  it("is unreadable when the read fails, and shows nothing as on", async () => {
    mocks.client = makeSupabase({ "nutrition_preferences.select": { data: null, error: { code: "57014" } } }).client;
    expect(await loadNutritionPreferences()).toEqual({ status: "error", hideCalories: true, hideMacros: true, hideWater: true });
  });

  it("reads the water flag as the person set it, and hides the water when the column is missing (the migration is not applied)", async () => {
    mocks.client = makeSupabase({ "nutrition_preferences.select": row(true, false, false, true) }).client;
    expect(await loadNutritionPreferences()).toEqual({ status: "on", hideCalories: false, hideMacros: false, hideWater: true });
    // A database without the column answers with an error, or a row without it: nothing is shown on a guess
    mocks.client = makeSupabase({ "nutrition_preferences.select": { data: null, error: { code: "42703" } } }).client;
    expect(await loadNutritionPreferences()).toEqual({ status: "error", hideCalories: true, hideMacros: true, hideWater: true });
    mocks.client = makeSupabase({ "nutrition_preferences.select": { data: { nutrition_enabled: true, hide_calories: false, hide_macros: false } } }).client;
    expect(await loadNutritionPreferences()).toEqual({ status: "error", hideCalories: true, hideMacros: true, hideWater: true });
  });

  it("is unreadable for a row that is not what the table promises", async () => {
    mocks.client = makeSupabase({ "nutrition_preferences.select": { data: { nutrition_enabled: "yes" } } }).client;
    expect((await loadNutritionPreferences()).status).toBe("error");
  });

  it("is unreadable without a confirmed person, and queries no table", async () => {
    const supabase = makeSupabase({}, null);
    mocks.client = supabase.client;
    expect((await loadNutritionPreferences()).status).toBe("error");
    expect(supabase.calls).toEqual([]);
  });

  it("is unreadable when the client cannot even be made", async () => {
    mocks.throwOnCreate = true;
    expect((await loadNutritionPreferences()).status).toBe("error");
  });
});
