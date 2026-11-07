import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { asSession } from "./testing/session";

// Privacy consent stored with the profile at sign up, migration 0023 (issue 104, ADR 0012). The tests try to forge it:
// metadata with the wrong type, a date chosen by the person, an update through the API, an insert, and a read of
// somebody else's row.

const uid = (n: number) => `00000000-0000-4000-e000-${String(n).padStart(12, "0")}`;
const denied = /permission denied|row-level security/i;
const TAG = "0023_privacy_consent";

let db: PGlite;

type Consent = { privacy_consent_at: string | null; privacy_notice_version: string | null };

const signUp = async (id: string, meta: unknown) => {
  await db.query("INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3::jsonb)", [id, `${id}@x.test`, JSON.stringify(meta)]);
  return (await db.query<Consent>("SELECT privacy_consent_at, privacy_notice_version FROM public.profiles WHERE id = $1", [id])).rows[0]!;
};

const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asSession(db, who, () => db.query<T>(sql, params), { role });

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

describe("what the sign up trigger records", () => {
  it("stores the version and the database clock when the person consented", async () => {
    const before = Date.now();
    const row = await signUp(uid(1), { privacy_consent: true, privacy_notice_version: "2026-11-07" });
    expect(row.privacy_notice_version).toBe("2026-11-07");
    const at = new Date(row.privacy_consent_at!).getTime();
    expect(at).toBeGreaterThanOrEqual(before - 5000);
    expect(at).toBeLessThanOrEqual(Date.now() + 5000);
  });

  it("ignores a date the person sends, the moment is always the clock of the database", async () => {
    const row = await signUp(uid(2), { privacy_consent: true, privacy_notice_version: "2026-11-07", privacy_consent_at: "1999-01-01T00:00:00Z" });
    expect(new Date(row.privacy_consent_at!).getFullYear()).toBeGreaterThanOrEqual(2026);
  });

  it("records nothing without consent, with no metadata and with metadata that is not an object", async () => {
    expect(await signUp(uid(3), {})).toEqual({ privacy_consent_at: null, privacy_notice_version: null });
    expect(await signUp(uid(4), { privacy_notice_version: "2026-11-07" })).toEqual({ privacy_consent_at: null, privacy_notice_version: null });
    expect(await signUp(uid(5), { privacy_consent: false, privacy_notice_version: "2026-11-07" })).toEqual({ privacy_consent_at: null, privacy_notice_version: null });
    expect(await signUp(uid(6), [true])).toEqual({ privacy_consent_at: null, privacy_notice_version: null });
    expect(await signUp(uid(7), "yes")).toEqual({ privacy_consent_at: null, privacy_notice_version: null });
  });

  it("only believes the JSON boolean true", async () => {
    for (const [n, value] of [[8, "true"], [9, 1], [10, "yes"], [11, null]] as const) {
      expect(await signUp(uid(n), { privacy_consent: value, privacy_notice_version: "2026-11-07" })).toEqual({
        privacy_consent_at: null,
        privacy_notice_version: null,
      });
    }
  });

  it("stores NULL, and still creates the account, for a malformed or impossible version", async () => {
    const bad: unknown[] = ["v1", "2026-11-7", "2026-02-31", "2026-13-01", "2999-01-01", "2026-11-07; DROP TABLE x", 20261107, null, ["2026-11-07"], "x".repeat(500)];
    let n = 20;
    for (const version of bad) {
      const id = uid(n++);
      expect(await signUp(id, { privacy_consent: true, privacy_notice_version: version })).toEqual({ privacy_consent_at: null, privacy_notice_version: null });
      expect((await db.query("SELECT 1 FROM public.profiles WHERE id = $1", [id])).rows).toHaveLength(1);
    }
  });

  it("never takes the role from the metadata", async () => {
    await signUp(uid(40), { privacy_consent: true, privacy_notice_version: "2026-11-07", role: "admin" });
    expect((await db.query<{ role: string }>("SELECT role FROM public.profiles WHERE id = $1", [uid(40)])).rows[0]!.role).toBe("user");
  });

  it("is not changed by a later change of the metadata of the account", async () => {
    const id = uid(41);
    await signUp(id, {});
    await db.query("UPDATE auth.users SET raw_user_meta_data = $2::jsonb WHERE id = $1", [id, JSON.stringify({ privacy_consent: true, privacy_notice_version: "2026-11-07" })]);
    expect((await db.query<Consent>("SELECT privacy_consent_at FROM public.profiles WHERE id = $1", [id])).rows[0]!.privacy_consent_at).toBeNull();
  });
});

describe("what a signed in person can do with the columns", () => {
  const me = uid(1);
  const stranger = uid(3);

  it("reads their own consent and nobody else's row", async () => {
    const own = await q<Consent>(me, "SELECT privacy_consent_at, privacy_notice_version FROM public.profiles");
    expect(own.rows).toHaveLength(1);
    expect(own.rows[0]!.privacy_notice_version).toBe("2026-11-07");
    expect((await q(me, "SELECT 1 FROM public.profiles WHERE id = $1", [stranger])).rows).toHaveLength(0);
  });

  it("cannot change the date or the version of their own row, with any statement", async () => {
    await expect(q(me, "UPDATE public.profiles SET privacy_consent_at = '1999-01-01' WHERE id = $1", [me])).rejects.toThrow(denied);
    await expect(q(me, "UPDATE public.profiles SET privacy_notice_version = '2020-01-01' WHERE id = $1", [me])).rejects.toThrow(denied);
    await expect(q(stranger, "UPDATE public.profiles SET privacy_consent_at = now(), privacy_notice_version = '2026-11-07' WHERE id = $1", [stranger])).rejects.toThrow(denied);
  });

  it("cannot insert a profile with a consent, and anon cannot read or write anything", async () => {
    await expect(q(me, "INSERT INTO public.profiles (id, privacy_consent_at, privacy_notice_version) VALUES (gen_random_uuid(), now(), '2026-11-07')")).rejects.toThrow(denied);
    await expect(q(null, "SELECT privacy_consent_at FROM public.profiles", [], "anon")).rejects.toThrow(denied);
    await expect(q(null, "UPDATE public.profiles SET privacy_consent_at = now()", [], "anon")).rejects.toThrow(denied);
  });

  it("cannot call the trigger function", async () => {
    await expect(q(me, "SELECT app.handle_new_user()")).rejects.toThrow(/permission denied|trigger/i);
  });

  it("keeps the two columns together and the version well formed, even for the owner of the database", async () => {
    await expect(db.exec(`UPDATE public.profiles SET privacy_consent_at = now() WHERE id = '${uid(3)}'`)).rejects.toThrow(/profiles_privacy_consent_pair/);
    await expect(db.exec(`UPDATE public.profiles SET privacy_consent_at = now(), privacy_notice_version = 'abc' WHERE id = '${uid(3)}'`)).rejects.toThrow(
      /profiles_privacy_notice_version_format/,
    );
  });
});

describe("export and erasure", () => {
  it("export_my_data carries the consent in the profile", async () => {
    const { rows } = await q<{ doc: { profile: Record<string, unknown> } }>(uid(1), "SELECT public.export_my_data() AS doc");
    expect(rows[0]!.doc.profile.privacy_notice_version).toBe("2026-11-07");
    expect(typeof rows[0]!.doc.profile.privacy_consent_at).toBe("string");
  });

  it("erasing the account removes the consent with the profile", async () => {
    await q(uid(2), "SELECT public.erase_my_account()");
    expect((await db.query("SELECT 1 FROM public.profiles WHERE id = $1", [uid(2)])).rows).toHaveLength(0);
  });
});

describe("the migration on an existing database", () => {
  it("leaves the accounts that existed before with NULL and changes no row", async () => {
    const old = await createTestDb({ migrate: false });
    const files = migrationFiles();
    const index = files.findIndex((file) => file.endsWith(`${TAG}.sql`));
    expect(index).toBeGreaterThan(0);
    for (const file of files.slice(0, index)) await old.exec(readFileSync(file, "utf8"));
    await old.exec(`INSERT INTO auth.users (id, email) VALUES ('${uid(90)}', 'old@x.test'), ('${uid(91)}', 'old2@x.test')`);
    await old.exec("UPDATE public.profiles SET display_name = 'Old'");
    const snapshot = JSON.stringify((await old.query("SELECT id, role, display_name, created_at FROM public.profiles ORDER BY id")).rows);

    await old.exec(readFileSync(files[index]!, "utf8"));

    const after = await old.query<Record<string, unknown>>("SELECT * FROM public.profiles ORDER BY id");
    expect(after.rows).toHaveLength(2);
    expect(after.rows.every((r) => r.privacy_consent_at === null && r.privacy_notice_version === null)).toBe(true);
    const same = JSON.stringify((await old.query("SELECT id, role, display_name, created_at FROM public.profiles ORDER BY id")).rows);
    expect(same).toBe(snapshot);
    await old.close();
  });
});
