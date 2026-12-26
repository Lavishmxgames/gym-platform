import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The reset and the email change answer in the same time for an address with an account (Supabase sends an email, which
// is slow) and one without it (Supabase answers at once). Here the real waiting floor runs with fake timers.

const mocks = vi.hoisted(() => ({
  resetPasswordForEmail: vi.fn(),
  getUser: vi.fn(),
  getClaims: vi.fn(),
  updateUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  rpc: vi.fn(),
  request: { headers: new Headers() },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      resetPasswordForEmail: mocks.resetPasswordForEmail,
      getUser: mocks.getUser,
      getClaims: mocks.getClaims,
      updateUser: mocks.updateUser,
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
    },
    rpc: mocks.rpc,
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));
vi.mock("next/headers", () => ({ headers: async () => mocks.request.headers }));

import { MIN_RESPONSE_MS } from "@/lib/min-latency";
import { changeEmailAction } from "./account";
import { requestPasswordResetAction, signInAction, signUpAction } from "./auth";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const later = <T>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

/** How long, in fake milliseconds, the action took to answer */
async function timed(run: () => Promise<unknown>): Promise<{ took: number; answer: unknown }> {
  const start = Date.now();
  let took = -1;
  let answer: unknown;
  const done = run().then((value) => {
    took = Date.now() - start;
    answer = value;
  });
  await vi.advanceTimersByTimeAsync(MIN_RESPONSE_MS * 3);
  await done;
  return { took, answer };
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const mock of [
    mocks.resetPasswordForEmail,
    mocks.getUser,
    mocks.getClaims,
    mocks.updateUser,
    mocks.signInWithPassword,
    mocks.signOut,
    mocks.rpc,
  ]) {
    mock.mockReset();
  }
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "alice@example.com" } }, error: null });
  mocks.getClaims.mockResolvedValue({ data: { claims: { sub: "user-1", amr: [] } }, error: null });
  mocks.rpc.mockImplementation(async (name: string) =>
    name === "begin_password_attempt" || name === "check_auth_throttle"
      ? { data: [{ allowed: true, retry_after_seconds: 0 }], error: null }
      : { data: null, error: null },
  );
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.request.headers = new Headers({ origin: "https://app.example", host: "app.example" });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("reset request", () => {
  it("takes the same time with and without an account", async () => {
    mocks.resetPasswordForEmail.mockImplementation(() => later(2, { error: { status: 400, message: "User not found" } }));
    const without = await timed(() => requestPasswordResetAction({}, form({ email: "nobody@example.com" })));
    mocks.resetPasswordForEmail.mockImplementation(() => later(1200, { error: null }));
    const withAccount = await timed(() => requestPasswordResetAction({}, form({ email: "alice@example.com" })));
    expect(without.took).toBe(MIN_RESPONSE_MS);
    expect(withAccount.took).toBe(MIN_RESPONSE_MS);
    expect(Math.abs(without.took - withAccount.took)).toBeLessThanOrEqual(0);
    expect(without.answer).toEqual(withAccount.answer);
  });

  it("takes the same time when the limit of emails answers for an address that exists", async () => {
    mocks.resetPasswordForEmail.mockImplementation(() => later(1, { error: { status: 429, code: "over_email_send_rate_limit", message: "x" } }));
    const limited = await timed(() => requestPasswordResetAction({}, form({ email: "alice@example.com" })));
    expect(limited.took).toBe(MIN_RESPONSE_MS);
    expect(limited.answer).toEqual({ notice: "reset_sent" });
  });

  it("does not make the person wait for input that is invalid or an origin that is not trusted", async () => {
    const invalid = await timed(() => requestPasswordResetAction({}, form({ email: "nope" })));
    expect(invalid.took).toBe(0);
    mocks.request.headers = new Headers({ origin: "https://evil.example", host: "app.example" });
    const evil = await timed(() => requestPasswordResetAction({}, form({ email: "alice@example.com" })));
    expect(evil.took).toBe(0);
    expect(mocks.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("does not add to a slow answer, the wait is at most the floor", async () => {
    mocks.resetPasswordForEmail.mockImplementation(() => later(MIN_RESPONSE_MS + 500, { error: null }));
    const slow = await timed(() => requestPasswordResetAction({}, form({ email: "alice@example.com" })));
    expect(slow.took).toBe(MIN_RESPONSE_MS + 500);
  });
});

describe("email change", () => {
  const change = (email: string) => () => changeEmailAction({}, form({ email, currentPassword: "the-current-password" }));

  it("takes the same time for an address that has an account and one that does not", async () => {
    mocks.updateUser.mockImplementation(() => later(2, { error: { status: 422, code: "email_exists", message: "exists" } }));
    const taken = await timed(change("taken@example.com"));
    mocks.updateUser.mockImplementation(() => later(1100, { error: null }));
    const free = await timed(change("free@example.com"));
    expect(taken.took).toBe(MIN_RESPONSE_MS);
    expect(free.took).toBe(MIN_RESPONSE_MS);
    expect(taken.answer).toEqual(free.answer);
  });

  it("does not make a wrong password wait for the floor, it never reaches the address", async () => {
    mocks.signInWithPassword.mockResolvedValue({ error: { status: 400, code: "invalid_credentials", message: "x" } });
    const wrong = await timed(change("free@example.com"));
    expect(wrong.took).toBe(0);
    expect(wrong.answer).toEqual({ error: "wrong_password" });
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
});

describe("sign in", () => {
  const attempt = (email: string) => () => signInAction({}, form({ email, password: "a-wrong-password" }));

  it("takes the same time for an unknown email and for a wrong password", async () => {
    mocks.signInWithPassword.mockImplementation(() => later(5, { data: null, error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" } }));
    const unknown = await timed(attempt("nobody@example.com"));
    mocks.signInWithPassword.mockImplementation(() => later(400, { data: null, error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" } }));
    const wrong = await timed(attempt("alice@example.com"));
    expect(unknown.took).toBe(MIN_RESPONSE_MS);
    expect(wrong.took).toBe(MIN_RESPONSE_MS);
    expect(unknown.answer).toEqual(wrong.answer);
  });

  it("does not slow down a sign in that works", async () => {
    mocks.signInWithPassword.mockImplementation(() => later(300, { data: { user: { id: "user-1" } }, error: null }));
    const ok = await timed(attempt("alice@example.com"));
    expect(ok.took).toBe(300);
  });
});

describe("sign up", () => {
  it("answers a weak password at once, for any email, before Supabase is called", async () => {
    const first = await timed(() => signUpAction({}, form({ email: "alice@example.com", password: "short", privacy_consent: "on" })));
    const second = await timed(() => signUpAction({}, form({ email: "nobody@example.com", password: "short", privacy_consent: "on" })));
    expect(first.took).toBe(0);
    expect(second.took).toBe(0);
    expect(first.answer).toEqual(second.answer);
  });
});
