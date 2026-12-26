import { describe, expect, it, vi } from "vitest";
import { beginThrottle, clientAddress, throttleKeys, throttleSecret } from "./auth-throttle";

const SECRET = "s".repeat(40);
const open = { data: [{ allowed: true, retry_after_seconds: 0 }], error: null };
const shut = { data: [{ allowed: false, retry_after_seconds: 600 }], error: null };
const supabase = (answer: unknown = open) => ({ rpc: vi.fn(async (...call: [fn: string, args: unknown]) => {
    void call;
    return answer as { data: unknown; error: unknown };
  }) });
const prod = { AUTH_THROTTLE_SECRET: SECRET };

describe("the secret", () => {
  it("is used when it is long enough", () => {
    expect(throttleSecret({ AUTH_THROTTLE_SECRET: SECRET })).toBe(SECRET);
  });

  it("is missing when unset, empty or short, in every environment: there is no default value", () => {
    for (const value of [undefined, "", "short", "x".repeat(31)]) {
      expect(throttleSecret({ AUTH_THROTTLE_SECRET: value }), String(value)).toBeNull();
    }
    expect(throttleSecret({})).toBeNull();
  });
});

describe("the address of the person", () => {
  const h = (values: Record<string, string>) => new Headers(values);

  it("is read from the headers that Vercel sets", () => {
    expect(clientAddress(h({ "x-real-ip": "203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientAddress(h({ "x-real-ip": "2001:db8::1" }))).toBe("2001:db8::1");
    expect(clientAddress(h({ "x-vercel-forwarded-for": "198.51.100.9" }))).toBe("198.51.100.9");
  });

  it("never reads x-forwarded-for, which the client can extend", () => {
    expect(clientAddress(h({ "x-forwarded-for": "198.51.100.9" }))).toBeNull();
    expect(clientAddress(h({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.9" }))).toBe("203.0.113.7");
  });

  it("has no address when there is no header", () => {
    expect(clientAddress(h({}))).toBeNull();
  });

  it("refuses a value that is not an address", () => {
    for (const bad of ["not-an-ip", "999.1.1.1", "'; DROP TABLE x; --", ""]) expect(clientAddress(h({ "x-real-ip": bad })), bad).toBeNull();
  });
});

describe("the keys", () => {
  it("are 64 hex characters and hold neither the email nor the address", () => {
    const keys = throttleKeys(SECRET, "Alice@Example.com", "203.0.113.7");
    for (const key of [keys.account, keys.client!]) {
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      expect(key).not.toMatch(/alice|example|203/i);
    }
    expect(keys.account).not.toBe(keys.client);
  });

  it("treat the case and the spaces of an email as the same account", () => {
    expect(throttleKeys(SECRET, " ALICE@example.com ", null).account).toBe(throttleKeys(SECRET, "alice@example.com", null).account);
  });

  it("change with the secret, so nobody can make the key of another person without it", () => {
    expect(throttleKeys("a".repeat(40), "alice@example.com", null).account).not.toBe(throttleKeys("b".repeat(40), "alice@example.com", null).account);
  });

  it("have no client key without an address", () => {
    expect(throttleKeys(SECRET, "alice@example.com", null).client).toBeNull();
  });
});

describe("beginThrottle", () => {
  const headers = new Headers({ "x-real-ip": "203.0.113.7" });

  it("lets an attempt through and counts a failure on request, with hashes only", async () => {
    const client = supabase();
    const result = await beginThrottle(client, "sign_in", "alice@example.com", headers, prod);
    expect(result.ok).toBe(true);
    if (result.ok) await result.record();
    expect(client.rpc.mock.calls.map((c) => c[0])).toEqual(["check_auth_throttle", "record_auth_failure"]);
    for (const [, args] of client.rpc.mock.calls as unknown as [string, Record<string, string>][]) {
      expect(JSON.stringify(args)).not.toMatch(/alice|example\.com|203\.0\.113/);
      expect(args.p_action).toBe("sign_in");
    }
  });

  it("answers rate_limited when the database refuses, the same for any email", async () => {
    const a = await beginThrottle(supabase(shut), "sign_in", "alice@example.com", headers, prod);
    const b = await beginThrottle(supabase(shut), "sign_in", "ghost@example.com", headers, prod);
    expect(a).toEqual({ ok: false, reason: "rate_limited" });
    expect(b).toEqual(a);
  });

  it("fails closed when the secret is missing in production, without asking the database", async () => {
    const client = supabase();
    const result = await beginThrottle(client, "recovery", "alice@example.com", headers, {});
    expect(result).toEqual({ ok: false, reason: "unavailable" });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("fails closed when the counter errors, throws or answers a wrong shape", async () => {
    const bad = [{ data: null, error: { message: "boom" } }, { data: [], error: null }, { data: [{ allowed: "yes" }], error: null }, { data: "x", error: null }];
    for (const answer of bad) expect(await beginThrottle(supabase(answer), "sign_in", "a@example.com", headers, prod), JSON.stringify(answer)).toEqual({ ok: false, reason: "unavailable" });
    const throwing = { rpc: vi.fn(async () => { throw new Error("network"); }) };
    expect(await beginThrottle(throwing, "sign_in", "a@example.com", headers, prod)).toEqual({ ok: false, reason: "unavailable" });
  });

  it("does not fail the request when counting a failure breaks", async () => {
    const rpc = vi.fn(async (fn: string) => {
      if (fn === "record_auth_failure") throw new Error("down");
      return open;
    });
    const result = await beginThrottle({ rpc } as never, "sign_in", "a@example.com", headers, prod);
    expect(result.ok).toBe(true);
    if (result.ok) await expect(result.record()).resolves.toBeUndefined();
  });

  it("sends no client key when there is no trusted address header", async () => {
    const client = supabase();
    await beginThrottle(client, "sign_in", "a@example.com", new Headers(), prod);
    expect((client.rpc.mock.calls[0] as unknown as [string, { p_client_key: unknown }])[1].p_client_key).toBeNull();
  });
});
