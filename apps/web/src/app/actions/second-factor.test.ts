import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), challengeAndVerify: vi.fn(), redirect: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser, mfa: { challengeAndVerify: mocks.challengeAndVerify } } }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));

import { verifySecondFactorAction } from "./second-factor";

const FACTOR = "11111111-1111-4111-8111-111111111111";
const OTHER_FACTOR = "22222222-2222-4222-8222-222222222222";
const user = { id: "u1", factors: [{ id: FACTOR, factor_type: "totp", status: "verified" }, { id: OTHER_FACTOR, factor_type: "totp", status: "unverified" }] };
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const run = (fields: Record<string, string>) => verifySecondFactorAction({}, form(fields));

beforeEach(() => {
  for (const mock of [mocks.getUser, mocks.challengeAndVerify, mocks.redirect]) mock.mockReset();
  mocks.getUser.mockResolvedValue({ data: { user }, error: null });
  mocks.challengeAndVerify.mockResolvedValue({ data: {}, error: null });
});

describe("the code after the password", () => {
  it("verifies the code of the first verified factor and goes to the app", async () => {
    expect(await run({ code: "123 456" })).toEqual({});
    expect(mocks.challengeAndVerify).toHaveBeenCalledWith({ factorId: FACTOR, code: "123456" });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app", locale: "es" });
  });

  it("goes back to the page it came from, only inside the app", async () => {
    await run({ code: "123456", next: "/es/app/account?reset=1" });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/account?reset=1", locale: "es" });
    mocks.redirect.mockReset();
    await run({ code: "123456", next: "https://evil.example" });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app", locale: "es" });
  });

  it("sends a request with no session to login before it reads anything", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthSessionMissingError" } });
    expect(await run({ code: "123456" })).toEqual({ error: "session_expired" });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("answers unavailable, with no redirect, when Supabase cannot be reached for the session", async () => {
    mocks.getUser.mockRejectedValue(new Error("network"));
    expect(await run({ code: "123456" })).toEqual({ error: "unavailable" });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it.each(["", "12345", "1234567", "abcdef", "12345a", "' OR 1=1"])("refuses the code %j before it reaches Supabase", async (code) => {
    expect(await run({ code })).toEqual({ error: "invalid_input" });
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it.each(["not-a-uuid", "' OR '1'='1", "../../etc/passwd", "x".repeat(5000), OTHER_FACTOR, "33333333-3333-4333-8333-333333333333"])("never sends the factor id %j: it is not a verified factor of this person", async (factorId) => {
    expect(await run({ code: "123456", factorId })).toEqual({ error: "invalid_input" });
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("accepts the id of one of the own verified factors", async () => {
    await run({ code: "123456", factorId: FACTOR });
    expect(mocks.challengeAndVerify).toHaveBeenCalledWith({ factorId: FACTOR, code: "123456" });
  });

  it("has nothing to prove for a person with no verified factor", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "u1", factors: [] } }, error: null });
    expect(await run({ code: "123456" })).toEqual({ error: "invalid_input" });
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
  });

  it.each([
    ["a wrong code", { status: 400, code: "mfa_verification_failed" }, "invalid_code"],
    ["an expired challenge", { status: 422, code: "mfa_challenge_expired" }, "invalid_code"],
    ["too many tries", { status: 429 }, "rate_limited"],
    ["an outage", { status: 503 }, "unavailable"],
    ["no answer", {}, "unavailable"],
    ["a refused token", { status: 401 }, "unavailable"],
  ])("answers a fixed code for %s and does not redirect", async (_name, failure, expected) => {
    mocks.challengeAndVerify.mockResolvedValue({ data: null, error: { ...failure, message: "factor 11111111 secret detail" } });
    const result = await run({ code: "123456" });
    expect(result).toEqual({ error: expected });
    expect(JSON.stringify(result)).not.toMatch(/secret|11111111/);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("answers unavailable when the call throws", async () => {
    mocks.challengeAndVerify.mockRejectedValue(new Error("network"));
    expect(await run({ code: "123456" })).toEqual({ error: "unavailable" });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
