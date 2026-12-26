import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// The limits of failed sign ins and recovery requests before a person is signed in, migration 0049 (issue 49).
// The keys are hex hashes made by the server of the app. The tests try the limits, the independence of other people,
// the closed lists, direct access to the table and the cap of rows.

const key = (n: number) => n.toString(16).padStart(64, "0");
const alice = key(1);
const bob = key(2);
const addressA = key(101);
const addressB = key(102);

let db: PGlite;

type Gate = { allowed: boolean; retry_after_seconds: number };

const asAnon = <T>(fn: () => Promise<T>) => asUser(db, null, fn, "anon");
const check = async (action: string, account: string, client: string | null = addressA) =>
  (await asAnon(() => db.query<Gate>("SELECT * FROM public.check_auth_throttle($1, $2, $3)", [action, account, client]))).rows[0]!;
const record = (action: string, account: string, client: string | null = addressA) =>
  asAnon(() => db.query("SELECT public.record_auth_failure($1, $2, $3)", [action, account, client]));
const rows = async () => (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.auth_throttle")).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  await db.exec("DELETE FROM public.auth_throttle");
});
afterAll(async () => {
  await db.close();
});

describe("sign in limits", () => {
  it("refuses an account after 10 failures and not before", async () => {
    for (let i = 1; i <= 10; i++) {
      expect((await check("sign_in", alice, null)).allowed, `before failure ${i}`).toBe(true);
      await record("sign_in", alice, null);
    }
    const refused = await check("sign_in", alice, null);
    expect(refused.allowed).toBe(false);
    expect(refused.retry_after_seconds).toBeGreaterThan(890);
    expect(refused.retry_after_seconds).toBeLessThanOrEqual(900);
  });

  it("does not touch another account, even from the same address", async () => {
    for (let i = 0; i < 10; i++) await record("sign_in", alice, addressA);
    expect((await check("sign_in", alice, addressA)).allowed).toBe(false);
    expect((await check("sign_in", bob, addressB)).allowed).toBe(true);
    // The same address is still under its own limit of 30
    expect((await check("sign_in", bob, addressA)).allowed).toBe(true);
  });

  it("refuses an address after 30 failures across many accounts, and only that address", async () => {
    for (let i = 0; i < 30; i++) await record("sign_in", key(1000 + i), addressA);
    expect((await check("sign_in", bob, addressA)).allowed).toBe(false);
    expect((await check("sign_in", bob, addressB)).allowed).toBe(true);
  });

  it("answers the same for an account that exists and one that never did, the table does not know accounts", async () => {
    const unknown = key(9999);
    for (let i = 0; i < 10; i++) {
      await record("sign_in", alice, null);
      await record("sign_in", unknown, null);
    }
    const a = await check("sign_in", alice, null);
    const u = await check("sign_in", unknown, null);
    expect(a.allowed).toBe(u.allowed);
    expect(Math.abs(a.retry_after_seconds - u.retry_after_seconds)).toBeLessThanOrEqual(1);
  });

  it("keeps sign in and recovery apart", async () => {
    for (let i = 0; i < 10; i++) await record("sign_in", alice, null);
    expect((await check("recovery", alice, null)).allowed).toBe(true);
  });

  it("starts again when the window ended, and a refused check changes nothing", async () => {
    for (let i = 0; i < 10; i++) await record("sign_in", alice, null);
    expect((await check("sign_in", alice, null)).allowed).toBe(false);
    expect((await db.query<{ failures: number }>("SELECT failures FROM public.auth_throttle")).rows[0]!.failures).toBe(10);
    await db.exec("UPDATE public.auth_throttle SET window_started_at = now() - interval '16 minutes'");
    expect((await check("sign_in", alice, null)).allowed).toBe(true);
    await record("sign_in", alice, null);
    expect((await db.query<{ failures: number }>("SELECT failures FROM public.auth_throttle")).rows[0]!.failures).toBe(1);
  });
});

describe("recovery limits", () => {
  it("refuses an account after 5 requests and an address after 15", async () => {
    for (let i = 0; i < 5; i++) await record("recovery", alice, null);
    expect((await check("recovery", alice, null)).allowed).toBe(false);
    expect((await check("recovery", bob, null)).allowed).toBe(true);
    for (let i = 0; i < 15; i++) await record("recovery", key(2000 + i), addressB);
    expect((await check("recovery", bob, addressB)).allowed).toBe(false);
    expect((await check("recovery", bob, addressA)).allowed).toBe(true);
  });

  it("holds the account for the hour of the window", async () => {
    for (let i = 0; i < 5; i++) await record("recovery", alice, null);
    const refused = await check("recovery", alice, null);
    expect(refused.retry_after_seconds).toBeGreaterThan(3590);
  });
});

describe("what a caller cannot do", () => {
  it("reads and writes nothing in the table directly, anon or signed in", async () => {
    await record("sign_in", alice, addressA);
    for (const role of ["anon", "authenticated"] as const) {
      await expect(asUser(db, null, () => db.query("SELECT * FROM public.auth_throttle"), role)).rejects.toThrow(/permission denied/i);
      await expect(asUser(db, null, () => db.query("DELETE FROM public.auth_throttle"), role)).rejects.toThrow(/permission denied/i);
      await expect(
        asUser(db, null, () => db.query("INSERT INTO public.auth_throttle (scope, action, key_hash) VALUES ('account', 'sign_in', $1)", [bob]), role),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it("has row level security on, with no policy", async () => {
    const t = (await db.query<{ relrowsecurity: boolean }>("SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auth_throttle'::regclass")).rows[0]!;
    expect(t.relrowsecurity).toBe(true);
    expect((await db.query("SELECT 1 FROM pg_policies WHERE tablename = 'auth_throttle'")).rows).toHaveLength(0);
  });

  it("stores no email and no address, only the hashes it was given", async () => {
    await record("sign_in", alice, addressA);
    const all = (await db.query<{ key_hash: string }>("SELECT key_hash FROM public.auth_throttle")).rows.map((r) => r.key_hash).sort();
    expect(all).toEqual([alice, addressA].sort());
    for (const k of all) expect(k).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses unknown actions and keys that are not hashes, hostile text included", async () => {
    for (const action of ["login", "current_password", "'; DROP TABLE public.auth_throttle; --", ""]) {
      await expect(check(action, alice)).rejects.toThrow(/unknown action/);
      await expect(record(action, alice)).rejects.toThrow(/unknown action/);
    }
    for (const bad of ["alice@example.com", "203.0.113.7", "a".repeat(63), "A".repeat(64), "x".repeat(65), ""]) {
      await expect(check("sign_in", bad)).rejects.toThrow(/bad key/);
      await expect(record("sign_in", alice, bad)).rejects.toThrow(/bad key/);
    }
    await expect(check("sign_in", null as unknown as string)).rejects.toThrow(/bad key/);
    expect(await rows()).toBe(0);
  });
});

describe("bounded rows", () => {
  it("deletes expired rows on the next count", async () => {
    await record("sign_in", alice, addressA);
    await db.exec("UPDATE public.auth_throttle SET window_started_at = now() - interval '2 hours'");
    await record("sign_in", bob, null);
    expect(await rows()).toBe(1);
  });

  it("makes room at the cap by evicting one count rows, so a flood of random keys does not turn the limit off", async () => {
    await db.exec(`
      INSERT INTO public.auth_throttle (scope, action, key_hash, failures)
      SELECT 'client', 'recovery', lpad(to_hex(g), 64, '0'), 1 FROM generate_series(100000, 109999) g`);
    await record("sign_in", alice, null);
    expect(await rows()).toBeLessThanOrEqual(10000);
    expect((await db.query("SELECT 1 FROM public.auth_throttle WHERE key_hash = $1", [alice])).rows).toHaveLength(1);
  });

  it("keeps rows with 2 or more counts when it makes room, and stops storing new keys only if the table is still full", async () => {
    await db.exec(`
      INSERT INTO public.auth_throttle (scope, action, key_hash, failures)
      SELECT 'client', 'recovery', lpad(to_hex(g), 64, '0'), 2 FROM generate_series(100000, 109999) g`);
    await record("sign_in", alice, null);
    expect(await rows()).toBe(10000);
    expect((await db.query("SELECT 1 FROM public.auth_throttle WHERE key_hash = $1", [alice])).rows).toHaveLength(0);
    // A key that exists keeps counting
    const known = (100000).toString(16).padStart(64, "0");
    await record("recovery", bob, known);
    const failures = (await db.query<{ failures: number }>("SELECT failures FROM public.auth_throttle WHERE key_hash = $1", [known])).rows[0]!.failures;
    expect(failures).toBe(3);
  });
});
