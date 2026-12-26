import { NextIntlClientProvider } from "next-intl";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

// The screens of the second factor (issue 130, ADR 0041): the enrollment, the removal with a question first and the code after the password.
// Server rendered, so the first state of each one is what is checked. The steps that need the server are tested with the actions.

vi.mock("@/app/actions/two-factor", () => ({ startEnrollmentAction: async () => ({}), confirmEnrollmentAction: async () => ({}), removeFactorAction: async () => ({}) }));
vi.mock("@/app/actions/second-factor", () => ({ verifySecondFactorAction: async () => ({}) }));
vi.mock("@/app/actions/auth", () => ({ signOutAction: async () => undefined }));

import { RemoveFactor } from "./remove-factor";
import { SecondFactorForm } from "./second-factor-form";
import { TwoFactorEnroll } from "./two-factor-enroll";

const render = (locale: "en" | "es", node: ReactElement) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "es" ? es : en,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: node,
    }),
  ).replace(/<!-- -->/g, "");

for (const [locale, messages] of [
  ["en", en],
  ["es", es],
] as const) {
  describe(`the enrollment (${locale})`, () => {
    it("starts with one optional name field and one button, and no secret anywhere", () => {
      const html = render(locale, createElement(TwoFactorEnroll));
      expect(html).toContain(messages.TwoFactor.labelLabel);
      expect(html).toContain(messages.TwoFactor.start);
      expect(html).toMatch(/name="label"/);
      expect(html).not.toMatch(/name="code"|<img|<code/);
      expect(html).toMatch(/maxLength="32"|maxlength="32"/i);
    });
  });

  describe(`the removal (${locale})`, () => {
    it("is closed, names the factor for a screen reader, and has a 44 px summary", () => {
      const html = render(locale, createElement(RemoveFactor, { factorId: "11111111-1111-4111-8111-111111111111", name: "Phone" }));
      expect(html).toMatch(/<details/);
      expect(html).not.toMatch(/<details[^>]*open/);
      expect(html).toContain(messages.TwoFactor.removeName.replace("{name}", "Phone"));
      expect(html).toContain(messages.TwoFactor.removeQuestion);
      expect(html).toMatch(/min-h-11/);
      expect(html).toMatch(/type="hidden" name="factorId" value="11111111-1111-4111-8111-111111111111"/);
    });
  });

  describe(`the code after the password (${locale})`, () => {
    it("asks for a one time code the browser can fill, with a number keypad, and says who removes a lost factor", () => {
      const html = render(locale, createElement(SecondFactorForm, { next: "/app/account" }));
      expect(html).toMatch(/autoComplete="one-time-code"|autocomplete="one-time-code"/i);
      expect(html).toMatch(/inputMode="numeric"|inputmode="numeric"/i);
      expect(html).toContain(messages.SecondFactor.lost);
      expect(html).toMatch(/name="next" value="\/app\/account"/);
      expect(html).toContain(messages.SecondFactor.signOut);
    });
  });
}

describe("the texts", () => {
  type Tree = { [key: string]: string | Tree };
  const strings = (tree: Tree): string[] => Object.values(tree).flatMap((value) => (typeof value === "string" ? [value] : strings(value)));
  const keys = (tree: Tree): string[] => Object.keys(tree).sort();

  it("has the same error codes in both languages, for every code the actions can answer", () => {
    expect(keys(es.TwoFactor.errors)).toEqual(keys(en.TwoFactor.errors));
    expect(keys(es.SecondFactor.errors)).toEqual(keys(en.SecondFactor.errors));
    const sources = ["two-factor", "second-factor"].map((name) => readFileSync(join(import.meta.dirname, "..", "app", "actions", `${name}.ts`), "utf8")).join("\n");
    const codes = [...sources.matchAll(/return \{ error: "(\w+)" \}/g)].map((match) => match[1]!);
    for (const code of new Set(codes)) {
      const known = code in en.TwoFactor.errors || code in en.SecondFactor.errors;
      expect(known, code).toBe(true);
    }
  });

  it("follows the style: no dashes as punctuation, no exclamation marks, no emojis, and says nothing about the internals", () => {
    for (const text of [...strings(en.TwoFactor as Tree), ...strings(en.SecondFactor as Tree), ...strings(es.TwoFactor as Tree), ...strings(es.SecondFactor as Tree)]) {
      expect(text).not.toMatch(/[\u2013\u2014!]|\p{Extended_Pictographic}/u);
      expect(text).not.toMatch(/supabase|token|aal|jwt|totp|database|base de datos/i);
    }
  });
});
