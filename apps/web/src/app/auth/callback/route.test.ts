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

  it("goes to login without calling Supabase when there is no code", async () => {
    const response = await call("?next=/en/app");
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://app.example/en/login?error=callback");
  });
});
