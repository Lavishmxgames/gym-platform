import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  assertConsent: vi.fn(),
  getUser: vi.fn(),
  getClaims: vi.fn(),
  enroll: vi.fn(),
  unenroll: vi.fn(),
  challengeAndVerify: vi.fn(),
  role: { data: { role: "user" } as unknown, error: null as unknown },
  redirect: vi.fn(),
}));

vi.mock("@/lib/consent-gate", () => ({ assertConsent: mocks.assertConsent }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser, getClaims: mocks.getClaims, mfa: { enroll: mocks.enroll, unenroll: mocks.unenroll, challengeAndVerify: mocks.challengeAndVerify } },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => mocks.role }) }) }),
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));

import { confirmEnrollmentAction, removeFactorAction, startEnrollmentAction } from "./two-factor";

const VERIFIED = "11111111-1111-4111-8111-111111111111";
const VERIFIED_2 = "44444444-4444-4444-8444-444444444444";
const PENDING = "22222222-2222-4222-8222-222222222222";
const FOREIGN = "33333333-3333-4333-8333-333333333333";
const factor = (id: string, status: string) => ({ id, factor_type: "totp", status });
const people = (factors: object[]) => ({ data: { user: { id: "u1", factors } }, error: null });
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const level = (aal: string) => mocks.getClaims.mockResolvedValue({ data: { claims: { aal } }, error: null });

beforeEach(() => {
  for (const mock of [mocks.assertConsent, mocks.getUser, mocks.getClaims, mocks.enroll, mocks.unenroll, mocks.challengeAndVerify, mocks.redirect]) mock.mockReset();
  mocks.assertConsent.mockResolvedValue(null);
  mocks.getUser.mockResolvedValue(people([]));
  level("aal1");
  mocks.role = { data: { role: "user" }, error: null };
  mocks.enroll.mockResolvedValue({ data: { id: PENDING, type: "totp", totp: { qr_code: "data:image/svg+xml;utf-8,<svg></svg>", secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://x" } }, error: null });
  mocks.unenroll.mockResolvedValue({ data: { id: PENDING }, error: null });
  mocks.challengeAndVerify.mockResolvedValue({ data: {}, error: null });
});

describe("start of the enrollment", () => {
  it("asks Supabase for a TOTP factor of the session user and returns the QR and the secret to scan", async () => {
    const result = await startEnrollmentAction({}, form({ label: "  My phone " }));
    expect(mocks.enroll).toHaveBeenCalledWith({ factorType: "totp", friendlyName: "My phone" });
    expect(result).toEqual({ step: "scan", factorId: PENDING, qr: "data:image/svg+xml;utf-8,<svg></svg>", secret: "JBSWY3DPEHPK3PXP" });
  });

  it("names the factor with a number when the person gave no name, and removes only the own abandoned attempts first", async () => {
    mocks.getUser.mockResolvedValue(people([factor(VERIFIED, "verified"), factor("55555555-5555-4555-8555-555555555555", "unverified")]));
    level("aal2");
    await startEnrollmentAction({}, form({}));
    expect(mocks.unenroll).toHaveBeenCalledTimes(1);
    expect(mocks.unenroll).toHaveBeenCalledWith({ factorId: "55555555-5555-4555-8555-555555555555" });
    expect(mocks.enroll).toHaveBeenCalledWith({ factorType: "totp", friendlyName: "Authenticator 2" });
  });

  it("does not let a password only session add a factor when one is already verified", async () => {
    mocks.getUser.mockResolvedValue(people([factor(VERIFIED, "verified")]));
    level("aal1");
    expect(await startEnrollmentAction({}, form({}))).toEqual({ error: "needs_second_factor" });
    expect(mocks.enroll).not.toHaveBeenCalled();
    expect(mocks.unenroll).not.toHaveBeenCalled();
  });

  it("refuses the fourth verified factor", async () => {
    mocks.getUser.mockResolvedValue(people([factor(VERIFIED, "verified"), factor(VERIFIED_2, "verified"), factor(FOREIGN, "verified")]));
    level("aal2");
    expect(await startEnrollmentAction({}, form({}))).toEqual({ error: "too_many" });
    expect(mocks.enroll).not.toHaveBeenCalled();
  });

  it("refuses a name that is too long or has a control character, and stops on the consent first", async () => {
    expect(await startEnrollmentAction({}, form({ label: "x".repeat(33) }))).toEqual({ error: "invalid_input" });
    expect(await startEnrollmentAction({}, form({ label: "a\u0000b" }))).toEqual({ error: "invalid_input" });
    mocks.assertConsent.mockResolvedValue("consent_required");
    expect(await startEnrollmentAction({}, form({}))).toEqual({ error: "consent_required" });
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it("sends a request with no session to login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthSessionMissingError" } });
    await startEnrollmentAction({}, form({}));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.enroll).not.toHaveBeenCalled();
  });

  it("answers a fixed code on a name conflict, an outage and a throw, and no detail", async () => {
    mocks.enroll.mockResolvedValue({ data: null, error: { status: 422, code: "mfa_factor_name_conflict", message: "JBSWY3DPEHPK3PXP detail" } });
    expect(await startEnrollmentAction({}, form({ label: "Phone" }))).toEqual({ error: "name_taken" });
    mocks.enroll.mockResolvedValue({ data: null, error: { status: 503, message: "detail" } });
    expect(await startEnrollmentAction({}, form({}))).toEqual({ error: "unavailable" });
    mocks.enroll.mockRejectedValue(new Error("network"));
    expect(await startEnrollmentAction({}, form({}))).toEqual({ error: "unavailable" });
  });

  it("drops a QR that is not an SVG but still gives the text secret", async () => {
    mocks.enroll.mockResolvedValue({ data: { id: PENDING, type: "totp", totp: { qr_code: "javascript:alert(1)", secret: "ABC", uri: "x" } }, error: null });
    expect(await startEnrollmentAction({}, form({}))).toMatchObject({ step: "scan", qr: null, secret: "ABC" });
  });
});

describe("confirming the first code", () => {
  beforeEach(() => mocks.getUser.mockResolvedValue(people([factor(PENDING, "unverified")])));

  it("verifies an unverified factor of this person and goes back to the page", async () => {
    expect(await confirmEnrollmentAction({}, form({ factorId: PENDING, code: "123 456" }))).toEqual({});
    expect(mocks.challengeAndVerify).toHaveBeenCalledWith({ factorId: PENDING, code: "123456" });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: { pathname: "/app/account/two-factor", query: { enrolled: "1" } }, locale: "es" });
  });

  it.each(["not-a-uuid", "' OR '1'='1", "../../etc/passwd", "x".repeat(5000), FOREIGN, VERIFIED])("never sends the id %j: it is not an unverified factor of this person", async (factorId) => {
    expect(await confirmEnrollmentAction({}, form({ factorId, code: "123456" }))).toEqual({ error: "invalid_input" });
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
  });

  it.each(["", "12345", "abcdef"])("refuses the code %j", async (code) => {
    expect(await confirmEnrollmentAction({}, form({ factorId: PENDING, code }))).toEqual({ error: "invalid_input" });
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("keeps the step open with a fixed code for a wrong code, too many tries and an outage", async () => {
    mocks.challengeAndVerify.mockResolvedValue({ data: null, error: { status: 400, message: "detail" } });
    expect(await confirmEnrollmentAction({}, form({ factorId: PENDING, code: "123456" }))).toEqual({ error: "invalid_code" });
    mocks.challengeAndVerify.mockResolvedValue({ data: null, error: { status: 429 } });
    expect(await confirmEnrollmentAction({}, form({ factorId: PENDING, code: "123456" }))).toEqual({ error: "rate_limited" });
    mocks.challengeAndVerify.mockResolvedValue({ data: null, error: { status: 500 } });
    expect(await confirmEnrollmentAction({}, form({ factorId: PENDING, code: "123456" }))).toEqual({ error: "unavailable" });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

describe("removing a factor", () => {
  it("removes a verified factor at aal2 and goes back to the page", async () => {
    mocks.getUser.mockResolvedValue(people([factor(VERIFIED, "verified"), factor(VERIFIED_2, "verified")]));
    level("aal2");
    expect(await removeFactorAction({}, form({ factorId: VERIFIED }))).toEqual({});
    expect(mocks.unenroll).toHaveBeenCalledWith({ factorId: VERIFIED });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: { pathname: "/app/account/two-factor", query: { removed: "1" } }, locale: "es" });
  });

  it("refuses to remove a verified factor with a password only session", async () => {
    mocks.getUser.mockResolvedValue(people([factor(VERIFIED, "verified"), factor(VERIFIED_2, "verified")]));
    level("aal1");
    expect(await removeFactorAction({}, form({ factorId: VERIFIED }))).toEqual({ error: "needs_second_factor" });
    expect(mocks.unenroll).not.toHaveBeenCalled();
  });

  it.each(["coach", "admin"])("keeps the last factor of a %s: the new phone goes first", async (role) => {
    mocks.getUser.mockResolvedValue(people([factor(VERIFIED, "verified")]));
    level("aal2");
    mocks.role = { data: { role }, error: null };
    expect(await removeFactorAction({}, form({ factorId: VERIFIED }))).toEqual({ error: "keep_one" });
    expect(mocks.unenroll).not.toHaveBeenCalled();
  });

  it("keeps the last factor when the role cannot be read (fails closed)", async () => {
    mocks.getUser.mockResolvedValue(people([factor(VERIFIED, "verified")]));
    level("aal2");
    mocks.role = { data: null, error: { message: "x" } };
    expect(await removeFactorAction({}, form({ factorId: VERIFIED }))).toEqual({ error: "keep_one" });
  });

  it("lets an athlete remove the only factor, at aal2", async () => {
    mocks.getUser.mockResolvedValue(people([factor(VERIFIED, "verified")]));
    level("aal2");
    expect(await removeFactorAction({}, form({ factorId: VERIFIED }))).toEqual({});
    expect(mocks.unenroll).toHaveBeenCalledTimes(1);
  });

  it("lets anyone clear an unfinished attempt at aal1", async () => {
    mocks.getUser.mockResolvedValue(people([factor(PENDING, "unverified")]));
    expect(await removeFactorAction({}, form({ factorId: PENDING }))).toEqual({});
    expect(mocks.unenroll).toHaveBeenCalledWith({ factorId: PENDING });
  });

  it.each(["not-a-uuid", "' OR '1'='1", "../../etc/passwd", "x".repeat(5000), FOREIGN, ""])("never sends the id %j: it is not a factor of this person", async (factorId) => {
    mocks.getUser.mockResolvedValue(people([factor(VERIFIED, "verified")]));
    level("aal2");
    expect(await removeFactorAction({}, form({ factorId }))).toEqual({ error: "invalid_input" });
    expect(mocks.unenroll).not.toHaveBeenCalled();
  });

  it("answers a fixed code on a failure", async () => {
    mocks.getUser.mockResolvedValue(people([factor(PENDING, "unverified")]));
    mocks.unenroll.mockResolvedValue({ data: null, error: { status: 429, message: "detail" } });
    expect(await removeFactorAction({}, form({ factorId: PENDING }))).toEqual({ error: "rate_limited" });
    mocks.unenroll.mockResolvedValue({ data: null, error: { status: 500 } });
    expect(await removeFactorAction({}, form({ factorId: PENDING }))).toEqual({ error: "unavailable" });
    mocks.unenroll.mockRejectedValue(new Error("network"));
    expect(await removeFactorAction({}, form({ factorId: PENDING }))).toEqual({ error: "unavailable" });
  });
});
