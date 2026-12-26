import { createElement, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The layout of /app and the consent gate (issue 176, ADR 0021): a NULL consent goes to the consent screen, a granted one pays no
// extra read, the screen itself and the unreadable state do not loop, and nothing of the app is drawn without the consent.

const mocks = vi.hoisted(() => ({
  state: { person: { name: "Alex", email: "a@x.test" }, consent: "granted" } as { person: unknown; consent: string },
  pathname: "/es/app" as string | null,
  destination: "document" as string | null,
  redirect: vi.fn(),
  reads: vi.fn(),
  nutrition: vi.fn(async () => ({ status: "off", hideCalories: true, hideMacros: true }) as { status: string }),
}));
vi.mock("@/lib/nutrition-preferences", () => ({ loadNutritionPreferences: () => mocks.nutrition() }));

vi.mock("@/lib/shell-person", () => ({
  loadShellState: async () => {
    mocks.reads();
    return mocks.state;
  },
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}` }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/components/consent-redirect", () => ({ ConsentRedirect: "consent-redirect" }));
vi.mock("next/headers", () => ({ headers: async () => ({ get: (name: string) => (name === "x-gym-pathname" ? mocks.pathname : name === "sec-fetch-dest" ? mocks.destination : null) }) }));
vi.mock("@/components/app-shell", () => ({ AppShell: "app-shell" }));
vi.mock("@/components/consent-unavailable", () => ({ ConsentUnavailable: "consent-unavailable" }));

import AppLayout from "./layout";

const child = createElement("section", null, "health data");
const run = async (locale = "es") => (await AppLayout({ children: child, params: Promise.resolve({ locale }) })) as ReactElement | null;
const typeOf = (node: ReactElement | null) => (node === null ? null : typeof node.type === "string" ? node.type : "fragment");

beforeEach(() => {
  // The release switch of the feature is on for these tests, the off case has its own tests
  vi.stubEnv("NUTRITION_ENABLED", "true");
  mocks.redirect.mockReset();
  mocks.reads.mockReset();
  mocks.nutrition.mockReset().mockResolvedValue({ status: "off" });
  mocks.state = { person: { name: "Alex", email: "a@x.test" }, consent: "granted" };
  mocks.pathname = "/es/app";
  mocks.destination = "document";
});

describe("a person with the consent", () => {
  it("sees the shell with the page, with one read of the profile and no redirect", async () => {
    const node = await run();
    expect(typeOf(node)).toBe("app-shell");
    expect(node?.props).toMatchObject({ person: { name: "Alex", email: "a@x.test" }, children: child });
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(mocks.reads).toHaveBeenCalledTimes(1);
  });

  it("is not asked for the path at all", async () => {
    mocks.pathname = null;
    expect(typeOf(await run())).toBe("app-shell");
  });
});

describe("the nutrition entry of the navigation (issue 209)", () => {
  it("is off by default: the shell is drawn with nutritionOn false", async () => {
    expect((await run())?.props).toMatchObject({ nutritionOn: false });
  });

  it("is on only when the preferences say on", async () => {
    mocks.nutrition.mockResolvedValue({ status: "on" });
    expect((await run())?.props).toMatchObject({ nutritionOn: true });
  });

  it("fails closed: unreadable preferences draw no entry", async () => {
    mocks.nutrition.mockResolvedValue({ status: "error" });
    expect((await run())?.props).toMatchObject({ nutritionOn: false });
  });

  it.each([undefined, "", "false", "TRUE"])("draws no entry and reads nothing when the release switch is %j, even if the person has it on", async (value) => {
    vi.stubEnv("NUTRITION_ENABLED", value as string);
    mocks.nutrition.mockResolvedValue({ status: "on" });
    expect((await run())?.props).toMatchObject({ nutritionOn: false });
    expect(mocks.nutrition).not.toHaveBeenCalled();
  });

  it("is not read at all without the consent, so no nutrition query runs for a person who has not accepted", async () => {
    mocks.state = { person: { name: null, email: "a@x.test" }, consent: "missing" };
    await run();
    mocks.state = { person: null, consent: "unknown" };
    await run();
    expect(mocks.nutrition).not.toHaveBeenCalled();
  });
});

describe("a person without the consent (NULL)", () => {
  beforeEach(() => {
    mocks.state = { person: { name: null, email: "a@x.test" }, consent: "missing" };
  });

  it("is sent to the consent screen from any page, in their language, and the page is not returned", async () => {
    for (const pathname of ["/es/app", "/en/app/progress", "/es/app/account", "/es/app/programs/abc"]) {
      mocks.redirect.mockReset();
      mocks.pathname = pathname;
      const locale = pathname.startsWith("/en") ? "en" : "es";
      expect(await run(locale)).toBeNull();
      expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/consent", locale });
    }
  });

  it("is not redirected from the consent screen, which renders without the navigation", async () => {
    for (const pathname of ["/es/app/consent", "/en/app/consent", "/en/app/consent/"]) {
      mocks.pathname = pathname;
      const node = await run();
      expect(mocks.redirect).not.toHaveBeenCalled();
      expect(typeOf(node)).toBe("fragment");
      expect((node?.props as { children: unknown }).children).toBe(child);
    }
  });

  it("fails closed when the path is not known: the error state, no page, no loop", async () => {
    mocks.pathname = null;
    expect(typeOf(await run())).toBe("consent-unavailable");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("is not fooled by a path that only looks like the consent screen", async () => {
    mocks.pathname = "/es/app/progress?x=/app/consent";
    expect(await run()).toBeNull();
    expect(mocks.redirect).toHaveBeenCalled();
  });
});

describe("a consent state that cannot be read", () => {
  it("fails closed: the error state with a retry, never the page, on every path", async () => {
    mocks.state = { person: null, consent: "unknown" };
    for (const pathname of ["/es/app", "/es/app/consent"]) {
      mocks.pathname = pathname;
      const node = await run();
      expect(typeOf(node)).toBe("consent-unavailable");
      expect(JSON.stringify(node)).not.toContain("health data");
    }
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

describe("a request without a session", () => {
  it("keeps drawing the shell, the page sends the person to log in", async () => {
    mocks.state = { person: null, consent: "signed_out" };
    expect(typeOf(await run())).toBe("app-shell");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

describe("an answer read by the router of the app, such as after a server action redirects into /app (issue 231)", () => {
  beforeEach(() => {
    mocks.state = { person: null, consent: "missing" };
    mocks.destination = "empty";
  });

  for (const destination of ["empty", null]) {
    it.each(["es", "en"])(`opens the consent screen with a new document and no redirect, drawing nothing of the app (%s, destination ${destination})`, async (locale) => {
      mocks.destination = destination;
      mocks.pathname = `/${locale}/app`;
      const node = await run(locale);
      expect(typeOf(node)).toBe("consent-redirect");
      expect(node?.props).toEqual({ href: `/${locale}/app/consent`, title: "title", label: "open" });
      expect(mocks.redirect).not.toHaveBeenCalled();
      expect(JSON.stringify(node)).not.toContain("health data");
    });
  }

  it("draws the consent screen itself", async () => {
    mocks.pathname = "/es/app/consent";
    expect(typeOf(await run())).toBe("fragment");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("changes nothing for a person with the consent, and stays closed when the state is unknown", async () => {
    mocks.state = { person: null, consent: "granted" };
    expect(typeOf(await run())).toBe("app-shell");
    mocks.state = { person: null, consent: "unknown" };
    expect(typeOf(await run())).toBe("consent-unavailable");
  });
});

describe("a person with a verified second factor who has only passed the password (issue 130, ADR 0041)", () => {
  const verified = { aal: "aal1" as const, verifiedFactors: 1 };

  it("is sent to the code on a full page load, with the page to come back to and without the language prefix, and the app is not returned", async () => {
    mocks.state = { person: { name: "Alex", email: "a@x.test" }, consent: "granted", assurance: verified } as never;
    mocks.pathname = "/es/app/account";
    expect(await run()).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: { pathname: "/second-factor", query: { next: "/app/account" } }, locale: "es" });
  });

  it("is sent to the code before the consent screen", async () => {
    mocks.state = { person: null, consent: "missing", assurance: verified } as never;
    mocks.pathname = "/es/app/consent";
    expect(await run()).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledTimes(1);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: { pathname: "/second-factor", query: { next: "/app/consent" } }, locale: "es" });
  });

  it("is not redirected from a router request, and the page is drawn: the database refuses what a coach needs anyway", async () => {
    mocks.state = { person: { name: "Alex", email: "a@x.test" }, consent: "granted", assurance: verified } as never;
    mocks.destination = "empty";
    expect(typeOf(await run())).toBe("app-shell");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it.each([
    ["at aal2", { aal: "aal2", verifiedFactors: 1 }],
    ["with no factor", { aal: "aal1", verifiedFactors: 0 }],
    ["with a level that could not be read", { aal: null, verifiedFactors: 1 }],
    ["with no state at all", undefined],
  ])("is not asked for a code %s", async (_name, assurance) => {
    mocks.state = { person: { name: "Alex", email: "a@x.test" }, consent: "granted", assurance } as never;
    expect(typeOf(await run())).toBe("app-shell");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("never sends the next path outside the app, whatever the proxy header says", async () => {
    mocks.state = { person: { name: "Alex", email: "a@x.test" }, consent: "granted", assurance: verified } as never;
    mocks.pathname = "//evil.example/app";
    await run();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: { pathname: "/second-factor", query: { next: "/app" } }, locale: "es" });
  });
});
