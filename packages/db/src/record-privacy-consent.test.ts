import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { asSession } from "./testing/session";

// public.record_privacy_consent, migration 0031 (issue 176, ADR 0021). The consent of an account created from the dashboard is
// recorded by the person, once, with the clock of the database. The tests try to record it for somebody else, to overwrite it,
// to choose the moment, to call it without a session and to give it a version that is not one.

const uid = (n: number) => `00000000-0000-4000-f000-${String(n).padStart(12, "0")}`;
const TAG = "0031_record_privacy_consent";
const VERSION = "2026-11-07";

let db: PGlite;

type Consent = { privacy_consent_at: string | null; privacy_notice_version: string | null };

const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asSession(db, who, () => db.query<T>(sql, params), { role });

const consentOf = async (id: string) =>
  (await db.query<Consent>("SELECT privacy_consent_at, privacy_notice_version FROM public.profiles WHERE id = $1", [id])).rows[0]!;

const record = async (who: string | null, version: unknown = VERSION) =>
  (await q<{ ok: boolean }>(who, "SELECT public.record_privacy_consent($1) AS ok", [version])).rows[0]!.ok;

// Accounts made like the dashboard does: no metadata, so the sign up trigger leaves both columns NULL
const dashboard = async (n: number) => {
  await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [uid(n), `${uid(n)}@x.test`]);
};

beforeAll(async () => {
  db = await createTestDb();
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) await dashboard(n);
  // A person who signed up on the web, with the consent already stored by the trigger
  await db.query("INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, 'web@x.test', $2::jsonb)", [
    uid(20),
    JSON.stringify({ privacy_consent: true, privacy_notice_version: "2026-10-01" }),
  ]);
});

afterAll(async () => {
  await db.close();
});

describe("recording the consent", () => {
  it("starts from NULL for an account made from the dashboard", async () => {
    expect(await consentOf(uid(1))).toEqual({ privacy_consent_at: null, privacy_notice_version: null });
  });

  it("records the version and returns true the first time", async () => {
    expect(await record(uid(1))).toBe(true);
    const row = await consentOf(uid(1));
    expect(row.privacy_notice_version).toBe(VERSION);
    expect(row.privacy_consent_at).not.toBeNull();
  });

  it("takes the moment from the clock of the database, whatever the client does", async () => {
    const [{ lo }] = (await db.query<{ lo: string }>("SELECT clock_timestamp()::text AS lo")).rows as [{ lo: string }];
    await record(uid(2));
    const [{ hi }] = (await db.query<{ hi: string }>("SELECT clock_timestamp()::text AS hi")).rows as [{ hi: string }];
    const at = new Date((await consentOf(uid(2))).privacy_consent_at!).getTime();
    expect(at).toBeGreaterThanOrEqual(new Date(lo).getTime() - 1);
    expect(at).toBeLessThanOrEqual(new Date(hi).getTime() + 1);
  });

  it("has no parameter for the moment or for the person", async () => {
    const info = await db.query<{ pronargs: number; args: string }>(
      "SELECT pronargs, pg_get_function_identity_arguments(oid) AS args FROM pg_proc WHERE proname = 'record_privacy_consent'",
    );
    expect(info.rows).toEqual([{ pronargs: 1, args: "p_version text" }]);
    await expect(q(uid(3), "SELECT public.record_privacy_consent($1, now())", [VERSION])).rejects.toThrow(/does not exist/i);
    await expect(q(uid(3), "SELECT public.record_privacy_consent($1, $2::uuid)", [VERSION, uid(4)])).rejects.toThrow(/does not exist/i);
    expect(await consentOf(uid(3))).toEqual({ privacy_consent_at: null, privacy_notice_version: null });
  });

  it("is idempotent: a second call returns false and overwrites nothing", async () => {
    expect(await record(uid(5), "2026-10-01")).toBe(true);
    const first = await consentOf(uid(5));
    expect(await record(uid(5), VERSION)).toBe(false);
    expect(await record(uid(5), "2026-11-09")).toBe(false);
    expect(await consentOf(uid(5))).toEqual(first);
    expect(first.privacy_notice_version).toBe("2026-10-01");
  });

  it("two calls at once record it once", async () => {
    const results = await Promise.all([record(uid(6)), record(uid(6))]).catch(() => null);
    // PGlite runs one connection, so the calls run one after the other: one true and one false
    expect(results && results.filter(Boolean)).toHaveLength(1);
  });

  it("never touches a consent that was stored at sign up", async () => {
    const before = await consentOf(uid(20));
    expect(before.privacy_notice_version).toBe("2026-10-01");
    expect(await record(uid(20), VERSION)).toBe(false);
    expect(await consentOf(uid(20))).toEqual(before);
  });

  it("changes no other column of the profile", async () => {
    await db.exec(`UPDATE public.profiles SET display_name = 'Sam', hide_weight = true WHERE id = '${uid(7)}'`);
    const before = (await db.query("SELECT id, role, display_name, locale, weight_unit, distance_unit, timezone, hide_weight, created_at FROM public.profiles WHERE id = $1", [uid(7)])).rows;
    await record(uid(7));
    const after = (await db.query("SELECT id, role, display_name, locale, weight_unit, distance_unit, timezone, hide_weight, created_at FROM public.profiles WHERE id = $1", [uid(7)])).rows;
    expect(after).toEqual(before);
  });
});

describe("who can call it, and on whom it acts", () => {
  it("acts only on the caller: a call by one person changes nobody else", async () => {
    const others = (await db.query<{ id: string }>("SELECT id FROM public.profiles WHERE privacy_consent_at IS NULL AND id <> $1 ORDER BY id", [uid(8)])).rows.map((r) => r.id);
    expect(others.length).toBeGreaterThan(0);
    await record(uid(8));
    const still = (await db.query<{ id: string }>("SELECT id FROM public.profiles WHERE privacy_consent_at IS NULL AND id <> $1 ORDER BY id", [uid(8)])).rows.map((r) => r.id);
    expect(still).toEqual(others);
    expect((await consentOf(uid(8))).privacy_notice_version).toBe(VERSION);
  });

  it("does not follow a sub claim that is not the person of the session", async () => {
    // The claims are what PostgREST verified: the function trusts auth.uid() and nothing the client sends as an argument
    await asSession(db, uid(9), () => db.query("SELECT public.record_privacy_consent($1)", [VERSION]), { subClaim: uid(9) });
    expect((await consentOf(uid(9))).privacy_notice_version).toBe(VERSION);
  });

  it("refuses a call without a session with the code 42501", async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${uid(30)}', 'x30@x.test')`);
    await expect(q(null, "SELECT public.record_privacy_consent($1)", [VERSION])).rejects.toMatchObject({ code: "42501", message: expect.stringMatching(/not signed in/) });
    expect(await consentOf(uid(30))).toEqual({ privacy_consent_at: null, privacy_notice_version: null });
  });

  it("is not executable by anon, even with a session claim", async () => {
    await expect(q(uid(30), "SELECT public.record_privacy_consent($1)", [VERSION], "anon")).rejects.toThrow(/permission denied for function/i);
    await expect(q(null, "SELECT public.record_privacy_consent($1)", [VERSION], "anon")).rejects.toThrow(/permission denied for function/i);
    expect(await consentOf(uid(30))).toEqual({ privacy_consent_at: null, privacy_notice_version: null });
  });

  it("raises P0002 for a signed in person who has no profile", async () => {
    await expect(q(uid(99), "SELECT public.record_privacy_consent($1)", [VERSION])).rejects.toMatchObject({ code: "P0002" });
  });

  it("is a definer function with an empty search path, closed to PUBLIC and anon, open to authenticated", async () => {
    const info = await db.query<{ definer: boolean; config: string[]; anon: boolean; auth: boolean; pub: boolean }>(`
      SELECT p.prosecdef AS definer, p.proconfig AS config,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
             EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
      FROM pg_proc p WHERE p.oid = 'public.record_privacy_consent(text)'::regprocedure`);
    expect(info.rows).toEqual([{ definer: true, config: ['search_path=""'], anon: false, auth: true, pub: false }]);
  });

  it("still leaves the columns closed to a plain UPDATE", async () => {
    await expect(q(uid(30), "UPDATE public.profiles SET privacy_consent_at = now(), privacy_notice_version = $2 WHERE id = $1", [uid(30), VERSION])).rejects.toThrow(
      /permission denied/i,
    );
  });
});

describe("the version", () => {
  it.each([null, "", "v1", "2026-11-7", "2026-02-31", "2026-13-01", "2999-01-01", "2026-11-07; DROP TABLE x", " 2026-11-07", "2026-11-07\n", "x".repeat(500)])(
    "refuses %j with the code 22023 and records nothing",
    async (version) => {
      const id = uid(40);
      await db.query("INSERT INTO auth.users (id, email) VALUES ($1, 'v@x.test') ON CONFLICT DO NOTHING", [id]);
      await expect(record(id, version)).rejects.toMatchObject({ code: "22023", message: expect.stringMatching(/invalid_version/) });
      expect(await consentOf(id)).toEqual({ privacy_consent_at: null, privacy_notice_version: null });
    },
  );

  it("accepts today and tomorrow, the slack of the sign up trigger, and an old date", async () => {
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    for (const [n, version] of [[41, day(0)], [42, day(1)], [43, "2020-01-31"]] as const) {
      await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [uid(n), `${uid(n)}@x.test`]);
      expect(await record(uid(n), version)).toBe(true);
    }
  });

  it("is checked even when a consent already exists, so a bad call is always an error", async () => {
    await expect(record(uid(20), "nope")).rejects.toMatchObject({ code: "22023" });
  });
});

describe("the migration on an existing database", () => {
  it("adds one function and changes no row: the existing consents and the NULLs stay as they were", async () => {
    const old = await createTestDb({ migrate: false });
    const files = migrationFiles();
    const index = files.findIndex((file) => file.endsWith(`${TAG}.sql`));
    expect(index).toBeGreaterThan(0);
    for (const file of files.slice(0, index)) await old.exec(readFileSync(file, "utf8"));
    await old.exec(`INSERT INTO auth.users (id, email) VALUES ('${uid(90)}', 'old@x.test')`);
    await old.exec(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('${uid(91)}', 'web@x.test', '{"privacy_consent": true, "privacy_notice_version": "2026-11-07"}')`);
    const snapshot = JSON.stringify((await old.query("SELECT * FROM public.profiles ORDER BY id")).rows);

    await old.exec(readFileSync(files[index]!, "utf8"));

    expect(JSON.stringify((await old.query("SELECT * FROM public.profiles ORDER BY id")).rows)).toBe(snapshot);
    const fn = await old.query("SELECT 1 FROM pg_proc WHERE proname = 'record_privacy_consent'");
    expect(fn.rows).toHaveLength(1);
    await old.close();
  });

  it("has the audit and rollback in its header", () => {
    const sql = readFileSync(migrationFiles().find((file) => file.endsWith(`${TAG}.sql`))!, "utf8");
    expect(sql).toMatch(/AUDIT/);
    expect(sql).toMatch(/ROLLBACK/);
    expect(sql).toMatch(/DROP FUNCTION public\.record_privacy_consent\(text\)/);
    expect(sql).not.toMatch(/DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE/i);
  });
});
