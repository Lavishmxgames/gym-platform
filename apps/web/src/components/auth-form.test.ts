import { NextIntlClientProvider } from "next-intl";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/auth", () => ({ signInAction: async () => ({}), signUpAction: async () => ({}) }));
vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

import { AuthForm } from "./auth-form";

const render = (locale: "en" | "es", messages: object, mode: "login" | "signup") =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: createElement(AuthForm, { mode }),
    }),
  );

const cases = [
  ["en", en, "privacy notice"],
  ["es", es, "aviso de privacidad"],
] as const;

describe("the sign up form, server rendered", () => {
  for (const [locale, messages, linkText] of cases) {
    it(`has a required checkbox that is not ticked, named for the server, with a label that links to the notice (${locale})`, () => {
      const html = render(locale, messages, "signup");
      const box = html.match(/<input\b[^>]*type="checkbox"[^>]*>/)?.[0] ?? "";
      expect(box).toMatch(/name="privacy_consent"/);
      expect(box).toMatch(/\brequired\b/);
      expect(box).not.toMatch(/\bchecked\b/);
      // No value: a ticked box sends the browser default, which the server checks
      expect(box).not.toMatch(/\bvalue=/);
      expect(box).toMatch(/aria-describedby="[^"]+"/);
      // The checkbox is inside the label, and so is the link to the notice
      const label = html.match(/<label[^>]*>(?:(?!<\/label>)[\s\S])*type="checkbox"[\s\S]*?<\/label>/)?.[0] ?? "";
      expect(label).toMatch(/<a [^>]*href="\/privacy"/);
      expect(label.toLowerCase()).toContain(linkText);
    });

    it(`does not show the checkbox on the sign in form (${locale})`, () => {
      expect(render(locale, messages, "login")).not.toMatch(/type="checkbox"/);
    });
  }

  it("posts through the server action and has no client only submit, so it works without JavaScript", () => {
    const source = readFileSync(join(import.meta.dirname, "auth-form.tsx"), "utf8");
    expect(source).toMatch(/<form action=\{formAction\}/);
    expect(source).not.toMatch(/onSubmit|preventDefault|onChange=/);
    // The server reads the field by its name, nothing of the checkbox lives only in the state of the browser
    expect(source).toMatch(/name=\{PRIVACY_CONSENT_FIELD\}/);
  });
});

describe("the look of the forms, same behavior", () => {
  const sources = ["auth-form.tsx", "forgot-password-form.tsx"].map((file) => readFileSync(join(import.meta.dirname, file), "utf8"));

  it("submits with the shared Button in the royal primary variant and keeps pending disabling it", () => {
    for (const source of sources) {
      expect(source).toMatch(/<Button type="submit" size="lg" disabled=\{pending\}/);
      expect(source).not.toMatch(/bg-neutral|text-white|<button/);
    }
    expect(renderLogin()).toMatch(/<button type="submit"[^>]*class="[^"]*bg-primary[^"]*text-on-primary/);
  });

  it("keeps the names, autocomplete values and the status region wired to every field", () => {
    const html = renderLogin();
    expect(html).toMatch(/<input[^>]*name="email"[^>]*autoComplete="email"|<input[^>]*autoComplete="email"[^>]*name="email"/i);
    expect(html).toMatch(/name="password"/);
    expect(html).toMatch(/autoComplete="current-password"/i);
    const status = html.match(/<div id="([^"]+)" aria-live="polite"/)?.[1];
    expect(status).toBeTruthy();
    for (const input of html.match(/<input\b[^>]*>/g) ?? []) expect(input).toContain(`aria-describedby="${status}`);
    const signup = render("en", en, "signup");
    expect(signup).toMatch(/autoComplete="new-password"/i);
    expect(signup).toMatch(/minLength="10"/i);
  });

  it("keeps fields at 52 px, 16 px text and a 1.5 px border, and support text at 14 px or more", () => {
    for (const source of sources) {
      expect(source).toMatch(/const inputClass = "[^"]*min-h-13[^"]*text-base[^"]*"/);
      expect(source).toContain("border-[1.5px]");
      expect(source).not.toMatch(/text-xs|style=/);
    }
  });
});

function renderLogin() {
  return render("en", en, "login");
}
