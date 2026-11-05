import { describe, expect, it, vi } from "vitest";

// The home of the private area links to each screen once

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { email: "a@x.test" } } }) } }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn(), Link: "a" }));
vi.mock("@/app/actions/auth", () => ({ signOutAction: () => undefined }));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => undefined,
  getTranslations: async () => (key: string) => key,
}));

import PrivateHomePage from "./page";

describe("private home", () => {
  it("links to progress exactly once, and to every other screen once", async () => {
    const html = JSON.stringify(await PrivateHomePage({ params: Promise.resolve({ locale: "en" }) }));
    for (const href of ["/app/programs", "/app/log", "/app/progress", "/app/check-in", "/app/maxes", "/app/account", "/app/settings"]) {
      const count = html.split(`"href":"${href}"`).length - 1;
      expect(count, href).toBe(1);
    }
  });
});
