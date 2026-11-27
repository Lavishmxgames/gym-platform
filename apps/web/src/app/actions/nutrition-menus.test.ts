import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase, type Result } from "@/test-supabase";

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  assertConsent: vi.fn(),
  revalidatePath: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false, hideWater: false } as { status: string; hideCalories: boolean; hideMacros: boolean; hideWater?: boolean },
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/consent-gate", () => ({ assertConsent: () => mocks.assertConsent(), requireConsentForAction: async () => undefined }));
vi.mock("@/lib/nutrition-preferences", () => ({ loadNutritionPreferences: async () => mocks.prefs }));

import { activateMenuAction, copyMenuLineToLogAction, finishMenuAction, removeMenuAction, removeSavedMenuAction } from "./nutrition-menus";

// The actions of the menus (issue 212). Fictitious data only. The database is a recorder: it answers with the results registered per `table.operation`
// and `rpc.name`, and keeps every call, so the tests can read what was asked and what was sent. The statements themselves run under the real roles and
// policies in packages/db (nutrition-menu-statements.test.ts and meal-plan-status.test.ts).

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";
const PLAN = "22222222-2222-4222-8222-222222222222";
const PREVIOUS = "33333333-3333-4333-8333-333333333333";
const LINE = "44444444-4444-4444-8444-444444444444";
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
const rpcCalls = (supabase: ReturnType<typeof makeSupabase>, name: string) => supabase.on("rpc", name);

beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  mocks.redirect.mockReset();
  mocks.revalidatePath.mockReset();
  mocks.assertConsent.mockReset().mockResolvedValue(null);
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false, hideWater: false };
  setup();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const all: [string, (data: FormData) => Promise<unknown>][] = [
  ["activateMenuAction", (data) => activateMenuAction({}, data)],
  ["finishMenuAction", (data) => finishMenuAction({}, data)],
  ["removeMenuAction", (data) => removeMenuAction({}, data)],
  ["copyMenuLineToLogAction", (data) => copyMenuLineToLogAction({}, data)],
];
const full = form({ planId: PLAN, startsOn: TODAY, lineId: LINE, day: TODAY });

describe("every action starts with the consent check, then the release switch, and touches nothing when either refuses", () => {
  it.each(all)("%s refuses without consent, and for an unreadable consent state", async (_name, run) => {
    for (const refusal of ["consent_required", "unavailable"]) {
      const supabase = setup();
      mocks.assertConsent.mockResolvedValueOnce(refusal);
      expect(await run(full)).toEqual({ error: refusal });
      expect(supabase.calls).toEqual([]);
    }
  });

  it.each(all)("%s refuses with feature_off before the database, for every value that is not exactly true", async (_name, run) => {
    for (const value of [undefined, "", "false", "TRUE", "1", " true"]) {
      vi.stubEnv("NUTRITION_ENABLED", value as string);
      const supabase = setup();
      expect(await run(full)).toEqual({ error: "feature_off" });
      expect(supabase.calls).toEqual([]);
    }
  });

  it.each(all)("%s asks for the consent BEFORE it looks at the release switch", async (_name, run) => {
    vi.stubEnv("NUTRITION_ENABLED", "false");
    mocks.assertConsent.mockResolvedValueOnce("consent_required");
    expect(await run(full)).toEqual({ error: "consent_required" });
  });

  it.each(all.filter(([name]) => name !== "removeMenuAction"))("%s writes nothing when nutrition is off or the preferences cannot be read (fail closed)", async (_name, run) => {
    for (const status of ["off", "error"]) {
      const supabase = setup();
      mocks.prefs = { status, hideCalories: true, hideMacros: true, hideWater: true };
      expect(await run(full)).toEqual({ error: status === "off" ? "nutrition_off" : "unavailable" });
      expect(supabase.calls).toEqual([]);
    }
  });

  it.each(all)("%s sends a request without a session to log in and touches nothing", async (_name, run) => {
    const supabase = setup({}, null);
    await run(full);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(supabase.calls.filter((call) => call.table !== "")).toEqual([]);
  });
});

describe("activateMenuAction", () => {
  it("calls the function with the menu and the date only: the owner is never sent, and the answer says if another menu was finished", async () => {
    const supabase = setup({ "rpc.activate_meal_plan": { data: PREVIOUS } });
    expect(await activateMenuAction({}, form({ planId: PLAN, startsOn: TODAY, user_id: OTHER, p_user: OTHER, status: "active" }))).toEqual({ saved: true, finishedPrevious: true });
    expect(rpcCalls(supabase, "activate_meal_plan")).toHaveLength(1);
    expect(rpcCalls(supabase, "activate_meal_plan")[0]!.args[0]).toEqual({ p_plan: PLAN, p_starts_on: TODAY });
    // Nothing is written to the table directly: the status changes only through the function
    expect(supabase.on("meal_plans", "update")).toEqual([]);
    expect(supabase.on("meal_plans", "insert")).toEqual([]);
    const none = setup({ "rpc.activate_meal_plan": { data: null } });
    expect(await activateMenuAction({}, form({ planId: PLAN, startsOn: TODAY }))).toEqual({ saved: true, finishedPrevious: false });
    expect(rpcCalls(none, "activate_meal_plan")).toHaveLength(1);
  });

  it("refreshes the list, the menu, the log and Today", async () => {
    setup();
    await activateMenuAction({}, form({ planId: PLAN, startsOn: TODAY }));
    const paths = mocks.revalidatePath.mock.calls.map((call) => call[0]);
    expect(paths).toEqual(expect.arrayContaining(["/en/app/nutrition/menus", `/en/app/nutrition/menus/${PLAN}`, "/en/app/nutrition/log", "/en/app"]));
  });

  it("repeats the window of the database to answer without a round trip: 14 days back and 90 ahead pass, the next day does not", async () => {
    for (const [day, expected] of [["2026-10-31", "out_of_window"], ["2026-11-01", undefined], ["2027-02-13", undefined], ["2027-02-14", "out_of_window"]] as const) {
      // Today is 2026-11-15, so the window is 2026-11-01 to 2027-02-13
      const supabase = setup();
      const result = await activateMenuAction({}, form({ planId: PLAN, startsOn: day }));
      if (expected) {
        expect(result, day).toEqual({ error: expected });
        expect(rpcCalls(supabase, "activate_meal_plan")).toHaveLength(0);
      } else {
        expect(result, day).toMatchObject({ saved: true });
      }
    }
  });

  it("uses the time zone of the profile for today", async () => {
    // 2026-11-15 12:00 UTC is already 2026-11-16 in Pacific/Kiritimati, so 90 days ahead is 2027-02-14 there
    const supabase = setup({ "profiles.select": { data: { timezone: "Pacific/Kiritimati" } } });
    expect(await activateMenuAction({}, form({ planId: PLAN, startsOn: "2027-02-14" }))).toMatchObject({ saved: true });
    expect(rpcCalls(supabase, "activate_meal_plan")).toHaveLength(1);
  });

  it("refuses an input that is not a menu id or a calendar day, before the database", async () => {
    for (const bad of [{ planId: "x", startsOn: TODAY }, { planId: PLAN, startsOn: "2026-02-30" }, { planId: PLAN }, { startsOn: TODAY }, { planId: PLAN, startsOn: "" }]) {
      const supabase = setup();
      expect(await activateMenuAction({}, form(bad as Record<string, string>))).toEqual({ error: "invalid_input" });
      expect(supabase.calls).toEqual([]);
    }
  });

  it.each([
    ["start_out_of_window: the start date must be", "23514", "out_of_window"],
    ["plan_finished: a finished menu cannot be activated", "23514", "plan_finished"],
    ["plan_empty: a menu with no lines cannot be activated", "23514", "plan_empty"],
    ["plan_not_active: only an active menu can be finished", "23514", "plan_not_active"],
    ["invalid_plan: a menu and a start date are required", "23514", "invalid_input"],
    ["plan_not_found", "P0002", "not_found"],
    ["not signed in", "42501", "session"],
    ["duplicate key value violates unique constraint meal_plans_one_active_per_user", "23505", "conflict"],
    ["something else", "53300", "unavailable"],
    ["something else", "22P02", "save_failed"],
  ])("turns the failure %j (%s) into the fixed code %s and never returns the message", async (message, code, expected) => {
    setup({ "rpc.activate_meal_plan": { error: { code, message, details: "SECRET-DETAIL", hint: "SECRET-HINT" } } });
    const result = await activateMenuAction({}, form({ planId: PLAN, startsOn: TODAY }));
    expect(result).toEqual({ error: expected });
    expect(JSON.stringify(result)).not.toMatch(/SECRET|duplicate key|constraint/);
  });

  it("reports an outage when the request throws, and when the profile cannot be read", async () => {
    setup({ "rpc.activate_meal_plan": { throws: true } });
    expect(await activateMenuAction({}, form({ planId: PLAN, startsOn: TODAY }))).toEqual({ error: "unavailable" });
    const supabase = setup({ "profiles.select": { error: { code: "53300", message: "x" } } });
    expect(await activateMenuAction({}, form({ planId: PLAN, startsOn: TODAY }))).toEqual({ error: "unavailable" });
    expect(rpcCalls(supabase, "activate_meal_plan")).toHaveLength(0);
  });
});

describe("finishMenuAction", () => {
  it("calls finish_meal_plan with the menu only, and refreshes", async () => {
    const supabase = setup();
    expect(await finishMenuAction({}, form({ planId: PLAN, user_id: OTHER }))).toEqual({ saved: true });
    expect(rpcCalls(supabase, "finish_meal_plan")[0]!.args[0]).toEqual({ p_plan: PLAN });
    expect(supabase.on("meal_plans", "update")).toEqual([]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/en/app/nutrition/menus");
  });

  it("refuses an id that is not a uuid before the database, and maps the failures", async () => {
    const supabase = setup();
    expect(await finishMenuAction({}, form({ planId: "nope" }))).toEqual({ error: "invalid_input" });
    expect(supabase.calls).toEqual([]);
    setup({ "rpc.finish_meal_plan": { error: { code: "23514", message: "plan_not_active: only an active menu can be finished" } } });
    expect(await finishMenuAction({}, form({ planId: PLAN }))).toEqual({ error: "plan_not_active" });
    setup({ "rpc.finish_meal_plan": { error: { code: "P0002", message: "plan_not_found" } } });
    expect(await finishMenuAction({}, form({ planId: PLAN }))).toEqual({ error: "not_found" });
    setup({ "rpc.finish_meal_plan": { throws: true } });
    expect(await finishMenuAction({}, form({ planId: PLAN }))).toEqual({ error: "unavailable" });
  });
});

describe("removeMenuAction", () => {
  it("calls remove_meal_plan with the menu only, refreshes, and goes back to the list", async () => {
    const supabase = setup();
    await removeMenuAction({}, form({ planId: PLAN, user_id: OTHER }));
    expect(rpcCalls(supabase, "remove_meal_plan")[0]!.args[0]).toEqual({ p_plan: PLAN });
    expect(supabase.on("meal_plans", "delete")).toEqual([]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/menus?removed=1", locale: "en" });
  });

  it("still removes the menu when nutrition is OFF (issue 226) and lands on the neutral page, never on the menus", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true, hideWater: true };
    const supabase = setup();
    await removeMenuAction({}, form({ planId: PLAN }));
    expect(rpcCalls(supabase, "remove_meal_plan")[0]!.args[0]).toEqual({ p_plan: PLAN });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/saved-data?removed=1", locale: "en" });
  });

  it("keeps the order consent, release switch, session, and fails closed on an unreadable preference", async () => {
    mocks.prefs = { status: "error", hideCalories: true, hideMacros: true, hideWater: true };
    const closed = setup();
    expect(await removeMenuAction({}, form({ planId: PLAN }))).toEqual({ error: "unavailable" });
    expect(closed.calls).toEqual([]);
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true, hideWater: true };
    const noSession = setup({}, null);
    expect(await removeMenuAction({}, form({ planId: PLAN }))).toEqual({ error: "unavailable" });
    expect(rpcCalls(noSession, "remove_meal_plan")).toEqual([]);
    vi.stubEnv("NUTRITION_ENABLED", "false");
    const off = setup();
    expect(await removeMenuAction({}, form({ planId: PLAN }))).toEqual({ error: "feature_off" });
    expect(off.calls).toEqual([]);
    mocks.assertConsent.mockResolvedValueOnce("consent_required");
    expect(await removeMenuAction({}, form({ planId: PLAN }))).toEqual({ error: "consent_required" });
  });

  it("the form of the neutral page sends a failure back to that page with a fixed notice, and a success only redirects", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true, hideWater: true };
    setup({ "rpc.remove_meal_plan": { error: { code: "P0002", message: "plan_not_found" } } });
    await removeSavedMenuAction(form({ planId: PLAN }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/saved-data?error=remove", locale: "en" });
    mocks.redirect.mockClear();
    setup();
    await removeSavedMenuAction(form({ planId: PLAN }));
    expect(mocks.redirect).toHaveBeenCalledTimes(1);
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/saved-data?removed=1", locale: "en" });
  });

  it("does not redirect when it failed, and says why in a fixed code", async () => {
    setup({ "rpc.remove_meal_plan": { error: { code: "P0002", message: "plan_not_found" } } });
    expect(await removeMenuAction({}, form({ planId: PLAN }))).toEqual({ error: "not_found" });
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(await removeMenuAction({}, form({ planId: "nope" }))).toEqual({ error: "invalid_input" });
  });
});

describe("copyMenuLineToLogAction", () => {
  const line = { id: LINE, weekday: null, meal: "lunch", position: 0, name: "Rice and beans", entered_value: "1.500", entered_unit: "oz", portion_label: null, grams: "42.52", ml: null, food_id: null, notes: null, kcal: "55.00", protein_g: "1.00", carbs_g: "12.00", fat_g: "0.20" };
  const withPlan = (over: Record<string, unknown> = {}, plan: Record<string, unknown> = { status: "active", starts_on: "2026-11-01", ends_on: null }) => ({ data: { ...line, ...over, meal_plans: plan } });
  const inserted = (supabase: ReturnType<typeof makeSupabase>) => supabase.on("food_logs", "insert")[0]?.args[0] as Record<string, unknown>;
  const selectedLine = (supabase: ReturnType<typeof makeSupabase>) => String(supabase.on("meal_plan_items", "select")[0]?.args[0] ?? "");

  it("inserts ONE food_logs row built by the log builder, with plan_item_id and the visible values, and leaves the menu alone", async () => {
    const supabase = setup({ "meal_plan_items.select": withPlan() });
    expect(await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY, user_id: OTHER, kcal: "9999", plan_item_id: OTHER }))).toEqual({ saved: true });
    expect(supabase.on("food_logs", "insert")).toHaveLength(1);
    expect(inserted(supabase)).toEqual({
      user_id: ME, logged_on: TODAY, meal: "lunch", name: "Rice and beans", food_id: null,
      entered_value: 1.5, entered_unit: "oz", portion_label: null, grams: 42.52, ml: null,
      kcal: 55, protein_g: 1, carbs_g: 12, fat_g: 0.2, plan_item_id: LINE,
    });
    // The prescription is never edited when logging, and nothing is upserted
    expect(supabase.on("meal_plan_items", "update")).toEqual([]);
    expect(supabase.on("meal_plans", "update")).toEqual([]);
    expect(supabase.calls.some((call) => call.method === "upsert")).toBe(false);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/nutrition/log?day=${TODAY}&copied=1`, locale: "en" });
  });

  it("reads the line with the VISIBLE columns only and copies nothing that is hidden", async () => {
    for (const [prefs, shown] of [
      [{ hideCalories: false, hideMacros: false }, ["kcal", "protein_g", "carbs_g", "fat_g"]],
      [{ hideCalories: true, hideMacros: false }, ["protein_g", "carbs_g", "fat_g"]],
      [{ hideCalories: false, hideMacros: true }, ["kcal"]],
    ] as const) {
      mocks.prefs = { status: "on", ...prefs };
      const supabase = setup({ "meal_plan_items.select": withPlan() });
      await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY }));
      const columns = selectedLine(supabase);
      for (const column of ["kcal", "protein_g", "carbs_g", "fat_g"]) expect(columns.includes(column), `${column} ${JSON.stringify(prefs)}`).toBe(shown.includes(column as never));
      // Even though the "database" of this test answers with every column, a hidden value is not copied
      const row = inserted(supabase);
      for (const column of ["kcal", "protein_g", "carbs_g", "fat_g"]) {
        if (!shown.includes(column as never)) expect(row[column], column).toBeNull();
      }
      expect(row.plan_item_id).toBe(LINE);
    }
  });

  it("refuses to copy a line when calories and macros are both hidden: the menu of the day is hidden entirely, and nothing is read or written", async () => {
    for (const hideWater of [false, true]) {
      mocks.prefs = { status: "on", hideCalories: true, hideMacros: true, hideWater };
      const supabase = setup({ "meal_plan_items.select": withPlan() });
      expect(await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY }))).toEqual({ error: "invalid_line" });
      expect(supabase.on("meal_plan_items", "select")).toEqual([]);
      expect(supabase.on("food_logs", "insert")).toEqual([]);
    }
  });

  it("copies a line with no amount and no numbers", async () => {
    const supabase = setup({ "meal_plan_items.select": { data: { id: LINE, weekday: null, meal: "snack", position: 0, name: "An apple", meal_plans: { status: "active", starts_on: null, ends_on: null } } } });
    expect(await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY }))).toEqual({ saved: true });
    expect(inserted(supabase)).toMatchObject({ name: "An apple", meal: "snack", entered_value: null, grams: null, kcal: null, plan_item_id: LINE });
  });

  it("accepts the 14 days of the window and refuses 15 days back and a future day, before reading the line", async () => {
    for (const [day, ok] of [[TODAY, true], ["2026-11-01", true], ["2026-10-31", false], ["2026-11-16", false], ["2026-02-30", false]] as const) {
      const supabase = setup({ "meal_plan_items.select": withPlan({}, { status: "active", starts_on: null, ends_on: null }) });
      const result = await copyMenuLineToLogAction({}, form({ lineId: LINE, day }));
      if (ok) expect(result, day).toEqual({ saved: true });
      else {
        expect(result, day).toEqual({ error: day === "2026-02-30" ? "invalid_input" : "day_window" });
        expect(supabase.on("meal_plan_items", "select")).toEqual([]);
        expect(supabase.on("food_logs", "insert")).toEqual([]);
      }
    }
  });

  it("refuses a line of a menu that is not the active one, one that has not started, one that ended, and a line that is not there", async () => {
    for (const plan of [{ status: "draft", starts_on: null, ends_on: null }, { status: "finished", starts_on: "2026-10-01", ends_on: "2026-11-01" }, { status: "active", starts_on: "2026-11-20", ends_on: null }, { status: "active", starts_on: "2026-10-01", ends_on: "2026-11-10" }]) {
      const supabase = setup({ "meal_plan_items.select": withPlan({}, plan) });
      expect(await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY })), JSON.stringify(plan)).toEqual({ error: "invalid_line" });
      expect(supabase.on("food_logs", "insert")).toEqual([]);
    }
    const missing = setup({ "meal_plan_items.select": { data: null } });
    expect(await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY }))).toEqual({ error: "not_found" });
    expect(missing.on("food_logs", "insert")).toEqual([]);
  });

  it("refuses a bad id or day, and a line that would break a rule of the log, before anything is written", async () => {
    for (const bad of [{ lineId: "x", day: TODAY }, { lineId: LINE }, { day: TODAY }]) {
      const supabase = setup();
      expect(await copyMenuLineToLogAction({}, form(bad as Record<string, string>))).toEqual({ error: "invalid_input" });
      expect(supabase.calls).toEqual([]);
    }
    const supabase = setup({ "meal_plan_items.select": withPlan({ entered_unit: "g", entered_value: "5", grams: "1" }) });
    expect(await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY }))).toEqual({ error: "invalid_line" });
    expect(supabase.on("food_logs", "insert")).toEqual([]);
  });

  it("maps the failures of the insert to fixed codes: the policy, the cap of the day, an outage", async () => {
    setup({ "meal_plan_items.select": withPlan(), "food_logs.insert": { error: { code: "42501", message: "new row violates row-level security policy" } } });
    expect(await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY }))).toEqual({ error: "day_window" });
    setup({ "meal_plan_items.select": withPlan(), "food_logs.insert": { error: { code: "23514", message: "limit_reached: at most 100 entries per day" } } });
    expect(await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY }))).toEqual({ error: "limit_reached" });
    setup({ "meal_plan_items.select": withPlan(), "food_logs.insert": { error: { code: "53300", message: "SECRET" } } });
    const outage = await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY }));
    expect(outage).toEqual({ error: "unavailable" });
    expect(JSON.stringify(outage)).not.toContain("SECRET");
    setup({ "meal_plan_items.select": withPlan(), "food_logs.insert": { throws: true } });
    expect(await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY }))).toEqual({ error: "unavailable" });
    setup({ "meal_plan_items.select": { error: { code: "53300", message: "x" } } });
    expect(await copyMenuLineToLogAction({}, form({ lineId: LINE, day: TODAY }))).toEqual({ error: "unavailable" });
  });
});
