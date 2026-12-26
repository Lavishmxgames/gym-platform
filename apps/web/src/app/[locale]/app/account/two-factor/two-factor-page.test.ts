import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../../messages/en.json";
import es from "../../../../../../messages/es.json";

// The page of the second factor in My account (issue 130, ADR 0041): what it lists, what it offers and what it says to a coach.

const mocks = vi.hoisted(() => ({
  user: { id: "u1", factors: [] as object[] } as { id: string; factors: object[] } | null,
  role: { data: { role: "user" } as unknown },
  redirect: vi.fn(),
  locale: "en",
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: mocks.user }, error: mocks.user ? null : { message: "no session" } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => mocks.role }) }) }),
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: ({ href, children }: { href: string; children: unknown }) => createElement("a", { href }, children as never) }));
vi.mock("next-intl/server", async () => {
  const { createTranslator, createFormatter } = await import("next-intl");
  return {
    getTranslations: async (namespace: string) => createTranslator({ locale: mocks.locale, messages: mocks.locale === "es" ? es : en, namespace } as never) as unknown,
    getFormatter: async () => createFormatter({ locale: mocks.locale, timeZone: "UTC" }),
  };
});
vi.mock("@/app/actions/two-factor", () => ({ startEnrollmentAction: async () => ({}), confirmEnrollmentAction: async () => ({}), removeFactorAction: async () => ({}) }));

import TwoFactorPage from "./page";

const factor = (id: string, name: string) => ({ id, factor_type: "totp", status: "verified", friendly_name: name, created_at: "2026-12-01T10:00:00Z" });
const IDS = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];

const html = async (locale: "es" | "en", searchParams: { enrolled?: string; removed?: string } = {}) => {
  mocks.locale = locale;
  const tree = (await TwoFactorPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(searchParams) })) as ReactElement | null;
  if (tree === null) return "";
  return renderToString(createElement(NextIntlClientProvider, { locale, messages: locale === "es" ? es : en, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: tree })).replace(/<!-- -->/g, "");
};

beforeEach(() => {
  mocks.redirect.mockReset();
  mocks.user = { id: "u1", factors: [] };
  mocks.role = { data: { role: "user" } };
});

describe("the second factor page", () => {
  it("sends a request with no session to login and draws nothing", async () => {
    mocks.user = null;
    expect(await html("en")).toBe("");
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
  });

  it.each(["en", "es"] as const)("offers an athlete with no factor to add one, says it is off, and does not say it is required (%s)", async (locale) => {
    const messages = locale === "es" ? es : en;
    const page = await html(locale);
    expect(page).toContain(messages.TwoFactor.statusOff);
    expect(page).toContain(messages.TwoFactor.addTitle);
    expect(page).not.toContain(messages.TwoFactor.required);
  });

  it("tells a coach or an admin with no factor that the role needs one", async () => {
    for (const role of ["coach", "admin"]) {
      mocks.role = { data: { role } };
      expect(await html("en"), role).toContain(en.TwoFactor.required);
    }
  });

  it("lists each factor with its name and date, a removal for each one, and a backup hint for a single factor", async () => {
    mocks.user = { id: "u1", factors: [factor(IDS[0]!, "Home phone"), { id: IDS[1], factor_type: "totp", status: "unverified", friendly_name: "Half done" }] };
    const page = await html("en");
    expect(page).toContain("Home phone");
    expect(page).not.toContain("Half done");
    expect(page).toContain("Added December 1, 2026");
    expect(page).toContain(en.TwoFactor.backupHint);
    expect(page.match(new RegExp(`name="factorId" value="${IDS[0]}"`, "g"))).toHaveLength(1);
  });

  it("does not offer a fourth factor, and has no backup hint with two", async () => {
    mocks.user = { id: "u1", factors: IDS.map((id, i) => factor(id, `Phone ${i}`)) };
    const page = await html("en");
    expect(page).not.toContain(en.TwoFactor.addTitle);
    expect(page).not.toContain(en.TwoFactor.backupHint);
  });

  it("says a coach with a factor has it on, and shows the result messages from the address", async () => {
    mocks.role = { data: { role: "coach" } };
    mocks.user = { id: "u1", factors: [factor(IDS[0]!, "Phone")] };
    const page = await html("en", { enrolled: "1" });
    expect(page).toContain(en.TwoFactor.requiredOn);
    expect(page).toContain(en.TwoFactor.enrolled);
    expect(await html("en", { removed: "1" })).toContain(en.TwoFactor.removed);
  });

  it("draws no secret and no QR: those only exist in the answer of the action", async () => {
    mocks.user = { id: "u1", factors: [factor(IDS[0]!, "Phone")] };
    const page = await html("en");
    expect(page).not.toMatch(/<img|<code|data:image/);
  });
});
