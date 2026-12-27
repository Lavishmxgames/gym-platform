import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// The database half of the new device notice, migration 0053 (issue 123, ADR 0040, option B). Invented people only.
// The function answers true only when a notice may go out: a new family, not the first device, and none in the last hour.

const uid = (n: number) => `00000000-0000-4000-d000-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
let db: PGlite;

const reg = (who: string | null, family: string, role: "authenticated" | "anon" = "authenticated") =>
  asUser(db, who, async () => (await db.query<{ ok: boolean }>("SELECT public.register_device($1) AS ok", [family])).rows[0]!.ok, role);
const rows = async (table: string, who: string) => (await db.query<Record<string, unknown>>(`SELECT * FROM public.${table} WHERE user_id = $1`, [who])).rows;
const reset = async () => {
  await db.exec("DELETE FROM public.known_devices; DELETE FROM public.device_secrets");
};

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'alice@x.test'), ('${bob}', 'bob@x.test')`);
});
afterAll(async () => {
  await db.close();
});

describe("register_device says when a notice may go out", () => {
  it("is false for the first device, true for a new one, false for a known one", async () => {
    await reset();
    expect(await reg(alice, "Firefox on Windows")).toBe(false);
    // Make the last notice old enough: none was sent yet, so a new family is allowed right away
    expect(await reg(alice, "Chrome on Android")).toBe(true);
    expect(await reg(alice, "Chrome on Android")).toBe(false);
    expect(await reg(alice, "Firefox on Windows")).toBe(false);
  });

  it("sends at most one notice per hour, counted in the database", async () => {
    await reset();
    await reg(alice, "Firefox on Windows");
    expect(await reg(alice, "Chrome on Android")).toBe(true);
    expect(await reg(alice, "Safari on iPhone")).toBe(false);
    // An hour and a second later the next new family may send one again
    await db.query("UPDATE public.device_secrets SET last_notice_at = clock_timestamp() - interval '1 hour 1 second' WHERE user_id = $1", [alice]);
    expect(await reg(alice, "Edge on Windows")).toBe(true);
    expect(await reg(alice, "Opera on Linux")).toBe(false);
  });

  it("treats the family with no case or space difference as the same one", async () => {
    await reset();
    await reg(alice, "Firefox on Windows");
    expect(await reg(alice, "  firefox on windows ")).toBe(false);
    expect((await rows("known_devices", alice)).length).toBe(1);
  });

  it("counts each person apart", async () => {
    await reset();
    await reg(alice, "Firefox on Windows");
    expect(await reg(bob, "Firefox on Windows")).toBe(false);
    expect(await reg(alice, "Chrome on Android")).toBe(true);
    expect(await reg(bob, "Chrome on Android")).toBe(true);
    const hashes = (await db.query<{ device_hash: string }>("SELECT device_hash FROM public.known_devices")).rows.map((row) => row.device_hash);
    expect(new Set(hashes).size).toBe(hashes.length);
  });
});

describe("what is stored", () => {
  it("keeps a salted hash and never the family text, and the salt lives in another table", async () => {
    await reset();
    await reg(alice, "Firefox on Windows");
    const [device] = await rows("known_devices", alice);
    const [secret] = await rows("device_secrets", alice);
    expect(String(device!.device_hash)).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(device)).not.toMatch(/firefox|windows/i);
    expect(String(secret!.salt).length).toBeGreaterThanOrEqual(32);
    expect(Object.keys(device!).sort()).toEqual(["device_hash", "first_seen_at", "user_id"]);
    // The hash is salted: the plain hash of the family is not what is stored
    const plain = (await db.query<{ h: string }>("SELECT encode(sha256(convert_to('firefox on windows', 'UTF8')), 'hex') AS h")).rows[0]!.h;
    expect(device!.device_hash).not.toBe(plain);
  });

  it("gives each person a different salt, so one family hashes differently for two people", async () => {
    await reset();
    await reg(alice, "Firefox on Windows");
    await reg(bob, "Firefox on Windows");
    const salts = (await db.query<{ salt: string }>("SELECT salt FROM public.device_secrets")).rows.map((row) => row.salt);
    expect(new Set(salts).size).toBe(2);
    const hashes = (await db.query<{ device_hash: string }>("SELECT device_hash FROM public.known_devices")).rows.map((row) => row.device_hash);
    expect(new Set(hashes).size).toBe(2);
  });

  it("keeps the 20 most recent families of a person", async () => {
    await reset();
    for (let i = 0; i < 25; i++) {
      await db.query("UPDATE public.device_secrets SET last_notice_at = NULL WHERE user_id = $1", [alice]);
      await reg(alice, `Browser ${i} on Linux`);
      await db.query("UPDATE public.known_devices SET first_seen_at = now() - make_interval(secs => $2::int) WHERE user_id = $1 AND first_seen_at >= now() - interval '1 minute'", [alice, 1000 - i]);
    }
    expect((await rows("known_devices", alice)).length).toBe(20);
  });

  it("is removed with the profile when an account is erased", async () => {
    await reset();
    await reg(alice, "Firefox on Windows");
    await reg(alice, "Chrome on Android");
    await db.query("DELETE FROM auth.users WHERE id = $1", [alice]);
    expect(await rows("known_devices", alice)).toEqual([]);
    expect(await rows("device_secrets", alice)).toEqual([]);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'alice@x.test')`);
  });
});

describe("who can do what", () => {
  it("refuses an API role any direct access to both tables", async () => {
    await reset();
    await reg(alice, "Firefox on Windows");
    for (const role of ["authenticated", "anon"] as const) {
      for (const table of ["known_devices", "device_secrets"]) {
        await expect(asUser(db, alice, () => db.query(`SELECT * FROM public.${table}`), role)).rejects.toThrow(/permission denied/);
        await expect(asUser(db, alice, () => db.query(`DELETE FROM public.${table}`), role)).rejects.toThrow(/permission denied/);
      }
    }
    await expect(
      asUser(db, alice, () => db.query("INSERT INTO public.known_devices (user_id, device_hash) VALUES ($1, repeat('a', 64))", [alice])),
    ).rejects.toThrow(/permission denied/);
  });

  it("is closed to anon and to a session with no person", async () => {
    await expect(reg(null, "Firefox on Windows", "anon")).rejects.toThrow(/permission denied/);
    await expect(reg(null, "Firefox on Windows")).rejects.toThrow(/not signed in/);
  });

  it("has no parameter to name another person, so it works on the session person only", async () => {
    const { rows: fn } = await db.query<{ args: string }>("SELECT pg_get_function_arguments('public.register_device(text)'::regprocedure) AS args");
    expect(fn[0]!.args).toBe("p_family text");
    await reset();
    await reg(alice, "Firefox on Windows");
    expect((await rows("known_devices", bob)).length).toBe(0);
  });

  it("is a definer function with an empty search_path, closed to anon", async () => {
    const { rows: info } = await db.query<{ definer: boolean; cfg: string[] | null; anon: boolean; auth: boolean }>(
      `SELECT p.prosecdef AS definer, p.proconfig AS cfg, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
       FROM pg_proc p WHERE p.oid = 'public.register_device(text)'::regprocedure`,
    );
    expect(info[0]).toMatchObject({ definer: true, anon: false, auth: true });
    expect(info[0]!.cfg).toContain('search_path=""');
  });

  it("accepts only a short family text, not a user agent or a script", async () => {
    for (const bad of ["", "   ", "x".repeat(81), "<script>alert(1)</script>", "Mozilla/5.0; rv:1 'drop table'", "a\nb"]) {
      await expect(reg(alice, bad), JSON.stringify(bad)).rejects.toThrow(/invalid device family/);
    }
  });
});
