import { createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const current = vi.hoisted(() => ({ locale: "es", messages: {} as object }));

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("@/components/locale-switcher", () => ({ LocaleSwitcher: () => createElement("div") }));
vi.mock("@/app/actions/auth", () => ({ signInAction: async () => ({}), signUpAction: async () => ({}), requestPasswordResetAction: async () => ({}) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (arg: string | { namespace: string }) =>
    createTranslator({ locale: current.locale, messages: current.messages, namespace: typeof arg === "string" ? arg : arg.namespace } as never),
}));

import LoginPage from "../app/[locale]/login/page";
import SignupPage from "../app/[locale]/signup/page";

const render = async (page: () => Promise<ReactElement>, locale: "es" | "en"): Promise<string> => {
  current.locale = locale;
  current.messages = locale === "es" ? es : en;
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, { locale, messages: current.messages, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: await page() }),
  );
};

const TEXT = {
  es: { closed: "El registro es solo por invitación. Si tienes una, entra con tu cuenta", eyebrow: "Piloto privado" },
  en: { closed: "Sign up is by invitation only. If you have one, sign in with your account", eyebrow: "Private pilot" },
} as const;

describe.each(["es", "en"] as const)("the access screens tell the truth about an invitation only pilot (%s)", (locale) => {
  const messages = locale === "es" ? es : en;

  it("keeps the private pilot eyebrow, which is true while sign up is closed", async () => {
    expect(messages.Access.eyebrow).toBe(TEXT[locale].eyebrow);
    expect(await render(() => LoginPage({ searchParams: Promise.resolve({}) }), locale)).toContain(TEXT[locale].eyebrow);
  });

  it("says on the sign up page that it is by invitation, and points to sign in", async () => {
    const out = await render(() => SignupPage(), locale);
    expect(out).toContain(`${TEXT[locale].closed}.`);
    expect(out).toMatch(/href="\/login"/);
  });

  it("does not call the pilot open or say that anyone can sign up", () => {
    expect(messages.Access.signup.line).toMatch(locale === "es" ? /solo por invitación/ : /by invitation only/);
    expect(messages.Access.signup.line).not.toMatch(/El piloto es privado|The pilot is private/);
  });

  it("has the calm closed sign up message, with no mention of emails or accounts that exist", () => {
    expect(messages.Auth.errors.signup_closed).toBe(TEXT[locale].closed);
    expect(messages.Auth.errors.signup_closed).not.toMatch(/correo|email|existe|exists|registered|registrado/i);
  });

  it("has every message of the security check", () => {
    for (const key of ["label", "loading", "ready", "verified", "error", "expired", "load_failed", "retry"] as const) {
      expect(messages.Auth.captcha[key].length).toBeGreaterThan(5);
    }
    expect(messages.Auth.errors.captcha_required.length).toBeGreaterThan(5);
    expect(messages.Auth.errors.captcha_failed.length).toBeGreaterThan(5);
  });
});
