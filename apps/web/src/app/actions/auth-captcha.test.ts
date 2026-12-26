import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  rpc: vi.fn(),
  request: { headers: new Headers() },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: mocks.rpc,
    auth: { signInWithPassword: mocks.signInWithPassword, signUp: mocks.signUp, resetPasswordForEmail: mocks.resetPasswordForEmail, signOut: vi.fn() },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("next/headers", () => ({ headers: async () => mocks.request.headers }));
vi.mock("@/lib/min-latency", () => ({ MIN_RESPONSE_MS: 0, atLeast: <T,>(_ms: number, work: () => Promise<T>) => work(), waitUntil: async () => {} }));

import { PRIVACY_NOTICE_VERSION } from "@gym/shared";
import { requestPasswordResetAction, signInAction, signUpAction } from "./auth";

const { signInWithPassword, signUp, resetPasswordForEmail } = mocks;

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const good = { email: "alice@example.com", password: "a-long-password" };
const signupForm = { ...good, privacy_consent: "on" };

beforeEach(() => {
  for (const mock of [signInWithPassword, signUp, resetPasswordForEmail, mocks.rpc]) mock.mockReset();
  mocks.rpc.mockImplementation(async () => ({ data: [{ allowed: true, retry_after_seconds: 0 }], error: null }));
  mocks.request.headers = new Headers({ origin: "https://app.example", host: "app.example" });
});

describe("closed sign up (invitation only pilot)", () => {
  const refusals = [
    { status: 422, code: "signup_disabled", message: "Signups not allowed for this instance" },
    { status: 422, message: "Signups not allowed for this instance" },
    { status: 422, code: "otp_disabled", message: "Signups not allowed for otp" },
    { message: "Signups not allowed for this instance" },
  ];

  it("answers a calm message for every variant of the refusal, never a generic failure", async () => {
    for (const error of refusals) {
      signUp.mockResolvedValue({ data: { user: null }, error });
      expect(await signUpAction({}, form(signupForm))).toEqual({ error: "signup_closed" });
    }
  });

  it("gives the same answer for an address with an account and one without, the refusal does not depend on the email", async () => {
    signUp.mockResolvedValue({ data: { user: null }, error: refusals[0] });
    const existing = await signUpAction({}, form({ ...signupForm, email: "alice@example.com" }));
    const unknown = await signUpAction({}, form({ ...signupForm, email: "ghost@example.com" }));
    expect(unknown).toEqual(existing);
    expect(JSON.stringify(existing)).not.toMatch(/example|alice|ghost|exists|registered/i);
  });

  it("does not take other rejections for a closed sign up", async () => {
    signUp.mockResolvedValue({ error: { status: 422, code: "validation_failed", message: "Unable to validate" } });
    expect(await signUpAction({}, form(signupForm))).toEqual({ error: "signup_failed" });
    signUp.mockResolvedValue({ error: { status: 429, code: "over_email_send_rate_limit", message: "rate limit" } });
    expect(await signUpAction({}, form(signupForm))).toEqual({ error: "rate_limited" });
  });

  it("still creates the account when sign up is open again", async () => {
    signUp.mockResolvedValue({ data: { user: { id: "new" } }, error: null });
    expect(await signUpAction({}, form(signupForm))).toEqual({ notice: "check_email" });
    expect(signUp).toHaveBeenCalledOnce();
  });
});

describe("CAPTCHA", () => {
  const siteKey = "1x00000000000000000000AA";
  const token = "XXXX.DUMMY.TOKEN.XXXX";

  describe("off (no site key)", () => {
    it("sends the exact same arguments as before and ignores a posted token", async () => {
      signInWithPassword.mockResolvedValue({ error: null });
      await signInAction({}, form({ ...good, captcha_token: token }));
      expect(signInWithPassword).toHaveBeenCalledWith({ email: "alice@example.com", password: "a-long-password" });

      resetPasswordForEmail.mockResolvedValue({ error: null });
      await requestPasswordResetAction({}, form({ email: "alice@example.com", captcha_token: token }));
      expect(resetPasswordForEmail.mock.calls[0]?.[1]).toEqual({ redirectTo: expect.any(String) });

      signUp.mockResolvedValue({ error: null });
      await signUpAction({}, form({ ...signupForm, captcha_token: token }));
      expect(signUp.mock.calls[0]?.[0].options).not.toHaveProperty("captchaToken");
    });
  });

  describe("off, and Supabase asks for a token anyway (CAPTCHA enabled before the key was deployed)", () => {
    it("says the service is not available, a retry would not help", async () => {
      const refusal = { status: 400, code: "captcha_failed", message: "captcha protection: request disallowed" };
      signInWithPassword.mockResolvedValue({ error: refusal });
      expect(await signInAction({}, form(good))).toEqual({ error: "unavailable" });
      signUp.mockResolvedValue({ error: refusal });
      expect(await signUpAction({}, form(signupForm))).toEqual({ error: "unavailable" });
      resetPasswordForEmail.mockResolvedValue({ error: refusal });
      expect(await requestPasswordResetAction({}, form({ email: "a@example.com" }))).toEqual({ error: "unavailable" });
    });
  });

  describe("on (site key set)", () => {
    beforeEach(() => vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", siteKey));
    afterEach(() => vi.unstubAllEnvs());

    it("passes the token to sign in, sign up and the password reset", async () => {
      signInWithPassword.mockResolvedValue({ error: null });
      await signInAction({}, form({ ...good, captcha_token: token }));
      expect(signInWithPassword).toHaveBeenCalledWith({ email: "alice@example.com", password: "a-long-password", options: { captchaToken: token } });

      signUp.mockResolvedValue({ error: null });
      await signUpAction({}, form({ ...signupForm, captcha_token: token }));
      expect(signUp.mock.calls[0]?.[0].options.captchaToken).toBe(token);
      // The consent metadata and the redirect are still there
      expect(signUp.mock.calls[0]?.[0].options.data).toEqual({ privacy_consent: true, privacy_notice_version: PRIVACY_NOTICE_VERSION });
      expect(signUp.mock.calls[0]?.[0].options.emailRedirectTo).toContain("/auth/callback");

      resetPasswordForEmail.mockResolvedValue({ error: null });
      await requestPasswordResetAction({}, form({ email: "alice@example.com", captcha_token: token }));
      expect(resetPasswordForEmail.mock.calls[0]?.[1]).toEqual({ redirectTo: expect.any(String), captchaToken: token });
    });

    it("stops a request without a valid token before it reaches Supabase", async () => {
      const bad = [undefined, "", "has space", "a".repeat(2049), "tokén"];
      for (const captcha_token of bad) {
        const extra = captcha_token === undefined ? {} : { captcha_token };
        expect(await signInAction({}, form({ ...good, ...extra }))).toEqual({ error: "captcha_required" });
        expect(await signUpAction({}, form({ ...signupForm, ...extra }))).toEqual({ error: "captcha_required" });
        expect(await requestPasswordResetAction({}, form({ email: "a@example.com", ...extra }))).toEqual({ error: "captcha_required" });
      }
      expect(signInWithPassword).not.toHaveBeenCalled();
      expect(signUp).not.toHaveBeenCalled();
      expect(resetPasswordForEmail).not.toHaveBeenCalled();
    });

    it("still checks the input and the consent first", async () => {
      expect(await signInAction({}, form({ email: "nope", password: "x" }))).toEqual({ error: "invalid_input" });
      expect(await signUpAction({}, form({ ...good, captcha_token: token }))).toEqual({ error: "consent_required" });
    });

    it("tells the person when Supabase refuses the token, the same for any email", async () => {
      const refusal = { status: 400, code: "captcha_failed", message: "captcha protection: request disallowed (timeout-or-duplicate)" };
      signInWithPassword.mockResolvedValue({ error: refusal });
      expect(await signInAction({}, form({ ...good, captcha_token: token }))).toEqual({ error: "captcha_failed" });
      signUp.mockResolvedValue({ error: refusal });
      expect(await signUpAction({}, form({ ...signupForm, captcha_token: token }))).toEqual({ error: "captcha_failed" });
      resetPasswordForEmail.mockResolvedValue({ error: refusal });
      const known = await requestPasswordResetAction({}, form({ email: "alice@example.com", captcha_token: token }));
      const unknown = await requestPasswordResetAction({}, form({ email: "ghost@example.com", captcha_token: token }));
      expect(known).toEqual({ error: "captcha_failed" });
      expect(unknown).toEqual(known);
    });

    it("never logs or returns the token", async () => {
      const spies = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
      signInWithPassword.mockResolvedValue({ error: { status: 400, code: "captcha_failed", message: token } });
      const result = await signInAction({}, form({ ...good, captcha_token: token }));
      expect(JSON.stringify(result)).not.toContain(token);
      for (const spy of spies) {
        expect(JSON.stringify(spy.mock.calls)).not.toContain(token);
        spy.mockRestore();
      }
    });
  });
});
