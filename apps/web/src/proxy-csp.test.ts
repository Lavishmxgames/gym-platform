import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({ auth: { getClaims: async () => ({ data: { claims: { sub: "user" } }, error: null }) } })),
}));

import proxy from "./proxy";

const HOST = "https://challenges.cloudflare.com";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test_key_value");
});
afterEach(() => vi.unstubAllEnvs());

const policyOf = async () => {
  const response = await proxy(new NextRequest("http://localhost:3000/es/login"));
  return response.headers.get("content-security-policy-report-only") ?? "";
};

describe("the proxy wires the Turnstile switch into the policy", () => {
  it("names the host only with the site key set, and keeps the nonce and the report only header", async () => {
    const off = await policyOf();
    expect(off).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(off).not.toContain(HOST);

    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA");
    const on = await policyOf();
    expect(on).toContain(`frame-src ${HOST}`);
    expect(on).toContain(`connect-src 'self' ${HOST}`);
    expect(on.split(HOST).length - 1).toBe(2);
    expect(on).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'( 'unsafe-eval')?;/);
  });

  it("does not turn it on for a value that is not a site key", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "true");
    expect(await policyOf()).not.toContain(HOST);
  });

  it("keeps enforcing when CSP_ENFORCE is true, with the host", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA");
    vi.stubEnv("CSP_ENFORCE", "true");
    const response = await proxy(new NextRequest("http://localhost:3000/es/login"));
    expect(response.headers.get("content-security-policy")).toContain(HOST);
    expect(response.headers.get("content-security-policy-report-only")).toBeNull();
  });

  it("forbids framing in the policy, in report only mode and when enforced", async () => {
    const report = await proxy(new NextRequest("http://localhost:3000/es/login"));
    expect(report.headers.get("content-security-policy-report-only")).toContain("frame-ancestors 'none'");
    vi.stubEnv("CSP_ENFORCE", "true");
    const enforced = await proxy(new NextRequest("http://localhost:3000/en/app"));
    expect(enforced.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });
});
