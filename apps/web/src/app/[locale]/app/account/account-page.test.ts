import { createFormatter, createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import es from "../../../../../messages/es.json";

// My account is one screen with sections (issue 136): profile, preferences, security, privacy and data, and a separate danger zone.
// The page asks for the session itself, reads only the own row, and the one filled button is the save of the profile and preferences.

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  getClaims: vi.fn(),
  redirect: vi.fn(),
  profile: { data: null as unknown },
  locale: "es",
  filters: [] as { method: string; args: unknown[] }[],
  nutrition: { status: "off", hideCalories: true, hideMacros: true, hideWater: true } as { status: string; hideCalories: boolean; hideMacros: boolean; hideWater?: boolean },
}));

// The preferences of nutrition have their own loader (lib/nutrition-preferences.test.ts), here it only says what state the block draws
vi.mock("@/lib/nutrition-preferences", () => ({ loadNutritionPreferences: async () => mocks.nutrition }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser, getClaims: mocks.getClaims },
    from: (table: string) => {
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          mocks.filters.push({ method: `${table}.${method}`, args });
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => unknown) => resolve({ error: null, ...mocks.profile });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a", usePathname: () => "/app/account" }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) => createTranslator({ locale: mocks.locale, messages: mocks.locale === "en" ? en : es, namespace } as never),
  getFormatter: async () => createFormatter({ locale: mocks.locale, timeZone: "UTC" }),
}));
vi.mock("@/app/actions/account", () => ({ changeEmailAction: async () => ({}), updatePasswordAction: async () => ({}), eraseAccountAction: async () => ({}) }));
vi.mock("@/app/actions/profile", () => ({ saveProfileAction: async () => ({}) }));
vi.mock("@/app/actions/nutrition", () => ({ saveNutritionPreferencesAction: async () => ({}), activateNutritionAction: async () => ({}) }));

import AccountPage from "./page";

const row = {
  display_name: "Alex Rivera",
  locale: "es",
  weight_unit: "kg",
  distance_unit: "km",
  timezone: "UTC",
  hide_weight: false,
  privacy_consent_at: "2026-10-01T12:00:00Z",
  privacy_notice_version: "2026-10",
};

const render = async (locale: "es" | "en", search: { reset?: string; saved?: string } = {}) => {
  mocks.locale = locale;
  const page = (await AccountPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(search) })) as ReactElement;
  return renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "en" ? en : es,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: page,
    }),
  );
};

beforeEach(() => {
  // The release switch of the feature is on for these tests, the off case has its own tests
  vi.stubEnv("NUTRITION_ENABLED", "true");
  mocks.filters.length = 0;
  mocks.redirect.mockReset();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: "u1", email: "alex@example.com" } }, error: null });
  mocks.getClaims.mockReset().mockResolvedValue({ data: null, error: new Error("no claims") });
  mocks.profile = { data: row };
  mocks.nutrition = { status: "off", hideCalories: true, hideMacros: true, hideWater: true };
});

describe("the My account page", () => {
  for (const [locale, titles] of [
    ["es", ["Perfil", "Preferencias", "Nutrición", "Seguridad", "Privacidad y datos", "Eliminar mi cuenta"]],
    ["en", ["Profile", "Preferences", "Nutrition", "Security", "Privacy and data", "Delete my account"]],
  ] as const) {
    it(`has one h1 and the sections in order: profile, preferences, security, privacy and data, then the danger zone (${locale})`, async () => {
      const html = await render(locale);
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html).toContain(locale === "es" ? "Mi cuenta" : "My account");
      const headings = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((match) => match[1]);
      expect(headings).toEqual(titles);
      expect(html.match(/<main\b/g)).toHaveLength(1);
      // Each section is a named region
      expect(html.match(/<section\b[^>]*aria-labelledby=/g)).toHaveLength(6);
    });
  }

  it("holds every existing action: profile, password, email, export and erasure are five forms", async () => {
    const html = await render("en");
    expect(html.match(/<form\b/g)).toHaveLength(5);
    for (const name of ["displayName", "locale", "weightUnit", "distanceUnit", "timeZone", "hideWeight", "password", "confirm", "email", "confirmation"]) {
      expect(html, name).toContain(`name="${name}"`);
    }
    expect(html.match(/name="currentPassword"/g)?.length).toBe(4);
  });

  it("merges the settings: name, units, language, time zone and the hide weight setting are in the one profile form", async () => {
    const html = await render("en");
    const form = html.match(/<form\b[\s\S]*?<\/form>/)?.[0] ?? "";
    for (const name of ["displayName", "locale", "weightUnit", "distanceUnit", "timeZone", "hideWeight"]) expect(form, name).toContain(`name="${name}"`);
    expect(form).toContain("Save changes");
    expect(form).toContain('id="settings"');
  });

  it("offers a valid stored zone that the runtime does not list, and leaves out a stored zone the action would refuse", async () => {
    const options = (html: string) => [...html.matchAll(/<option value="([^"]*)"/g)].map((match) => match[1]);
    mocks.profile = { data: { ...row, timezone: "Etc/GMT+5" } };
    const html0 = await render("en"); expect(options(html0)).toContain("Etc/GMT+5");
    for (const bad of ["+01:00", "Mars/Olympus", ""]) {
      mocks.profile = { data: { ...row, timezone: bad } };
      const html = await render("en");
      expect(options(html), bad).not.toContain(bad);
      expect(options(html), bad).toContain("Europe/Madrid");
    }
  });

  it("has exactly one filled button: the save of the profile and preferences", async () => {
    for (const locale of ["es", "en"] as const) {
      const html = await render(locale);
      const filled = (html.match(/<button\b[^>]*>/g) ?? []).filter((tag) => /(^|[\s"])bg-(primary|royal|navy|accent|sky|danger)\b/.test(tag));
      expect(filled).toHaveLength(1);
      expect(html).not.toContain("bg-neutral-900");
      expect(html).not.toContain("bg-red-800");
      const buttons = html.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
      expect(buttons.find((button) => /bg-primary/.test(button))).toContain(locale === "es" ? "Guardar cambios" : "Save changes");
    }
  });

  it("draws white cards on the white page, and a dashed danger zone apart", async () => {
    const html = await render("en");
    expect(html.match(/<section\b[^>]*bg-paper/g)).toHaveLength(6);
    const danger = html.match(/<section\b[^>]*id="delete"[^>]*>/)?.[0] ?? "";
    expect(danger).toContain("border-dashed");
    expect(danger).toContain("border-danger");
    expect(html).not.toMatch(/\sstyle=/);
  });

  it("shows the email with a link that leads to the change email form, which is in the security card", async () => {
    const html = await render("es");
    expect(html).toContain("alex@example.com");
    expect(html).toMatch(/<a href="#change-email"[^>]*>Cambiar correo<\/a>/);
    const security = html.match(/<section\b[^>]*id="security"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(security).toContain('id="change-email"');
    expect(security).toContain('id="change-password"');
    // Without script a summary opens and closes its block
    expect(security.match(/<summary\b/g)).toHaveLength(2);
    expect(security).not.toMatch(/<details[^>]*\sopen/);
  });

  it("puts the new password form first after a reset link, once, and says so", async () => {
    const html = await render("en", { reset: "1" });
    expect(html).toContain("Choose your new password");
    expect(await render("en")).not.toContain("Choose your new password");
    // One block with the id, above the profile and outside the security card, and no second form
    expect(html.match(/id="change-password"/g)).toHaveLength(1);
    const top = html.match(/<section\b[^>]*id="change-password"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(top).toContain('type="password"');
    expect(html.indexOf('id="change-password"')).toBeLessThan(html.indexOf('id="security"'));
    expect(html.indexOf('id="change-password"')).toBeLessThan(html.indexOf('id="profile"'));
    const security = html.match(/<section\b[^>]*id="security"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(security).not.toContain('id="change-password"');
    expect(security).toContain('id="change-email"');
  });

  it("keeps the current password field unless the session is a verified recovery session", async () => {
    // The address alone never skips it: the mocked session here is not a recovery session
    const html = await render("en", { reset: "1" });
    expect(html.match(/<section\b[^>]*id="change-password"[\s\S]*?<\/section>/)?.[0]).toContain("Your current password");
  });

  it("drops the current password field only for a verified recovery session of the same person", async () => {
    const now = Math.floor(Date.now() / 1000);
    const userId = (await mocks.getUser()).data.user.id as string;
    mocks.getClaims.mockResolvedValue({ data: { claims: { sub: userId, amr: [{ method: "recovery", timestamp: now - 10 }] } }, error: null });
    const card = (html: string) => html.match(/<section\b[^>]*id="change-password"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(card(await render("en", { reset: "1" }))).not.toContain("Your current password");
    // Claims of another person count as a normal session
    mocks.getClaims.mockResolvedValue({ data: { claims: { sub: "someone-else", amr: [{ method: "recovery", timestamp: now - 10 }] } }, error: null });
    expect(card(await render("en", { reset: "1" }))).toContain("Your current password");
  });

  it("tells who sees the data, the recorded consent, the export and the notice link", async () => {
    const es_ = await render("es");
    const privacy = es_.match(/<section\b[^>]*id="privacy"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(privacy).toContain("Quién ve tus datos");
    expect(privacy).toContain("versión 2026-10");
    expect(privacy).toContain("equipo de administración ve solo una lista de soporte");
    expect(privacy).toContain("nunca datos de salud");
    expect(privacy).toContain("acceso técnico");
    expect(privacy).toContain("Exportar mis datos");
    expect(privacy).toContain('href="/privacy"');
    const missing = (mocks.profile = { data: { ...row, privacy_consent_at: null, privacy_notice_version: null } });
    expect(missing.data.privacy_consent_at).toBeNull();
    const english = await render("en");
    expect(english).toContain("has no recorded consent");
    expect(english).toContain("admin team sees only a support list");
    expect(english).toContain("technical access");
  });

  it("shows the saved message after a save and nothing before it", async () => {
    expect(await render("en", { saved: "1" })).toContain("Changes saved");
    expect(await render("en")).not.toContain("Changes saved");
  });

  it("asks for the session itself, and sends a person who is not signed in to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const result = await AccountPage({ params: Promise.resolve({ locale: "en" }), searchParams: Promise.resolve({}) });
    expect(result).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
  });

  it("reads only the own row", async () => {
    await render("en");
    expect(mocks.filters.filter((call) => call.method === "profiles.eq")).toEqual([{ method: "profiles.eq", args: ["id", "u1"] }]);
  });

  it("keeps the credentials and the danger zone when the profile cannot be read, and says why", async () => {
    mocks.profile = { data: null };
    const html = await render("en");
    expect(html).toContain("Your settings could not be loaded");
    expect(html).not.toContain('name="displayName"');
    expect(html).toContain('id="change-password"');
    expect(html).toContain('id="delete"');
  });
});

describe("the nutrition block of My account (issue 209)", () => {
  const block = (html: string) => html.match(/<section[^>]*id="nutrition"[\s\S]*?<\/section>/)?.[0] ?? "";

  it("is the only door while nutrition is off: a short line and a link, no switch and no form", async () => {
    for (const locale of ["es", "en"] as const) {
      const html = block(await render(locale));
      expect(html).toContain(locale === "es" ? "Ver cómo funciona" : "See how it works");
      expect(html).toContain('href="/app/nutrition"');
      expect(html).not.toContain("<form");
      expect(html).not.toContain('type="checkbox"');
    }
  });

  it("offers the way to review and delete what was saved only while nutrition is off, with no nutrition read (issue 226)", async () => {
    const off = block(await render("en"));
    expect(off).toContain("Review and delete saved data");
    expect(off).toContain('href="/app/nutrition/saved-data"');
    expect(block(await render("es"))).toContain("Revisar y borrar lo guardado");
    for (const status of ["on", "error"]) {
      mocks.nutrition = { status, hideCalories: true, hideMacros: true, hideWater: true };
      expect(block(await render("en")), status).not.toContain("saved-data");
    }
  });

  it("draws the four switches and its own outline save when nutrition is on, with the stored choices", async () => {
    mocks.nutrition = { status: "on", hideCalories: true, hideMacros: false, hideWater: true };
    const html = block(await render("en"));
    expect(html.match(/<form\b/g)).toHaveLength(1);
    for (const name of ["nutritionEnabled", "hideCalories", "hideMacros", "hideWater"]) expect(html, name).toContain(`name="${name}"`);
    expect(html).toMatch(/name="nutritionEnabled"[^>]*checked/);
    expect(html).toMatch(/name="hideCalories"[^>]*checked/);
    expect(html).not.toMatch(/name="hideMacros"[^>]*checked/);
    expect(html).toMatch(/name="hideWater"[^>]*checked/);
    expect(html).toContain("Do not show water");
    expect(html).toContain("Save nutrition");
    // One filled button on the page: the save of the profile. The nutrition save is an outline button
    expect(html).not.toContain("bg-primary");
    expect(html).toContain("Nothing is deleted");
  });

  it("shows the water switch off by default, in both languages, next to calories and macros", async () => {
    mocks.nutrition = { status: "on", hideCalories: false, hideMacros: true, hideWater: false };
    for (const [locale, label] of [["en", "Do not show water"], ["es", "No mostrar agua"]] as const) {
      const html = block(await render(locale));
      expect(html, locale).toContain(label);
      expect(html, locale).not.toMatch(/name="hideWater"[^>]*checked/);
      expect(html.indexOf('name="hideMacros"'), locale).toBeLessThan(html.indexOf('name="hideWater"'));
    }
  });

  it("fails closed when the preferences cannot be read: a plain line and no switch to turn something on by mistake", async () => {
    mocks.nutrition = { status: "error", hideCalories: true, hideMacros: true, hideWater: true };
    const html = block(await render("es"));
    expect(html).toContain("No pudimos leer tus preferencias de nutrición");
    expect(html).not.toContain("<form");
    expect(html).not.toContain('type="checkbox"');
  });

  it("keeps the page working when only the nutrition read failed", async () => {
    mocks.nutrition = { status: "error", hideCalories: true, hideMacros: true, hideWater: true };
    const html = await render("en");
    expect(html).toContain('name="displayName"');
    expect(html).toContain('id="delete"');
  });
});

describe("the release switch of nutrition (ADR 0029 addendum)", () => {
  it.each([undefined, "", "false", "TRUE", "1"])("does not draw the block, and does not read the preferences, when NUTRITION_ENABLED is %j", async (value) => {
    vi.stubEnv("NUTRITION_ENABLED", value as string);
    mocks.nutrition = { status: "on", hideCalories: false, hideMacros: false, hideWater: false };
    const html = await render("en");
    expect(html).not.toContain('id="nutrition"');
    expect(html).not.toContain("Use nutrition");
    expect(html).not.toContain("nutritionEnabled");
    // The page is otherwise the same: the profile and the danger zone are there
    expect(html).toContain('name="displayName"');
    expect(html).toContain('id="delete"');
    expect(html.match(/<section\b[^>]*aria-labelledby=/g)).toHaveLength(5);
  });
});
