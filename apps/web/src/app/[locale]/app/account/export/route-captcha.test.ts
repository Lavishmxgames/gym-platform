import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), signInWithPassword: vi.fn(), rpc: vi.fn(), temporarySignOut: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser, signOut: vi.fn() }, rpc: mocks.rpc }),
}));
vi.mock("@/lib/supabase/ephemeral", () => ({
  createEphemeralClient: () => ({ auth: { signInWithPassword: mocks.signInWithPassword, signOut: mocks.temporarySignOut }, rpc: mocks.rpc }),
}));

import { POST } from "./route";

const { getUser, signInWithPassword, rpc, temporarySignOut } = mocks;

const ME = "00000000-0000-4000-8000-000000000001";
const PASSWORD = "the-current-password";
const token = "XXXX.DUMMY.TOKEN.XXXX";
const doc = { format: "gym-account-export", format_version: 1, exported_at: "2026-11-06T10:00:00+00:00", user_id: ME };
const allowed = { data: [{ allowed: true, retry_after_seconds: 0 }], error: null };

const call = (body: string) =>
  POST(
    new Request("https://app.example/es/app/account/export", {
      method: "POST",
      headers: { origin: "https://app.example", host: "app.example", "content-type": "application/x-www-form-urlencoded" },
      body,
    }),
  );

beforeEach(() => {
  for (const mock of [getUser, signInWithPassword, rpc, temporarySignOut]) mock.mockReset();
  temporarySignOut.mockResolvedValue({ error: null });
  getUser.mockResolvedValue({ data: { user: { id: ME, email: "alice@example.com" } }, error: null });
  signInWithPassword.mockResolvedValue({ error: null });
  rpc.mockImplementation(async (name: string) => (name === "begin_password_attempt" ? allowed : { data: doc, error: null }));
});

afterEach(() => vi.unstubAllEnvs());

describe("the export and the CAPTCHA", () => {
  it("with it off, signs in with the password only and ignores a token", async () => {
    expect((await call(`currentPassword=${PASSWORD}&captcha_token=${token}`)).status).toBe(200);
    expect(signInWithPassword).toHaveBeenCalledWith({ email: "alice@example.com", password: PASSWORD });
  });

  it("with it off, answers unavailable when Supabase asks for a token anyway", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 400, code: "captcha_failed", message: "captcha protection" } });
    const response = await call(`currentPassword=${PASSWORD}`);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
  });

  describe("with it on", () => {
    beforeEach(() => vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA"));

    it("passes the token to the proof of the password", async () => {
      expect((await call(`currentPassword=${PASSWORD}&captcha_token=${token}`)).status).toBe(200);
      expect(signInWithPassword).toHaveBeenCalledWith({ email: "alice@example.com", password: PASSWORD, options: { captchaToken: token } });
    });

    it("refuses a missing or odd token before the attempt is counted", async () => {
      for (const body of [`currentPassword=${PASSWORD}`, `currentPassword=${PASSWORD}&captcha_token=`, `currentPassword=${PASSWORD}&captcha_token=has%20space`]) {
        const response = await call(body);
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: "captcha_required" });
      }
      expect(getUser).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
      expect(signInWithPassword).not.toHaveBeenCalled();
    });

    it("answers captcha_failed when Supabase refuses the token, and never echoes it", async () => {
      signInWithPassword.mockResolvedValue({ error: { status: 400, code: "captcha_failed", message: token } });
      const response = await call(`currentPassword=${PASSWORD}&captcha_token=${token}`);
      expect(response.status).toBe(400);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: "captcha_failed" });
      expect(text).not.toContain(token);
    });
  });
});
