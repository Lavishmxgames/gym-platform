import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  state: {} as { assurance?: { aal: string | null; verifiedFactors: number } },
  role: { data: { role: "coach" } as unknown, error: null as unknown },
  user: { id: "u1" } as { id: string } | null,
  redirect: vi.fn(),
}));

vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));
vi.mock("@/lib/shell-person", () => ({ loadShellState: async () => mocks.state }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: mocks.user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => mocks.role }) }) }),
  }),
}));

import { requireSecondFactor, SecondFactorUnreadableError } from "./require-second-factor";

beforeEach(() => {
  mocks.redirect.mockReset();
  mocks.state = { assurance: { aal: "aal2", verifiedFactors: 1 } };
  mocks.role = { data: { role: "coach" }, error: null };
  mocks.user = { id: "u1" };
});

describe("the gate of a coach or admin screen", () => {
  it("lets a coach with a verified factor and aal2 through", async () => {
    await expect(requireSecondFactor("es", "/es/app/coach")).resolves.toBeUndefined();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it.each(["coach", "admin"])("sends a %s with no factor to My account and does not go on", async (role) => {
    mocks.role = { data: { role }, error: null };
    mocks.state = { assurance: { aal: "aal1", verifiedFactors: 0 } };
    await expect(requireSecondFactor("es", "/es/app/coach")).rejects.toBeInstanceOf(SecondFactorUnreadableError);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/account/two-factor", locale: "es" });
  });

  it("sends a person with a factor at aal1 to the code, with the way back", async () => {
    mocks.state = { assurance: { aal: "aal1", verifiedFactors: 1 } };
    await expect(requireSecondFactor("es", "/es/app/coach")).rejects.toBeInstanceOf(SecondFactorUnreadableError);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: { pathname: "/second-factor", query: { next: "/app/coach" } }, locale: "es" });
  });

  it("fails closed for a coach whose level is not aal2, even if nothing else matched", async () => {
    mocks.state = { assurance: { aal: "aal1", verifiedFactors: 0 } };
    mocks.role = { data: { role: "coach" }, error: null };
    await expect(requireSecondFactor("es", "/app")).rejects.toBeInstanceOf(SecondFactorUnreadableError);
  });

  it.each([
    ["no state", () => (mocks.state = {})],
    ["an unknown level", () => (mocks.state = { assurance: { aal: null, verifiedFactors: 1 } })],
    ["no user", () => (mocks.user = null)],
    ["a profile that cannot be read", () => (mocks.role = { data: null, error: { message: "x" } })],
    ["a role nobody expected", () => (mocks.role = { data: { role: "root" }, error: null })],
  ])("throws on %s and redirects nowhere", async (_name, arrange) => {
    arrange();
    await expect(requireSecondFactor("es", "/app")).rejects.toBeInstanceOf(SecondFactorUnreadableError);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("does not ask an athlete for anything it does not have", async () => {
    mocks.role = { data: { role: "user" }, error: null };
    mocks.state = { assurance: { aal: "aal1", verifiedFactors: 0 } };
    await expect(requireSecondFactor("es", "/app")).resolves.toBeUndefined();
  });
});
