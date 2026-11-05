import { describe, expect, it } from "vitest";
import { credentialsSchema, emailChangeSchema, newPasswordSchema, resetRequestSchema, safeRedirectPath, utf8ByteLength } from "./auth";

describe("credentialsSchema", () => {
  it("accepts a valid email and a long enough password", () => {
    const parsed = credentialsSchema.parse({ email: "  Alice@Example.COM ", password: "a-long-password" });
    expect(parsed.email).toBe("alice@example.com");
  });

  it("rejects short and very long passwords", () => {
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: "123456789" }).success).toBe(false);
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: "x".repeat(73) }).success).toBe(false);
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: "x".repeat(72) }).success).toBe(true);
  });

  it("counts bytes, not characters, because bcrypt stops after 72 bytes", () => {
    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("é")).toBe(2);
    expect(utf8ByteLength("€")).toBe(3);
    expect(utf8ByteLength("😀")).toBe(4);
    // 40 characters, 80 bytes
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: "é".repeat(40) }).success).toBe(false);
    // 36 characters, 72 bytes
    expect(credentialsSchema.safeParse({ email: "a@b.co", password: "é".repeat(36) }).success).toBe(true);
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

describe("password reset and email change", () => {
  it("accepts a valid email for a reset and normalizes it", () => {
    expect(resetRequestSchema.parse({ email: "  Alice@Example.COM " })).toEqual({ email: "alice@example.com" });
    expect(resetRequestSchema.safeParse({ email: "nope" }).success).toBe(false);
  });

  it("needs the same new password twice and the rules of every password", () => {
    expect(newPasswordSchema.safeParse({ password: "a-long-password", confirm: "a-long-password" }).success).toBe(true);
    expect(newPasswordSchema.safeParse({ password: "a-long-password", confirm: "a-long-passwore" }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: "short", confirm: "short" }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: "é".repeat(37), confirm: "é".repeat(37) }).success).toBe(false);
  });

  it("validates the new email like any other email", () => {
    expect(emailChangeSchema.safeParse({ email: "new@example.com" }).success).toBe(true);
    expect(emailChangeSchema.safeParse({ email: "" }).success).toBe(false);
  });
});
