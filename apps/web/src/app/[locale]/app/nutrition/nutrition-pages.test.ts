import { createFormatter, createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import es from "../../../../../messages/es.json";
import { makeSupabase, type Result } from "@/test-supabase";

// The pages of nutrition (issue 209): the entrance (welcome, safe state, or on to the first section) and the targets. Preferences are read first
// and fail closed, a hidden value is neither queried nor drawn, and with nutrition off nothing is read from a nutrition table.

type Prefs = { status: string; hideCalories: boolean; hideMacros: boolean; hideWater?: boolean };
const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  requireConsent: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false } as { status: string; hideCalories: boolean; hideMacros: boolean; hideWater?: boolean },
  locale: "es",
  order: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a", usePathname: () => "/app/nutrition/targets" }));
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
vi.mock("@/app/actions/nutrition", () => ({ activateNutritionAction: async () => ({}), saveNutritionPreferencesAction: async () => ({}) }));
vi.mock("@/app/actions/nutrition-targets", () => ({ saveTargetGroupAction: async () => ({}), updateTargetAction: async () => ({}), deleteTargetAction: async () => undefined }));

import NutritionPage from "./page";
import NutritionTargetsPage from "./targets/page";

const ME = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
// Fictitious rows. The "database" here returns every column, even a hidden one, to prove that the page does not draw what it did not ask for
const ROWS = [
  { id: id(1), valid_from: "2026-11-15", weekday: null, kcal: 2200, protein_g: 110, carbs_g: 260, fat_g: 70, water_ml: 2000 },
  { id: id(2), valid_from: "2026-11-15", weekday: 6, kcal: 2500, protein_g: null, carbs_g: 320, fat_g: null, water_ml: null },
  { id: id(3), valid_from: "2026-10-01", weekday: null, kcal: 2000, protein_g: 100, carbs_g: null, fat_g: null, water_ml: 1800 },
];

const wrap = (locale: "es" | "en", node: ReactElement) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "en" ? en : es,
      timeZone: "UTC",
      // A missing translation is an error here, as in the dev overlay
      onError: (error: Error) => {
        throw error;
      },
      children: node,
    }),
  );

const setup = (results: Record<string, Result | Result[]> = {}, user: { id: string } | null = { id: ME }) => {
  const supabase = makeSupabase({ "profiles.select": { data: { timezone: "UTC" } }, "nutrition_targets.select": { data: ROWS }, ...results }, user);
  mocks.client = supabase.client;
  return supabase;
};
const entrance = async (locale: "es" | "en") => {
  mocks.locale = locale;
  const node = (await NutritionPage({ params: Promise.resolve({ locale }) })) as ReactElement | null;
  return node ? wrap(locale, node) : null;
};
const targets = async (locale: "es" | "en", search: Record<string, string> = {}) => {
  mocks.locale = locale;
  const node = (await NutritionTargetsPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(search) })) as ReactElement | null;
  return node ? wrap(locale, node) : null;
};

beforeEach(() => {
  // The release switch of the feature is on for these tests, the off case has its own tests
  vi.stubEnv("NUTRITION_ENABLED", "true");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  mocks.redirect.mockReset();
  mocks.requireConsent.mockReset().mockResolvedValue(undefined);
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false };
  mocks.order = [];
  setup();
});

describe("the release switch (ADR 0029 addendum)", () => {
  it.each([undefined, "", "false", "TRUE", "1", " true"])("makes both pages a 404 when NUTRITION_ENABLED is %j, after the gate and before any read", async (value) => {
    vi.stubEnv("NUTRITION_ENABLED", value as string);
    const supabase = setup();
    await expect(entrance("es")).rejects.toThrow("NOT_FOUND");
    await expect(targets("en")).rejects.toThrow("NOT_FOUND");
    expect(mocks.requireConsent).toHaveBeenCalled();
    expect(mocks.order).toEqual([]);
    expect(supabase.calls).toEqual([]);
  });

  it("is on only for the exact text true", async () => {
    vi.stubEnv("NUTRITION_ENABLED", "true");
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    expect(await entrance("en")).toContain("Turn on nutrition");
  });
});

describe("/app/nutrition, the entrance", () => {
  it("sends a person without a session to log in and reads nothing", async () => {
    const supabase = setup({}, null);
    expect(await entrance("es")).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.order).toEqual([]);
    expect(supabase.on("nutrition_targets", "select")).toEqual([]);
  });

  it("shows the welcome screen when nutrition is off, in both languages, and reads no nutrition table", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    for (const [locale, title, button, note] of [
      ["es", "Nutrición", "Activar nutrición", "Este espacio es solo para anotar lo que comes"],
      ["en", "Nutrition", "Turn on nutrition", "This space is only for noting what you eat"],
    ] as const) {
      const supabase = setup();
      const html = (await entrance(locale)) ?? "";
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html).toContain(title);
      expect(html).toContain(button);
      expect(html).toContain(note);
      expect(supabase.calls).toEqual([]);
    }
  });

  it("asks about calories with No already chosen, and has one filled button", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    const html = (await entrance("en")) ?? "";
    expect(html).toContain("Do you want to see calories?");
    const radios = html.match(/<input[^>]*name="showCalories"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(2);
    expect(radios.find((tag) => tag.includes('value="no"'))).toContain("checked");
    expect(radios.find((tag) => tag.includes('value="yes"'))).not.toContain("checked");
    expect(html.match(/bg-primary/g)).toHaveLength(1);
    expect(html.match(/<form\b/g)).toHaveLength(1);
  });

  it("says in both languages that macros start hidden whatever the answer, and that each flag changes alone in My account (reviewer decision 3)", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    for (const [locale, help, body] of [
      ["en", "Macronutrients start hidden whatever you answer", "hide calories, macros and water"],
      ["es", "Los macronutrientes empiezan ocultos, respondas lo que respondas", "ocultar calorías, macros y agua"],
    ] as const) {
      const html = (await entrance(locale)) ?? "";
      expect(html, locale).toContain(help);
      expect(html, locale).toContain(body);
      expect(html, locale).not.toMatch(/If you say no|Si dices que no/);
    }
  });

  it("has no link to the targets, the log or any nutrition page: the only way in is My account", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    const html = (await entrance("en")) ?? "";
    expect(html).not.toContain("/app/nutrition/");
    expect(html).toContain('href="/privacy"');
  });

  it("fails closed: the safe state when the preferences cannot be read, with nothing about nutrition", async () => {
    mocks.prefs = { status: "error", hideCalories: true, hideMacros: true };
    const supabase = setup();
    const html = (await entrance("es")) ?? "";
    expect(html).toContain("No pudimos leer tus preferencias");
    expect(html).toContain("Intentar de nuevo");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("kcal");
    expect(supabase.calls).toEqual([]);
  });

  it("goes on to the first section when nutrition is on", async () => {
    expect(await entrance("en")).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/log", locale: "en" });
  });

  it("runs the consent gate before reading the preferences", async () => {
    mocks.requireConsent.mockImplementation(async () => {
      mocks.order.push("consent");
    });
    await entrance("en");
    expect(mocks.order).toEqual(["consent", "prefs"]);
  });
});

describe("/app/nutrition/targets", () => {
  it("sends a person without a session to log in and reads nothing", async () => {
    const supabase = setup({}, null);
    expect(await targets("en")).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(mocks.order).toEqual([]);
    expect(supabase.on("nutrition_targets", "select")).toEqual([]);
  });

  it("runs the consent gate first, then the preferences, then any nutrition read", async () => {
    mocks.requireConsent.mockImplementation(async () => {
      mocks.order.push("consent");
    });
    await targets("en");
    expect(mocks.order).toEqual(["consent", "prefs"]);
  });

  it("goes to the welcome screen when nutrition is off, without a single nutrition query", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    const supabase = setup();
    expect(await targets("es")).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition", locale: "es" });
    expect(supabase.calls).toEqual([]);
  });

  it("fails closed with the safe state, and queries no nutrition table", async () => {
    mocks.prefs = { status: "error", hideCalories: true, hideMacros: true };
    const supabase = setup();
    const html = (await targets("en")) ?? "";
    expect(html).toContain("We could not read your preferences");
    expect(html).not.toContain("kcal");
    expect(html).not.toContain('name="validFrom"');
    expect(html).toContain("/app/account#nutrition");
    expect(supabase.calls).toEqual([]);
  });

  it("draws the form, the saved groups and the foot, in Spanish and English, with every message key present", async () => {
    for (const [locale, checks] of [
      ["es", ["Grupo nuevo de objetivos", "Objetivos guardados", "Desde el", "Aplica hoy", "Todos los días", "2200 kcal", "Ajustes de nutrición en Mi cuenta", "Sobre este espacio"]],
      ["en", ["New group of targets", "Saved targets", "From", "Applies today", "Every day", "2200 kcal", "Nutrition settings in My account", "About this space"]],
    ] as const) {
      setup();
      const html = (await targets(locale)) ?? "";
      for (const text of checks) expect(html, text).toContain(text);
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html.match(/<main\b/g)).toHaveLength(1);
    }
  });

  it("asks only for the visible columns, in the own rows, newest first, with a limit", async () => {
    const supabase = setup();
    await targets("en");
    expect(supabase.on("nutrition_targets", "select")[0]?.args).toEqual(["id, valid_from, weekday, kcal, protein_g, carbs_g, fat_g, water_ml"]);
    expect(supabase.on("nutrition_targets", "eq")[0]?.args).toEqual(["user_id", ME]);
    expect(supabase.on("nutrition_targets", "order")[0]?.args).toEqual(["valid_from", { ascending: false }]);
    expect(supabase.on("nutrition_targets", "limit")[0]?.args).toEqual([500]);
  });

  it("never queries a weight, a workout or a food log: only the profile time zone and the targets", async () => {
    const supabase = setup();
    await targets("en");
    expect([...new Set(supabase.calls.map((call) => call.table))].sort()).toEqual(["nutrition_targets", "profiles"]);
  });

  describe.each([
    [{ hideCalories: true, hideMacros: false }, "id, valid_from, weekday, protein_g, carbs_g, fat_g, water_ml", false, true],
    [{ hideCalories: false, hideMacros: true }, "id, valid_from, weekday, kcal, water_ml", true, false],
    [{ hideCalories: true, hideMacros: true }, "id, valid_from, weekday, water_ml", false, false],
  ] as const)("with the preferences %j", (flags, columns, kcalShown, macrosShown) => {
    beforeEach(() => {
      mocks.prefs = { status: "on", ...flags } as Prefs;
    });

    it("selects only those columns, and the response holds no hidden number", async () => {
      const supabase = setup();
      const html = (await targets("en")) ?? "";
      expect(supabase.on("nutrition_targets", "select")[0]?.args).toEqual([columns]);
      // The fake database returns every column, so a screen that draws what it did not ask for would show it
      for (const [shown, words, numbers] of [
        [kcalShown, ["kcal", "Calories"], ["2200", "2500", "2000 kcal"]],
        [macrosShown, ["Protein", "Carbohydrate", "Fat (g)"], ["110 g", "260 g", "70 g", "320 g", "100 g"]],
      ] as const) {
        for (const word of words) expect(html.includes(word), word).toBe(shown);
        for (const number of numbers) expect(html.includes(number), number).toBe(shown);
      }
      // Water is visible unless hidden with its own flag
      expect(html).toContain("2000 ml");
      expect(html).toContain('name="all_waterMl"');
      expect(html.includes('name="all_kcal"')).toBe(kcalShown);
      expect(html.includes('name="all_proteinG"')).toBe(macrosShown);
      expect(html.includes('name="all_carbsG"')).toBe(macrosShown);
      expect(html.includes('name="all_fatG"')).toBe(macrosShown);
    });
  });

  describe("with the water hidden (reviewer decision 2)", () => {
    it.each([
      [{ hideCalories: false, hideMacros: false }, "id, valid_from, weekday, kcal, protein_g, carbs_g, fat_g"],
      [{ hideCalories: true, hideMacros: true }, "id, valid_from, weekday"],
    ] as const)("names no water column, has no water field and draws no water for %j", async (flags, columns) => {
      mocks.prefs = { status: "on", ...flags, hideWater: true } as Prefs;
      const supabase = setup();
      for (const locale of ["en", "es"] as const) {
        const html = (await targets(locale)) ?? "";
        expect(html, locale).not.toContain("2000 ml");
        expect(html, locale).not.toContain("1800 ml");
        expect(html, locale).not.toContain('name="all_waterMl"');
        expect(html, locale).not.toMatch(/name="day_\d+_waterMl"/);
      }
      expect(supabase.on("nutrition_targets", "select")[0]?.args).toEqual([columns]);
    });
  });

  it("shows a value only as a reference: no bar, ring, percentage or colour, and no number bigger than another", async () => {
    const html = (await targets("en")) ?? "";
    expect(html).not.toMatch(/role="(?:progressbar|meter)"|<progress|<meter|%/);
    expect(html).not.toMatch(/text-(?:danger|success)/);
    const values = [...html.matchAll(/<dd class="([^"]*)">/g)].map((match) => match[1]);
    expect(values.length).toBeGreaterThan(5);
    expect(new Set(values).size).toBe(1);
    // The label is smaller and lighter than the value, and kcal is a value like the others
    expect(html).not.toMatch(/text-(?:2xl|3xl|4xl|title|display)[^"]*"[^>]*>\s*\d/);
  });

  it("offers no edit link on a row that started before today, but keeps remove on every row", async () => {
    const html = (await targets("en")) ?? "";
    const edits = html.match(/aria-label="Edit [^"]*"/g) ?? [];
    const removes = html.match(/aria-label="Remove [^"]*"/g) ?? [];
    // Two rows start today, the third started on 1 October
    expect(edits).toHaveLength(2);
    expect(removes).toHaveLength(3);
    expect(edits.join()).not.toContain("1 Oct");
  });

  it("says which group applies today as a fact, and an empty list calmly", async () => {
    expect(((await targets("en")) ?? "").match(/Applies today/g)).toHaveLength(1);
    setup({ "nutrition_targets.select": { data: [] } });
    const html = (await targets("es")) ?? "";
    expect(html).toContain("Aún no hay objetivos guardados.");
    expect(html).not.toMatch(/Aplica hoy/);
  });

  it("has one filled button and the neutral line that a new group replaces the previous one", async () => {
    const html = (await targets("en")) ?? "";
    expect(html.match(/bg-primary/g)).toHaveLength(1);
    expect(html).toContain("A new group replaces the previous group completely.");
    expect(html).toContain("Save targets");
  });

  it("says in full, in both languages, that a new group replaces the whole previous group, with the Saturday example", async () => {
    expect((await targets("en")) ?? "").toContain("A new group replaces the previous group completely. If it has only a Saturday row, Monday to Friday have no target from that date.");
    expect((await targets("es")) ?? "").toContain("Un grupo nuevo reemplaza al grupo anterior por completo. Si solo tiene una fila del sábado, de lunes a viernes no hay objetivo desde esa fecha.");
  });

  it("defaults the start day to today in the time zone of the profile, and limits it to 366 days ahead", async () => {
    setup({ "profiles.select": { data: { timezone: "Pacific/Kiritimati" } } });
    const html = (await targets("en")) ?? "";
    const date = html.match(/<input[^>]*type="date"[^>]*>/)?.[0] ?? "";
    expect(date).toContain('value="2026-11-16"');
    expect(date).toContain('min="2026-11-16"');
    expect(date).toContain('max="2027-11-17"');
  });

  it("shows the confirmations of a save, an activation and a removal as plain status lines, and a failed removal as an alert", async () => {
    expect(((await targets("en", { saved: "1" })) ?? "")).toContain("Targets saved.");
    expect(((await targets("en", { removed: "1" })) ?? "")).toContain("Target removed.");
    expect(((await targets("en", { activated: "1" })) ?? "")).toContain("Nutrition is on.");
    const failed = (await targets("en", { error: "delete" })) ?? "";
    expect(failed).toContain("It could not be removed.");
    expect(failed).toContain('role="alert"');
    expect(((await targets("en", { error: "something" })) ?? "")).not.toContain('role="alert"');
  });

  it("draws the section control with the log, my foods and the targets, and the targets marked as current", async () => {
    const html = (await targets("en")) ?? "";
    expect(html).toContain("Nutrition sections");
    expect(html).toContain('href="/app/nutrition/log"');
    expect(html).toContain('href="/app/nutrition/foods"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("does not draw the note for a very low target while it waits for the health reviewer", async () => {
    setup({ "nutrition_targets.select": { data: [{ ...ROWS[0], kcal: 100 }] } });
    expect(((await targets("en")) ?? "")).not.toContain('role="note"');
  });

  it("throws, and draws no list, when the targets cannot be read or are not what the table promises", async () => {
    setup({ "nutrition_targets.select": { data: null, error: { code: "57014" } } });
    await expect(targets("en")).rejects.toThrow("nutrition targets unavailable");
    setup({ "nutrition_targets.select": { data: [{ id: "x" }] } });
    await expect(targets("en")).rejects.toThrow("nutrition targets unavailable");
    setup({ "profiles.select": { data: null, error: { code: "57014" } } });
    await expect(targets("en")).rejects.toThrow("nutrition targets unavailable");
  });

  it("reads a numeric column that arrives as text", async () => {
    setup({ "nutrition_targets.select": { data: [{ ...ROWS[0], kcal: "2200.00", water_ml: "2000.00" }] } });
    const html = (await targets("en")) ?? "";
    expect(html).toContain("2200 kcal");
    expect(html).toContain("2000 ml");
  });
});
