import { afterEach, describe, expect, it, vi } from "vitest";
import { isCaptchaEnabled, isCaptchaRefusal, isSignupClosed, readCaptcha, turnstileSiteKey, TURNSTILE_SCRIPT_URL } from "./captcha";

const KEY = "1x00000000000000000000AA";

describe("the site key switch", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is off when the variable is unset, empty or not shaped like a site key", () => {
    for (const value of [undefined, "", "   ", "true", "yes", "not a key"]) {
      expect(turnstileSiteKey({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: value })).toBeUndefined();
      expect(isCaptchaEnabled({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: value })).toBe(false);
    }
  });

  it("is on with a site key, trimmed", () => {
    expect(turnstileSiteKey({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: `${KEY}\n` })).toBe(KEY);
  });

  it("reads process.env by default", () => {
    expect(isCaptchaEnabled()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", KEY);
    expect(isCaptchaEnabled()).toBe(true);
  });

  it("loads the official script", () => {
    expect(TURNSTILE_SCRIPT_URL).toBe("https://challenges.cloudflare.com/turnstile/v0/api.js");
  });
});

describe("reading the token", () => {
  const on = { NEXT_PUBLIC_TURNSTILE_SITE_KEY: KEY };
  const off = {};

  it("gives empty options and ignores the field when the CAPTCHA is off", () => {
    expect(readCaptcha("some.token", off)).toEqual({ ok: true, options: {} });
    expect(readCaptcha(null, off)).toEqual({ ok: true, options: {} });
  });

  it("gives the token as options when it is on and the token is valid", () => {
    expect(readCaptcha("dummy-token", on)).toEqual({ ok: true, options: { captchaToken: "dummy-token" } });
  });

  it("refuses a missing or odd token when it is on", () => {
    for (const value of [null, undefined, "", "a b", "x".repeat(2049), 42, ["a"], new File([], "t")]) {
      expect(readCaptcha(value, on)).toEqual({ ok: false });
    }
  });
});

describe("what Supabase answers", () => {
  it("recognizes a closed sign up by code or by message, whatever the status", () => {
    expect(isSignupClosed({ code: "signup_disabled" })).toBe(true);
    expect(isSignupClosed({ code: "otp_disabled" })).toBe(true);
    expect(isSignupClosed({ message: "Signups not allowed for this instance" })).toBe(true);
    expect(isSignupClosed({ message: "Signups not allowed for otp" })).toBe(true);
    expect(isSignupClosed({ message: "signup not allowed" })).toBe(true);
  });

  it("does not take other failures for a closed sign up", () => {
    for (const error of [{}, { code: "weak_password" }, { code: "user_already_exists", message: "User already registered" }, { message: "fetch failed" }, { code: "over_email_send_rate_limit" }]) {
      expect(isSignupClosed(error)).toBe(false);
    }
  });

  it("recognizes a refused CAPTCHA by code only", () => {
    expect(isCaptchaRefusal({ code: "captcha_failed" })).toBe(true);
    expect(isCaptchaRefusal({ code: "validation_failed" })).toBe(false);
    expect(isCaptchaRefusal({})).toBe(false);
  });
});
