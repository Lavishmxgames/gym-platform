import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/sign-out-everywhere", () => ({ signOutEverywhereAction: async () => ({}) }));

import { SignOutEverywhere } from "./sign-out-everywhere";

const render = (locale: "en" | "es", messages: object) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: createElement(SignOutEverywhere),
    }),
  );

describe("sign out on all devices, server rendered", () => {
  for (const [locale, messages] of [
    ["en", en],
    ["es", es],
  ] as const) {
    it(`starts closed with one 44 px button that sends nothing (${locale})`, () => {
      const html = render(locale, messages);
      expect(html).not.toMatch(/<form/);
      const buttons = html.match(/<button[^>]*>/g) ?? [];
      expect(buttons).toHaveLength(1);
      expect(buttons[0]).toMatch(/type="button"/);
      expect(buttons[0]).toMatch(/min-h-11/);
      expect(html).toContain(messages.Account.signOutAllButton);
      expect(html).toContain(messages.Account.signOutAllHelp);
      // The outline look, never the one filled button of the page (ADR 0019)
      expect(buttons[0]).not.toMatch(/(^|[\s"])bg-(primary|royal|accent|sky|danger)\b/);
    });
  }

  it("has the same keys in both languages", () => {
    expect(Object.keys(es.Account.signOutAllErrors).sort()).toEqual(Object.keys(en.Account.signOutAllErrors).sort());
    for (const key of Object.keys(en.Account).filter((k) => k.startsWith("signOutAll"))) expect(key in es.Account).toBe(true);
  });

  it("states the limit of the access token and the effect on this device in plain words", () => {
    expect(en.Account.signOutAllConfirm).toMatch(/including this one/);
    expect(en.Account.signOutAllLimit).toMatch(/short time/);
    expect(es.Account.signOutAllConfirm).toMatch(/incluido este/);
    expect(es.Account.signOutAllLimit).toMatch(/rato corto/);
  });
});
