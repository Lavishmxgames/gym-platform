import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const exchangeCodeForSession = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { exchangeCodeForSession } }),
}));

import { GET } from "./route";

const call = (query: string) => GET(new NextRequest(`https://app.example/auth/callback${query}`));

beforeEach(() => {
  exchangeCodeForSession.mockReset();
});

describe("auth callback", () => {
  it("signs the person in and goes to the private area", async () => {
    exchangeCodeForSession.mockResolvedValue({ error: null });
    const response = await call("?code=good&next=/en/app");
    expect(exchangeCodeForSession).toHaveBeenCalledWith("good");
    expect(response.headers.get("location")).toBe("https://app.example/en/app");
  });

  it("never keeps the response in a cache, it can carry session cookies", async () => {
    exchangeCodeForSession.mockResolvedValue({ error: null });
    expect((await call("?code=good")).headers.get("cache-control")).toBe("no-store");
    exchangeCodeForSession.mockResolvedValue({ error: new Error("bad") });
    expect((await call("?code=bad")).headers.get("cache-control")).toBe("no-store");
  });

  it("ignores a next target that leaves the site, even with a valid code", async () => {
    exchangeCodeForSession.mockResolvedValue({ error: null });
    for (const next of ["//evil.example", "https://evil.example", "/\\evil.example", "javascript:alert(1)"]) {
      const response = await call(`?code=good&next=${encodeURIComponent(next)}`);
      expect(response.headers.get("location"), next).toBe("https://app.example/es/app");
    }
  });

  it("goes to login in the language of the target when the code fails", async () => {
    exchangeCodeForSession.mockResolvedValue({ error: new Error("expired") });
    expect((await call("?code=bad&next=/en/app")).headers.get("location")).toBe("https://app.example/en/login?error=callback");
    expect((await call("?code=bad&next=/es/app")).headers.get("location")).toBe("https://app.example/es/login?error=callback");
    expect((await call("?code=bad")).headers.get("location")).toBe("https://app.example/es/login?error=callback");
  });

  it("tells a link opened in another browser from a link that was used or expired", async () => {
    const cases: [object, string][] = [
      [{ code: "pkce_code_verifier_not_found", status: 400, message: "PKCE code verifier not found in storage" }, "callback_browser"],
      [{ code: "bad_code_verifier", status: 400, message: "x" }, "callback_browser"],
      [{ code: "otp_expired", status: 403, message: "Email link is invalid or has expired" }, "callback_expired"],
      [{ code: "flow_state_expired", status: 400, message: "x" }, "callback_expired"],
      [{ code: "flow_state_not_found", status: 404, message: "invalid flow state" }, "callback_expired"],
    ];
    for (const [error, expected] of cases) {
      exchangeCodeForSession.mockResolvedValue({ error });
      expect((await call("?code=c&next=/en/app/account%3Freset%3D1")).headers.get("location"), JSON.stringify(error)).toBe(
        `https://app.example/en/login?error=${expected}`,
      );
    }
  });

  it("says the link is not valid for anything it does not recognize", async () => {
    for (const error of [{ code: "validation_failed", status: 400 }, { status: 400 }, {}, new Error("x"), { code: 42, status: "500" }, { code: "OTP_EXPIRED" }]) {
      exchangeCodeForSession.mockResolvedValue({ error });
      expect((await call("?code=c")).headers.get("location"), JSON.stringify(error)).toBe("https://app.example/es/login?error=callback");
    }
  });

  it("says the service is not available when Supabase does not answer, not that the link is bad", async () => {
    for (const error of [{ status: 500 }, { status: 503, code: "unexpected_failure" }, { status: 0, message: "fetch failed" }]) {
      exchangeCodeForSession.mockResolvedValue({ error });
      expect((await call("?code=c")).headers.get("location"), JSON.stringify(error)).toBe("https://app.example/es/login?error=callback_unavailable");
    }
    exchangeCodeForSession.mockRejectedValue(new Error("boom"));
    expect((await call("?code=c")).headers.get("location")).toBe("https://app.example/es/login?error=callback_unavailable");
  });

  it("gives the same answer whatever the address or the account behind the link", async () => {
    exchangeCodeForSession.mockResolvedValue({ error: { code: "otp_expired", status: 403 } });
    const first = (await call("?code=one&next=/es/app")).headers.get("location");
    const second = (await call("?code=two&next=/es/app&email=nobody%40example.com")).headers.get("location");
    expect(first).toBe(second);
    expect(second).not.toContain("example.com");
    expect(second).not.toContain("two");
  });

  it("never writes the code or the error to the console", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
    exchangeCodeForSession.mockResolvedValue({ error: { code: "otp_expired", status: 403, message: "secret-code-xyz" } });
    await call("?code=secret-code-xyz");
    exchangeCodeForSession.mockRejectedValue(new Error("secret-code-xyz"));
    await call("?code=secret-code-xyz");
    expect(JSON.stringify(spies.flatMap((spy) => spy.mock.calls))).not.toContain("secret-code-xyz");
    vi.restoreAllMocks();
  });

  it("goes to login without calling Supabase when there is no code", async () => {
    const response = await call("?next=/en/app");
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://app.example/en/login?error=callback");
  });
});
