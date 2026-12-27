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
          options.cookies.setAll([{ ...refreshed, options: { path: "/", maxAge: 400 * 24 * 60 * 60 } }], {
            "Cache-Control": "private, no-store",
          });
          return { data: { claims: { sub: "user" } }, error: null };
        },
      },
    }),
  ),
}));

import { createServerClient } from "@supabase/ssr";
import { routing } from "./i18n/routing";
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

  it("lowers the lifetime of the refreshed cookie from 400 to 30 days", async () => {
    const response = await proxy(requestWithOldToken("/es/app"));
    expect(response.headers.get("set-cookie")).toContain("Max-Age=2592000");
    expect(response.headers.get("set-cookie")).not.toContain("Max-Age=34560000");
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

  it("lets the manifest and the icons through without a session and without a locale redirect", () => {
    // These known public files are the only paths with a dot that skip the proxy
    for (const path of ["/manifest.webmanifest", "/es/manifest.webmanifest", "/en/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/images/home/gym-barbell-rack-960.webp", "/images/home/gym-pulleys-bw-1440.webp", "/videos/home/demo-es.mp4", "/videos/home/demo-en.webm", "/videos/home/demo-es.vtt", "/videos/home/demo-en-poster.webp"]) {
      expect(matcher.test(path), path).toBe(false);
    }
  });

  it("runs for private paths with a dot in any segment", () => {
    const paths = [
      "/es/app/log/x.y",
      "/es/app/foo.bar",
      "/en/app/account/export.json",
      "/app/x.y",
      "/en/app/programs/abc.def",
      "/es/app/progress/a.b",
      "/es/app/log/x.webmanifest",
      "/es/app/manifest.webmanifest",
      "/es/app/icons/icon-192.png",
      "/es/app.js",
      "/es/login.json",
      "/xx/manifest.webmanifest",
      "/manifest.webmanifest/extra",
      "/es/manifest.webmanifest/x",
      "/icons/sub/icon.png",
      "/icons/icon.svg",
      "/images/home/sub/a.webp",
      "/videos/home/sub/a.mp4",
      "/videos/home/a.mov",
      "/videos/other/a.mp4",
      "/es/app/videos/home/a.mp4",
      "/images/home/a.png",
      "/images/other/a.webp",
      "/es/app/images/home/a.webp",
      "/images/home/a.webp/x",
      "/favicon.ico/x",
      "/x/favicon.ico",
      "/.env",
    ];
    for (const path of paths) expect(matcher.test(path), path).toBe(true);
  });

  it("keeps Next.js assets out and the public files as they are", () => {
    for (const path of ["/_next/static/a.js", "/_next/image", "/favicon.ico", "/manifest.webmanifest", "/robots.txt"]) {
      expect(matcher.test(path), path).toBe(false);
    }
  });

  it("names every supported language for the per language manifest", () => {
    for (const locale of routing.locales) expect(matcher.test(`/${locale}/manifest.webmanifest`), locale).toBe(false);
    expect(config.matcher).toContain(`(?:${routing.locales.join("|")})/`);
  });

  it("still runs for the private home the app starts at", () => {
    for (const path of ["/es/app", "/en/app"]) expect(matcher.test(path), path).toBe(true);
  });

  it("does not skip routes that only start with the same letters", () => {
    for (const path of ["/authors", "/apple", "/authentic/page", "/apiary"]) {
      expect(matcher.test(path), path).toBe(true);
    }
  });
});

describe("proxy on a private path with a dot", () => {
  it("keeps no-store, the nonce and the refreshed session", async () => {
    for (const path of ["/es/app/log/x.y", "/en/app/programs/abc.def"]) {
      const response = await proxy(requestWithOldToken(path));
      expect(response.headers.get("cache-control"), path).toContain("no-store");
      expect(response.headers.get("content-security-policy-report-only"), path).toMatch(/nonce-[A-Za-z0-9+/]+=*/);
      expect(response.headers.get("set-cookie"), path).toContain("NEW-TOKEN");
    }
  });
});

describe("proxy content security policy", () => {
  afterEach(() => {
    delete process.env.CSP_ENFORCE;
  });

  it("reports only by default and gives the page the same nonce", async () => {
    const response = await proxy(requestWithOldToken("/es/app"));
    const policy = response.headers.get("content-security-policy-report-only");
    expect(policy).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/]+=*'/);
    expect(response.headers.get("content-security-policy")).toBeNull();
    expect(response.headers.get("x-middleware-request-content-security-policy-report-only")).toBe(policy);
  });

  it("enforces when CSP_ENFORCE is true", async () => {
    process.env.CSP_ENFORCE = "true";
    const response = await proxy(requestWithOldToken("/es/app"));
    expect(response.headers.get("content-security-policy")).toContain("script-src");
    expect(response.headers.get("content-security-policy-report-only")).toBeNull();
  });

  it("uses a new nonce on every request", async () => {
    const a = (await proxy(requestWithOldToken("/es/app"))).headers.get("content-security-policy-report-only");
    const b = (await proxy(requestWithOldToken("/es/app"))).headers.get("content-security-policy-report-only");
    expect(a).not.toBe(b);
  });

  it("ignores a policy sent by the client", async () => {
    const request = new NextRequest("http://localhost:3000/es/app", {
      headers: { "content-security-policy-report-only": "script-src 'nonce-FORGED'" },
    });
    const response = await proxy(request);
    expect(response.headers.get("content-security-policy-report-only")).not.toContain("FORGED");
    expect(response.headers.get("x-middleware-request-content-security-policy-report-only")).not.toContain("FORGED");
  });

  it("ignores the opposite header sent by the client", async () => {
    const request = new NextRequest("http://localhost:3000/es/app", {
      headers: { "content-security-policy": "script-src 'nonce-FORGED'" },
    });
    const response = await proxy(request);
    expect(response.headers.get("x-middleware-request-content-security-policy")).toBeNull();
    expect(response.headers.get("x-middleware-request-content-security-policy-report-only")).not.toContain("FORGED");
  });

  it("sends the policy on a redirect to the localized path", async () => {
    const response = await proxy(requestWithOldToken("/"));
    expect(response.headers.get("location")).toContain("/es");
    expect(response.headers.get("content-security-policy-report-only")).toContain("script-src");
  });

  it("keeps the refreshed cookie on the request the page sees, with the policy header added", async () => {
    const response = await proxy(requestWithOldToken("/es/app"));
    expect(response.headers.get("x-middleware-request-cookie")).toContain("NEW-TOKEN");
    expect(response.headers.get("x-middleware-request-content-security-policy-report-only")).toContain("nonce-");
  });

  it("puts the nonce on the request header when enforcing", async () => {
    process.env.CSP_ENFORCE = "true";
    const response = await proxy(requestWithOldToken("/es/app"));
    expect(response.headers.get("x-middleware-request-content-security-policy")).toContain("nonce-");
  });

  it("ignores a forged report only header when enforcing", async () => {
    process.env.CSP_ENFORCE = "true";
    const request = new NextRequest("http://localhost:3000/es/app", {
      headers: { "content-security-policy-report-only": "script-src 'nonce-FORGED'" },
    });
    const response = await proxy(request);
    expect(response.headers.get("x-middleware-request-content-security-policy-report-only")).toBeNull();
    expect(response.headers.get("x-middleware-request-content-security-policy")).not.toContain("FORGED");
  });
});

describe("the path header of the consent gate (ADR 0021)", () => {
  it("forwards the real path of the request to the app", async () => {
    const response = await proxy(requestWithOldToken("/es/app/log"));
    expect(response.headers.get("x-middleware-request-x-gym-pathname")).toBe("/es/app/log");
  });

  it("overwrites a value sent by the client: a spoofed consent path never reaches the app", async () => {
    const request = new NextRequest("http://localhost:3000/es/app/log", {
      headers: { cookie: "sb-test-auth-token=OLD-TOKEN", "x-gym-pathname": "/es/app/consent" },
    });
    const response = await proxy(request);
    expect(response.headers.get("x-middleware-request-x-gym-pathname")).toBe("/es/app/log");
  });
});

// GHSA-xg96-vg5r-gpm6: a long Accept-Language header kept the locale detection busy for seconds before next-intl 4.16.3
describe("locale detection with a very long Accept-Language header", () => {
  // About 14 KB of distinct tags, close to the 16 KB header limit of Node.js, varied per request as an attacker would
  const longHeader = (seed: string) =>
    [...Array.from({ length: 1500 }, (_, i) => `fr-x-${seed}${i.toString(36)}`), "en;q=0.1"].join(",");

  it("answers fast and still redirects to a supported language", async () => {
    for (const seed of ["a", "b"]) {
      const request = new NextRequest("http://localhost:3000/login", { headers: { "accept-language": longHeader(seed) } });
      const started = performance.now();
      const response = await proxy(request);
      const elapsed = performance.now() - started;
      expect(new URL(response.headers.get("location") ?? "").pathname).toMatch(/^\/(es|en)\/login$/);
      // About 15 ms with the fix and about 900 ms with the affected matcher on a laptop, so the bound leaves room for a slow machine
      expect(elapsed).toBeLessThan(300);
    }
  });
});

// GHSA-xccw-x2vr-f6qm (next-intl up to 4.17.2): the middleware decoded the path and dropped tabs and line breaks, then rewrote the request
// to the normalized route. A path check that ran before the middleware did not recognize it. Authorization is in the database, but the page
// gates also read the path, so a not normalized path must never be served as the real one
describe("proxy with a path that is not normalized", () => {
  it.each(["/es/%61pp", "/es/ap%09p", "/es/ap%0Ap", "/e%09s/app"])("does not serve %s as the app page", async (path) => {
    const response = await proxy(requestWithOldToken(path));
    const rewrite = response.headers.get("x-middleware-rewrite") ?? "";
    expect(new URL(rewrite || "http://localhost:3000/none").pathname).not.toBe("/es/app");
  });

  it("still serves the normal path", async () => {
    const response = await proxy(requestWithOldToken("/es/app"));
    expect(new URL(response.headers.get("x-middleware-rewrite") ?? "http://localhost:3000/es/app").pathname).toBe("/es/app");
  });
});
