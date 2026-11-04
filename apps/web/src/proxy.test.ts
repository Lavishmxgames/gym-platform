import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The session library is replaced by a fake that refreshes the session the way the real one does:
// it hands new cookies to setAll while the proxy is running.
const refreshed = { name: "sb-test-auth-token", value: "NEW-TOKEN" };

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(
    (
      _url: string,
      _key: string,
      options: {
        cookies: {
          setAll: (cookies: { name: string; value: string; options: object }[], headers?: Record<string, string>) => void;
        };
      },
    ) => ({
      auth: {
        getClaims: async () => {
          options.cookies.setAll([{ ...refreshed, options: { path: "/" } }], {
            "Cache-Control": "private, no-store",
          });
          return { data: { claims: { sub: "user" } }, error: null };
        },
      },
    }),
  ),
}));

import { createServerClient } from "@supabase/ssr";
import proxy, { config } from "./proxy";

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key_value";
});

afterEach(() => {
  vi.restoreAllMocks();
});

const requestWithOldToken = (path: string) =>
  new NextRequest(`http://localhost:3000${path}`, { headers: { cookie: "sb-test-auth-token=OLD-TOKEN" } });

describe("proxy session refresh", () => {
  it("sends the refreshed cookie to the browser", async () => {
    const response = await proxy(requestWithOldToken("/es/app"));
    expect(response.headers.get("set-cookie")).toContain("sb-test-auth-token=NEW-TOKEN");
  });

  it("passes the refreshed cookie to the page in the same request, not the old one", async () => {
    const response = await proxy(requestWithOldToken("/es/app"));
    const forwarded = response.headers.get("x-middleware-request-cookie");
    expect(forwarded).toContain("NEW-TOKEN");
    expect(forwarded).not.toContain("OLD-TOKEN");
  });

  it("keeps the no-store header the session library asks for", async () => {
    const response = await proxy(requestWithOldToken("/es/app"));
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("asks for session cookies that scripts cannot read", async () => {
    await proxy(requestWithOldToken("/es/app"));
    const options = vi.mocked(createServerClient).mock.calls.at(-1)?.[2];
    expect(options?.cookieOptions).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });

  it("still localizes the path", async () => {
    const response = await proxy(requestWithOldToken("/"));
    expect(response.headers.get("location")).toContain("/es");
  });

  it("does not break the site when the session refresh fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const response = await proxy(requestWithOldToken("/es"));
    expect(response.status).toBeLessThan(500);
  });
});

describe("proxy matcher", () => {
  const matcher = new RegExp(`^${config.matcher}$`);

  it("runs for pages in any language", () => {
    for (const path of ["/", "/es", "/en/login", "/es/app", "/en/signup"]) {
      expect(matcher.test(path), path).toBe(true);
    }
  });

  it("skips the auth callback, the API and static files", () => {
    for (const path of ["/auth/callback", "/auth", "/api/health", "/_next/static/chunk.js", "/favicon.ico", "/robots.txt"]) {
      expect(matcher.test(path), path).toBe(false);
    }
  });

  it("does not skip routes that only start with the same letters", () => {
    for (const path of ["/authors", "/apple", "/authentic/page", "/apiary"]) {
      expect(matcher.test(path), path).toBe(true);
    }
  });
});
