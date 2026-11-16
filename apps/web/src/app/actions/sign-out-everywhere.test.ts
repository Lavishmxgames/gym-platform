import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ assertConsent: vi.fn(), getUser: vi.fn(), signOut: vi.fn(), createClient: vi.fn(), redirect: vi.fn() }));

vi.mock("@/lib/consent-gate", () => ({ assertConsent: mocks.assertConsent }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    mocks.createClient();
    return { auth: { getUser: mocks.getUser, signOut: mocks.signOut } };
  },
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));

import { signOutEverywhereAction } from "./sign-out-everywhere";

const { assertConsent, getUser, signOut, createClient, redirect } = mocks;
const run = () => signOutEverywhereAction();

beforeEach(() => {
  for (const mock of [assertConsent, getUser, signOut, createClient, redirect]) mock.mockReset();
  assertConsent.mockResolvedValue(null);
  getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  signOut.mockResolvedValue({ error: null });
});

describe("sign out on all devices", () => {
  it("closes every session with the global scope and goes to login with the language kept", async () => {
    expect(await run()).toEqual({});
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: "global" });
    expect(redirect).toHaveBeenCalledWith({ href: { pathname: "/login", query: { signedout: "all" } }, locale: "es" });
  });

  it.each(["consent_required", "unavailable"] as const)("refuses on %s before it touches Supabase", async (refusal) => {
    assertConsent.mockResolvedValue(refusal);
    expect(await run()).toEqual({ error: refusal });
    expect(createClient).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("checks the consent before the session", async () => {
    const order: string[] = [];
    assertConsent.mockImplementation(async () => {
      order.push("consent");
      return null;
    });
    getUser.mockImplementation(async () => {
      order.push("session");
      return { data: { user: { id: "user-1" } }, error: null };
    });
    await run();
    expect(order).toEqual(["consent", "session"]);
  });

  it.each([
    ["no user and no error", { data: { user: null }, error: null }],
    ["AuthSessionMissingError", { data: { user: null }, error: { name: "AuthSessionMissingError", message: "Auth session missing!" } }],
    ["a 401", { data: { user: null }, error: { status: 401, message: "invalid JWT" } }],
    ["a 403", { data: { user: null }, error: { status: 403, message: "forbidden" } }],
  ])("sends a person whose session is really missing (%s) to login and closes nothing", async (_name, answer) => {
    getUser.mockResolvedValue(answer);
    expect(await run()).toEqual({});
    expect(signOut).not.toHaveBeenCalled();
    expect(redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
  });

  it.each([
    ["a 500", { data: { user: null }, error: { status: 500, message: "boom" } }, "failed"],
    ["a 429", { data: { user: null }, error: { status: 429, message: "slow down" } }, "rate_limited"],
    ["an error with no status", { data: { user: null }, error: { name: "AuthRetryableFetchError", message: "fetch failed" } }, "failed"],
  ])("does not take %s for a missing session: it answers an error, closes nothing and does not redirect", async (_name, answer, expected) => {
    getUser.mockResolvedValue(answer);
    expect(await run()).toEqual({ error: expected });
    expect(signOut).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("answers failed, without a redirect, when getUser throws", async () => {
    getUser.mockRejectedValue(new Error("connection reset"));
    expect(await run()).toEqual({ error: "failed" });
    expect(signOut).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("never reports a failure as done: it answers an error and does not redirect", async () => {
    signOut.mockResolvedValue({ error: { status: 500, message: "boom" } });
    expect(await run()).toEqual({ error: "failed" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("answers rate_limited on a 429", async () => {
    signOut.mockResolvedValue({ error: { status: 429 } });
    expect(await run()).toEqual({ error: "rate_limited" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("treats a call that dies without an answer as failed", async () => {
    signOut.mockRejectedValue(new Error("connection reset"));
    expect(await run()).toEqual({ error: "failed" });
    expect(redirect).not.toHaveBeenCalled();
  });
});
