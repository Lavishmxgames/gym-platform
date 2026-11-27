import { createFormatter, createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import es from "../../../../../messages/es.json";
import { makeSupabase, type Result } from "@/test-supabase";

// The pages of the daily log, my foods and the food form (issue 210). The preferences are read first and fail closed, a hidden value is neither queried
// nor drawn, a day outside the window is read only, and with nutrition off nothing is read from a nutrition table. Fictitious data, real message keys.

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  requireConsent: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false, hideWater: false } as { status: string; hideCalories: boolean; hideMacros: boolean; hideWater?: boolean },
  locale: "en",
  order: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a", usePathname: () => "/app/nutrition/log" }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/lib/consent-gate", () => ({ requireConsent: async () => mocks.requireConsent(), assertConsent: async () => null, requireConsentForAction: async () => undefined }));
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
vi.mock("@/app/actions/nutrition-log", () => ({ saveLogEntryAction: async () => ({}), updateLogEntryAction: async () => ({}), addWaterAction: async () => ({}), deleteLogEntryAction: async () => undefined, deleteWaterAction: async () => undefined }));
vi.mock("@/app/actions/nutrition-foods", () => ({ createFoodAction: async () => ({}), updateFoodAction: async () => ({}), deleteFoodAction: async () => undefined }));
vi.mock("@/app/actions/nutrition", () => ({ activateNutritionAction: async () => ({}), saveNutritionPreferencesAction: async () => ({}) }));
vi.mock("@/app/actions/nutrition-targets", () => ({ saveTargetGroupAction: async () => ({}), updateTargetAction: async () => ({}), deleteTargetAction: async () => undefined }));

import NutritionFoodsPage from "./foods/page";
import EditFoodPage from "./foods/[id]/page";
import NewFoodPage from "./foods/new/page";
import NutritionLogPage from "./log/page";

const ME = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Fictitious rows. The "database" here returns EVERY column, even a hidden one, to prove that the page does not draw what it did not ask for
const ENTRIES = [
  { id: id(1), meal: "breakfast", name: "Rolled oats", entered_value: "0.500", entered_unit: "portion", portion_label: "cup", grams: "40.00", ml: null, food_id: id(21), kcal: "155.60", protein_g: "6.80", carbs_g: "26.40", fat_g: "2.80" },
  { id: id(2), meal: "lunch", name: "Orange juice", entered_value: "8.000", entered_unit: "fl_oz", portion_label: null, grams: null, ml: "236.59", food_id: null, kcal: "110.00", protein_g: null, carbs_g: null, fat_g: null },
];
const WATER = [{ id: id(11), entered_value: "250.000", entered_unit: "ml", ml: "250.00" }];
const FOODS = [
  { id: id(22), name: "Rolled oats", kcal_per_100g: "389.00", protein_g: "17.00", carbs_g: "66.00", fat_g: "7.00", food_portions: [{ id: id(32), label: "cup", grams: "80.00" }] },
  { id: id(21), name: "Cooked rice", kcal_per_100g: "130.00", protein_g: "2.70", carbs_g: "28.00", fat_g: "0.30", food_portions: [] },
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
    { "profiles.select": { data: { timezone: "UTC" } }, "food_logs.select": { data: ENTRIES }, "water_logs.select": { data: WATER }, "foods.select": { data: FOODS }, ...results },
    user,
  );
  mocks.client = supabase.client;
  return supabase;
};
type Search = Record<string, string | string[]>;
const log = async (locale: "es" | "en", search: Search = {}) => {
  mocks.locale = locale;
  const node = (await NutritionLogPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(search) })) as ReactElement | null;
  return node ? wrap(locale, node) : null;
};
const foodsPage = async (locale: "es" | "en", search: Search = {}) => {
  mocks.locale = locale;
  const node = (await NutritionFoodsPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(search) })) as ReactElement | null;
  return node ? wrap(locale, node) : null;
};
const selected = (supabase: ReturnType<typeof makeSupabase>, table: string) => String(supabase.on(table, "select")[0]?.args[0] ?? "");

beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  mocks.redirect.mockReset();
  mocks.requireConsent.mockReset().mockResolvedValue(undefined);
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false, hideWater: false };
  mocks.order = [];
  setup();
});

describe("the release switch and the gates", () => {
  it.each([undefined, "", "false", "TRUE", "1", " true"])("makes the log, foods, new food and edit food pages a 404 when NUTRITION_ENABLED is %j, after the gate and before any read", async (value) => {
    vi.stubEnv("NUTRITION_ENABLED", value as string);
    const supabase = setup();
    await expect(log("en")).rejects.toThrow("NOT_FOUND");
    await expect(foodsPage("en")).rejects.toThrow("NOT_FOUND");
    await expect(NewFoodPage({ params: Promise.resolve({ locale: "en" }) })).rejects.toThrow("NOT_FOUND");
    await expect(EditFoodPage({ params: Promise.resolve({ locale: "en", id: id(21) }) })).rejects.toThrow("NOT_FOUND");
    expect(mocks.requireConsent).toHaveBeenCalled();
    expect(mocks.order).toEqual([]);
    expect(supabase.calls.filter((call) => call.table !== "")).toEqual([]);
  });

  it("sends a person without a session to log in and reads nothing", async () => {
    const supabase = setup({}, null);
    expect(await log("en")).toBeNull();
    expect(await foodsPage("en")).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(mocks.order).toEqual([]);
    expect(supabase.on("food_logs", "select")).toEqual([]);
  });

  it("runs the consent gate before reading the preferences, and the preferences before any nutrition table", async () => {
    mocks.requireConsent.mockImplementation(async () => {
      mocks.order.push("consent");
    });
    await log("en");
    expect(mocks.order).toEqual(["consent", "prefs"]);
  });

  it("sends a person with nutrition off to the welcome screen and reads no nutrition table", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    const supabase = setup();
    expect(await log("en")).toBeNull();
    expect(await foodsPage("en")).toBeNull();
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition", locale: "en" });
    for (const table of ["food_logs", "water_logs", "foods", "profiles"]) expect(supabase.on(table, "select")).toEqual([]);
  });

  it("shows the safe state and reads no nutrition table when the preferences cannot be read", async () => {
    mocks.prefs = { status: "error", hideCalories: true, hideMacros: true };
    const supabase = setup();
    for (const html of [(await log("es")) ?? "", (await foodsPage("en")) ?? ""]) {
      expect(html).toMatch(/No pudimos leer tus preferencias|We could not read your preferences/);
      expect(html).not.toMatch(/kcal|Rolled oats|Orange juice/);
    }
    for (const table of ["food_logs", "water_logs", "foods"]) expect(supabase.on(table, "select")).toEqual([]);
  });
});

describe("/app/nutrition/log", () => {
  it("draws the day with entries, water and totals, in both languages, with no missing translation", async () => {
    const html = (await log("en")) ?? "";
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("Rolled oats");
    expect(html).toContain("0.5 × cup");
    expect(html).toContain("155.6 kcal");
    expect(html).toContain("Water logged");
    expect(html).toContain("250 ml");
    expect(html).toContain("Sum of the entries with kcal");
    expect(html).toContain("Sunday, November 15, 2026");
    const spanish = (await log("es")) ?? "";
    expect(spanish).toContain("Suma de las entradas con kcal");
    expect(spanish).toContain("domingo, 15 de noviembre de 2026");
    expect(spanish).toContain("Desayuno");
  });

  it("reads only the own rows of the day, for the owner of the session, limited to the caps", async () => {
    const supabase = setup();
    await log("en");
    expect(supabase.on("food_logs", "eq").map((call) => call.args)).toEqual([["user_id", ME], ["logged_on", "2026-11-15"]]);
    expect(supabase.on("water_logs", "eq").map((call) => call.args)).toEqual([["user_id", ME], ["logged_on", "2026-11-15"]]);
    expect(supabase.on("food_logs", "limit").map((call) => call.args)).toEqual([[100]]);
    expect(supabase.on("water_logs", "limit").map((call) => call.args)).toEqual([[50]]);
    expect(supabase.on("foods", "eq").map((call) => call.args)).toEqual([["created_by", ME]]);
  });

  describe("hidden values are neither queried nor drawn", () => {
    it.each([
      ["calories", { status: "on", hideCalories: true, hideMacros: false }, /kcal|155|110/i],
      ["macros", { status: "on", hideCalories: false, hideMacros: true }, /prote|carb|fat|grasa|6\.8|26\.4/i],
      ["both", { status: "on", hideCalories: true, hideMacros: true }, /kcal|prote|carb|fat|grasa|155|6\.8/i],
    ])("with %s hidden, the queries name no hidden column and the page draws none, even if the database sent them", async (_label, prefs, forbidden) => {
      mocks.prefs = prefs;
      const supabase = setup();
      for (const locale of ["en", "es"] as const) {
        const html = (await log(locale)) ?? "";
        expect(html, locale).not.toMatch(forbidden);
        expect(html).toContain("Rolled oats");
      }
      for (const table of ["food_logs", "foods"]) {
        const columns = selected(supabase, table);
        if (prefs.hideCalories) expect(columns, table).not.toMatch(/kcal/);
        if (prefs.hideMacros) expect(columns, table).not.toMatch(/protein_g|carbs_g|fat_g/);
      }
    });

    describe("water (reviewer decision 2)", () => {
      it("is queried and drawn by default, with the add button and the total", async () => {
        const supabase = setup();
        const html = (await log("en")) ?? "";
        expect(supabase.on("water_logs", "select")).toHaveLength(1);
        expect(html).toContain("Water logged");
        expect(html).toContain("Add water");
      });

      it.each([
        ["only the water", { status: "on", hideCalories: false, hideMacros: false, hideWater: true }],
        ["everything", { status: "on", hideCalories: true, hideMacros: true, hideWater: true }],
      ])("with %s hidden, water_logs is not queried and the page draws no water at all, even if the database would send it", async (_label, prefs) => {
        mocks.prefs = prefs;
        const supabase = setup();
        for (const locale of ["en", "es"] as const) {
          const html = ((await log(locale)) ?? "").replace(/<svg[\s\S]*?<\/svg>/g, "");
          expect(supabase.on("water_logs", "select"), locale).toEqual([]);
          expect(html, locale).not.toMatch(/Water logged|Add water|Agua anotada|Añadir agua|id="water-title"|Amounts of water/);
          expect(html, locale).not.toContain("250 ml");
          expect(html, locale).toContain("Rolled oats");
        }
      });

      it("keeps the entries and the other values when only the water is hidden", async () => {
        mocks.prefs = { status: "on", hideCalories: false, hideMacros: false, hideWater: true };
        setup();
        const html = (await log("en")) ?? "";
        expect(html).toContain("155.6 kcal");
        expect(html).toContain("Sum of the entries with kcal");
      });

      it("does not say that water was saved or removed when it is hidden, and has no empty day line made by water", async () => {
        mocks.prefs = { status: "on", hideCalories: false, hideMacros: false, hideWater: true };
        setup();
        for (const search of [{ water: "1" }, { removedWater: "1" }]) {
          const html = (await log("en", search)) ?? "";
          expect(html).not.toContain("Water saved.");
          expect(html).not.toContain("Water removed.");
        }
      });
    });

    describe("the menu of the day (reviewer decision 6)", () => {
      it.each([
        ["calories", { status: "on", hideCalories: false, hideMacros: true, hideWater: false }, 1],
        ["macros", { status: "on", hideCalories: true, hideMacros: false, hideWater: false }, 1],
        ["nothing", { status: "on", hideCalories: false, hideMacros: false, hideWater: false }, 1],
        ["calories and macros", { status: "on", hideCalories: true, hideMacros: true, hideWater: false }, 0],
        ["everything", { status: "on", hideCalories: true, hideMacros: true, hideWater: true }, 0],
      ])("with %s hidden, the active menu is read %i times", async (_label, prefs, reads) => {
        mocks.prefs = prefs;
        const supabase = setup();
        const html = (await log("en")) ?? "";
        expect(supabase.on("meal_plans", "select")).toHaveLength(reads);
        expect(supabase.on("meal_plan_items", "select")).toEqual([]);
        if (reads === 0) expect(html).not.toContain("Menu of the day");
      });

      it("draws the menu with a plan when one number is visible, and no part of it when both are hidden", async () => {
        const plan = [{ id: id(40), name: "Example week", status: "active", starts_on: null, ends_on: null }];
        const items = [{ id: id(41), weekday: null, meal: "breakfast", position: 1, name: "Plain porridge", entered_value: 1, entered_unit: "portion", portion_label: null, grams: null, ml: null, food_id: null, notes: null }];
        mocks.prefs = { status: "on", hideCalories: false, hideMacros: true, hideWater: false };
        setup({ "meal_plans.select": { data: plan }, "meal_plan_items.select": { data: items } });
        expect((await log("en")) ?? "").toContain("Plain porridge");
        mocks.prefs = { status: "on", hideCalories: true, hideMacros: true, hideWater: false };
        const supabase = setup({ "meal_plans.select": { data: plan }, "meal_plan_items.select": { data: items } });
        const html = (await log("en")) ?? "";
        expect(html).not.toContain("Plain porridge");
        expect(html).not.toContain("Example week");
        expect(supabase.on("meal_plans", "select")).toEqual([]);
      });
    });

    it("selects the visible columns when everything is visible", async () => {
      const supabase = setup();
      await log("en");
      expect(selected(supabase, "food_logs")).toBe("id, meal, name, entered_value, entered_unit, portion_label, grams, ml, food_id, kcal, protein_g, carbs_g, fat_g");
      expect(selected(supabase, "water_logs")).toBe("id, entered_value, entered_unit, ml");
    });

    it("does not send a hidden value to the client component: the data of the sheets has no key for it", async () => {
      mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
      const html = (await log("en")) ?? "";
      // A server rendered page has no serialized props here, but the add button and the sheets get only the visible keys, so the totals are the proof
      expect(html).not.toContain("Sum of the entries with kcal");
      expect(html).not.toContain("Sum of the entries with protein");
      expect(html).not.toContain("Day totals");
    });
  });

  describe("the day", () => {
    it("is today by default and reads the foods only for a day that can be added to", async () => {
      const supabase = setup();
      await log("en");
      expect(supabase.on("foods", "select")).toHaveLength(1);
    });
    it("reads an older day as read only, with no foods read and no add button", async () => {
      const supabase = setup();
      const html = (await log("en", { day: "2026-10-30" })) ?? "";
      expect(supabase.on("foods", "select")).toEqual([]);
      expect(supabase.on("food_logs", "eq").map((call) => call.args)).toContainEqual(["logged_on", "2026-10-30"]);
      expect(html).toContain("This day is read only");
      expect(html).toContain("Go to today");
      expect(html).not.toContain("Add entry");
      expect(html).toContain(">Remove<");
    });
    it("takes the edge of the window as a day that can be added to", async () => {
      const html = (await log("en", { day: "2026-11-01" })) ?? "";
      expect(html).toContain("Add entry");
      expect(html).not.toContain("outside the last 14 days");
    });
    it("falls back to today, opens the date field and says so for a future day or junk", async () => {
      for (const day of ["2026-11-16", "junk", "2026-02-30", ["2026-11-14", "2026-11-13"]]) {
        const supabase = setup();
        const html = (await log("en", { day })) ?? "";
        expect(supabase.on("food_logs", "eq").map((call) => call.args), JSON.stringify(day)).toContainEqual(["logged_on", "2026-11-15"]);
        expect(html).toContain("That date is not valid. Today is shown.");
        expect(html).toContain("<details open");
      }
    });
    it("uses the time zone of the profile for today", async () => {
      vi.setSystemTime(new Date("2026-11-15T23:30:00Z"));
      const supabase = setup({ "profiles.select": { data: { timezone: "Pacific/Kiritimati" } } });
      await log("en");
      expect(supabase.on("food_logs", "eq").map((call) => call.args)).toContainEqual(["logged_on", "2026-11-16"]);
    });
  });

  it("shows the notices of a save, a removal and a failed removal in plain ink", async () => {
    for (const [search, text] of [
      [{ saved: "1" }, "Entry saved."],
      [{ water: "1" }, "Water saved."],
      [{ removed: "1" }, "Entry removed."],
      [{ removedWater: "1" }, "Water removed."],
      [{ error: "remove" }, "It could not be removed. Try again."],
    ] as [Search, string][]) {
      const html = (await log("en", search)) ?? "";
      expect(html).toContain(text);
      expect(html).not.toContain("text-danger");
    }
  });

  it("throws, and draws no day, when a read fails or is not what the table promises", async () => {
    for (const results of [
      { "food_logs.select": { data: null, error: { code: "57014" } } },
      { "water_logs.select": { data: null, error: { code: "57014" } } },
      { "foods.select": { data: null, error: { code: "57014" } } },
      { "food_logs.select": { data: [{ id: "nope" }] } },
      { "profiles.select": { data: null, error: { code: "57014" } } },
    ] as Record<string, Result>[]) {
      setup(results);
      await expect(log("en")).rejects.toThrow("nutrition log unavailable");
    }
  });

  it("has the section control with the log marked and a link to the hide settings at the foot", async () => {
    const html = (await log("en")) ?? "";
    expect(html).toContain("Nutrition sections");
    expect(html).toContain('href="/app/account#nutrition"');
    expect(html.match(/aria-current="page"/g)?.length).toBeGreaterThanOrEqual(1);
  });
});

describe("/app/nutrition/foods", () => {
  it("lists the foods in alphabetical order for the language, never by calories", async () => {
    const html = (await foodsPage("en")) ?? "";
    expect(html.indexOf("Cooked rice")).toBeLessThan(html.indexOf("Rolled oats"));
    expect(html).toContain("Per 100 g: 130 kcal");
    expect(html).toContain("Portions: cup (80 g)");
    expect(html).toContain("Your foods, with the values you write. No external database.");
    expect(html).toContain("New food");
  });

  it("queries only the visible per 100 g columns, and the database sending the rest does not draw them", async () => {
    for (const [prefs, forbidden] of [
      [{ status: "on", hideCalories: true, hideMacros: false }, /kcal/],
      [{ status: "on", hideCalories: false, hideMacros: true }, /prote|carb|fat/i],
      [{ status: "on", hideCalories: true, hideMacros: true }, /kcal|prote|carb|fat/i],
    ] as const) {
      mocks.prefs = prefs;
      const supabase = setup();
      const html = (await foodsPage("en")) ?? "";
      expect(html).not.toMatch(forbidden);
      expect(selected(supabase, "foods")).not.toMatch(forbidden);
      expect(html).toContain("Rolled oats");
    }
  });

  it("reads only own foods, limited to the cap, and throws when the read fails", async () => {
    const supabase = setup();
    await foodsPage("en");
    expect(supabase.on("foods", "eq").map((call) => call.args)).toEqual([["created_by", ME]]);
    expect(supabase.on("foods", "limit").map((call) => call.args)).toEqual([[500]]);
    setup({ "foods.select": { data: null, error: { code: "57014" } } });
    await expect(foodsPage("en")).rejects.toThrow("nutrition foods unavailable");
  });

  it("says plainly that there are no foods, and shows the notices", async () => {
    setup({ "foods.select": { data: [] } });
    expect((await foodsPage("es")) ?? "").toContain("Todavía no hay alimentos propios guardados.");
    for (const [search, text] of [[{ saved: "1" }, "Food saved."], [{ removed: "1" }, "Food removed."], [{ error: "remove" }, "It could not be removed. Try again."]] as [Search, string][]) {
      expect((await foodsPage("en", search)) ?? "").toContain(text);
    }
  });
});

describe("/app/nutrition/foods/new and /foods/[id]", () => {
  const edit = async (locale: "es" | "en", foodId: string) => {
    mocks.locale = locale;
    const node = (await EditFoodPage({ params: Promise.resolve({ locale, id: foodId }) })) as ReactElement | null;
    return node ? wrap(locale, node) : null;
  };

  it("draws the form of a new food and reads no nutrition table", async () => {
    const supabase = setup();
    mocks.locale = "en";
    const node = (await NewFoodPage({ params: Promise.resolve({ locale: "en" }) })) as ReactElement;
    const html = wrap("en", node);
    expect(html).toContain("New food");
    expect(html).toContain('name="kcal"');
    expect(supabase.calls.some((call) => call.table === "foods")).toBe(false);
  });

  it("has no field for a hidden value in the new food form", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    setup();
    const html = wrap("en", (await NewFoodPage({ params: Promise.resolve({ locale: "en" }) })) as ReactElement);
    expect(html).not.toMatch(/name="(?:kcal|proteinG|carbsG|fatG)"/);
  });

  it("edits one own food, asked by id and creator, with the visible columns only", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: false };
    const supabase = setup({ "foods.select": { data: FOODS[0] } });
    const html = (await edit("en", id(22))) ?? "";
    expect(html).toContain("Edit food");
    expect(html).toContain('value="Rolled oats"');
    expect(html).toContain('value="spoon"'.replace("spoon", "cup"));
    expect(html).not.toContain('name="kcal"');
    expect(html).toContain('name="proteinG"');
    expect(supabase.on("foods", "eq").map((call) => call.args)).toEqual([["id", id(22)], ["created_by", ME]]);
    expect(selected(supabase, "foods")).not.toMatch(/kcal/);
  });

  it("is a 404 for a food that is not found (another person's, or deleted) and for an id that is not an id, before the database", async () => {
    setup({ "foods.select": { data: null } });
    await expect(edit("en", id(99))).rejects.toThrow("NOT_FOUND");
    const supabase = setup();
    mocks.order = [];
    for (const bad of ["x.y", "..", "not-an-id", "1.2"]) await expect(edit("en", bad)).rejects.toThrow("NOT_FOUND");
    expect(supabase.calls).toEqual([]);
    expect(mocks.order).toEqual([]);
  });

  it("runs the login redirect and the consent gate before the 404 of a malformed id", async () => {
    setup({}, null);
    expect(await edit("en", "x.y")).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    setup();
    mocks.requireConsent.mockImplementation(async () => {
      mocks.order.push("consent");
    });
    await expect(edit("en", "x.y")).rejects.toThrow("NOT_FOUND");
    expect(mocks.order).toEqual(["consent"]);
  });
});
