import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  profile: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  locale: vi.fn(),
  redirect: vi.fn(),
  rpc: vi.fn(),
  request: { headers: new Headers() },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: mocks.rpc,
    auth: {
      signInWithPassword: mocks.signInWithPassword,
      signUp: mocks.signUp,
      signOut: mocks.signOut,
      resetPasswordForEmail: mocks.resetPasswordForEmail,
    },
    from: (...a: unknown[]) => {
      mocks.from(...a);
      return {
        select: (...b: unknown[]) => {
          mocks.select(...b);
          return {
            eq: (...c: unknown[]) => {
              mocks.eq(...c);
              return { maybeSingle: mocks.profile };
            },
          };
        },
      };
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => mocks.locale() }));
vi.mock("next/headers", () => ({ headers: async () => mocks.request.headers }));
// The waiting floor has its own tests with fake timers, here the answers are what counts
vi.mock("@/lib/min-latency", () => ({ MIN_RESPONSE_MS: 0, atLeast: <T,>(_ms: number, work: () => Promise<T>) => work(), waitUntil: async () => {} }));

import { PRIVACY_NOTICE_VERSION } from "@gym/shared";
import { requestPasswordResetAction, signInAction, signOutAction, signUpAction } from "./auth";

const { signInWithPassword, signUp, signOut, redirect, resetPasswordForEmail, profile } = mocks;
const { from, select, eq, locale } = mocks;

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const good = { email: "alice@example.com", password: "a-long-password" };
const signupForm = { ...good, privacy_consent: "on" };

beforeEach(() => {
  for (const mock of [signInWithPassword, signUp, signOut, redirect, resetPasswordForEmail, profile, from, select, eq]) mock.mockReset();
  locale.mockReset();
  mocks.rpc.mockReset();
  mocks.rpc.mockImplementation(async () => ({ data: [{ allowed: true, retry_after_seconds: 0 }], error: null }));
  locale.mockReturnValue("en");
  mocks.request.headers = new Headers({ origin: "https://app.example", host: "app.example" });
});

describe("sign in", () => {
  it("rejects invalid input without calling Supabase", async () => {
    expect(await signInAction({}, form({ email: "nope", password: "x" }))).toEqual({ error: "invalid_input" });
    expect(await signInAction({}, new FormData())).toEqual({ error: "invalid_input" });
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  const signedIn = () => signInWithPassword.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });

  it("goes to the private area in the current language on success", async () => {
    signedIn();
    profile.mockResolvedValue({ data: { privacy_consent_at: "2026-11-01T00:00:00Z" }, error: null });
    await signInAction({}, form(good));
    expect(redirect).toHaveBeenCalledWith({ href: "/app", locale: "en" });
  });

  it("reads only the own profile row and only the consent column", async () => {
    signedIn();
    profile.mockResolvedValue({ data: { privacy_consent_at: null }, error: null });
    await signInAction({}, form(good));
    expect(from).toHaveBeenCalledWith("profiles");
    expect(select).toHaveBeenCalledWith("privacy_consent_at");
    expect(eq).toHaveBeenCalledWith("id", "u1");
  });

  it("goes straight to the consent screen when the account has no consent, with no chained redirect", async () => {
    signedIn();
    profile.mockResolvedValue({ data: { privacy_consent_at: null }, error: null });
    await signInAction({}, form(good));
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith({ href: "/app/consent", locale: "en" });
  });

  it("keeps the language of the person on the consent screen", async () => {
    locale.mockReturnValue("es");
    signedIn();
    profile.mockResolvedValue({ data: { privacy_consent_at: null }, error: null });
    await signInAction({}, form(good));
    expect(redirect).toHaveBeenCalledWith({ href: "/app/consent", locale: "es" });
  });

  it("goes to the app when the profile row is not there", async () => {
    signedIn();
    profile.mockResolvedValue({ data: null, error: null });
    await signInAction({}, form(good));
    expect(redirect).toHaveBeenCalledWith({ href: "/app", locale: "en" });
  });

  it("asks for the code of the second factor before anything else when the person has a verified factor", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: { id: "u1", factors: [{ id: "f1", factor_type: "totp", status: "verified" }] } }, error: null });
    await signInAction({}, form(good));
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith({ href: "/second-factor", locale: "en" });
    expect(from).not.toHaveBeenCalled();
  });

  it("does not ask for a code for an unfinished enrollment, or for a factor that is not a totp", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: { id: "u1", factors: [{ id: "f1", factor_type: "totp", status: "unverified" }, { id: "f2", factor_type: "phone", status: "verified" }] } }, error: null });
    profile.mockResolvedValue({ data: { privacy_consent_at: "2026-11-01T00:00:00Z" }, error: null });
    await signInAction({}, form(good));
    expect(redirect).toHaveBeenCalledWith({ href: "/app", locale: "en" });
  });

  it("goes to the app, without reading the profile, when the sign in answer has no user", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: null }, error: null });
    await signInAction({}, form(good));
    expect(from).not.toHaveBeenCalled();
    expect(redirect).toHaveBeenCalledWith({ href: "/app", locale: "en" });
  });

  it("goes to the app when the consent is a value that is not null", async () => {
    signedIn();
    profile.mockResolvedValue({ data: { privacy_consent_at: 12345 }, error: null });
    await signInAction({}, form(good));
    expect(redirect).toHaveBeenCalledWith({ href: "/app", locale: "en" });
  });

  it("falls back to the app, whose gate decides, when the profile read answers an error", async () => {
    signedIn();
    profile.mockResolvedValue({ data: null, error: { message: "down" } });
    await signInAction({}, form(good));
    expect(redirect).toHaveBeenCalledWith({ href: "/app", locale: "en" });
  });

  it("falls back to the app, whose gate decides, when the profile read throws", async () => {
    signedIn();
    profile.mockRejectedValue(new Error("network"));
    await signInAction({}, form(good));
    expect(redirect).toHaveBeenCalledWith({ href: "/app", locale: "en" });
  });

  it("neither reads the profile nor redirects after a wrong password", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 400, message: "Invalid login credentials" } });
    expect(await signInAction({}, form(good))).toEqual({ error: "invalid_credentials" });
    expect(from).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("gives the same answer for any rejected sign in", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 400, message: "Invalid login credentials" } });
    const wrongPassword = await signInAction({}, form(good));
    signInWithPassword.mockResolvedValue({ error: { status: 400, message: "User not found" } });
    const unknownEmail = await signInAction({}, form(good));
    expect(wrongPassword).toEqual({ error: "invalid_credentials" });
    expect(unknownEmail).toEqual(wrongPassword);
  });

  it("does not apply the password policy to sign in, an older account may have a short password", async () => {
    signedIn();
    await signInAction({}, form({ email: "alice@example.com", password: "short" }));
    expect(signInWithPassword).toHaveBeenCalledWith({ email: "alice@example.com", password: "short" });
  });

  it("tells apart limits and outages from wrong credentials", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 429 } });
    expect(await signInAction({}, form(good))).toEqual({ error: "rate_limited" });
    signInWithPassword.mockResolvedValue({ error: { status: 503 } });
    expect(await signInAction({}, form(good))).toEqual({ error: "unavailable" });
    signInWithPassword.mockResolvedValue({ error: { message: "fetch failed" } });
    expect(await signInAction({}, form(good))).toEqual({ error: "unavailable" });
  });

  it("normalizes the email before sending it", async () => {
    signInWithPassword.mockResolvedValue({ error: null });
    await signInAction({}, form({ email: "  Alice@Example.COM ", password: "a-long-password" }));
    expect(signInWithPassword).toHaveBeenCalledWith({ email: "alice@example.com", password: "a-long-password" });
  });
});

describe("sign up", () => {
  it("rejects a weak password on the server, says why and sends nothing to Supabase", async () => {
    const weak = (password: string, email = "a@b.co") => signUpAction({}, form({ email, password, privacy_consent: "on" }));
    expect(await weak("short")).toEqual({ error: "weak_password", passwordIssue: "too_short" });
    expect(await weak("é".repeat(40))).toEqual({ error: "weak_password", passwordIssue: "too_long" });
    expect(await weak("áéíóúñüàèìòùâêîôûäëïöü".repeat(2))).toEqual({ error: "weak_password", passwordIssue: "too_long" });
    expect(await weak("password123456789")).toEqual({ error: "weak_password", passwordIssue: "common" });
    expect(await weak("my marcela passphrase", "marcela@example.com")).toEqual({ error: "weak_password", passwordIssue: "context" });
    expect(signUp).not.toHaveBeenCalled();
  });

  it("gives a weak password the same answer for an email that has an account and one that does not", async () => {
    const answers = [];
    for (const email of ["alice@example.com", "ghost@example.com"]) answers.push(await signUpAction({}, form({ email, password: "short", privacy_consent: "on" })));
    expect(answers[0]).toEqual(answers[1]);
  });

  it("shows the answer of the panel setting as a weak password, without detail and without the email", async () => {
    signUp.mockResolvedValue({ error: { status: 422, code: "weak_password", message: "Password is known to be weak and easy to guess" } });
    const answer = await signUpAction({}, form(signupForm));
    expect(answer).toEqual({ error: "weak_password" });
    expect(JSON.stringify(answer)).not.toMatch(/example|alice|known/i);
  });

  it("answers the same for a new and an existing email", async () => {
    signUp.mockResolvedValue({ data: { user: { id: "new" } }, error: null });
    const created = await signUpAction({}, form(signupForm));
    signUp.mockResolvedValue({ data: { user: { id: "obfuscated" } }, error: null });
    const existing = await signUpAction({}, form(signupForm));
    expect(created).toEqual({ notice: "check_email" });
    expect(existing).toEqual(created);
  });

  it("sends the confirmation link back to the same site, in the current language", async () => {
    signUp.mockResolvedValue({ error: null });
    await signUpAction({}, form(signupForm));
    expect(signUp.mock.calls[0]?.[0].options.emailRedirectTo).toBe("https://app.example/auth/callback?next=%2Fen%2Fapp");
  });

  it("does not use a forged or missing origin", async () => {
    signUp.mockResolvedValue({ error: null });
    mocks.request.headers = new Headers({ origin: "https://evil.example", host: "app.example" });
    await signUpAction({}, form(signupForm));
    mocks.request.headers = new Headers({ host: "app.example" });
    await signUpAction({}, form(signupForm));
    for (const call of signUp.mock.calls) expect(call[0].options).not.toHaveProperty("emailRedirectTo");
  });

  it("refuses a sign up without the consent box, before anything reaches Supabase", async () => {
    for (const missing of [{}, { privacy_consent: "" }, { privacy_consent: "off" }, { privacy_consent: "true" }]) {
      expect(await signUpAction({}, form({ ...good, ...missing }))).toEqual({ error: "consent_required" });
    }
    expect(signUp).not.toHaveBeenCalled();
  });

  it("asks for valid credentials first, whatever the box says", async () => {
    expect(await signUpAction({}, form({ email: "nope", password: "x", privacy_consent: "on" }))).toEqual({ error: "invalid_input" });
    expect(await signUpAction({}, form({ email: "nope", password: "x" }))).toEqual({ error: "invalid_input" });
    expect(await signUpAction({}, form({ email: "nope", password: "a-long-password" }))).toEqual({ error: "invalid_input" });
  });

  it("sends the consent and the version of the notice as metadata, never a date or a role", async () => {
    signUp.mockResolvedValue({ error: null });
    await signUpAction({}, form({ ...signupForm, privacy_consent_at: "1999-01-01", role: "admin" }));
    const data = signUp.mock.calls[0]?.[0].options.data;
    expect(data).toEqual({ privacy_consent: true, privacy_notice_version: PRIVACY_NOTICE_VERSION });
  });

  it("tells apart limits, outages and rejected requests", async () => {
    signUp.mockResolvedValue({ error: { status: 429 } });
    expect(await signUpAction({}, form(signupForm))).toEqual({ error: "rate_limited" });
    signUp.mockResolvedValue({ error: { status: 500 } });
    expect(await signUpAction({}, form(signupForm))).toEqual({ error: "unavailable" });
    signUp.mockResolvedValue({ error: { status: 422 } });
    expect(await signUpAction({}, form(signupForm))).toEqual({ error: "signup_failed" });
  });
});

describe("sign out", () => {
  it("ends the session and goes to the home page", async () => {
    signOut.mockResolvedValue({ error: null });
    await signOutAction();
    // This device only: the default of supabase-js is global, which is the job of the button in My account
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(redirect).toHaveBeenCalledWith({ href: "/", locale: "en" });
  });
});

describe("password reset request", () => {
  it("rejects invalid input without calling Supabase", async () => {
    expect(await requestPasswordResetAction({}, form({ email: "nope" }))).toEqual({ error: "invalid_input" });
    expect(await requestPasswordResetAction({}, new FormData())).toEqual({ error: "invalid_input" });
    expect(resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("sends the link back through the callback, to the account page, in the current language", async () => {
    resetPasswordForEmail.mockResolvedValue({ error: null });
    expect(await requestPasswordResetAction({}, form({ email: " Alice@Example.com " }))).toEqual({ notice: "reset_sent" });
    expect(resetPasswordForEmail).toHaveBeenCalledWith("alice@example.com", {
      redirectTo: `https://app.example/auth/callback?next=${encodeURIComponent("/en/app/account?reset=1")}`,
    });
  });

  it("answers the same when the email has no account or Supabase rejects it", async () => {
    resetPasswordForEmail.mockResolvedValue({ error: { status: 400, message: "User not found" } });
    expect(await requestPasswordResetAction({}, form({ email: "ghost@example.com" }))).toEqual({ notice: "reset_sent" });
    resetPasswordForEmail.mockResolvedValue({ error: { status: 422, message: "anything" } });
    expect(await requestPasswordResetAction({}, form({ email: "ghost@example.com" }))).toEqual({ notice: "reset_sent" });
  });

  it("tells too many requests and an outage apart, they say nothing about the email", async () => {
    resetPasswordForEmail.mockResolvedValue({ error: { status: 429, message: "rate limit" } });
    expect(await requestPasswordResetAction({}, form({ email: "a@example.com" }))).toEqual({ error: "rate_limited" });
    resetPasswordForEmail.mockResolvedValue({ error: { status: 503, message: "down" } });
    expect(await requestPasswordResetAction({}, form({ email: "a@example.com" }))).toEqual({ error: "unavailable" });
    resetPasswordForEmail.mockResolvedValue({ error: { message: "network" } });
    expect(await requestPasswordResetAction({}, form({ email: "a@example.com" }))).toEqual({ error: "unavailable" });
  });

  it("gives the limit of one email per minute the same answer as a sent link, it only applies to real accounts", async () => {
    resetPasswordForEmail.mockResolvedValue({ error: { status: 429, code: "over_email_send_rate_limit", message: "email rate limit" } });
    expect(await requestPasswordResetAction({}, form({ email: "real@example.com" }))).toEqual({ notice: "reset_sent" });
    resetPasswordForEmail.mockResolvedValue({ error: { status: 429, code: "over_request_rate_limit", message: "too many requests" } });
    expect(await requestPasswordResetAction({}, form({ email: "real@example.com" }))).toEqual({ error: "rate_limited" });
  });

  it("does not report a network failure with status 0 as a sent link", async () => {
    resetPasswordForEmail.mockResolvedValue({ error: { status: 0, message: "fetch failed" } });
    expect(await requestPasswordResetAction({}, form({ email: "a@example.com" }))).toEqual({ error: "unavailable" });
  });

  it("sends nothing when the origin cannot be trusted, the link would never be exchanged", async () => {
    mocks.request.headers = new Headers({ origin: "https://evil.example", host: "app.example" });
    expect(await requestPasswordResetAction({}, form({ email: "a@example.com" }))).toEqual({ error: "unavailable" });
    expect(resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("sends nothing for a plain http origin that is not local", async () => {
    mocks.request.headers = new Headers({ origin: "http://app.example", host: "app.example" });
    expect(await requestPasswordResetAction({}, form({ email: "a@example.com" }))).toEqual({ error: "unavailable" });
    expect(resetPasswordForEmail).not.toHaveBeenCalled();
  });
});
