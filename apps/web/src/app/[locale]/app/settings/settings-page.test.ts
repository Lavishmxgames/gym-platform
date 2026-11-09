import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));

import SettingsPage from "./page";

const visit = (locale: string, search: { saved?: string } = {}) => SettingsPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(search) });

beforeEach(() => mocks.redirect.mockReset());

describe("the old settings route", () => {
  it("redirects to My account in the same language", async () => {
    await visit("es");
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/account", locale: "es" });
    mocks.redirect.mockReset();
    await visit("en");
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/account", locale: "en" });
  });

  it("keeps the saved flag of an older save and nothing else", async () => {
    await visit("en", { saved: "1" });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/account?saved=1", locale: "en" });
    mocks.redirect.mockReset();
    await visit("en", { saved: "<script>" });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/account", locale: "en" });
  });
});
