import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const mocks = vi.hoisted(() => ({ pathname: "/app", search: "" }));

vi.mock("@/i18n/navigation", () => ({
  Link: "a",
  usePathname: () => mocks.pathname,
  useRouter: () => ({ replace: () => undefined }),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.search) }));
vi.mock("@/app/actions/auth", () => ({ signOutAction: () => undefined }));

import { AppShell } from "./app-shell";

const alex = { name: "Alex Rivera", email: "alex@example.com" };

const render = (locale: "en" | "es", messages: object, person: { name: string | null; email: string | null } | null = alex, nutritionOn?: boolean) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: createElement(AppShell, { person, ...(nutritionOn === undefined ? {} : { nutritionOn }), children: createElement("main", { id: "main-content" }, "page") }),
    }),
  );

/** The markup of the account menu: from its `details` to the end of it */
const menuOf = (html: string) => html.match(/<details\b[\s\S]*?<\/details>/)?.[0] ?? "";

beforeEach(() => {
  mocks.pathname = "/app";
  mocks.search = "";
});

describe("app shell", () => {
  for (const [locale, messages, labels, gone] of [
    ["es", es, ["Hoy", "Rutinas", "Progreso", "Check-in"], "Mi cuenta"],
    ["en", en, ["Today", "Routines", "Progress", "Check-in"], "My account"],
  ] as const) {
    it(`has a labelled navigation with the four sections in each place, and no account entry in it (${locale})`, () => {
      const html = render(locale, messages);
      const navs = html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/g) ?? [];
      // The sidebar and the bottom bar: the stylesheet shows one of them
      expect(navs).toHaveLength(2);
      for (const nav of navs) {
        expect(nav).toMatch(/aria-label="(Principal|Main)"/);
        expect(nav.match(/<a\b/g)).toHaveLength(4);
        expect(nav).not.toContain(gone);
        expect(nav).not.toContain("/app/account");
        expect(nav).not.toContain("/app/settings");
      }
      for (const label of labels) expect(html.split(`${label}</a>`).length - 1).toBe(2);
    });
  }

  it("marks only the current section with aria-current=page in the navigation", () => {
    mocks.pathname = "/app/programs/11111111-1111-4111-8111-111111111111";
    const navs = (render("en", en).match(/<nav\b[^>]*>[\s\S]*?<\/nav>/g) ?? []).join("");
    const current = navs.match(/<a\b[^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(current).toHaveLength(2);
    for (const link of current) expect(link).toContain('href="/app/programs"');
    expect(navs.match(/aria-current/g)).toHaveLength(2);
  });

  it("marks Today on the dashboard", () => {
    const navs = (render("en", en).match(/<nav\b[^>]*>[\s\S]*?<\/nav>/g) ?? []).join("");
    const current = navs.match(/<a\b[^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(current.every((link) => link.includes('href="/app"'))).toBe(true);
  });

  it("marks no entry of the navigation on the account page", () => {
    mocks.pathname = "/app/account";
    const navs = (render("en", en).match(/<nav\b[^>]*>[\s\S]*?<\/nav>/g) ?? []).join("");
    expect(navs).not.toContain("aria-current");
  });

  it("keeps icons decorative, switches the layout at 1024 px and leaves the page its own main", () => {
    const html = render("es", es);
    expect(html.match(/<svg\b[^>]*>/g)?.every((svg) => svg.includes('aria-hidden="true"'))).toBe(true);
    expect(html).toContain("lg:hidden");
    expect(html).toContain("lg:pl-64");
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html).not.toMatch(/\sstyle=/);
  });

  it("no longer keeps the language selector, the settings link and the sign out in the sidebar", () => {
    const html = render("en", en);
    const sidebar = html.slice(0, html.indexOf("<header"));
    expect(sidebar).not.toContain("<select");
    expect(sidebar).not.toContain("<form");
    expect(sidebar).not.toContain("Sign out");
    expect(html).not.toContain("<select");
  });
});

describe("the nutrition entry", () => {
  it("is drawn nowhere when nutrition is off, which is the default: no link in the sidebar, the bottom bar or the top bar", () => {
    for (const html of [render("en", en), render("en", en, alex, false), render("es", es, alex, false)]) {
      expect(html).not.toContain("/app/nutrition");
      expect(html).not.toMatch(/Nutrition<|Nutrición</);
    }
  });

  it("is the fifth link in both navigations when nutrition is on, and is marked on its pages", () => {
    mocks.pathname = "/app/nutrition/targets";
    for (const [locale, messages, label] of [["en", en, "Nutrition"], ["es", es, "Nutrición"]] as const) {
      const html = render(locale, messages, alex, true);
      const navs = html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/g) ?? [];
      expect(navs).toHaveLength(2);
      for (const nav of navs) {
        expect(nav.match(/<a\b/g)).toHaveLength(5);
        expect(nav).toContain('href="/app/nutrition"');
        expect(nav).toContain(`${label}</a>`);
        expect(nav.match(/aria-current="page"/g)).toHaveLength(1);
      }
    }
  });
});

describe("the top bar", () => {
  it("is one banner with the brand for the phone, the section name for the desktop and the avatar menu", () => {
    const html = render("es", es);
    expect(html.match(/<header\b/g)).toHaveLength(1);
    const header = html.match(/<header\b[\s\S]*?<\/header>/)?.[0] ?? "";
    // Navy and 60 px on a phone, light and taller from 1024 px
    expect(header).toContain("h-15");
    expect(header).toContain("bg-navy");
    expect(header).toContain("lg:bg-surface");
    expect(header).toContain("Gym Platform");
    expect(header).toContain("Hoy");
    expect(header).toContain("<details");
  });

  it("names the section it is in, and My account on the account page", () => {
    mocks.pathname = "/app/progress";
    expect(render("en", en).match(/<header\b[\s\S]*?<\/header>/)?.[0]).toContain("Progress</span>");
    mocks.pathname = "/app/account";
    expect(render("en", en).match(/<header\b[\s\S]*?<\/header>/)?.[0]).toContain("My account</span>");
  });

  it("turns the column white on the account route only, keeping the sidebar and the bottom bar navy", () => {
    expect(render("en", en)).toContain('data-surface="stone"');
    mocks.pathname = "/app/account";
    const html = render("en", en);
    expect(html).toContain('data-surface="paper"');
    expect(html).toContain("data-[surface=paper]:bg-paper");
    expect(html).toContain("group-data-[surface=paper]/surface:bg-paper");
    // The navy parts do not depend on the surface
    expect(html.match(/<div class="on-dark hidden bg-navy[^"]*"/)).not.toBeNull();
  });
});

describe("the avatar menu", () => {
  it("is a disclosure of details and summary, not a role menu, with a name that says what it is", () => {
    const html = render("en", en);
    const menu = menuOf(html);
    expect(menu).toMatch(/^<details\b/);
    expect(menu).toContain("<summary");
    expect(menu).not.toMatch(/role="menu"|role="menuitem"|aria-haspopup/);
    // The summary reads "Account menu" and the name of the person, even where the name is not drawn
    expect(menu.match(/<summary\b[\s\S]*?<\/summary>/)?.[0]).toMatch(/Account menu[\s\S]*Alex Rivera/);
    // It starts closed
    expect(menu).not.toMatch(/^<details[^>]*\sopen/);
  });

  it("shows the initials in the avatar, hidden from assistive technology, and the name beside it", () => {
    const summary = menuOf(render("en", en)).match(/<summary\b[\s\S]*?<\/summary>/)?.[0] ?? "";
    expect(summary).toMatch(/<span aria-hidden="true"[^>]*>AR<\/span>/);
    expect(summary).toContain("Alex Rivera");
  });

  it("falls back to the email, and to a person icon when there is nothing to show", () => {
    expect(menuOf(render("en", en, { name: null, email: "sam@example.com" }))).toMatch(/<span aria-hidden="true"[^>]*>S<\/span>/);
    const none = menuOf(render("en", en, null));
    expect(none).toContain("<svg");
    expect(none).not.toContain("undefined");
    expect(none).not.toContain("null");
  });

  for (const [locale, messages, texts] of [
    ["es", es, ["Mi cuenta", "Ajustes", "Idioma", "Cerrar sesión"]],
    ["en", en, ["My account", "Settings", "Language", "Sign out"]],
  ] as const) {
    it(`holds My account, Settings, Language and Sign out, in that order (${locale})`, () => {
      const menu = menuOf(render(locale, messages));
      let last = -1;
      for (const text of texts) {
        const at = menu.indexOf(text);
        expect(at, text).toBeGreaterThan(last);
        last = at;
      }
      expect(menu).toContain('href="/app/account"');
      expect(menu).toContain('href="/app/account#settings"');
    });
  }

  it("signs out with a form that posts to the action, never a link", () => {
    const menu = menuOf(render("en", en));
    const forms = menu.match(/<form\b[^>]*>/g) ?? [];
    expect(forms).toHaveLength(1);
    expect(forms[0]).toMatch(/\saction=/);
    expect(forms[0]).not.toMatch(/method="get"/i);
    const button = menu.match(/<button\b[^>]*>[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(button).toContain('type="submit"');
    expect(button).toContain("Sign out");
    // No link anywhere in the menu leads to a sign out
    expect(menu).not.toMatch(/<a\b[^>]*href="[^"]*(logout|signout|sign-out)/i);
  });

  it("offers the two languages as links to the same path in the other language, the current one marked", () => {
    mocks.pathname = "/app/programs";
    const menu = menuOf(render("en", en));
    const links = menu.match(/<a\b[^>]*hrefLang="[^"]*"[^>]*>/g) ?? menu.match(/<a\b[^>]*hreflang="[^"]*"[^>]*>/gi) ?? [];
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toContain('href="/app/programs"');
    expect(links.filter((link) => /locale="es"/.test(link))).toHaveLength(1);
    expect(links.filter((link) => /locale="en"/.test(link))).toHaveLength(1);
    const current = links.filter((link) => link.includes('aria-current="true"'));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain('locale="en"');
    // The current one carries a check and the word, never colour alone
    expect(menu).toMatch(/aria-current="true"[^>]*><svg[\s\S]*?<\/svg>English/);
    expect(menu).toContain("Español");
  });

  it("keeps only the allowlisted query on the language links: reset=1 and saved=1", () => {
    mocks.pathname = "/app/account";
    mocks.search = "reset=1&saved=1&token=secret&next=//evil.example&range=6m";
    const links = menuOf(render("en", en)).match(/<a\b[^>]*hrefLang="[^"]*"[^>]*>/g) ?? [];
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toContain('href="/app/account?reset=1&amp;saved=1"');
      expect(link).not.toMatch(/token|secret|evil|range/);
    }
    mocks.search = "range=6m&day=2026-11-04";
    for (const link of menuOf(render("en", en)).match(/<a\b[^>]*hrefLang="[^"]*"[^>]*>/g) ?? []) expect(link).toContain('href="/app/account"');
  });

  it("marks My account as the current page in the menu when you are on it", () => {
    mocks.pathname = "/app/account";
    const menu = menuOf(render("en", en));
    expect(menu).toMatch(/<a\b[^>]*aria-current="page"[^>]*href="\/app\/account"|<a\b[^>]*href="\/app\/account"[^>]*aria-current="page"/);
    mocks.pathname = "/app";
    expect(menuOf(render("en", en))).not.toContain('aria-current="page"');
  });

  it("makes every target at least 44 px, 48 on the rows, and sets no inline style or motion", () => {
    const menu = menuOf(render("en", en));
    for (const tag of menu.match(/<(a|button|summary)\b[^>]*>/g) ?? []) expect(tag, tag).toMatch(/min-h-(11|12)\b/);
    expect(menu).not.toMatch(/\sstyle=/);
    expect(menu).not.toMatch(/\btransition|\banimate-/);
  });

  it("shows the name and the email in the panel, as text that does not take focus", () => {
    const menu = menuOf(render("en", en));
    expect(menu).toContain("alex@example.com");
    expect(menu).toContain("Alex Rivera");
  });
});
