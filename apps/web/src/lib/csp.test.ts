import { describe, expect, it } from "vitest";
import { buildCsp, createNonce, cspHeaderName, isCspEnforced } from "./csp";

describe("content security policy", () => {
  it("creates a different base64 nonce each time", () => {
    const a = createNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(createNonce()).not.toBe(a);
  });

  it("puts the nonce in script and style sources and trusts no inline code", () => {
    const csp = buildCsp("abc123==", { dev: false });
    expect(csp).toContain("script-src 'self' 'nonce-abc123==' 'strict-dynamic'");
    expect(csp).toContain("style-src 'self' 'nonce-abc123=='");
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toContain("unsafe-eval");
  });

  it("blocks plugins, framing, base tag changes and foreign form targets", () => {
    const csp = buildCsp("n", { dev: false });
    for (const rule of ["object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"]) {
      expect(csp).toContain(rule);
    }
  });

  it("allows no inline event handler attribute", () => {
    for (const dev of [true, false]) expect(buildCsp("n", { dev })).toContain("script-src-attr 'none'");
  });

  it("only allows eval in development", () => {
    expect(buildCsp("n", { dev: true })).toContain("'unsafe-eval'");
    expect(buildCsp("n", { dev: false })).not.toContain("'unsafe-eval'");
  });

  it("upgrades insecure requests only in production", () => {
    expect(buildCsp("n", { dev: false })).toContain("upgrade-insecure-requests");
    expect(buildCsp("n", { dev: true })).not.toContain("upgrade-insecure-requests");
  });

  it("reports violations to our own endpoint", () => {
    expect(buildCsp("n")).toContain("report-uri /api/csp-report");
  });

  describe("Cloudflare Turnstile", () => {
    const host = "https://challenges.cloudflare.com";
    const directive = (csp: string, name: string) => csp.split("; ").find((part) => part.startsWith(`${name} `));

    it("does not change the policy at all when it is off", () => {
      for (const dev of [true, false]) {
        const off = buildCsp("n", { dev });
        expect(off).toBe(buildCsp("n", { dev, turnstile: false }));
        expect(off).not.toContain("cloudflare");
        expect(directive(off, "frame-src")).toBeUndefined();
        expect(directive(off, "connect-src")).toBe("connect-src 'self'");
      }
    });

    it("adds the one host to frame-src and connect-src, and leaves script-src with the nonce and strict-dynamic only", () => {
      const csp = buildCsp("abc==", { dev: false, turnstile: true });
      expect(directive(csp, "script-src")).toBe("script-src 'self' 'nonce-abc==' 'strict-dynamic'");
      expect(directive(csp, "frame-src")).toBe(`frame-src ${host}`);
      expect(directive(csp, "connect-src")).toBe(`connect-src 'self' ${host}`);
      expect(csp).not.toContain("unsafe-inline");
    });

    it("widens nothing else: the other directives are identical and the host appears exactly twice", () => {
      const off = buildCsp("n", { dev: false });
      const on = buildCsp("n", { dev: false, turnstile: true });
      const names = (csp: string) => csp.split("; ").map((part) => part.split(" ")[0]);
      expect(names(on).filter((name) => !names(off).includes(name))).toEqual(["frame-src"]);
      for (const name of ["default-src", "script-src", "style-src", "img-src", "font-src", "object-src", "base-uri", "form-action", "frame-ancestors", "report-uri", "upgrade-insecure-requests"]) {
        expect(directive(on, name) ?? on.split("; ").find((part) => part === name)).toBe(directive(off, name) ?? off.split("; ").find((part) => part === name));
      }
      expect(on.split(host).length - 1).toBe(2);
      // No wildcard and no other host, not even for Cloudflare
      expect(on).not.toMatch(/\*|http:|(^|[ ;])https:(\s|;|$)/);
      expect(on.match(/https:\/\/[^\s;]+/g)).toEqual([host, host]);
    });

    it("keeps development eval out of production with it on", () => {
      expect(buildCsp("n", { dev: false, turnstile: true })).not.toContain("unsafe-eval");
      expect(buildCsp("n", { dev: true, turnstile: true })).toContain("'unsafe-eval'");
    });
  });

  it("reports only unless enforcement is switched on explicitly", () => {
    expect(isCspEnforced({})).toBe(false);
    expect(isCspEnforced({ CSP_ENFORCE: "yes" })).toBe(false);
    expect(isCspEnforced({ CSP_ENFORCE: "true" })).toBe(true);
    expect(cspHeaderName(false)).toBe("Content-Security-Policy-Report-Only");
    expect(cspHeaderName(true)).toBe("Content-Security-Policy");
  });
});
