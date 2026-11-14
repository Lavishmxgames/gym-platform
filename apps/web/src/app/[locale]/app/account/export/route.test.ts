import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  signInWithPassword: vi.fn(),
  rpc: vi.fn(),
  cookieSignIn: vi.fn(),
  cookieSignOut: vi.fn(),
  temporarySignOut: vi.fn(),
}));

// The client of the person (cookies) counts the attempt and confirms who they are. The temporary client keeps nothing:
// it signs in with the password, makes the single call for the export and is closed. Both share the `rpc` mock, which
// answers by the name of the function, so the order of the calls stays visible
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser, signInWithPassword: mocks.cookieSignIn, signOut: mocks.cookieSignOut },
    rpc: mocks.rpc,
  }),
}));
vi.mock("@/lib/supabase/ephemeral", () => ({
  createEphemeralClient: () => ({
    auth: { signInWithPassword: mocks.signInWithPassword, signOut: mocks.temporarySignOut },
    rpc: mocks.rpc,
  }),
}));

import { POST } from "./route";

const { getUser, signInWithPassword, rpc, cookieSignIn, cookieSignOut, temporarySignOut } = mocks;

const ME = "00000000-0000-4000-8000-000000000001";
const SECRET_VALUE = "knee hurts, 91.5 kg, squat 180";
const doc = (overrides: object = {}) => ({
  format: "gym-account-export",
  format_version: 1,
  exported_at: "2026-11-06T10:00:00+00:00",
  user_id: ME,
  daily_check_ins: [{ notes: SECRET_VALUE }],
  ...overrides,
});
const allowed = { data: [{ allowed: true, retry_after_seconds: 0 }], error: null };
const PASSWORD = "the-current-password";

const call = (
  body: string | undefined = `currentPassword=${PASSWORD}`,
  headers: Record<string, string> = { origin: "https://app.example", host: "app.example", "content-type": "application/x-www-form-urlencoded" },
) => POST(new Request("https://app.example/es/app/account/export", { method: "POST", headers, body }));

const readJson = async (response: Response) => (await response.json()) as Record<string, unknown>;

beforeEach(() => {
  for (const mock of [getUser, signInWithPassword, rpc, cookieSignIn, cookieSignOut, temporarySignOut]) mock.mockReset();
  temporarySignOut.mockResolvedValue({ error: null });
  getUser.mockResolvedValue({ data: { user: { id: ME, email: "alice@example.com" } }, error: null });
  signInWithPassword.mockResolvedValue({ error: null });
  rpc.mockImplementation(async (name: string) => (name === "begin_password_attempt" ? allowed : { data: doc(), error: null }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the request is checked before anything is read or spent", () => {
  it("refuses a post from another site, with no Origin header, or a forged one", async () => {
    for (const headers of [
      { host: "app.example", "content-type": "application/x-www-form-urlencoded" },
      { origin: "https://evil.example", host: "app.example", "content-type": "application/x-www-form-urlencoded" },
      { origin: "null", host: "app.example", "content-type": "application/x-www-form-urlencoded" },
    ]) {
      const response = await call(undefined, headers);
      expect(response.status).toBe(403);
      expect(await readJson(response)).toEqual({ error: "bad_origin" });
    }
    expect(getUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a body that is not a form, an empty one, a missing password, a too long one, and a huge one", async () => {
    const json = { origin: "https://app.example", host: "app.example", "content-type": "application/json" };
    expect((await call(JSON.stringify({ currentPassword: PASSWORD }), json)).status).toBe(400);
    for (const body of ["", "other=1", "currentPassword=", `currentPassword=${"x".repeat(73)}`]) {
      const response = await call(body);
      expect(response.status, body).toBe(400);
      expect(await readJson(response)).toEqual({ error: "invalid_input" });
    }
    const huge = await call(`currentPassword=${PASSWORD}&pad=${"a".repeat(10_000)}`);
    expect(huge.status).toBe(413);
    expect(getUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("does not take the password from the address or from a GET", async () => {
    const response = await POST(new Request("https://app.example/es/app/account/export?currentPassword=x", { method: "POST", headers: { origin: "https://app.example", host: "app.example", "content-type": "application/x-www-form-urlencoded" }, body: "" }));
    expect(response.status).toBe(400);
  });

  it("sends a person who is not signed in away and proves nothing", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "no session" } });
    const response = await call();
    expect(response.status).toBe(401);
    expect(await readJson(response)).toEqual({ error: "unauthenticated" });
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("the current password", () => {
  it("is proven behind the counter before the export is even asked for, in that order", async () => {
    const order: string[] = [];
    rpc.mockImplementation(async (name: string) => {
      order.push(name);
      return name === "begin_password_attempt" ? allowed : { data: doc(), error: null };
    });
    signInWithPassword.mockImplementation(async () => (order.push("proof"), { error: null }));
    expect((await call()).status).toBe(200);
    expect(order).toEqual(["begin_password_attempt", "proof", "export_my_data"]);
    expect(signInWithPassword).toHaveBeenCalledWith({ email: "alice@example.com", password: PASSWORD });
  });

  it("hands over nothing with a wrong password and does not ask the database for the export", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" } });
    const response = await call();
    expect(response.status).toBe(403);
    expect(await readJson(response)).toEqual({ error: "wrong_password" });
    expect(rpc).not.toHaveBeenCalledWith("export_my_data");
  });

  it("is locked after too many tries, with the wait in the answer and in Retry-After", async () => {
    rpc.mockResolvedValue({ data: [{ allowed: false, retry_after_seconds: 600 }], error: null });
    const response = await call();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("600");
    expect(await readJson(response)).toEqual({ error: "locked", retryMinutes: 10 });
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it("does not export when the counter is missing or breaks: no counter, no check", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "function does not exist" } });
    const response = await call();
    expect(response.status).toBe(503);
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it("tells the limit of Supabase and an outage apart", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 429, message: "too many" } });
    expect((await call()).status).toBe(429);
    signInWithPassword.mockResolvedValue({ error: { status: 0, message: "network" } });
    expect(await readJson(await call())).toEqual({ error: "unavailable" });
  });
});

describe("the file", () => {
  it("is an attachment that is never cached, with a name that holds no personal data", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const disposition = response.headers.get("content-disposition") ?? "";
    expect(disposition).toMatch(/^attachment; filename="gym-export-\d{4}-\d{2}-\d{2}\.json"$/);
    for (const personal of ["alice", "example.com", ME, "knee"]) expect(disposition).not.toContain(personal);
  });

  it("holds the document as it came from the database, and the password is nowhere in it", async () => {
    const body = await (await call()).text();
    expect(JSON.parse(body)).toEqual(doc());
    expect(body).not.toContain(PASSWORD);
  });

  it("asks the database as the person, with no parameter: the id never comes from the request", async () => {
    await call(`currentPassword=${PASSWORD}&user_id=00000000-0000-4000-8000-000000000099&id=other`);
    expect(rpc).toHaveBeenCalledWith("export_my_data");
    const calls = rpc.mock.calls.filter(([name]) => name === "export_my_data");
    expect(calls).toEqual([["export_my_data"]]);
  });

  it("never hands over a document that belongs to somebody else or that is not ours", async () => {
    for (const data of [doc({ user_id: "00000000-0000-4000-8000-000000000002" }), doc({ format_version: 2 }), doc({ format: "x" }), null, [], "text"]) {
      rpc.mockImplementation(async (name: string) => (name === "begin_password_attempt" ? allowed : { data, error: null }));
      const response = await call();
      expect(response.status).toBe(500);
      expect(await readJson(response)).toEqual({ error: "failed" });
      expect(response.headers.get("content-disposition")).toBeNull();
    }
  });
});

describe("what the database can refuse", () => {
  const refuse = (error: object) =>
    rpc.mockImplementation(async (name: string) => (name === "begin_password_attempt" ? allowed : { data: null, error }));

  it("the fourth export in an hour: 429 with the wait, taken from the detail of the error", async () => {
    refuse({ code: "53400", message: "export limit reached", details: "retry_after_seconds=3000" });
    const response = await call();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("3000");
    expect(await readJson(response)).toEqual({ error: "export_limited", retryMinutes: 50 });
  });

  it("a detail that is not what the database writes is not believed", async () => {
    refuse({ code: "53400", message: "x", details: "retry_after_seconds=5\r\nSet-Cookie: a=b" });
    const response = await call();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBeNull();
    expect(await readJson(response)).toEqual({ error: "export_limited" });
  });

  it("no recent sign in, not signed in, an unknown error and no answer at all", async () => {
    refuse({ code: "28000", message: "recent sign in required" });
    expect(await readJson(await call())).toEqual({ error: "recent_sign_in" });
    refuse({ code: "42501", message: "not signed in" });
    expect((await call()).status).toBe(401);
    refuse({ code: "XX000", message: "boom" });
    expect(await readJson(await call())).toEqual({ error: "failed" });
    refuse({ message: "fetch failed" });
    expect((await call()).status).toBe(503);
    rpc.mockImplementation(async (name: string) => {
      if (name === "begin_password_attempt") return allowed;
      throw new Error("network down");
    });
    expect((await call()).status).toBe(503);
  });

  it("the statement timeout (57014): 503 timeout, no 500, nothing from the database in the answer", async () => {
    refuse({ code: "57014", message: `canceling statement due to statement timeout ${SECRET_VALUE}`, details: SECRET_VALUE, hint: "select * from t" });
    const response = await call();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toBeNull();
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: "timeout" });
    for (const leak of [SECRET_VALUE, "statement", "select"]) expect(text).not.toContain(leak);
  });

  it("a timeout in the password counter keeps the neutral unavailable answer and never reaches the export", async () => {
    rpc.mockImplementation(async (name: string) =>
      name === "begin_password_attempt" ? { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } } : { data: null, error: null });
    const response = await call();
    expect(response.status).toBe(503);
    expect(await readJson(response)).toEqual({ error: "unavailable" });
    expect(rpc).not.toHaveBeenCalledWith("export_my_data");
  });

  it("every failure is no-store and carries nothing but a code", async () => {
    refuse({ code: "XX000", message: `leaked ${SECRET_VALUE}`, details: SECRET_VALUE });
    const response = await call();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(JSON.stringify(await readJson(response))).not.toContain("leaked");
  });
});

describe("the temporary session of the password proof", () => {
  it("is closed with scope local after the export, and the session of the person is never touched", async () => {
    expect((await call()).status).toBe(200);
    expect(temporarySignOut).toHaveBeenCalledTimes(1);
    expect(temporarySignOut).toHaveBeenCalledWith({ scope: "local" });
    expect(cookieSignIn).not.toHaveBeenCalled();
    expect(cookieSignOut).not.toHaveBeenCalled();
  });

  it("is closed when the export fails or throws, and a failure of closing it changes nothing", async () => {
    rpc.mockImplementation(async (name: string) => (name === "begin_password_attempt" ? allowed : { data: null, error: { code: "XX000" } }));
    expect((await call()).status).toBe(500);
    expect(temporarySignOut).toHaveBeenCalledTimes(1);
    temporarySignOut.mockReset();
    temporarySignOut.mockRejectedValue(new Error("gone"));
    rpc.mockImplementation(async (name: string) => {
      if (name === "begin_password_attempt") return allowed;
      throw new Error("network down");
    });
    expect((await call()).status).toBe(503);
    expect(temporarySignOut).toHaveBeenCalledTimes(1);
  });

  it("does not exist when the password was wrong: there is nothing to close", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 400, code: "invalid_credentials", message: "x" } });
    await call();
    expect(temporarySignOut).not.toHaveBeenCalled();
  });
});

describe("the file is streamed", () => {
  it("sends the bytes in pieces of at most 64 KiB, with their length, and the pieces add up to the document", async () => {
    const big = doc({ daily_check_ins: Array.from({ length: 4000 }, (_, i) => ({ notes: `note ${i} ${"n".repeat(60)}` })) });
    rpc.mockImplementation(async (name: string) => (name === "begin_password_attempt" ? allowed : { data: big, error: null }));
    const response = await call();
    const length = Number(response.headers.get("content-length"));
    expect(length).toBeGreaterThan(65_536 * 2);
    const reader = response.body!.getReader();
    const sizes: number[] = [];
    const parts: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      sizes.push(value.byteLength);
      parts.push(value);
    }
    expect(sizes.length).toBeGreaterThan(2);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(65_536);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(length);
    const text = new TextDecoder().decode(Buffer.concat(parts));
    expect(JSON.parse(text)).toEqual(big);
  });

  it("allows the time a big export needs", async () => {
    const route = await import("./route");
    expect(route.maxDuration).toBe(30);
  });
});

describe("an account too big for one document", () => {
  it("is a 413 without a file, the database already counted it, and the temporary session is closed", async () => {
    rpc.mockImplementation(async (name: string) =>
      name === "begin_password_attempt" ? allowed : { data: { format: "gym-account-export-error", error: "export_too_large", reason: "measured", rows: 60000 }, error: null },
    );
    const response = await call();
    expect(response.status).toBe(413);
    expect(await readJson(response)).toEqual({ error: "too_large" });
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(temporarySignOut).toHaveBeenCalledTimes(1);
  });
});

describe("logging", () => {
  it("logs nothing on a success and only a database code on a failure, never the document or the password", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await call();
    for (const spy of [log, info, warn, error]) expect(spy).not.toHaveBeenCalled();
    rpc.mockImplementation(async (name: string) =>
      name === "begin_password_attempt" ? allowed : { data: null, error: { code: "XX000", message: SECRET_VALUE, details: SECRET_VALUE } },
    );
    await call();
    const logged = JSON.stringify([log.mock.calls, info.mock.calls, warn.mock.calls, error.mock.calls]);
    expect(logged).toContain("XX000");
    expect(error.mock.calls).toEqual([["account export refused", "XX000"]]);
    error.mockClear();
    rpc.mockImplementation(async (name: string) =>
      name === "begin_password_attempt" ? allowed : { data: null, error: { code: "57014", message: SECRET_VALUE, details: SECRET_VALUE } },
    );
    await call();
    expect(error.mock.calls).toEqual([["account export refused", "57014"]]);
    for (const forbidden of [SECRET_VALUE, PASSWORD, "alice@example.com", ME]) expect(logged).not.toContain(forbidden);
  });
});
