import { describe, expect, it } from "vitest";
import { base32, ASSURANCE_CODE, isAssuranceRefusal, isPrivilegedKey, judge, jwtRole, totpFromKey, usableSecret } from "../scripts/mfa-gate.mjs";

// The helpers of the gate B1 script. A false PASS would make the second factor look safe, so the code maker is pinned with the vectors of
// RFC 6238 (Appendix B, 8 digits, the key is the ASCII text of the RFC for each hash) and the judge never says PASS for anything but the refusal.

const ascii = (text: string) => Buffer.from(text, "ascii");
const VECTORS: [number, string][] = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
];

describe("totp and base32", () => {
  it.each(VECTORS)("gives the RFC 6238 value for t=%i (SHA-1)", (seconds, expected) => {
    expect(totpFromKey(ascii("12345678901234567890"), seconds * 1000, { digits: 8 })).toBe(expected);
  });

  it("gives the SHA-256 and SHA-512 vectors, so the algorithm option is real", () => {
    expect(totpFromKey(ascii("12345678901234567890123456789012"), 59000, { digits: 8, algorithm: "sha256" })).toBe("46119246");
    expect(totpFromKey(ascii("1234567890123456789012345678901234567890123456789012345678901234"), 59000, { digits: 8, algorithm: "sha512" })).toBe("90693936");
  });

  it("decodes base32 like the RFC 4648 vectors, with or without padding and in any case", () => {
    expect(base32("MZXW6YTBOI======").toString("ascii")).toBe("foobar");
    expect(base32("mzxw6ytboi").toString("ascii")).toBe("foobar");
    expect(base32("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ").toString("ascii")).toBe("12345678901234567890");
  });

  it("refuses a character that is not base32 instead of making a wrong code", () => {
    expect(() => base32("MZXW1YTB")).toThrow();
  });

  it("makes six digits for a base32 secret", () => {
    expect(totpFromKey(base32("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"), 59000)).toBe("287082");
  });

  it("knows a usable secret", () => {
    expect(usableSecret("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")).toBe(true);
    for (const value of ["", "SHORT", "has space 0123456789abcd", null, 5, undefined]) expect(usableSecret(value)).toBe(false);
  });
});

describe("the judge", () => {
  it("says PASS only for 401 or 403 with the assurance level code", () => {
    for (const step of ["enroll", "challenge", "verify"] as const) {
      expect(judge(step, 401, ASSURANCE_CODE)).toBe("PASS");
      expect(judge(step, 403, ASSURANCE_CODE)).toBe("PASS");
    }
  });

  it.each([
    [429, "over_request_rate_limit"],
    [400, "mfa_factor_name_conflict"],
    [422, "too_many_enrolled_mfa_factors"],
    [400, "mfa_verification_failed"],
    [400, "otp_invalid"],
    [500, "unexpected_failure"],
    [503, "none"],
    [0, "none"],
    [401, "bad_jwt"],
    [403, "not_admin"],
    [400, ASSURANCE_CODE],
  ])("says INCONCLUSIVE for status %i with code %s, never PASS", (status, code) => {
    for (const step of ["enroll", "challenge", "verify"] as const) expect(judge(step, status, code)).toBe("INCONCLUSIVE");
  });

  it("says FAIL only for a verify that worked, and CONTINUE for an enroll or challenge that worked", () => {
    expect(judge("verify", 200, "none")).toBe("FAIL");
    expect(judge("enroll", 200, "none")).toBe("CONTINUE");
    expect(judge("challenge", 200, "none")).toBe("CONTINUE");
    expect(isAssuranceRefusal(200, ASSURANCE_CODE)).toBe(false);
  });
});

describe("keys", () => {
  const jwt = (role: string) => `x.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.y`;
  it("refuses a new style secret key and a legacy service_role JWT, and accepts an anon JWT and a publishable key", () => {
    expect(isPrivilegedKey("sb_secret_abc")).toBe(true);
    expect(isPrivilegedKey(jwt("service_role"))).toBe(true);
    expect(isPrivilegedKey(jwt("anon"))).toBe(false);
    expect(isPrivilegedKey("sb_publishable_abc")).toBe(false);
    expect(jwtRole("not a jwt")).toBeNull();
    expect(jwtRole(jwt("anon"))).toBe("anon");
  });
});
