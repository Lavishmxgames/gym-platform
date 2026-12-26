import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "u1", factors: [{ id: "f1", factor_type: "totp", status: "verified" }] } as { id: string; factors: object[] } | null,
  aal: "aal1" as string | null,
  redirect: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: mocks.user }, error: mocks.user ? null : { message: "no session" } }),
      getClaims: async () => ({ data: { claims: { aal: mocks.aal } }, error: null }),
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/components/access-layout", () => ({ AccessLayout: "access-layout" }));
vi.mock("@/components/second-factor-form", () => ({ SecondFactorForm: "second-factor-form" }));

import SecondFactorPage from "./page";

const run = (next?: string) => SecondFactorPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve(next === undefined ? {} : { next }) }) as Promise<{ type: unknown; props: { children: { props: { next: string } } } } | null>;

beforeEach(() => {
  mocks.redirect.mockReset();
  mocks.user = { id: "u1", factors: [{ id: "f1", factor_type: "totp", status: "verified" }] };
  mocks.aal = "aal1";
});

describe("the code page", () => {
  it("draws the form for a person with a factor at aal1, with a safe way back", async () => {
    const tree = await run("/es/app/account");
    expect(tree?.type).toBe("access-layout");
    expect(tree?.props.children.props.next).toBe("/app/account");
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect((await run("https://evil.example"))?.props.children.props.next).toBe("/app");
  });

  it("sends a request with no session to login", async () => {
    mocks.user = null;
    expect(await run()).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
  });

  it("sends a person who has nothing to prove, or who already did, on to the app", async () => {
    mocks.user = { id: "u1", factors: [] };
    expect(await run("/app/log")).toBeNull();
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/log", locale: "es" });
    mocks.user = { id: "u1", factors: [{ id: "f1", factor_type: "totp", status: "verified" }] };
    mocks.aal = "aal2";
    expect(await run()).toBeNull();
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app", locale: "es" });
  });
});
