import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const page = vi.hoisted(() => ({ path: "/", query: "" }));

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(page.query) }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => page.path,
  Link: ({ href, locale, children, className, lang, ...rest }: { href: string; locale: string; children: ReactNode; className: string; lang: string; "aria-current"?: "true" }) =>
    createElement("a", { className, lang, "aria-current": rest["aria-current"], href: `/${locale}${href === "/" ? "" : href}` }, children),
}));

import { LocaleSwitcher } from "./locale-switcher";

const render = (locale: "es" | "en", props: { onDark?: boolean } = {}) =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: locale === "es" ? es : en, timeZone: "UTC", children: createElement(LocaleSwitcher, props) }));

const links = (html: string) => [...html.matchAll(/<a [^>]*>.*?<\/a>/g)].map(([link]) => link);

describe("LocaleSwitcher", () => {
  it.each([["es", "Idioma"], ["en", "Language"]] as const)("shows both languages as links and marks %s as the current one", (locale, label) => {
    page.path = "/privacy";
    page.query = "";
    const html = render(locale);
    expect(html).toContain(`role="group" aria-label="${label}"`);
    const [spanish, english] = links(html);
    expect(links(html)).toHaveLength(2);
    expect(spanish).toContain('href="/es/privacy"');
    expect(english).toContain('href="/en/privacy"');
    // Each language is named in its own language, and the visible code is part of the name
    expect(spanish).toMatch(/lang="es".*<span>ES<\/span><span class="sr-only">, (<!-- -->)?Español<\/span>/);
    expect(english).toMatch(/lang="en".*<span>EN<\/span><span class="sr-only">, (<!-- -->)?English<\/span>/);
    const [current, other] = locale === "es" ? [spanish, english] : [english, spanish];
    expect(current).toContain('aria-current="true"');
    expect(current).toContain("font-bold");
    expect(other).not.toContain("aria-current");
  });

  it("keeps the allowed banners of the page and drops anything else", () => {
    page.path = "/login";
    page.query = "reset=1&signedout=all&token=abc";
    expect(links(render("es"))[1]).toContain('href="/en/login?reset=1&amp;signedout=all"');
  });

  it("gives each option a 44 px target and has colours for a dark surface", () => {
    page.path = "/";
    page.query = "";
    for (const link of links(render("es"))) expect(link).toMatch(/min-h-11 min-w-11/);
    expect(render("es", { onDark: true })).toContain("bg-surface text-navy");
    expect(render("es")).toContain("bg-royal text-surface");
  });
});
