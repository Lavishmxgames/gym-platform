import { createFormatter, createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import es from "../../../../../messages/es.json";
import { makeSupabase, type Result } from "@/test-supabase";

// The page of the import from a file (issue 211): the release switch, the order of the gate, fail closed preferences, and the empty screen. It reads no
// nutrition table at all: the preferences and the time zone of the profile only.

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  requireConsent: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false } as { status: string; hideCalories: boolean; hideMacros: boolean },
  locale: "es",
  order: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a", usePathname: () => "/app/nutrition/import" }));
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
vi.mock("@/app/actions/nutrition-import", () => ({ previewNutritionImportAction: async () => ({}), saveImportedMenuAction: async () => ({}), saveImportedTargetsAction: async () => ({}) }));
vi.mock("@/app/actions/nutrition-targets", () => ({ saveTargetGroupAction: async () => ({}), updateTargetAction: async () => ({}), deleteTargetAction: async () => undefined }));

import NutritionImportPage from "./import/page";
import NutritionTargetsPage from "./targets/page";

const ME = "11111111-1111-4111-8111-111111111111";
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
  const supabase = makeSupabase({ "profiles.select": { data: { timezone: "UTC" } }, "nutrition_targets.select": { data: [] }, ...results }, user);
  mocks.client = supabase.client;
  return supabase;
};
const page = async (locale: "es" | "en") => {
  mocks.locale = locale;
  const node = (await NutritionImportPage({ params: Promise.resolve({ locale }) })) as ReactElement | null;
  return node ? wrap(locale, node) : null;
};

beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  mocks.redirect.mockReset();
  mocks.requireConsent.mockReset().mockResolvedValue(undefined);
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false };
  mocks.order = [];
  setup();
});

describe("the release switch", () => {
  it.each([undefined, "", "false", "TRUE", "1", " true"])("is a 404 when NUTRITION_ENABLED is %j, after the consent gate and before any read", async (value) => {
    vi.stubEnv("NUTRITION_ENABLED", value as string);
    const supabase = setup();
    await expect(page("es")).rejects.toThrow("NOT_FOUND");
    expect(mocks.requireConsent).toHaveBeenCalled();
    expect(mocks.order).toEqual([]);
    expect(supabase.calls.filter((call) => call.method !== "getUser")).toEqual([]);
  });
});

describe("/app/nutrition/import", () => {
  it("sends a person without a session to log in and runs nothing else", async () => {
    const supabase = setup({}, null);
    expect(await page("en")).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(mocks.requireConsent).not.toHaveBeenCalled();
    expect(supabase.calls).toEqual([]);
  });

  it("asks for the consent right after the login redirect", async () => {
    await page("es");
    expect(mocks.requireConsent).toHaveBeenCalledTimes(1);
  });

  it("goes to the welcome screen when nutrition is off, and reads nothing", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    const supabase = setup();
    expect(await page("en")).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition", locale: "en" });
    expect(supabase.calls).toEqual([]);
  });

  it("shows the safe state, and no form, when the preferences cannot be read", async () => {
    mocks.prefs = { status: "error", hideCalories: true, hideMacros: true };
    const supabase = setup();
    const html = (await page("en")) ?? "";
    expect(html).toContain("Try again");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain('type="file"');
    expect(supabase.calls).toEqual([]);
  });

  it.each(["es", "en"] as const)("draws the empty screen in %s: one h1, the file, the paste box, one filled button, no assistant prompt", async (locale) => {
    const html = (await page(locale)) ?? "";
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(locale === "es" ? "Importar desde un archivo" : "Import from a file");
    expect(html).toContain('type="file"');
    expect(html).toContain("<textarea");
    expect(html.match(/bg-primary/g)).toHaveLength(1);
    expect(html).toContain(locale === "es" ? "No lo pegues en un asistente de terceros" : "Do not paste it into a third party assistant");
    expect(html).not.toMatch(/prompt|\sstyle=/i);
    expect(html).toContain(locale === "es" ? "Volver a objetivos" : "Back to targets");
  });

  it("reads only the preferences and the time zone of the profile: no nutrition table, no query of foods or targets", async () => {
    const supabase = setup();
    await page("en");
    expect([...new Set(supabase.calls.map((call) => call.table))]).toEqual(["profiles"]);
    expect(mocks.order).toEqual(["prefs"]);
  });

  it("fails when the profile cannot be read instead of guessing a day", async () => {
    setup({ "profiles.select": { error: { code: "57014" } } });
    await expect(page("en")).rejects.toThrow("nutrition import unavailable");
  });
});

describe("the link from the targets page", () => {
  it("is drawn on the targets page, in both languages", async () => {
    for (const locale of ["es", "en"] as const) {
      setup();
      mocks.locale = locale;
      const node = (await NutritionTargetsPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve({}) })) as ReactElement;
      const html = wrap(locale, node);
      expect(html).toContain('href="/app/nutrition/import"');
      expect(html).toContain(locale === "es" ? "Importar desde un archivo" : "Import from a file");
    }
  });
});
