import { createFormatter, createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import es from "../../../../../messages/es.json";
import { makeSupabase, type Result } from "@/test-supabase";

// The page of saved data for a person with nutrition OFF (issue 226). The consent comes right after the login redirect, the release switch is a 404
// before anything is read, nutrition ON goes to the real screens, and the page names its columns: a calorie, a quantity or a note is never asked for,
// and the "database" here answers with EVERY column to prove none of them is drawn. Fictitious data, real message keys.

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  requireConsent: vi.fn(),
  prefs: { status: "off", hideCalories: false, hideMacros: false } as { status: string; hideCalories: boolean; hideMacros: boolean },
  locale: "en",
  order: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a", usePathname: () => "/app/nutrition/saved-data" }));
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
vi.mock("@/app/actions/nutrition-menus", () => ({ removeSavedMenuAction: async () => undefined }));
vi.mock("@/app/actions/nutrition-foods", () => ({ deleteFoodAction: async () => undefined }));
vi.mock("@/app/actions/nutrition-log", () => ({ deleteLogEntryAction: async () => undefined, deleteWaterAction: async () => undefined }));
vi.mock("@/app/actions/nutrition-targets", () => ({ deleteTargetAction: async () => undefined }));

import NutritionSavedDataPage from "./saved-data/page";

const ME = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Every column that exists, values included. The page must name its own and draw none of these
const SECRET_KCAL = "987.00";
const SECRET_NOTE = "Secret note text";
const PLANS = [
  { id: id(1), name: "Autumn week", notes: SECRET_NOTE, status: "active", starts_on: "2026-11-02", ends_on: null, source: "import", created_at: "2026-11-01T10:00:00Z" },
  { id: id(2), name: "Next draft", notes: null, status: "draft", starts_on: null, ends_on: null, source: "manual", created_at: "2026-10-20T10:00:00Z" },
];
const FOODS = [{ id: id(10), name: "Rolled oats", kcal_per_100g: SECRET_KCAL, protein_g: "13.00", carbs_g: "60.00", fat_g: "7.00" }];
const LOGS = [{ id: id(20), name: "Rice with beans", logged_on: "2026-11-14", kcal: SECRET_KCAL, protein_g: "17.00", entered_value: "321.000", grams: "321.00", notes: SECRET_NOTE }];
const WATER = [{ id: id(30), logged_on: "2026-11-14", ml: "777.00", entered_value: "777.000" }];
const TARGETS = [
  { id: id(40), valid_from: "2026-11-01", weekday: null, kcal: SECRET_KCAL, protein_g: "150.00" },
  { id: id(41), valid_from: "2026-11-01", weekday: 6, kcal: SECRET_KCAL, protein_g: "150.00" },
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
    { "meal_plans.select": { data: PLANS }, "foods.select": { data: FOODS }, "food_logs.select": { data: LOGS }, "water_logs.select": { data: WATER }, "nutrition_targets.select": { data: TARGETS }, ...results },
    user,
  );
  mocks.client = supabase.client;
  return supabase;
};
const page = async (locale: "es" | "en", search: Record<string, string> = {}) => {
  mocks.locale = locale;
  const node = (await NutritionSavedDataPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(search) })) as ReactElement | null;
  return node ? wrap(locale, node) : null;
};
const selected = (supabase: ReturnType<typeof makeSupabase>, table: string) => String(supabase.on(table, "select")[0]?.args[0] ?? "");

beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  mocks.redirect.mockReset();
  mocks.requireConsent.mockReset().mockResolvedValue(undefined);
  mocks.prefs = { status: "off", hideCalories: false, hideMacros: false };
  mocks.order = [];
  setup();
});

describe("the order of the checks", () => {
  it.each([undefined, "", "false", "TRUE", "1", " true"])("is a 404 when NUTRITION_ENABLED is %j, after the consent and before any read", async (value) => {
    vi.stubEnv("NUTRITION_ENABLED", value as string);
    const supabase = setup();
    await expect(page("en")).rejects.toThrow("NOT_FOUND");
    expect(mocks.order).toEqual(["consent"]);
    expect(supabase.calls.filter((call) => call.table !== "")).toEqual([]);
  });

  it("asks for the consent right after the login redirect, then reads the preferences", async () => {
    await page("en");
    expect(mocks.order).toEqual(["consent", "prefs"]);
  });

  it("sends a signed out request to log in and reads nothing", async () => {
    const supabase = setup({}, null);
    expect(await page("en")).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(mocks.requireConsent).not.toHaveBeenCalled();
    expect(supabase.on("meal_plans", "select")).toEqual([]);
  });

  it("sends nutrition ON to the first real section, reading no table", async () => {
    mocks.prefs = { status: "on", hideCalories: false, hideMacros: false };
    const supabase = setup();
    expect(await page("en")).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/log", locale: "en" });
    expect(supabase.calls.filter((call) => call.table !== "")).toEqual([]);
  });

  it("shows only the safe state when the preference cannot be read, reading no table", async () => {
    mocks.prefs = { status: "error", hideCalories: false, hideMacros: false };
    const supabase = setup();
    const html = await page("en");
    expect(html).toContain("We could not read your preferences");
    expect(html).not.toContain("Autumn week");
    expect(supabase.calls.filter((call) => call.table !== "")).toEqual([]);
  });
});

describe("what it reads and what it draws", () => {
  it("names the columns of every table, scoped to the person, and never asks for a value", async () => {
    const supabase = setup();
    await page("en");
    expect(selected(supabase, "meal_plans")).toBe("id, name, status, starts_on, ends_on");
    expect(selected(supabase, "foods")).toBe("id, name");
    expect(selected(supabase, "food_logs")).toBe("id, name, logged_on");
    expect(selected(supabase, "water_logs")).toBe("id, logged_on");
    expect(selected(supabase, "nutrition_targets")).toBe("id, valid_from, weekday");
    expect(supabase.on("meal_plans", "eq")[0]?.args).toEqual(["user_id", ME]);
    expect(supabase.on("foods", "eq")[0]?.args).toEqual(["created_by", ME]);
    expect(supabase.on("food_logs", "eq")[0]?.args).toEqual(["user_id", ME]);
    expect(supabase.on("water_logs", "eq")[0]?.args).toEqual(["user_id", ME]);
    expect(supabase.on("nutrition_targets", "eq")[0]?.args).toEqual(["user_id", ME]);
  });

  it("orders totally (a tie-break by id) and reads one row more than the cap, so a reload shows the same subset", async () => {
    const supabase = setup();
    await page("en");
    const first: Record<string, string> = { meal_plans: "created_at", foods: "name", food_logs: "logged_on", water_logs: "logged_on", nutrition_targets: "valid_from" };
    for (const [table, column] of Object.entries(first)) {
      expect(supabase.on(table, "order").map((call) => call.args[0]), table).toEqual([column, "id"]);
      expect(supabase.on(table, "limit")[0]?.args, table).toEqual([101]);
    }
  });

  it("shows the note about older rows only when there really are more than the cap, and never a number", async () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: id(1000 + i), name: "Entry " + i, logged_on: "2026-11-14" }));
    setup({ "food_logs.select": { data: rows(100) } });
    const exact = (await page("en"))!;
    expect(exact).not.toContain("The most recent are listed");
    expect(exact.match(/class="sr-only">Delete Entry /g)).toHaveLength(100);
    setup({ "food_logs.select": { data: rows(101) } });
    const more = (await page("en"))!;
    expect(more).toContain("The most recent are listed");
    expect(more.match(/class="sr-only">Delete Entry /g)).toHaveLength(100);
    expect(more).not.toContain("Entry 100");
  });

  it.each(["en", "es"] as const)("draws names and dates and a delete per row, and no value of any kind (%s)", async (locale) => {
    const html = (await page(locale))!;
    for (const name of ["Autumn week", "Next draft", "Rolled oats", "Rice with beans"]) expect(html).toContain(name);
    for (const hidden of [SECRET_KCAL, "987", "777", "321", "150", "13.00", SECRET_NOTE, "kcal", "protein", "proteín"]) expect(html.replace(/ class="[^"]*"/g, ""), hidden).not.toContain(hidden);
    // One delete per row: 2 menus, 1 food, 1 entry, 1 water, 2 targets
    expect(html.match(/<span aria-hidden="true">(Remove|Quitar)<\/span>/g)).toHaveLength(7);
    expect(html).not.toMatch(/href="\/app\/nutrition\/(log|foods|menus|targets|import)/);
    expect(html).not.toMatch(/<form[^>]*>[\s\S]*type="(text|number|date)"/);
  });

  it("speaks Spanish and English from the same keys", async () => {
    expect(await page("en")).toContain("Your saved nutrition data");
    expect(await page("es")).toContain("Tus datos de nutrición guardados");
    expect(await page("es")).toContain("Menús");
  });

  it("says a list could not be read instead of drawing it empty, and still draws the others", async () => {
    setup({ "foods.select": { data: null, error: { code: "57014" } } });
    const html = (await page("en"))!;
    expect(html).toContain("We could not read this list.");
    expect(html).toContain("Autumn week");
    setup({ "foods.select": { data: [{ id: "not-an-id", name: "x" }] } });
    expect(await page("en")).toContain("We could not read this list.");
  });

  it("says nothing is saved for an empty list", async () => {
    setup({ "meal_plans.select": { data: [] }, "foods.select": { data: [] }, "food_logs.select": { data: [] }, "water_logs.select": { data: [] }, "nutrition_targets.select": { data: [] } });
    const html = (await page("en"))!;
    expect(html.match(/Nothing saved\./g)).toHaveLength(5);
  });

  it("shows a fixed notice after a removal and after a failure, and never an error text", async () => {
    expect(await page("en", { removed: "1" })).toContain("Deleted.");
    expect(await page("en", { error: "remove" })).toContain("It could not be deleted. Try again.");
    expect(await page("en", { removed: "1", error: "zzqx", other: "x" })).not.toContain("zzqx");
  });

  it("names the weekday of a weekday row and uses no totals, percentages or counts", async () => {
    const html = (await page("en"))!;
    expect(html).toContain("Targets from");
    expect(html).toContain("Targets for Saturday");
    expect(html).toContain("Delete Targets for Saturday");
    expect(html).not.toContain("%");
  });
});
