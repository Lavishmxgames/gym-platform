import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { routing } from "./i18n/routing";
// @ts-expect-error the config is plain JavaScript without types
import nextConfig from "../next.config.mjs";

// The matcher library bundled with Next.js, the one it uses for these rules
const { pathToRegexp } = createRequire(import.meta.url)("next/dist/compiled/path-to-regexp") as {
  pathToRegexp: (path: string) => RegExp;
};

type Rule = { source: string; headers: { key: string; value: string }[] };

describe("next.config headers, independent of the proxy", () => {
  it("sends the security headers on every path", async () => {
    const rules: Rule[] = await nextConfig.headers();
    const all = rules.find((rule) => rule.source === "/(.*)");
    const keys = all?.headers.map((header) => header.key);
    expect(keys).toEqual(
      expect.arrayContaining(["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy", "Strict-Transport-Security"]),
    );
  });

  it("sends HSTS for at least one year with subdomains, and never preload", async () => {
    const rules: Rule[] = await nextConfig.headers();
    const all = rules.find((rule) => rule.source === "/(.*)");
    const value = all?.headers.find((header) => header.key === "Strict-Transport-Security")?.value ?? "";
    expect(Number(/max-age=(\d+)/.exec(value)?.[1])).toBeGreaterThanOrEqual(31536000);
    expect(value).toContain("includeSubDomains");
    // preload is a decision of the owner, it is hard to undo
    expect(value).not.toContain("preload");
  });

  it("denies framing with X-Frame-Options on every path, and no other rule changes it", async () => {
    const rules: Rule[] = await nextConfig.headers();
    const all = rules.find((rule) => rule.source === "/(.*)");
    expect(all?.headers.find((header) => header.key === "X-Frame-Options")?.value).toBe("DENY");
    const pattern = pathToRegexp("/(.*)");
    for (const path of ["/", "/es/login", "/en/app/log/x.y", "/api/csp-report", "/auth/callback", "/icons/icon-192.png"]) expect(pattern.test(path), path).toBe(true);
    const others = rules.filter((rule) => rule !== all);
    expect(others.some((rule) => rule.headers.some((header) => header.key === "X-Frame-Options"))).toBe(false);
  });

  it("sends no-store on the private area and on nothing public", async () => {
    const rules: Rule[] = await nextConfig.headers();
    const withCache = rules.filter((rule) => rule.headers.some((header) => header.key === "Cache-Control"));
    expect(withCache.map((rule) => rule.source)).toEqual([`/:locale(${routing.locales.join("|")})/app/:path*`]);
    expect(withCache[0]?.headers.find((header) => header.key === "Cache-Control")?.value).toContain("no-store");
  });

  it("matches the private area, also with a dotted segment, and nothing public", async () => {
    const rules: Rule[] = await nextConfig.headers();
    const rule = rules.find((r) => r.headers.some((h) => h.key === "Cache-Control"));
    const pattern = pathToRegexp(rule?.source ?? "");
    const uuid = "11111111-1111-4111-8111-111111111111";
    for (const path of ["/es/app", "/en/app/log/x.y", `/es/app/log/${uuid}`]) expect(pattern.test(path), path).toBe(true);
    for (const path of ["/es/login", "/es/manifest.webmanifest", "/icons/icon-192.png", "/fr/app"]) expect(pattern.test(path), path).toBe(false);
  });
});
