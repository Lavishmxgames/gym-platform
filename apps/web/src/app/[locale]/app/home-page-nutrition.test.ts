import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";

// The menu block of the Today tab (issue 212): only with the release switch on AND nutrition on, plain lines and a link to the log, nothing counted, no
// value of food, no read of the log. With the switch off or nutrition off the tab reads no nutrition table at all. Fictitious data, real message keys.

type Call = { method: string; args: unknown[] };
type Result = { data?: unknown; error?: unknown };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  locale: "en",
  results: new Map<string, Result[]>(),
  recorded: [] as { table: string; calls: Call[] }[],
  prefs: { status: "on", hideCalories: false, hideMacros: false, hideWater: false } as { status: string; hideCalories: boolean; hideMacros: boolean; hideWater?: boolean },
  prefsReads: 0,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const calls: Call[] = [];
      mocks.recorded.push({ table, calls });
      const result = mocks.results.get(table)?.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "neq", "gte", "lte", "not", "is", "in", "order", "limit", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          calls.push({ method, args });
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => unknown) => resolve({ error: null, ...result });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a", usePathname: () => "/app" }));
vi.mock("@/app/actions/workouts", () => ({ startPlannedWorkoutAction: () => undefined, discardWorkoutAction: () => undefined }));
vi.mock("@/lib/consent-gate", () => ({ requireConsent: async () => undefined, assertConsent: async () => null }));
vi.mock("@/lib/nutrition-preferences", () => ({
  loadNutritionPreferences: async () => {
    mocks.prefsReads += 1;
    return mocks.prefs;
  },
}));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return {
    getTranslations: async (namespace: string) => createTranslator({ locale: mocks.locale, messages: mocks.locale === "es" ? es : en, namespace } as never) as unknown,
  };
});

import PrivateHomePage from "./page";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = id(1);
// 2026-11-04 is a Wednesday (3)
const DAY = "2026-11-04";

const line = (n: number, over: Record<string, unknown>) => ({ id: id(100 + n), weekday: null, meal: "lunch", position: 0, name: "Line", entered_value: null, entered_unit: null, portion_label: null, grams: null, ml: null, food_id: null, notes: null, kcal: "321.00", protein_g: "17.00", carbs_g: "42.00", fat_g: "8.00", ...over });
const ITEMS = [
  line(1, { meal: "breakfast", name: "Rolled oats", entered_value: "50.000", entered_unit: "g", grams: "50.00" }),
  line(2, { meal: "lunch", name: "Rice and beans every day", entered_value: "200.000", entered_unit: "g", grams: "200.00" }),
  line(3, { meal: "lunch", name: "Fish on Wednesday", weekday: 3, entered_value: "150.000", entered_unit: "g", grams: "150.00" }),
  line(4, { meal: "dinner", name: "Pasta on Friday", weekday: 5 }),
];
const PLAN = { id: id(9), name: "Autumn week", status: "active", starts_on: "2026-11-02", ends_on: null };

function seed(tables: Record<string, Result[]>) {
  mocks.results.clear();
  mocks.recorded.length = 0;
  mocks.results.set("profiles", [{ data: { display_name: "Alex", locale: "en", weight_unit: "kg", distance_unit: "km", timezone: "UTC", hide_weight: false } }]);
  for (const [table, list] of Object.entries(tables)) mocks.results.set(table, list);
}
const tablesRead = () => mocks.recorded.map((entry) => entry.table);
const selected = (table: string) => String(mocks.recorded.find((entry) => entry.table === table)?.calls.find((call) => call.method === "select")?.args[0] ?? "");

const page = async (locale = "en") => {
  mocks.locale = locale;
  const element = await PrivateHomePage({ params: Promise.resolve({ locale }) });
  return renderToString(createElement(NextIntlClientProvider, { locale, messages: locale === "es" ? es : en, timeZone: "UTC", children: element }));
};

beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${DAY}T12:00:00Z`));
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } }, error: null });
  mocks.redirect.mockReset();
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false, hideWater: false };
  mocks.prefsReads = 0;
  seed({ meal_plans: [{ data: [PLAN] }], meal_plan_items: [{ data: ITEMS }] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("the menu block of Today", () => {
  it.each(["en", "es"] as const)("lists the menu of today as plain lines with a link to the log, in %s", async (locale) => {
    const html = await page(locale);
    const copy = locale === "en" ? en : es;
    expect(html).toContain(copy.Nutrition.today.title);
    expect(html).toContain(copy.Nutrition.today.openLog);
    expect(html).toContain(`/app/nutrition/log?day=${DAY}`);
    // Wednesday: the Wednesday lunch replaces the every day lunch, and a Friday line is not shown
    for (const name of ["Rolled oats", "Fish on Wednesday"]) expect(html).toContain(name);
    expect(html).not.toContain("Rice and beans every day");
    expect(html).not.toContain("Pasta on Friday");
  });

  it("selects no value of food, so a calorie or a macro cannot be drawn, whatever the preferences", async () => {
    for (const prefs of [{ hideCalories: false, hideMacros: false }, { hideCalories: true, hideMacros: false }]) {
      mocks.prefs = { status: "on", ...prefs, hideWater: false };
      seed({ meal_plans: [{ data: [PLAN] }], meal_plan_items: [{ data: ITEMS }] });
      const html = await page();
      const columns = selected("meal_plan_items");
      for (const column of ["kcal", "protein_g", "carbs_g", "fat_g"]) expect(columns.includes(column), column).toBe(false);
      // The "database" answered with every column: none of them is drawn
      expect(html).not.toMatch(/321|kcal/);
    }
  });

  it("is hidden entirely, names and amounts too, when calories and macros are both hidden, and the menu is not even read (reviewer decision 6)", async () => {
    for (const hideWater of [false, true]) {
      mocks.prefs = { status: "on", hideCalories: true, hideMacros: true, hideWater };
      seed({ meal_plans: [{ data: [PLAN] }], meal_plan_items: [{ data: ITEMS }] });
      for (const locale of ["en", "es"] as const) {
        const html = await page(locale);
        const copy = locale === "en" ? en : es;
        expect(html, locale).not.toContain(copy.Nutrition.today.title);
        expect(html, locale).not.toContain("Rolled oats");
        expect(html, locale).not.toContain("Autumn week");
      }
      expect(tablesRead()).not.toContain("meal_plans");
      expect(tablesRead()).not.toContain("meal_plan_items");
    }
  });

  it("still shows the menu when only one of calories and macros is hidden, with no value of food", async () => {
    for (const prefs of [{ hideCalories: true, hideMacros: false }, { hideCalories: false, hideMacros: true }]) {
      mocks.prefs = { status: "on", ...prefs, hideWater: false };
      seed({ meal_plans: [{ data: [PLAN] }], meal_plan_items: [{ data: ITEMS }] });
      const html = await page();
      expect(html).toContain(en.Nutrition.today.title);
      expect(html).toContain("Rolled oats");
    }
  });

  it("counts nothing, shows no progress, no remaining and no comparison, and never reads the log", async () => {
    const html = await page();
    const block = html.slice(html.indexOf("today-menu-title") - 40);
    expect(block).not.toMatch(/role="progressbar"|<progress|<meter|%|remaining|left to eat|goal|target/i);
    expect(tablesRead()).not.toContain("food_logs");
    expect(tablesRead()).not.toContain("water_logs");
    expect(tablesRead()).not.toContain("nutrition_targets");
  });

  it("reads only the active menu of the person", async () => {
    await page();
    const plans = mocks.recorded.find((entry) => entry.table === "meal_plans")!;
    expect(plans.calls.filter((call) => call.method === "eq").map((call) => call.args)).toEqual([["user_id", user], ["status", "active"]]);
  });

  it.each([undefined, "", "false", "TRUE", "1", " true"])("is absent and reads no nutrition table when NUTRITION_ENABLED is %j", async (value) => {
    vi.stubEnv("NUTRITION_ENABLED", value as string);
    seed({ meal_plans: [{ data: [PLAN] }], meal_plan_items: [{ data: ITEMS }] });
    const html = await page();
    expect(html).not.toContain(en.Nutrition.today.title);
    expect(tablesRead()).not.toContain("meal_plans");
    expect(tablesRead()).not.toContain("meal_plan_items");
    expect(mocks.prefsReads).toBe(0);
  });

  it("is absent when nutrition is off or its preferences cannot be read (fail closed)", async () => {
    for (const status of ["off", "error"]) {
      mocks.prefs = { status, hideCalories: true, hideMacros: true };
      seed({ meal_plans: [{ data: [PLAN] }], meal_plan_items: [{ data: ITEMS }] });
      const html = await page();
      expect(html, status).not.toContain(en.Nutrition.today.title);
      expect(tablesRead(), status).not.toContain("meal_plans");
    }
  });

  it("is absent when no menu is active, and says so in words when it has not started or lists nothing", async () => {
    seed({ meal_plans: [{ data: [] }] });
    expect(await page()).not.toContain(en.Nutrition.today.title);
    seed({ meal_plans: [{ data: [{ ...PLAN, starts_on: "2026-11-10" }] }] });
    expect(await page()).toContain("Your menu starts on");
    seed({ meal_plans: [{ data: [PLAN] }], meal_plan_items: [{ data: [ITEMS[3]] }] });
    expect(await page()).toContain(en.Nutrition.menuDay.empty);
  });

  it("fails on its own: the tab is still drawn and the block says it could not be loaded", async () => {
    seed({ meal_plans: [{ data: [PLAN] }], meal_plan_items: [{ error: { code: "53300", message: "x" } }] });
    const html = await page();
    expect(html).toContain(en.Nutrition.menuDay.error);
    expect(html).toContain(en.Dashboard.title);
    seed({ meal_plans: [{ error: { code: "53300", message: "x" } }] });
    expect(await page()).toContain(en.Nutrition.menuDay.error);
  });
});
