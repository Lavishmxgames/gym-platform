import { createFormatter, createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import es from "../../../../../messages/es.json";
import { makeSupabase, type Result } from "@/test-supabase";

// The pages of the menus (issue 212): the list, one menu, and the menu of the day beside the log. The consent comes right after the login redirect, the
// release switch is a 404 before anything is read, the preferences are read first and fail closed, a hidden calorie or macro is neither queried nor drawn,
// and prescribed data never mixes with the log. Fictitious data, real message keys.

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  requireConsent: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false } as { status: string; hideCalories: boolean; hideMacros: boolean },
  locale: "en",
  order: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a", usePathname: () => "/app/nutrition/menus" }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/lib/consent-gate", () => ({
  requireConsent: async () => {
    mocks.order.push("consent");
    return mocks.requireConsent();
  },
  assertConsent: async () => null,
  requireConsentForAction: async () => undefined,
}));
vi.mock("@/lib/nutrition-preferences", () => ({
  loadNutritionPreferences: async () => {
    mocks.order.push("prefs");
    return mocks.prefs;
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) => createTranslator({ locale: mocks.locale, messages: mocks.locale === "en" ? en : es, namespace } as never),
  getFormatter: async () => createFormatter({ locale: mocks.locale, timeZone: "UTC" }),
}));
vi.mock("@/app/actions/nutrition-menus", () => ({ activateMenuAction: async () => ({}), finishMenuAction: async () => ({}), removeMenuAction: async () => ({}), copyMenuLineToLogAction: async () => ({}) }));
vi.mock("@/app/actions/nutrition-log", () => ({ saveLogEntryAction: async () => ({}), updateLogEntryAction: async () => ({}), addWaterAction: async () => ({}), deleteLogEntryAction: async () => undefined, deleteWaterAction: async () => undefined }));
vi.mock("@/app/actions/nutrition", () => ({ activateNutritionAction: async () => ({}), saveNutritionPreferencesAction: async () => ({}) }));

import NutritionLogPage from "./log/page";
import NutritionMenuPage from "./menus/[id]/page";
import NutritionMenusPage from "./menus/page";

const ME = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
// 2026-11-15 is a Sunday (7) and 2026-11-14 a Saturday (6)
const SUNDAY = "2026-11-15";
const SATURDAY = "2026-11-14";

const PLANS = [
  { id: id(1), name: "Autumn week", notes: "Written by me", status: "active", starts_on: "2026-11-02", ends_on: null, source: "import", created_at: "2026-11-01T10:00:00Z" },
  { id: id(2), name: "Next draft", notes: null, status: "draft", starts_on: null, ends_on: null, source: "manual", created_at: "2026-10-20T10:00:00Z" },
  { id: id(3), name: "Summer block", notes: null, status: "finished", starts_on: "2026-07-01", ends_on: "2026-08-31", source: "manual", created_at: "2026-06-20T10:00:00Z" },
];
// The "database" here answers with EVERY column, even a hidden one, to prove that the page does not draw what it did not ask for
const line = (n: number, over: Record<string, unknown>) => ({ id: id(100 + n), weekday: null, meal: "lunch", position: 0, name: "Line", entered_value: null, entered_unit: null, portion_label: null, grams: null, ml: null, food_id: null, notes: null, kcal: "321.00", protein_g: "17.00", carbs_g: "42.00", fat_g: "8.00", ...over });
const ITEMS = [
  line(1, { meal: "breakfast", name: "Rolled oats", entered_value: "1.500", entered_unit: "oz", grams: "42.52" }),
  line(2, { meal: "lunch", name: "Rice and beans every day", entered_value: "200.000", entered_unit: "g", grams: "200.00" }),
  line(3, { meal: "lunch", name: "Fish on Sunday", weekday: 7, entered_value: "150.000", entered_unit: "g", grams: "150.00", notes: "Baked" }),
  line(4, { meal: "dinner", name: "Lentil soup", entered_value: "1.000", entered_unit: "portion", portion_label: "bowl", grams: "300.00" }),
  line(5, { meal: "snack", name: "An apple" }),
];

const wrap = (locale: "es" | "en", node: ReactElement) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "en" ? en : es,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: node,
    }),
  );

const setup = (results: Record<string, Result | Result[]> = {}, user: { id: string } | null = { id: ME }) => {
  const supabase = makeSupabase(
    {
      "profiles.select": { data: { timezone: "UTC" } },
      "meal_plans.select": { data: PLANS },
      "meal_plan_items.select": { data: ITEMS },
      "food_logs.select": { data: [] },
      "water_logs.select": { data: [] },
      "foods.select": { data: [] },
      ...results,
    },
    user,
  );
  mocks.client = supabase.client;
  return supabase;
};
type Search = Record<string, string | string[]>;
const list = async (locale: "es" | "en", search: Search = {}) => {
  mocks.locale = locale;
  const node = (await NutritionMenusPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(search) })) as ReactElement | null;
  return node ? wrap(locale, node) : null;
};
const detail = async (locale: "es" | "en", planId: string) => {
  mocks.locale = locale;
  const node = (await NutritionMenuPage({ params: Promise.resolve({ locale, id: planId }) })) as ReactElement | null;
  return node ? wrap(locale, node) : null;
};
const log = async (locale: "es" | "en", search: Search = {}) => {
  mocks.locale = locale;
  const node = (await NutritionLogPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(search) })) as ReactElement | null;
  return node ? wrap(locale, node) : null;
};
/** The page of one menu reads the menu itself first and the active menu second */
const forMenu = (plan: unknown, active: unknown[] = []) => ({ "meal_plans.select": [{ data: plan }, { data: active }] });
const selected = (supabase: ReturnType<typeof makeSupabase>, table: string, index = 0) => String(supabase.on(table, "select")[index]?.args[0] ?? "");

beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${SUNDAY}T12:00:00Z`));
  mocks.redirect.mockReset();
  mocks.requireConsent.mockReset().mockResolvedValue(undefined);
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false };
  mocks.order = [];
  setup();
});

describe("the release switch, the consent and the preferences", () => {
  it.each([undefined, "", "false", "TRUE", "1", " true"])("makes the list and the menu a 404 when NUTRITION_ENABLED is %j, after the consent and before any read", async (value) => {
    vi.stubEnv("NUTRITION_ENABLED", value as string);
    const supabase = setup();
    await expect(list("en")).rejects.toThrow("NOT_FOUND");
    await expect(detail("en", id(1))).rejects.toThrow("NOT_FOUND");
    expect(mocks.requireConsent).toHaveBeenCalledTimes(2);
    expect(mocks.order).toEqual(["consent", "consent"]);
    expect(supabase.calls.filter((call) => call.table !== "")).toEqual([]);
  });

  it("asks for the consent right after the login redirect, then the release switch, then the preferences", async () => {
    setup();
    await list("en");
    setup(forMenu(PLANS[0]));
    await detail("en", id(1));
    setup();
    await log("en");
    expect(mocks.order).toEqual(["consent", "prefs", "consent", "prefs", "consent", "prefs"]);
  });

  it("sends a signed out request to log in and reads nothing", async () => {
    const supabase = setup({}, null);
    expect(await list("en")).toBeNull();
    expect(await detail("en", id(1))).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(mocks.requireConsent).not.toHaveBeenCalled();
    expect(supabase.on("meal_plans", "select")).toEqual([]);
  });

  it("sends nutrition off to the welcome screen, and the unreadable state to the safe screen, reading no menu either way", async () => {
    for (const status of ["off", "error"]) {
      const supabase = setup();
      mocks.prefs = { status, hideCalories: true, hideMacros: true };
      const html = await list("en");
      await detail("en", id(1));
      expect(supabase.on("meal_plans", "select"), status).toEqual([]);
      expect(supabase.on("meal_plan_items", "select"), status).toEqual([]);
      if (status === "off") expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition", locale: "en" });
      else expect(html).toContain("Nutrition");
    }
  });
});

describe("the list of menus", () => {
  it.each(["en", "es"] as const)("shows a draft, the active menu and a finished one with a word each, in %s", async (locale) => {
    setup();
    const html = (await list(locale))!;
    const t = createTranslator({ locale, messages: locale === "en" ? en : es, namespace: "Nutrition.menus" } as never) as unknown as (key: string) => string;
    for (const name of ["Autumn week", "Next draft", "Summer block"]) expect(html).toContain(name);
    for (const status of ["draft", "active", "finished"]) expect(html).toContain(t(`status.${status}`));
    // The state is an icon AND a word: the chip has its own shape for each
    for (const state of ["draft", "active", "done"]) expect(html).toContain(`data-state="${state}"`);
    expect(html).toContain(`/app/nutrition/menus/${id(1)}`);
    expect(html).toContain(`/app/nutrition/import`);
  });

  it("shows the empty state with the way to import, and the notice after a removal", async () => {
    setup({ "meal_plans.select": { data: [] } });
    const html = (await list("en", { removed: "1" }))!;
    expect(html).toContain(en.Nutrition.menus.empty);
    expect(html).toContain(en.Nutrition.menus.removedNotice);
    expect(html).toContain(en.Nutrition.menus.importLink);
  });

  it("says so when the read fails, instead of showing an empty list", async () => {
    setup({ "meal_plans.select": { error: { code: "53300", message: "x" } } });
    const html = (await list("en"))!;
    expect(html).toContain(en.Nutrition.menus.loadError);
    expect(html).not.toContain(en.Nutrition.menus.empty);
  });

  it("selects the columns of the list only: no food value, and only the own menus", async () => {
    const supabase = setup();
    await list("en");
    const columns = selected(supabase, "meal_plans");
    expect(columns).toBe("id, name, notes, status, starts_on, ends_on, source, created_at");
    expect(supabase.on("meal_plans", "eq").map((call) => call.args)).toEqual([["user_id", ME]]);
    expect(supabase.on("meal_plan_items", "select")).toEqual([]);
  });

  it("draws no count, no percentage, no bar and no remaining", async () => {
    const html = (await list("en"))!;
    expect(html).not.toMatch(/role="progressbar"|<progress|<meter|%|remaining|left to eat/i);
  });
});

describe("one menu", () => {
  it.each(["en", "es"] as const)("shows the lines by weekday and meal with the amount as typed, in %s", async (locale) => {
    setup(forMenu(PLANS[0]));
    const html = (await detail(locale, id(1)))!;
    for (const name of ["Rolled oats", "Rice and beans every day", "Fish on Sunday", "Lentil soup", "An apple", "Baked"]) expect(html).toContain(name);
    // 1.5 oz stays 1.5 oz (the canonical grams come after it), and a portion keeps its label
    expect(html).toContain(locale === "en" ? "1.5 oz" : "1,5 oz");
    expect(html).toContain("bowl");
    expect(html).toContain(locale === "en" ? "Every day" : "Todos los días");
    expect(html).toContain(locale === "en" ? "Sunday" : "domingo");
  });

  it("reads the lines with the visible columns only, and draws only the values that are visible", async () => {
    for (const [prefs, kcal, macros] of [
      [{ hideCalories: false, hideMacros: false }, true, true],
      [{ hideCalories: true, hideMacros: false }, false, true],
      [{ hideCalories: false, hideMacros: true }, true, false],
      [{ hideCalories: true, hideMacros: true }, false, false],
    ] as const) {
      mocks.prefs = { status: "on", ...prefs };
      const supabase = setup(forMenu(PLANS[0]));
      const html = (await detail("en", id(1)))!;
      const columns = selected(supabase, "meal_plan_items");
      expect(columns.includes("kcal"), JSON.stringify(prefs)).toBe(kcal);
      for (const column of ["protein_g", "carbs_g", "fat_g"]) expect(columns.includes(column), `${column} ${JSON.stringify(prefs)}`).toBe(macros);
      // The "database" returned every column: what is hidden is not in the page
      expect(html.includes("321 kcal"), "kcal drawn").toBe(kcal);
      expect(html.includes("17"), "protein drawn").toBe(macros);
      expect(html).not.toContain("321.00");
    }
  });

  it("shows no total, no count of lines and no comparison", async () => {
    setup(forMenu(PLANS[0]));
    const html = (await detail("en", id(1)))!;
    expect(html).not.toMatch(/total|sum of|remaining|left to eat|goal|target|progress|%/i);
  });

  it("an active menu offers to change the start date and to finish, outlined, and no filled button", async () => {
    setup(forMenu(PLANS[0], [{ id: id(1), name: "Autumn week" }]));
    const html = (await detail("en", id(1)))!;
    expect(html).toContain(en.Nutrition.menus.activation.changeStart);
    expect(html).toContain(en.Nutrition.menus.activation.finish);
    expect(html).toContain(en.Nutrition.menus.activation.remove);
    expect(html).not.toContain("bg-primary");
  });

  it("a draft offers the date field, with today by default and the window of the database, and ONE filled button", async () => {
    setup(forMenu(PLANS[1]));
    const html = (await detail("en", id(2)))!;
    expect(html).toContain('type="date"');
    expect(html).toContain(`value="${SUNDAY}"`);
    expect(html).toContain('min="2026-11-01"');
    expect(html).toContain('max="2027-02-13"');
    expect(html).toContain(en.Nutrition.menus.activation.activate);
    expect((html.match(/bg-primary/g) ?? []).length).toBe(1);
    // The draft cannot be finished
    expect(html).not.toContain(en.Nutrition.menus.activation.finish);
  });

  it("says which menu the activation finishes", async () => {
    setup(forMenu(PLANS[1], [{ id: id(1), name: "Autumn week" }]));
    const html = (await detail("en", id(2)))!;
    expect(html).toContain("Activating this menu finishes Autumn week.");
  });

  it("an empty draft explains why it cannot be activated, and the button waits", async () => {
    setup({ ...forMenu(PLANS[1]), "meal_plan_items.select": { data: [] } });
    const html = (await detail("en", id(2)))!;
    expect(html).toContain(en.Nutrition.menus.activation.emptyHelp);
    expect(html).toContain(en.Nutrition.menus.noLines);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>\s*Activate menu/);
  });

  it("a finished menu has nothing to activate or finish, only to remove", async () => {
    setup(forMenu(PLANS[2]));
    const html = (await detail("en", id(3)))!;
    expect(html).not.toContain('type="date"');
    expect(html).not.toContain(en.Nutrition.menus.activation.finish);
    expect(html).toContain(en.Nutrition.menus.activation.remove);
    expect(html).toContain(en.Nutrition.menus.status.finished);
  });

  it("answers 404 for an id that is not a uuid before any read, and for a menu that is not the person's, saying nothing about it", async () => {
    const supabase = setup();
    await expect(detail("en", "not-a-uuid")).rejects.toThrow("NOT_FOUND");
    expect(supabase.on("meal_plans", "select")).toEqual([]);
    setup(forMenu(null));
    await expect(detail("en", id(9))).rejects.toThrow("NOT_FOUND");
  });

  it("asks for the menu by id AND by the owner, and reads the lines of that menu only", async () => {
    const supabase = setup(forMenu(PLANS[0]));
    await detail("en", id(1));
    const eqs = supabase.on("meal_plans", "eq").map((call) => call.args);
    expect(eqs).toEqual(expect.arrayContaining([["id", id(1)], ["user_id", ME]]));
    expect(supabase.on("meal_plan_items", "eq").map((call) => call.args)).toEqual([["meal_plan_id", id(1)]]);
  });

  it("fails loudly when a read fails, never an empty menu", async () => {
    setup({ ...forMenu(PLANS[0]), "meal_plan_items.select": { error: { code: "53300", message: "x" } } });
    await expect(detail("en", id(1))).rejects.toThrow("nutrition menu unavailable");
  });
});

describe("the menu of the day beside the log", () => {
  const withMenu = (items: unknown[] = ITEMS, plan: Record<string, unknown> = { id: id(1), name: "Autumn week", status: "active", starts_on: "2026-11-02", ends_on: null }) => ({
    "meal_plans.select": { data: [plan] },
    "meal_plan_items.select": { data: items },
  });

  it.each(["en", "es"] as const)("lists what the active menu prescribes for the weekday, and the weekday lines replace the every day lines of the same meal only, in %s", async (locale) => {
    setup(withMenu());
    const html = (await log(locale))!;
    // Sunday: the lunch is replaced, the others stay
    for (const name of ["Rolled oats", "Fish on Sunday", "Lentil soup", "An apple"]) expect(html).toContain(name);
    expect(html).not.toContain("Rice and beans every day");
    expect(html).toContain(locale === "en" ? en.Nutrition.menuDay.title : es.Nutrition.menuDay.title);
    expect(html).toContain(locale === "en" ? "Copy to the log" : "Copiar al registro");
  });

  it("on another weekday shows the every day lines", async () => {
    setup(withMenu());
    const html = (await log("en", { day: SATURDAY }))!;
    expect(html).toContain("Rice and beans every day");
    expect(html).not.toContain("Fish on Sunday");
  });

  it("keeps prescribed and performed data in separate regions: the menu is its own section and the entries never appear in it", async () => {
    setup({ ...withMenu(), "food_logs.select": { data: [{ id: id(300), meal: "lunch", name: "Logged soup", entered_value: "1.000", entered_unit: "portion", portion_label: "bowl", grams: "300.00", ml: null, food_id: null, kcal: "90.00", protein_g: null, carbs_g: null, fat_g: null }] } });
    const html = (await log("en"))!;
    const start = html.indexOf('aria-labelledby="menu-day-title"');
    expect(start).toBeGreaterThan(-1);
    const region = html.slice(start, html.indexOf("</section>", html.indexOf("menu-day-snack", start)) + 10);
    expect(region).not.toContain("Logged soup");
    expect(html.indexOf("Logged soup")).toBeGreaterThan(-1);
    // The menu does not count, sum or compare anything with the log
    expect(region).not.toMatch(/total|sum of|remaining|left to eat|%|progress|goal/i);
  });

  it("reads the menu lines with the visible columns only, and draws only visible values", async () => {
    for (const [prefs, kcal, macros] of [
      [{ hideCalories: false, hideMacros: false }, true, true],
      [{ hideCalories: true, hideMacros: false }, false, true],
      [{ hideCalories: false, hideMacros: true }, true, false],
      [{ hideCalories: true, hideMacros: true }, false, false],
    ] as const) {
      mocks.prefs = { status: "on", ...prefs };
      const supabase = setup(withMenu());
      const html = (await log("en"))!;
      const columns = selected(supabase, "meal_plan_items");
      expect(columns.includes("kcal"), JSON.stringify(prefs)).toBe(kcal);
      for (const column of ["protein_g", "carbs_g", "fat_g"]) expect(columns.includes(column), column).toBe(macros);
      const region = html.slice(html.indexOf('aria-labelledby="menu-day-title"'));
      expect(region.includes("321 kcal"), "kcal drawn").toBe(kcal);
      expect(region).not.toContain("321.00");
      if (!macros) expect(region).not.toMatch(/Protein|Carbs|Fat/);
    }
  });

  it("is not offered on a day older than the window, and not when there is no active menu or it ended", async () => {
    const old = (await log("en", { day: "2026-10-01" }))!;
    expect(old).not.toContain("menu-day-title");
    for (const result of [{ data: [] }, { data: [{ id: id(1), name: "Autumn week", status: "active", starts_on: "2026-10-01", ends_on: "2026-11-10" }] }]) {
      setup({ ...withMenu(), "meal_plans.select": result });
      expect((await log("en"))!).not.toContain("menu-day-title");
    }
  });

  it("says when the menu starts later, and when it lists nothing for the day, in words and with no button", async () => {
    setup(withMenu(ITEMS, { id: id(1), name: "Autumn week", status: "active", starts_on: "2026-11-20", ends_on: null }));
    const later = (await log("en"))!;
    expect(later).toContain("Your menu starts on");
    expect(later).not.toContain("Copy to the log");
    setup(withMenu([line(1, { weekday: 3, meal: "dinner", name: "Only on Wednesday" })]));
    const empty = (await log("en"))!;
    expect(empty).toContain(en.Nutrition.menuDay.empty);
    expect(empty).not.toContain("Only on Wednesday");
  });

  it("fails on its own: the log is still drawn and the block says it could not be loaded", async () => {
    setup({ ...withMenu(), "meal_plan_items.select": { error: { code: "53300", message: "x" } }, "food_logs.select": { data: [{ id: id(300), meal: "lunch", name: "Logged soup", entered_value: null, entered_unit: null, portion_label: null, grams: null, ml: null, food_id: null }] } });
    const html = (await log("en"))!;
    expect(html).toContain(en.Nutrition.menuDay.error);
    expect(html).toContain("Logged soup");
    setup({ ...withMenu(), "meal_plans.select": { error: { code: "53300", message: "x" } } });
    expect((await log("en"))!).toContain(en.Nutrition.menuDay.error);
  });

  it("reads only the active menu of the person, and shows the copied notice", async () => {
    const supabase = setup(withMenu());
    const html = (await log("en", { copied: "1" }))!;
    expect(html).toContain(en.Nutrition.log.copiedEntry);
    const eqs = supabase.on("meal_plans", "eq").map((call) => call.args);
    expect(eqs).toEqual(expect.arrayContaining([["user_id", ME], ["status", "active"]]));
  });

  it("with nutrition off reads no menu", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    const supabase = setup(withMenu());
    await log("en");
    expect(supabase.on("meal_plans", "select")).toEqual([]);
    expect(supabase.on("meal_plan_items", "select")).toEqual([]);
  });
});
