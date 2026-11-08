import { NextIntlClientProvider } from "next-intl";
import { createTranslator } from "next-intl";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const current = vi.hoisted(() => ({ locale: "es", messages: {} as object }));

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("@/components/locale-switcher", () => ({ LocaleSwitcher: () => createElement("div", { "data-testid": "locale-switcher" }) }));
vi.mock("@/app/actions/auth", () => ({ signInAction: async () => ({}), signUpAction: async () => ({}), requestPasswordResetAction: async () => ({}) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (arg: string | { namespace: string }) =>
    createTranslator({ locale: current.locale, messages: current.messages, namespace: typeof arg === "string" ? arg : arg.namespace } as never),
}));

import AccountDeletedPage from "../app/[locale]/account-deleted/page";
import ForgotPasswordPage from "../app/[locale]/forgot-password/page";
import LoginPage from "../app/[locale]/login/page";
import SignupPage from "../app/[locale]/signup/page";

const SCREENS = {
  login: () => LoginPage({ searchParams: Promise.resolve({}) }),
  signup: () => SignupPage(),
  forgot: () => ForgotPasswordPage(),
  deleted: async () => createElement(AccountDeletedPage),
} as const;

const render = async (screen: keyof typeof SCREENS, locale: "es" | "en"): Promise<string> => {
  current.locale = locale;
  current.messages = locale === "es" ? es : en;
  const page: ReactElement = await SCREENS[screen]();
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: current.messages, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: page }));
};

const layoutSource = readFileSync(join(import.meta.dirname, "access-layout.tsx"), "utf8");

describe.each(["es", "en"] as const)("the shared layout of the access screens (%s)", (locale) => {
  for (const screen of Object.keys(SCREENS) as (keyof typeof SCREENS)[]) {
    describe(screen, () => {
      it("has exactly one h1, one main named by it, one banner and a named legal nav", async () => {
        const out = await render(screen, locale);
        expect(out.match(/<h1[\s>]/g)).toHaveLength(1);
        expect(out.match(/<h[2-6][\s>]/g)).toBeNull();
        expect(out.match(/<main\b/g)).toHaveLength(1);
        expect(out).toMatch(/<main id="main-content" tabindex="-1" aria-labelledby="access-title"/);
        expect(out).toMatch(/<h1 id="access-title"/);
        expect(out.match(/<header\b/g)).toHaveLength(1);
        const navs = [...out.matchAll(/<nav\b[^>]*>/g)].map((match) => match[0]);
        expect(navs).toHaveLength(1);
        expect(navs[0]).toMatch(/aria-label="[^"]+"/);
      });

      it("links the name to the home page and the privacy notice, and keeps the language switch", async () => {
        const out = await render(screen, locale);
        expect(out).toMatch(/<a href="\/" class="[^"]*">Gym Platform<\/a>/);
        expect(out.match(/href="\/privacy"/g)!.length).toBeGreaterThanOrEqual(2);
        expect(out).toContain('data-testid="locale-switcher"');
      });

      it("shows the headline and line of this screen, in a paragraph and not in a heading", async () => {
        const out = await render(screen, locale);
        const text = (locale === "es" ? es : en).Access[screen];
        expect(out).toContain(`>${text.headline}</p>`);
        expect(out).toContain(`>${text.line}</p>`);
      });

      it("hides the eyebrow, the privacy nav and the sky circle below the breakpoints, and the mobile privacy link from lg", async () => {
        const out = await render(screen, locale);
        expect(out).toMatch(/<p class="[^"]*max-lg:hidden[^"]*">/);
        expect(out).toMatch(/<nav [^>]*class="[^"]*max-lg:hidden/);
        expect(out).toMatch(/<p class="[^"]*lg:hidden[^"]*"><a href="\/privacy"/);
        expect(out).toMatch(/lg:grid-cols-2/);
      });

      it("has no style attribute, no inline script and nothing animated", async () => {
        const out = await render(screen, locale);
        expect(out).not.toMatch(/\sstyle=/);
        // The shared Button keeps its hover colour fade, the layout itself has no motion at all
        expect(out).not.toMatch(/animate-|\bblob\b|\brise\b/);
        expect(layoutSource).not.toMatch(/transition|animate/);
      });
    });
  }
});

describe("the decoration of the layout", () => {
  const decorative = [...layoutSource.matchAll(/<div\b[^>]*aria-hidden="true"[^>]*\/>/g)].map((match) => match[0]);

  it("has aria-hidden decorative circles, and every sky one hides below 1280 px", () => {
    expect(decorative.length).toBe(2);
    expect(layoutSource.match(/<div\b[^>]*\bbg-sky\b/g)).toHaveLength(1);
    for (const tag of decorative.filter((candidate) => /\bbg-sky\b/.test(candidate))) expect(tag).toMatch(/max-xl:hidden/);
  });

  it("never lets a light circle sit under light text: sky is only in the corner and the only other circle is royal", () => {
    const colours = decorative.flatMap((tag) => [...tag.matchAll(/\bbg-([a-z]+)\b/g)].map((match) => match[1]));
    expect(colours.sort()).toEqual(["royal", "sky"]);
    // The headline column is 460 px, the sky circle is anchored to the top right corner and is smaller than the column gap
    const sky = decorative.find((tag) => /\bbg-sky\b/.test(tag))!;
    expect(sky).toMatch(/-right-12 -top-10 size-40/);
    // No text class sits on the circle itself
    for (const tag of decorative) expect(tag).not.toMatch(/\btext-/);
  });

  it("puts the navy panel text in surface, tint and sky, all measured in the contrast test", () => {
    expect(layoutSource).toMatch(/bg-navy[^"]*text-surface/);
    expect(layoutSource).toMatch(/text-tint/);
    expect(layoutSource).toMatch(/text-sky/);
  });

  it("uses Space Grotesk (font-display) for the headline and never the serif of the home page", () => {
    expect(layoutSource).toContain("font-display");
    expect(layoutSource).not.toMatch(/serif/);
  });
});

describe("the messages of the access screens", () => {
  const flatten = (value: unknown, prefix = ""): string[] =>
    typeof value === "object" && value !== null ? Object.entries(value).flatMap(([key, child]) => flatten(child, `${prefix}${key}.`)) : [prefix.slice(0, -1)];

  it("has the same keys in Spanish and English", () => {
    expect(flatten(es.Access).sort()).toEqual(flatten(en.Access).sort());
    expect(flatten(es.AccountDeleted).sort()).toEqual(flatten(en.AccountDeleted).sort());
  });

  it("has a headline and a line for each screen, in plain words: no exclamation marks, dashes or digits", () => {
    for (const messages of [es, en]) {
      for (const screen of ["login", "signup", "forgot", "deleted"] as const) {
        for (const text of [messages.Access[screen].headline, messages.Access[screen].line]) {
          expect(text.length).toBeGreaterThan(5);
          expect(text).not.toMatch(/[!¡]|[–—]| - |\d/);
        }
      }
    }
  });
});
