import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The attempt limits of sign in and recovery (issue 49, ADR 0044) as the server actions use them. The database function has its own tests in
// packages/db/src/auth-throttle.test.ts. Here: what the actions do with the answer, and that nothing personal travels or is logged.

const mocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  rpc: vi.fn(),
  request: { headers: new Headers() },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: mocks.rpc, auth: { signInWithPassword: mocks.signInWithPassword, resetPasswordForEmail: mocks.resetPasswordForEmail, signUp: vi.fn(), signOut: vi.fn() }, from: vi.fn() }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("next/headers", () => ({ headers: async () => mocks.request.headers }));
vi.mock("@/lib/min-latency", () => ({ MIN_RESPONSE_MS: 0, atLeast: <T,>(_ms: number, work: () => Promise<T>) => work(), waitUntil: async () => {} }));

import { requestPasswordResetAction, signInAction } from "./auth";

const { signInWithPassword, resetPasswordForEmail, rpc } = mocks;
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const open = { data: [{ allowed: true, retry_after_seconds: 0 }], error: null };
const shut = { data: [{ allowed: false, retry_after_seconds: 600 }], error: null };
const wrong = { data: { user: null }, error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" } };
const calls = (name: string) => rpc.mock.calls.filter((c) => c[0] === name);

beforeEach(() => {
  for (const mock of [signInWithPassword, resetPasswordForEmail, rpc]) mock.mockReset();
  rpc.mockResolvedValue(open);
  mocks.request.headers = new Headers({ origin: "https://app.example", host: "app.example", "x-real-ip": "203.0.113.7" });
  vi.stubEnv("AUTH_THROTTLE_SECRET", "k".repeat(40));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("sign in limit", () => {
  it("refuses a locked account or address before Supabase is called, the same for any email", async () => {
    rpc.mockResolvedValue(shut);
    const existing = await signInAction({}, form({ email: "alice@example.com", password: "a-long-password" }));
    const unknown = await signInAction({}, form({ email: "ghost@example.com", password: "a-long-password" }));
    expect(existing).toEqual({ error: "rate_limited" });
    expect(unknown).toEqual(existing);
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(calls("record_auth_failure")).toHaveLength(0);
  });

  it("counts a wrong password and an unknown email the same way", async () => {
    signInWithPassword.mockResolvedValue(wrong);
    expect(await signInAction({}, form({ email: "alice@example.com", password: "wrong-password-1" }))).toEqual({ error: "invalid_credentials" });
    expect(await signInAction({}, form({ email: "ghost@example.com", password: "wrong-password-1" }))).toEqual({ error: "invalid_credentials" });
    expect(calls("record_auth_failure")).toHaveLength(2);
  });

  it("does not count a success, an outage or a Supabase limit as a failure", async () => {
    for (const answer of [{ data: { user: { id: "u" } }, error: null }, { error: { status: 500 } }, { error: { status: 429 } }]) {
      signInWithPassword.mockResolvedValue(answer);
      await signInAction({}, form({ email: "alice@example.com", password: "a-long-password" }));
    }
    expect(calls("record_auth_failure")).toHaveLength(0);
  });

  it("fails closed with unavailable when the secret is missing in production or the counter is down", async () => {
    vi.stubEnv("AUTH_THROTTLE_SECRET", "");
    expect(await signInAction({}, form({ email: "alice@example.com", password: "a-long-password" }))).toEqual({ error: "unavailable" });
    vi.stubEnv("AUTH_THROTTLE_SECRET", "k".repeat(40));
    rpc.mockResolvedValue({ data: null, error: { message: "function does not exist" } });
    expect(await signInAction({}, form({ email: "alice@example.com", password: "a-long-password" }))).toEqual({ error: "unavailable" });
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it("does not reach the counter with invalid input", async () => {
    await signInAction({}, form({ email: "nope", password: "x" }));
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("recovery limit", () => {
  it("refuses before Supabase is called, with the same answer for any email, and sends no email", async () => {
    rpc.mockResolvedValue(shut);
    const a = await requestPasswordResetAction({}, form({ email: "alice@example.com" }));
    const b = await requestPasswordResetAction({}, form({ email: "ghost@example.com" }));
    expect(a).toEqual({ error: "rate_limited" });
    expect(b).toEqual(a);
    expect(resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("counts a request and keeps the answer of a sent link", async () => {
    resetPasswordForEmail.mockResolvedValue({ error: null });
    expect(await requestPasswordResetAction({}, form({ email: "alice@example.com" }))).toEqual({ notice: "reset_sent" });
    expect(calls("record_auth_failure")).toHaveLength(1);
  });

  it("does not count a request that Supabase refused for the CAPTCHA", async () => {
    resetPasswordForEmail.mockResolvedValue({ error: { status: 400, code: "captcha_failed" } });
    await requestPasswordResetAction({}, form({ email: "alice@example.com" }));
    expect(calls("record_auth_failure")).toHaveLength(0);
  });

  it("fails closed when the secret is missing in production", async () => {
    vi.stubEnv("AUTH_THROTTLE_SECRET", "");
    expect(await requestPasswordResetAction({}, form({ email: "alice@example.com" }))).toEqual({ error: "unavailable" });
    expect(resetPasswordForEmail).not.toHaveBeenCalled();
  });
});

describe("privacy of the counter", () => {
  it("sends no raw email or address to the database and writes nothing to the logs", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    signInWithPassword.mockResolvedValue(wrong);
    resetPasswordForEmail.mockResolvedValue({ error: null });
    await signInAction({}, form({ email: "alice@example.com", password: "wrong-password-1" }));
    await requestPasswordResetAction({}, form({ email: "alice@example.com" }));
    expect(rpc.mock.calls.length).toBeGreaterThanOrEqual(4);
    for (const call of rpc.mock.calls) expect(JSON.stringify(call), String(call[0])).not.toMatch(/alice|example\.com|203\.0\.113|wrong-password/);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
