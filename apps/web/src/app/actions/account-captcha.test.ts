import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// With the CAPTCHA enabled in Supabase, every password sign in needs a token, and the proof of the current password is
// one. These tests check that the account actions pass it, ask for it, and leave everything as it was when it is off.

const mocks = vi.hoisted(() => ({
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
    auth: { getUser: mocks.getUser, getClaims: mocks.getClaims, updateUser: mocks.updateUser, signInWithPassword: mocks.signInWithPassword, signOut: mocks.signOut },
    rpc: mocks.rpc,
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("next/headers", () => ({ headers: async () => mocks.request.headers }));
vi.mock("@/lib/min-latency", () => ({ MIN_RESPONSE_MS: 0, atLeast: <T>(_ms: number, work: () => Promise<T>) => work() }));

import { changeEmailAction, eraseAccountAction, updatePasswordAction } from "./account";

const { getUser, getClaims, updateUser, signInWithPassword, signOut, rpc } = mocks;

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const token = "XXXX.DUMMY.TOKEN.XXXX";
const proof = "the-current-password";
const allowed = { data: [{ allowed: true, retry_after_seconds: 0 }], error: null };
const nowSeconds = () => Math.floor(Date.now() / 1000);

const password = { password: "a-new-long-password", confirm: "a-new-long-password", currentPassword: proof };
const email = { email: "new@example.com", currentPassword: proof };
const erase = { currentPassword: proof, confirmation: "DELETE MY ACCOUNT" };

beforeEach(() => {
  for (const mock of [getUser, getClaims, updateUser, signInWithPassword, signOut, rpc]) mock.mockReset();
  getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "alice@example.com" } }, error: null });
  getClaims.mockResolvedValue({ data: { claims: { sub: "user-1", amr: [{ method: "password", timestamp: nowSeconds() - 600 }] } }, error: null });
  updateUser.mockResolvedValue({ error: null });
  signOut.mockResolvedValue({ error: null });
  signInWithPassword.mockResolvedValue({ error: null });
  rpc.mockImplementation(async (name: string) => (name === "begin_password_attempt" ? allowed : { data: null, error: null }));
  mocks.request.headers = new Headers({ origin: "https://app.example", host: "app.example" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("CAPTCHA off", () => {
  it("proves the password exactly as before and ignores a posted token", async () => {
    await updatePasswordAction({}, form({ ...password, captcha_token: token }));
    await changeEmailAction({}, form({ ...email, captcha_token: token }));
    expect(signInWithPassword).toHaveBeenCalledTimes(2);
    for (const call of signInWithPassword.mock.calls) expect(call[0]).toEqual({ email: "alice@example.com", password: proof });
  });
});

describe("CAPTCHA off, and Supabase asks for a token anyway", () => {
  it("says the service is not available instead of asking for a new check", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 400, code: "captcha_failed", message: "captcha protection" } });
    expect(await updatePasswordAction({}, form(password))).toEqual({ error: "unavailable" });
    expect(await changeEmailAction({}, form(email))).toEqual({ error: "unavailable" });
    expect(await eraseAccountAction({}, form(erase))).toEqual({ error: "unavailable" });
  });
});

describe("CAPTCHA on", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA"));

  it("passes the token to the proof of the current password in the password, email and erase actions", async () => {
    expect(await updatePasswordAction({}, form({ ...password, captcha_token: token }))).toEqual({ saved: true });
    await changeEmailAction({}, form({ ...email, captcha_token: token }));
    await eraseAccountAction({}, form({ ...erase, captcha_token: token }));
    expect(signInWithPassword).toHaveBeenCalledTimes(3);
    for (const call of signInWithPassword.mock.calls) {
      expect(call[0]).toEqual({ email: "alice@example.com", password: proof, options: { captchaToken: token } });
    }
  });

  it("stops without a token before the attempt is counted or the password is tried", async () => {
    expect(await updatePasswordAction({}, form(password))).toEqual({ error: "captcha_required" });
    expect(await changeEmailAction({}, form({ ...email, captcha_token: "has space" }))).toEqual({ error: "captcha_required" });
    expect(await eraseAccountAction({}, form(erase))).toEqual({ error: "captcha_required" });
    expect(rpc).not.toHaveBeenCalled();
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("does not ask for a token after a reset link, that session proves no password", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "user-1", amr: [{ method: "recovery", timestamp: nowSeconds() - 30 }] } }, error: null });
    expect(await updatePasswordAction({}, form({ password: password.password, confirm: password.confirm }))).toEqual({ saved: true });
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it("tells the person when Supabase refuses the token and changes nothing", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 400, code: "captcha_failed", message: "captcha protection: request disallowed" } });
    expect(await updatePasswordAction({}, form({ ...password, captcha_token: token }))).toEqual({ error: "captcha_failed" });
    expect(await changeEmailAction({}, form({ ...email, captcha_token: token }))).toEqual({ error: "captcha_failed" });
    expect(await eraseAccountAction({}, form({ ...erase, captcha_token: token }))).toEqual({ error: "captcha_failed" });
    expect(updateUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalledWith("erase_my_account");
  });
});
