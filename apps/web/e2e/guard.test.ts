import { describe, expect, it } from "vitest";
import { ACCOUNT_NAMES, ACCOUNT_VARS, checkPublishableKey, checkQaeUrl, DEV_REF, isSyntheticEmail, loadE2eConfig, QAE_REF } from "./guard";

// Fake values only. The guard is what keeps the suite away from gym-dev and production (issue 56)
const good = (): Record<string, string> => {
  const env: Record<string, string> = { E2E_SUPABASE_URL: `https://${QAE_REF}.supabase.co`, E2E_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fake" };
  for (const name of ACCOUNT_NAMES) {
    env[ACCOUNT_VARS[name].email] = `e2e-${name.toLowerCase()}@example.test`;
    env[ACCOUNT_VARS[name].password] = "not-a-real-password";
  }
  return env;
};

describe("checkQaeUrl", () => {
  it("accepts the QAE project, with or without a trailing slash", () => {
    expect(checkQaeUrl(`https://${QAE_REF}.supabase.co`)).toEqual({ ok: true });
    expect(checkQaeUrl(`https://${QAE_REF}.supabase.co/`)).toEqual({ ok: true });
    expect(checkQaeUrl(`  https://${QAE_REF}.supabase.co 
`)).toEqual({ ok: true });
  });

  it.each([
    ["gym-dev", `https://${DEV_REF}.supabase.co`],
    ["another project", "https://abcdefghijklmnopqrst.supabase.co"],
    ["plain http", `http://${QAE_REF}.supabase.co`],
    ["the QAE name as a subdomain of another host", `https://${QAE_REF}.supabase.co.evil.example.com`],
    ["the QAE name as a prefix", `https://x${QAE_REF}.supabase.co`],
    ["credentials in the URL", `https://${QAE_REF}.supabase.co@evil.example.com`],
    ["a path", `https://${QAE_REF}.supabase.co/rest/v1`],
    ["a query string", `https://${QAE_REF}.supabase.co/?a=b`],
    ["a port", `https://${QAE_REF}.supabase.co:8443`],
    ["localhost", "http://localhost:54321"],
    ["text that is not a URL", "not a url"],
    ["nothing", undefined],
    ["an empty text", ""],
  ])("refuses %s", (_label, url) => {
    expect(checkQaeUrl(url).ok).toBe(false);
  });
});

describe("checkPublishableKey", () => {
  const jwt = (role: string, ref: string = QAE_REF) => `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ role, ref })).toString("base64url")}.sig`;

  it("accepts a publishable key and a legacy anon key", () => {
    expect(checkPublishableKey("sb_publishable_fake").ok).toBe(true);
    expect(checkPublishableKey(jwt("anon")).ok).toBe(true);
  });

  it("refuses a secret key, a service role key and anything else", () => {
    expect(checkPublishableKey("sb_secret_fake").ok).toBe(false);
    expect(checkPublishableKey(jwt("service_role")).ok).toBe(false);
    expect(checkPublishableKey(jwt("anon", DEV_REF)).ok).toBe(false);
    expect(checkPublishableKey("hello").ok).toBe(false);
    expect(checkPublishableKey(undefined).ok).toBe(false);
  });
});

describe("isSyntheticEmail", () => {
  it("accepts only e2e- addresses of the reserved domain", () => {
    expect(isSyntheticEmail("e2e-main@example.test")).toBe(true);
    expect(isSyntheticEmail("person@example.test")).toBe(false);
    expect(isSyntheticEmail("e2e-main@example.com")).toBe(false);
    expect(isSyntheticEmail("e2e-main@example.test.evil.com")).toBe(false);
  });
});

describe("loadE2eConfig", () => {
  it("returns the configuration when everything is right", () => {
    const config = loadE2eConfig(good());
    expect(config.supabaseUrl).toBe(`https://${QAE_REF}.supabase.co`);
    expect(loadE2eConfig({ ...good(), E2E_SUPABASE_URL: ` https://${QAE_REF}.supabase.co/ ` }).supabaseUrl).toBe(`https://${QAE_REF}.supabase.co`);
    expect(Object.keys(config.accounts)).toEqual([...ACCOUNT_NAMES]);
  });

  it("refuses gym-dev and does not print the values it saw", () => {
    const env = { ...good(), E2E_SUPABASE_URL: `https://${DEV_REF}.supabase.co`, E2E_USER_PASSWORD: "super-secret-value" };
    expect(() => loadE2eConfig(env)).toThrow(/gym-dev/);
    try {
      loadE2eConfig(env);
    } catch (error) {
      expect(String(error)).not.toContain("super-secret-value");
    }
  });

  it("lists the NAMES of the missing variables", () => {
    const env = good();
    delete env.E2E_SUPABASE_PUBLISHABLE_KEY;
    delete env.E2E_MOBILE_USER_PASSWORD;
    expect(() => loadE2eConfig(env)).toThrow(/E2E_SUPABASE_PUBLISHABLE_KEY is not set[\s\S]*E2E_MOBILE_USER_PASSWORD is not set/);
  });

  it("refuses a real looking address", () => {
    expect(() => loadE2eConfig({ ...good(), E2E_USER_EMAIL: "someone@gmail.com" })).toThrow(/synthetic/);
  });
});
