import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Guards for the cookie theft review (issue 42, docs/cookie-theft.md). The session cookies are covered by
 * lib/supabase/session-cookies.test.ts. This file covers the rest: every place that sets a cookie, the locale cookie, nothing readable
 * from JavaScript, and the list of third party origins and scripts.
 */

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({ auth: { getClaims: async () => ({ data: { claims: null }, error: null }) } })),
}));

const SRC = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("..", import.meta.url));

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx|mjs)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

const files = sourceFiles(SRC).map((path) => ({ name: relative(SRC, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));
/** Stylesheets and the public folder are scanned too: they can load a remote font, image or script */
function cssAndPublic() {
  const out: { name: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(css|html|js|json|webmanifest|svg|txt)$/.test(name)) out.push({ name: relative(ROOT, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") });
    }
  };
  walk(SRC);
  walk(join(ROOT, "public"));
  return out;
}
const withText = (pattern: RegExp) => files.filter((file) => pattern.test(file.text)).map((file) => file.name).sort();

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test_key_value");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("every cookie the app sets", () => {
  it("is written in a known place only", () => {
    // A new place that writes a cookie must be reviewed for HttpOnly, Secure, SameSite and what it stores, then added here with the reason
    expect(withText(/cookies\(\)\.set|cookieStore\.set|\.cookies\.set\(|cookies\.set\(|set-cookie/i)).toEqual([
      "lib/supabase/proxy.ts", // session cookies of the proxy, options from sessionCookieOptions
      "lib/supabase/server.ts", // session cookies of server actions and routes, options from sessionCookieOptions
    ]);
    // The locale cookie is written by next-intl in the proxy, see the test below
    // Reading the cookie store is also limited to the same two files (the Supabase clients)
    expect(withText(/\bcookies\(\)/)).toEqual(["lib/supabase/server.ts"]);
  });

  it("is never set or read from the browser with document.cookie, localStorage or sessionStorage", () => {
    expect(withText(/document\.cookie|localStorage|sessionStorage|indexedDB|cookieStore\b.*\bwindow/)).toEqual([]);
  });

  it("uses a Supabase client built only with the session cookie options, and none in the browser", () => {
    expect(withText(/createBrowserClient/)).toEqual([]);
    for (const name of withText(/createServerClient\(/)) {
      const text = files.find((file) => file.name === name)?.text ?? "";
      expect(text, name).toContain("cookieOptions: sessionCookieOptions");
    }
    expect(withText(/createServerClient\(/)).toEqual(["lib/supabase/proxy.ts", "lib/supabase/server.ts"]);
  });

  it("has a public Supabase key only, the secret key never reaches a cookie or the client", () => {
    expect(withText(/SERVICE_ROLE|SECRET_KEY/)).toEqual([]);
  });
});

describe("the locale cookie", () => {
  const localeSetCookie = async () => {
    const proxy = (await import("./proxy")).default;
    const response = await proxy(new NextRequest("https://gym.test/en/login", { headers: { cookie: "NEXT_LOCALE=es" } }));
    return response.headers.get("set-cookie") ?? "";
  };

  it("holds only a locale and is site wide and SameSite lax", async () => {
    const cookie = await localeSetCookie();
    expect(cookie).toMatch(/^NEXT_LOCALE=(es|en);/);
    expect(cookie).toContain("Path=/");
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it("is Secure in production and not on a local http server", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await localeSetCookie()).toMatch(/;\s*Secure/i);
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "test");
    expect(await localeSetCookie()).not.toMatch(/;\s*Secure/i);
  });

  it("is the only cookie the proxy adds for a visitor with no session, which sets the locale cookie when the path changes it", async () => {
    const proxy = (await import("./proxy")).default;
    const response = await proxy(new NextRequest("https://gym.test/en/login", { headers: { cookie: "NEXT_LOCALE=es" } }));
    expect(response.headers.getSetCookie().map((cookie) => cookie.split("=")[0])).toEqual(["NEXT_LOCALE"]);
  });
});

describe("third party origins and scripts", () => {
  // Every external origin the app may talk to or load code from. A new one needs a reason here, in docs/cookie-theft.md and in the pull request
  const ALLOWED_ORIGINS: Record<string, string> = {
    "https://challenges.cloudflare.com":
      "Cloudflare Turnstile CAPTCHA, optional, only with NEXT_PUBLIC_TURNSTILE_SITE_KEY set. frame-src and connect-src, and the api.js script loaded with the nonce (ADR 0020)",
  };

  const originsOf = (csp: string) => [...new Set(csp.match(/https?:\/\/[^\s;'"]+/g) ?? [])].sort();

  it("lists only allowed origins in the policy, with Turnstile on and off", async () => {
    const { buildCsp } = await import("./lib/csp");
    for (const dev of [true, false]) {
      expect(originsOf(buildCsp("n", { dev }))).toEqual([]);
      expect(originsOf(buildCsp("n", { dev, turnstile: true }))).toEqual(Object.keys(ALLOWED_ORIGINS));
    }
  });

  it("names no wildcard, scheme source or unsafe keyword in any fetch directive", async () => {
    const { buildCsp } = await import("./lib/csp");
    const csp = buildCsp("n", { dev: false, turnstile: true });
    expect(csp).not.toMatch(/\*|\shttps?:(\s|;|$)|unsafe-inline|unsafe-eval|unsafe-hashes/);
    // data: and blob: only for images
    for (const part of csp.split("; ")) {
      if (/(\s)(data|blob):/.test(part)) expect(part.startsWith("img-src ")).toBe(true);
    }
  });

  it("has no external URL in the source outside the allowed list", () => {
    const found = new Set<string>();
    const all = [...files, ...cssAndPublic()];
    for (const file of all) {
      for (const url of file.text.match(/(?:https?|wss?):\/\/[A-Za-z0-9.-]+/g) ?? []) found.add(url.replace(/^wss?/, "https"));
      // Protocol relative urls and css imports pull code or images from a host too
      expect(file.text, file.name).not.toMatch(/(?:["'(=\s])\/\/[A-Za-z0-9-]+\.[A-Za-z]{2,}/);
      expect(file.text, file.name).not.toMatch(/@import\s+(?:url\()?["']?(?:https?:)?\/\//);
    }
    const unknown = [...found].filter((url) => !(url in ALLOWED_ORIGINS) && !/^https?:\/\/(localhost|127\.0\.0\.1|example\.com)$/.test(url));
    expect(unknown).toEqual([]);
  });

  it("loads no script tag, inline script, Next script component, remote image, or font host by hand", () => {
    expect(withText(/<script|<Script\b|next\/script|dangerouslySetInnerHTML/)).toEqual([]);
    expect(withText(/<iframe/)).toEqual([]);
    expect(readFileSync(join(ROOT, "next.config.mjs"), "utf8")).not.toMatch(/remotePatterns|domains\s*:|images\s*:/);
  });

  it("injects the Turnstile script from one file only", () => {
    expect(withText(/TURNSTILE_SRC|TURNSTILE_SCRIPT_URL/)).toEqual(["lib/captcha.ts", "lib/turnstile.ts"]);
  });

  it("depends on no analytics, tag manager, chat or tracking package", () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const banned = /analytics|gtag|google-tag|segment|mixpanel|posthog|hotjar|sentry|intercom|crisp|fullstory|clarity|plausible|amplitude|datadog|logrocket|@vercel\/(analytics|speed-insights)/i;
    expect(Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).filter((name) => banned.test(name))).toEqual([]);
  });
});
