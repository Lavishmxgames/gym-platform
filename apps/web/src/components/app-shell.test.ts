import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const mocks = vi.hoisted(() => ({ pathname: "/app" }));

vi.mock("@/i18n/navigation", () => ({
  Link: "a",
  usePathname: () => mocks.pathname,
  useRouter: () => ({ replace: () => undefined }),
}));
vi.mock("@/app/actions/auth", () => ({ signOutAction: () => undefined }));

import { AppShell } from "./app-shell";

const render = (locale: "en" | "es", messages: object) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: createElement(AppShell, null, createElement("main", { id: "main-content" }, "page")),
    }),
  );

beforeEach(() => {
  mocks.pathname = "/app";
});

describe("app shell", () => {
  for (const [locale, messages, labels] of [
    ["es", es, ["Hoy", "Rutinas", "Progreso", "Check-in", "Mi cuenta"]],
    ["en", en, ["Today", "Routines", "Progress", "Check-in", "My account"]],
  ] as const) {
    it(`has a labelled navigation with the five sections in each place (${locale})`, () => {
      const html = render(locale, messages);
      const navs = html.match(/<nav\b[^>]*>/g) ?? [];
      // The sidebar and the bottom bar: the stylesheet shows one of them
      expect(navs).toHaveLength(2);
      for (const nav of navs) expect(nav).toMatch(/aria-label="(Principal|Main)"/);
      for (const label of labels) expect(html.split(`${label}</a>`).length - 1).toBe(2);
    });
  }

  it("marks only the current section with aria-current=page", () => {
    mocks.pathname = "/app/programs/11111111-1111-4111-8111-111111111111";
    const html = render("en", en);
    const current = html.match(/<a\b[^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(current).toHaveLength(2);
    for (const link of current) expect(link).toContain('href="/app/programs"');
    expect(html.match(/aria-current/g)).toHaveLength(2);
  });

  it("marks Today on the dashboard", () => {
    const current = render("en", en).match(/<a\b[^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(current.every((link) => link.includes('href="/app"'))).toBe(true);
  });

  it("offers a sign out form with an action, the language switcher and the settings, in both places", () => {
    const html = render("en", en);
    const forms = html.match(/<form\b[^>]*>/g) ?? [];
    expect(forms).toHaveLength(2);
    for (const form of forms) expect(form).toMatch(/\saction=|\smethod=/);
    expect(html.split("Sign out").length - 1).toBe(2);
    expect(html.split('href="/app/settings"').length - 1).toBe(2);
    expect(html.split("<select").length - 1).toBe(2);
  });

  it("keeps icons decorative, switches the layout at 1024 px and leaves the page its own main", () => {
    const html = render("es", es);
    expect(html.match(/<svg\b[^>]*>/g)?.every((svg) => svg.includes('aria-hidden="true"'))).toBe(true);
    expect(html).toContain("lg:hidden");
    expect(html).toContain("lg:pl-64");
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html).not.toMatch(/\sstyle=/);
  });
});
