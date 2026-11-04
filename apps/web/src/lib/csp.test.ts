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

  it("reports only unless enforcement is switched on explicitly", () => {
    expect(isCspEnforced({})).toBe(false);
    expect(isCspEnforced({ CSP_ENFORCE: "yes" })).toBe(false);
    expect(isCspEnforced({ CSP_ENFORCE: "true" })).toBe(true);
    expect(cspHeaderName(false)).toBe("Content-Security-Policy-Report-Only");
    expect(cspHeaderName(true)).toBe("Content-Security-Policy");
  });
});
