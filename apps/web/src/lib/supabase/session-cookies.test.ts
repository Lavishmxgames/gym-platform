import { beforeEach, describe, expect, it, vi } from "vitest";

// Session cookie settings and lifetime (issue 45, docs/session-security.md). The session library is replaced, it writes cookies the way the
// real one does: with the 400 day maximum it forces on every write.
const written: { name: string; value: string; options: Record<string, unknown> }[] = [];
const libraryMaxAge = 400 * 24 * 60 * 60;

vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [],
    set: (name: string, value: string, options: Record<string, unknown>) => written.push({ name, value, options }),
  }),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(
    (
      _url: string,
      _key: string,
      options: { cookies: { setAll: (cookies: { name: string; value: string; options: object }[]) => void } },
    ) => ({
      auth: {
        getUser: async () => {
          options.cookies.setAll([
            { name: "sb-test-auth-token", value: "NEW", options: { path: "/", maxAge: libraryMaxAge } },
            { name: "sb-test-auth-token.1", value: "", options: { path: "/", maxAge: 0 } },
          ]);
          return { data: { user: null }, error: null };
        },
      },
    }),
  ),
}));

import { capCookieLifetime, SESSION_COOKIE_MAX_AGE_SECONDS, sessionCookieOptions } from "./cookies";
import { createClient } from "./server";

beforeEach(() => {
  written.length = 0;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key_value";
});

describe("session cookie options", () => {
  it("are httpOnly, lax and site wide", () => {
    expect(sessionCookieOptions).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });

  it("are secure in production and not on a local http server", async () => {
    const source = (await import("node:fs")).readFileSync(new URL("./cookies.ts", import.meta.url), "utf8");
    expect(source).toContain('secure: process.env.NODE_ENV === "production"');
  });

  it("carry no domain, so the cookie stays on the host that set it", () => {
    expect(sessionCookieOptions).not.toHaveProperty("domain");
  });
});

describe("session cookie lifetime", () => {
  it("is 30 days, not the 400 days of the library", () => {
    expect(SESSION_COOKIE_MAX_AGE_SECONDS).toBe(2_592_000);
    expect(capCookieLifetime({ maxAge: libraryMaxAge }).maxAge).toBe(SESSION_COOKIE_MAX_AGE_SECONDS);
  });

  it("keeps a removal and a shorter lifetime as they are, and adds none", () => {
    expect(capCookieLifetime({ maxAge: 0 }).maxAge).toBe(0);
    expect(capCookieLifetime({ maxAge: 60 }).maxAge).toBe(60);
    expect(capCookieLifetime({ path: "/" })).toEqual({ path: "/" });
  });

  it("does not change the other options", () => {
    expect(capCookieLifetime({ path: "/", httpOnly: true, maxAge: libraryMaxAge })).toEqual({ path: "/", httpOnly: true, maxAge: SESSION_COOKIE_MAX_AGE_SECONDS });
  });

  it("is applied to the cookies the server client writes, and a removal still removes", async () => {
    const supabase = await createClient();
    await supabase.auth.getUser();
    expect(written.find((c) => c.name === "sb-test-auth-token")?.options.maxAge).toBe(SESSION_COOKIE_MAX_AGE_SECONDS);
    expect(written.find((c) => c.name === "sb-test-auth-token.1")?.options.maxAge).toBe(0);
  });
});
