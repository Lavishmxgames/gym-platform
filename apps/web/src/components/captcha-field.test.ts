import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/auth", () => ({ signInAction: async () => ({}), signUpAction: async () => ({}), requestPasswordResetAction: async () => ({}) }));
vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

const KEY = "1x00000000000000000000AA";

/** The modules read the variable when they load, so each case loads them fresh. */
async function load() {
  vi.resetModules();
  const [{ AuthForm }, { ForgotPasswordForm }, { CaptchaField, withCaptcha }] = await Promise.all([
    import("./auth-form"),
    import("./forgot-password-form"),
    import("./captcha-field"),
  ]);
  return { AuthForm, ForgotPasswordForm, CaptchaField, withCaptcha };
}

const render = (locale: "en" | "es", messages: object, child: ReturnType<typeof createElement>) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: child,
    }),
  );

beforeEach(() => vi.unstubAllEnvs());
afterEach(() => vi.unstubAllEnvs());

describe("without NEXT_PUBLIC_TURNSTILE_SITE_KEY", () => {
  it("renders no widget, no hidden field and nothing about the check in any of the three forms", async () => {
    const { AuthForm, ForgotPasswordForm } = await load();
    for (const child of [createElement(AuthForm, { mode: "login" }), createElement(AuthForm, { mode: "signup" }), createElement(ForgotPasswordForm)]) {
      const html = render("en", en, child);
      expect(html).not.toContain("captcha_token");
      expect(html).not.toMatch(/security check|cloudflare|turnstile/i);
      expect(html).not.toMatch(/type="hidden"/);
    }
  });

  it("leaves the action untouched, so the form keeps working without JavaScript", async () => {
    const { withCaptcha } = await load();
    const action = async () => ({});
    expect(withCaptcha(action)).toBe(action);
  });
});

describe("with NEXT_PUBLIC_TURNSTILE_SITE_KEY", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", KEY));

  for (const [locale, messages, label, loading] of [
    ["en", en, "Security check", "Loading the security check"],
    ["es", es, "Verificación de seguridad", "Cargando la verificación de seguridad"],
  ] as const) {
    it(`renders an accessible group, an empty hidden token field, a reserved space and a status line (${locale})`, async () => {
      const { AuthForm, ForgotPasswordForm } = await load();
      for (const child of [createElement(AuthForm, { mode: "login" }), createElement(AuthForm, { mode: "signup" }), createElement(ForgotPasswordForm)]) {
        const html = render(locale, messages, child);
        expect(html).toMatch(new RegExp(`role="group" aria-label="${label}"`));
        expect(html).toMatch(/<input type="hidden" name="captcha_token" value=""\/>/);
        expect(html).toMatch(/min-h-\[71px\]/);
        // Two lines are reserved on a narrow screen and one from 520 px, so the button does not move when the text wraps
        expect(html).toMatch(/min-h-10 min-\[520px\]:min-h-5/);
        expect(html).toMatch(/aria-live="polite"[^>]*>[^<]*Load|aria-live="polite"[^>]*>Cargando/);
        expect(html).toContain(loading);
        // The token is not in the markup and the site key is not either, the browser gets it from the bundle
        expect(html).not.toContain(KEY);
      }
    });
  }

  it("a form without a token never reaches the server action, with a message instead", async () => {
    const { withCaptcha } = await load();
    const action = vi.fn(async () => ({}));
    const wrapped = withCaptcha(action);
    expect(wrapped).not.toBe(action);
    const data = new FormData();
    expect(await wrapped({}, data)).toEqual({ error: "captcha_required" });
    data.set("captcha_token", "has space");
    expect(await wrapped({}, data)).toEqual({ error: "captcha_required" });
    expect(action).not.toHaveBeenCalled();
    data.set("captcha_token", "valid.token-1");
    await wrapped({}, data);
    expect(action).toHaveBeenCalledOnce();
  });

  it("is the widget that decides, not the page: an invalid site key renders nothing", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "not a key");
    const { CaptchaField } = await load();
    expect(render("en", en, createElement(CaptchaField))).toBe("");
  });
});
