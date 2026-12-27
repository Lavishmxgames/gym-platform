import { NextIntlClientProvider } from "next-intl";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import es from "../../../../../messages/es.json";

// The consent screen of issue 176 (ADR 0021): page anatomy, the sign up wording, ONE required checkbox, ONE filled button, a way out
// for who refuses, nothing in the address, and the states: no session, already consented, cannot be read.

const mocks = vi.hoisted(() => ({ state: { person: null, consent: "missing" } as { person: unknown; consent: string }, redirect: vi.fn(), locale: "es" }));

vi.mock("@/lib/shell-person", () => ({ loadShellState: async () => mocks.state }));
vi.mock("@/i18n/navigation", () => ({
  redirect: mocks.redirect,
  Link: ({ href, children, ...rest }: { href: string; children: unknown }) => createElement("a", { href, ...rest }, children as never),
  usePathname: () => "/app/consent",
  useRouter: () => ({ replace: () => undefined }),
}));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return {
    getTranslations: async (namespace: string) => createTranslator({ locale: mocks.locale, messages: mocks.locale === "es" ? es : en, namespace } as never) as unknown,
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/app/actions/auth", () => ({ signOutAction: async () => undefined }));
vi.mock("@/app/actions/account", () => ({ eraseAccountAction: async () => ({}) }));
vi.mock("@/app/actions/consent", () => ({ recordConsentAction: async () => ({}) }));

import ConsentPage from "./page";

const html = async (locale: "es" | "en", state = { person: null, consent: "missing" } as { person: unknown; consent: string }) => {
  mocks.locale = locale;
  mocks.state = state;
  let tree = (await ConsentPage({ params: Promise.resolve({ locale }) })) as ReactElement | null;
  if (tree === null) return "";
  // The content is an async server component: resolve it the way the server would
  if (typeof tree.type === "function" && tree.type.constructor.name === "AsyncFunction") tree = (await (tree.type as (props: unknown) => Promise<ReactElement>)(tree.props)) as ReactElement;
  const rendered = renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "es" ? es : en,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: tree,
    }),
  );
  // React marks the text pieces with comments, they say nothing
  return rendered.replace(/<!-- -->/g, "");
};

const filled = (markup: string) => (markup.match(/class="[^"]*\bbg-primary\b[^"]*"/g) ?? []).length;

beforeEach(() => mocks.redirect.mockReset());

describe.each(["es", "en"] as const)("the consent screen (%s)", (locale) => {
  it("has one h1, the page anatomy and the sign up wording of the checkbox", async () => {
    const markup = await html(locale);
    expect(markup.match(/<h1\b/g)).toHaveLength(1);
    expect(markup.match(/<main\b/g)).toHaveLength(1);
    const messages = locale === "es" ? es : en;
    expect(markup).toContain(messages.Consent.title);
    // The existing consent wording of the sign up, not a copy of it
    const label = messages.Auth.consentLabel.split("<link>")[0]!;
    expect(markup).toContain(label);
    expect(markup).toContain(messages.Consent.submit);
  });

  it("has ONE required checkbox that is not ticked, with the field name the server reads", async () => {
    const markup = await html(locale);
    const boxes = markup.match(/<input\b[^>]*type="checkbox"[^>]*>/g) ?? [];
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatch(/name="privacy_consent"/);
    expect(boxes[0]).toMatch(/required/);
    expect(boxes[0]).not.toMatch(/checked/);
    expect(boxes[0]).toMatch(/h-11 w-11/);
  });

  it("has ONE filled button, and it is the submit", async () => {
    const markup = await html(locale);
    expect(filled(markup)).toBe(1);
    const messages = locale === "es" ? es : en;
    const submit = markup.match(new RegExp(`<button[^>]*type="submit"[^>]*>${messages.Consent.submit}</button>`));
    expect(submit?.[0]).toMatch(/bg-primary/);
    // Cannot be sent before hydration
    expect(submit?.[0]).toMatch(/disabled/);
  });

  it("links the privacy notice ONCE, inside the label, and it really opens a new tab with a hint for a screen reader", async () => {
    const markup = await html(locale);
    expect(markup.match(/href="\/privacy"/g)).toHaveLength(1);
    expect(markup).toMatch(/<a href="\/privacy"[^>]*target="_blank"[^>]*rel="noopener"/);
    expect(markup).toContain(`(${(locale === "es" ? es : en).Auth.consentNewTab})`);
    // No text that promises a new tab outside the link that opens one
    expect(markup.replace(/<span class="sr-only">[^<]*<\/span>/g, "")).not.toMatch(/new tab|pesta/i);
  });

  it("posts, never gets: nothing can travel in the address", async () => {
    const markup = await html(locale);
    const forms = markup.match(/<form\b[^>]*>/g) ?? [];
    expect(forms.length).toBeGreaterThan(0);
    // A form is a post, or a server action (which is a post too)
    expect(forms.filter((tag) => /method="post"/i.test(tag) || /\saction=/.test(tag))).toHaveLength(forms.length);
    expect(markup).not.toMatch(/method="get"/i);
    expect(markup).not.toMatch(/href="[^"]*\?[^"]*"/);
  });

  it("offers a way out: sign out, the export and the erase forms", async () => {
    const markup = await html(locale);
    const messages = locale === "es" ? es : en;
    expect(markup).toContain(messages.Consent.signOut);
    expect(markup).toContain(messages.Account.exportButton);
    expect(markup).toContain(messages.Account.deleteButton);
  });

  it("has no inline style and no dangerouslySetInnerHTML", async () => {
    const markup = await html(locale);
    expect(markup).not.toMatch(/\sstyle=/);
    const source = ["page.tsx", "../../../../components/consent-screen.tsx", "../../../../components/consent-form.tsx", "../../../../components/consent-unavailable.tsx", "../../../../components/consent-retry.tsx", "layout.tsx"];
    for (const file of source) {
      const text = readFileSync(join(import.meta.dirname, file === "layout.tsx" ? "../layout.tsx" : file), "utf8");
      expect(text, file).not.toMatch(/style=\{|dangerouslySetInnerHTML/);
    }
  });

  it("sends nobody without a session to the screen: login", async () => {
    expect(await html(locale, { person: null, consent: "signed_out" })).toBe("");
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale });
  });

  it("sends a person who already has the consent to the app and never shows the form", async () => {
    expect(await html(locale, { person: null, consent: "granted" })).toBe("");
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app", locale });
  });

  it("fails closed when the state cannot be read: the error state, one filled retry, no form", async () => {
    const markup = await html(locale, { person: null, consent: "unknown" });
    const messages = locale === "es" ? es : en;
    expect(markup).toContain(messages.Consent.unavailableTitle);
    expect(markup).toContain(messages.Consent.retry);
    expect(markup).not.toMatch(/type="checkbox"/);
    expect(filled(markup)).toBe(1);
  });
});

describe("the messages", () => {
  const keys = (value: unknown, prefix = ""): string[] =>
    Object.entries(value as Record<string, unknown>).flatMap(([key, inner]) => (typeof inner === "object" && inner !== null ? keys(inner, `${prefix}${key}.`) : [`${prefix}${key}`]));

  it("has the same keys in es and en", () => {
    expect(keys(es.Consent).sort()).toEqual(keys(en.Consent).sort());
  });

  it("has no empty text and no dash or exclamation as punctuation", () => {
    for (const messages of [es, en]) {
      for (const key of keys(messages.Consent)) {
        const text = key.split(".").reduce<unknown>((value, part) => (value as Record<string, unknown>)[part], messages.Consent) as string;
        expect(text.length, key).toBeGreaterThan(3);
        expect(text, key).not.toMatch(/ [-–—] |!|¡/);
      }
    }
  });

  it("covers every error the action can return", () => {
    for (const error of ["consent_required", "save_failed", "unavailable"]) {
      expect(es.Consent.errors).toHaveProperty(error);
      expect(en.Consent.errors).toHaveProperty(error);
    }
  });
});

describe("the form", () => {
  it("moves the focus to the checkbox when the server says the consent is required", () => {
    const source = readFileSync(join(import.meta.dirname, "../../../../components/consent-form.tsx"), "utf8");
    expect(source).toContain('state.error === "consent_required") box.current?.focus()');
    expect(source).toContain("ref={box}");
  });
});
