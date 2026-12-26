import { describe, expect, it } from "vitest";
import {
  attemptGateSchema,
  AUTH_THROTTLE_ACTIONS,
  authThrottleSecretSchema,
  credentialsSchema,
  currentPasswordSchema,
  emailChangeSchema,
  isRecoveryAmr,
  newPasswordSchema,
  RECOVERY_WINDOW_SECONDS,
  resetRequestSchema,
  safeRedirectPath,
  signInSchema,
} from "./auth";
import { utf8ByteLength } from "./password-policy";

/** 72 ASCII characters that are not a pattern, a sequence or a known guess. */
const LONG_72 = "kqzvwxjmbtrghdpnfclsyoeuaikqzvwxjmbtrghdpnfclsyoeuaikqzvwxjmbtrghdpnfclsyo".slice(0, 72);
const ACCENTS = Array.from("áéíóúñüàèìòùâêîôûäëïöü").join("");

describe("credentialsSchema", () => {
  it("accepts a valid email and a long enough password", () => {
    const parsed = credentialsSchema.parse({ email: "  Alice@Example.COM ", password: "a-long-password" });
    expect(parsed.email).toBe("alice@example.com");
  });

  it("rejects short and very long passwords", () => {
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: "12345678901234" }).success).toBe(false);
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: LONG_72 + "x" }).success).toBe(false);
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: LONG_72 }).success).toBe(true);
  });

  it("counts bytes, not characters, because bcrypt stops after 72 bytes", () => {
    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("é")).toBe(2);
    expect(utf8ByteLength("€")).toBe(3);
    expect(utf8ByteLength("😀")).toBe(4);
    // 37 characters, 74 bytes
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: ACCENTS + ACCENTS.slice(0, 15) }).success).toBe(false);
    // 36 characters, 72 bytes
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: ACCENTS + ACCENTS.slice(0, 14) }).success).toBe(true);
  });

  it("rejects invalid emails and missing fields", () => {
    for (const email of ["", "alice", "alice@", "@example.com", "a b@example.com"]) {
      expect(credentialsSchema.safeParse({ email, password: "a-long-password" }).success, email).toBe(false);
    }
    expect(credentialsSchema.safeParse({}).success).toBe(false);
    expect(credentialsSchema.safeParse({ email: null, password: null }).success).toBe(false);
  });

  it("does not trim the password, spaces can be part of it", () => {
    const parsed = credentialsSchema.parse({ email: "a@b.co", password: "  spaced password  " });
    expect(parsed.password).toBe("  spaced password  ");
  });
});

describe("safeRedirectPath", () => {
  const fallback = "/es/app";

  it("keeps paths that stay on this site", () => {
    expect(safeRedirectPath("/es/app", fallback)).toBe("/es/app");
    expect(safeRedirectPath("/en/app?tab=1#top", fallback)).toBe("/en/app?tab=1#top");
  });

  it("rejects anything that could leave the site", () => {
    const attacks = [
      "https://evil.example",
      "http://evil.example/es/app",
      "//evil.example",
      "///evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "/\\/evil.example",
      "javascript:alert(1)",
      "evil.example",
      "",
      "/es/app\r\nSet-Cookie: x=1",
      "/es/app\u0000",
      "/\tevil.example",
    ];
    for (const attack of attacks) {
      expect(safeRedirectPath(attack, fallback), JSON.stringify(attack)).toBe(fallback);
    }
  });

  it("falls back for values that are not strings", () => {
    for (const value of [undefined, null, 42, {}, ["/es/app"]]) {
      expect(safeRedirectPath(value, fallback)).toBe(fallback);
    }
  });
});

describe("signInSchema", () => {
  it("lets an older short password through, the policy is for new passwords only", () => {
    expect(signInSchema.safeParse({ email: "a@b.co", password: "short" }).success).toBe(true);
    expect(signInSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
    expect(signInSchema.safeParse({ email: "a@b.co", password: "x".repeat(73) }).success).toBe(false);
  });
});

describe("password reset and email change", () => {
  it("accepts a valid email for a reset and normalizes it", () => {
    expect(resetRequestSchema.parse({ email: "  Alice@Example.COM " })).toEqual({ email: "alice@example.com" });
    expect(resetRequestSchema.safeParse({ email: "nope" }).success).toBe(false);
  });

  it("needs the same new password twice and the rules of every password", () => {
    expect(newPasswordSchema.safeParse({ password: "a-long-password", confirm: "a-long-password" }).success).toBe(true);
    expect(newPasswordSchema.safeParse({ password: "a-long-password", confirm: "a-long-passwore" }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: "short", confirm: "short" }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: ACCENTS + ACCENTS.slice(0, 15), confirm: ACCENTS + ACCENTS.slice(0, 15) }).success).toBe(false);
  });

  it("validates the new email like any other email", () => {
    expect(emailChangeSchema.safeParse({ email: "new@example.com" }).success).toBe(true);
    expect(emailChangeSchema.safeParse({ email: "" }).success).toBe(false);
  });
});

describe("current password and recovery sessions", () => {
  it("accepts a short current password but not an empty or a huge one", () => {
    expect(currentPasswordSchema.safeParse("short").success).toBe(true);
    expect(currentPasswordSchema.safeParse("").success).toBe(false);
    expect(currentPasswordSchema.safeParse("x".repeat(73)).success).toBe(false);
    expect(currentPasswordSchema.safeParse("é".repeat(37)).success).toBe(false);
    expect(currentPasswordSchema.safeParse(null).success).toBe(false);
  });

  it("reads the answer of the attempt counter strictly", () => {
    expect(attemptGateSchema.safeParse([{ allowed: true, retry_after_seconds: 0 }]).success).toBe(true);
    const bad: unknown[] = [
      [],
      null,
      [{ allowed: "yes", retry_after_seconds: 0 }],
      [{ allowed: true, retry_after_seconds: -1 }],
      [{ allowed: true }],
      [{ allowed: true, retry_after_seconds: 0 }, { allowed: true, retry_after_seconds: 0 }],
    ];
    for (const value of bad) expect(attemptGateSchema.safeParse(value).success, JSON.stringify(value)).toBe(false);
  });

  const now = 1_800_000_000;
  it("recognizes a recent recovery entry", () => {
    expect(isRecoveryAmr([{ method: "recovery", timestamp: now - 10 }], now)).toBe(true);
    expect(isRecoveryAmr([{ method: "password", timestamp: now - 90 }, { method: "recovery", timestamp: now - 10 }], now)).toBe(true);
    expect(isRecoveryAmr([{ method: "recovery", timestamp: now - RECOVERY_WINDOW_SECONDS }], now)).toBe(true);
  });

  it("treats everything else as a normal session, it fails closed", () => {
    const bad: unknown[] = [
      undefined,
      null,
      "recovery",
      {},
      [],
      ["recovery"],
      [{ method: "password", timestamp: now }],
      [{ method: "otp", timestamp: now }],
      [{ method: "Recovery", timestamp: now }],
      [{ method: "recovery" }],
      [{ method: "recovery", timestamp: "1800000000" }],
      [{ method: "recovery", timestamp: Number.NaN }],
      [{ method: "recovery", timestamp: Number.POSITIVE_INFINITY }],
      [{ method: "recovery", timestamp: now - RECOVERY_WINDOW_SECONDS - 1 }],
      [{ method: "recovery", timestamp: now + 3600 }],
      [null, 7, "x"],
    ];
    for (const amr of bad) expect(isRecoveryAmr(amr, now), JSON.stringify(amr)).toBe(false);
  });
});

describe("attempt limit settings", () => {
  it("names the two flows the database accepts", () => {
    expect([...AUTH_THROTTLE_ACTIONS]).toEqual(["sign_in", "recovery"]);
  });

  it("asks for a secret of at least 32 characters", () => {
    expect(authThrottleSecretSchema.safeParse("a".repeat(32)).success).toBe(true);
    for (const bad of [undefined, "", "a".repeat(31), "a".repeat(257), 42]) expect(authThrottleSecretSchema.safeParse(bad).success, String(bad)).toBe(false);
  });
});
