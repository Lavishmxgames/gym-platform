import { describe, expect, it } from "vitest";
import { CAPTCHA_TOKEN_MAX_LENGTH, captchaTokenSchema, turnstileSiteKeySchema } from "./captcha";

describe("captcha token", () => {
  it("accepts printable ASCII up to 2048 characters", () => {
    expect(captchaTokenSchema.safeParse("0.AbC-123_xyz.Q").success).toBe(true);
    expect(captchaTokenSchema.safeParse("a".repeat(CAPTCHA_TOKEN_MAX_LENGTH)).success).toBe(true);
  });

  it("rejects empty, too long, spaces, control characters, non ASCII and non strings", () => {
    const bad = ["", "a".repeat(CAPTCHA_TOKEN_MAX_LENGTH + 1), "a b", "a\nb", "a\u0000b", "tokén", null, undefined, 12, ["a"], new File([], "x")];
    for (const value of bad) expect(captchaTokenSchema.safeParse(value).success).toBe(false);
  });
});

describe("turnstile site key", () => {
  it("accepts real and test keys, and trims whitespace", () => {
    expect(turnstileSiteKeySchema.safeParse("0x4AAAAAAAbcdefGHIJ-_k").success).toBe(true);
    expect(turnstileSiteKeySchema.safeParse("1x00000000000000000000AA").success).toBe(true);
    expect(turnstileSiteKeySchema.parse("  0x4AAAAAAAbcdef\n")).toBe("0x4AAAAAAAbcdef");
  });

  it("rejects anything else", () => {
    const bad = ["", "   ", "true", "0x", "4AAAAAAAbcdef", '"0x4AAAAAAAbcdef"', "0x4AAAA AAAbcdef", "0x" + "a".repeat(80)];
    for (const value of bad) expect(turnstileSiteKeySchema.safeParse(value).success).toBe(false);
  });
});
