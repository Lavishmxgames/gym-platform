import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase } from "./testing/person-data";
import { asSession } from "./testing/session";

// Erasure log for restores, migration 0048 (issue 84, ADR 0042). One row per erased account: the opaque id and the date.
// Written only by erase_my_account(), read by admins only, purged by purge_erasure_tombstones() after 180 days.

const uid = (n: number) => `00000000-0000-4000-c000-${String(n).padStart(12, "0")}`;
const admin = uid(1);
const alice = uid(2);
const bob = uid(3);
const carol = uid(4);

const TAG = "0048_erasure_tombstones";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));

let db: PGlite;

const erase = (user: string | null, options: Parameters<typeof asSession>[3] = {}) =>
  asSession(db, user, () => db.query("SELECT public.erase_my_account()"), options);
const rows = async () =>
  (await db.query<{ user_id: string; erased_at: string }>("SELECT user_id, erased_at::text FROM public.erasure_tombstones ORDER BY user_id")).rows;
const purge = (user: string | null, days?: number, options: Parameters<typeof asSession>[3] = {}) =>
  asSession(
    db,
    user,
    () => (days === undefined ? db.query<{ n: number }>("SELECT public.purge_erasure_tombstones() AS n") : db.query<{ n: number }>("SELECT public.purge_erasure_tombstones($1) AS n", [days])),
    options,
  );

beforeAll(async () => {
  expect(index, "the migration must stay in the journal").toBeGreaterThan(0);
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${admin}', 'ad@x.test'), ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${carol}', 'c@x.test')`);
  await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}'`);
});

afterAll(async () => {
  await db.close();
});

describe("the table", () => {
  it("has two columns only, no foreign key and row level security enabled and not forced", async () => {
    const columns = (await db.query<{ column_name: string; data_type: string; is_nullable: string }>(
      "SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'erasure_tombstones' ORDER BY ordinal_position",
    )).rows;
    expect(columns).toEqual([
      { column_name: "user_id", data_type: "uuid", is_nullable: "NO" },
      { column_name: "erased_at", data_type: "timestamp with time zone", is_nullable: "NO" },
    ]);
    const fks = (await db.query("SELECT 1 FROM pg_constraint WHERE conrelid = 'public.erasure_tombstones'::regclass AND contype = 'f'")).rows;
    expect(fks).toEqual([]);
    const flags = (await db.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      "SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'public.erasure_tombstones'::regclass",
    )).rows[0];
    expect(flags).toEqual({ relrowsecurity: true, relforcerowsecurity: false });
  });

  it("has one policy, a SELECT for admins, and no write privilege for any API role", async () => {
    const policies = (await db.query<{ cmd: string; roles: string; qual: string }>(
      "SELECT cmd, roles::text, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'erasure_tombstones'",
    )).rows;
    expect(policies).toHaveLength(1);
    expect(policies[0]).toMatchObject({ cmd: "SELECT", roles: "{authenticated}" });
    expect(policies[0]!.qual).toContain("is_admin");
    const grants = (await db.query<{ role: string; can_select: boolean; can_write: boolean }>(
      `SELECT r AS role, has_table_privilege(r, 'public.erasure_tombstones', 'SELECT') AS can_select,
              has_any_column_privilege(r, 'public.erasure_tombstones', 'INSERT, UPDATE, REFERENCES') OR has_table_privilege(r, 'public.erasure_tombstones', 'DELETE, TRUNCATE, TRIGGER') AS can_write
       FROM unnest(ARRAY['anon', 'authenticated']) AS r ORDER BY 1`,
    )).rows;
    expect(grants.find((g) => g.role === "anon")).toMatchObject({ can_select: false, can_write: false });
    expect(grants.find((g) => g.role === "authenticated")!.can_write).toBe(false);
  });
});

describe("erasing an account writes one tombstone", () => {
  it("writes exactly one row with the id and a recent date, and still erases the account", async () => {
    await db.exec(`INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ('${alice}', '2026-11-01', now())`);
    expect(await rows()).toEqual([]);
    const before = Date.now();
    await erase(alice);
    const after = Date.now();
    const list = await rows();
    expect(list).toHaveLength(1);
    expect(list[0]!.user_id).toBe(alice);
    const when = new Date(list[0]!.erased_at).getTime();
    expect(when).toBeGreaterThan(before - 60_000);
    expect(when).toBeLessThan(after + 60_000);
    expect((await db.query("SELECT 1 FROM auth.users WHERE id = $1", [alice])).rows).toEqual([]);
    expect((await db.query("SELECT 1 FROM public.profiles WHERE id = $1", [alice])).rows).toEqual([]);
    expect((await db.query("SELECT 1 FROM public.workout_logs WHERE user_id = $1", [alice])).rows).toEqual([]);
  });

  it("keeps nothing but the id and the date: no email, no name, no role in the row", async () => {
    const text = (await db.query<{ t: string }>("SELECT to_jsonb(t)::text AS t FROM public.erasure_tombstones t")).rows.map((r) => r.t).join("\n");
    expect(text).not.toContain("a@x.test");
    expect(Object.keys(JSON.parse(text.split("\n")[0]!)).sort()).toEqual(["erased_at", "user_id"]);
  });

  it("writes nothing when the erasure is refused: no recent sign in, no token, the last admin", async () => {
    await expect(erase(bob, { passwordAgeSeconds: 600 })).rejects.toThrow(/recent sign in/);
    await expect(erase(null)).rejects.toThrow(/not signed in/);
    await expect(erase(admin)).rejects.toThrow(/last admin/);
    expect((await rows()).map((r) => r.user_id)).toEqual([alice]);
    expect((await db.query("SELECT 1 FROM auth.users WHERE id = ANY($1)", [[bob, admin]])).rows).toHaveLength(2);
  });

  it("writes nothing for a person with no account, and a second call of the same person fails without a second row", async () => {
    await expect(erase(alice)).rejects.toThrow(/account not found/);
    await expect(erase(uid(99))).rejects.toThrow(/account not found/);
    expect((await rows()).map((r) => r.user_id)).toEqual([alice]);
  });

  it("refreshes the row, never duplicates it, when a restored account is erased again", async () => {
    await db.exec(`UPDATE public.erasure_tombstones SET erased_at = now() - interval '30 days' WHERE user_id = '${alice}'`);
    const old = (await rows())[0]!.erased_at;
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
    await erase(alice);
    const list = await rows();
    expect(list).toHaveLength(1);
    expect(list[0]!.user_id).toBe(alice);
    expect(new Date(list[0]!.erased_at).getTime()).toBeGreaterThan(new Date(old).getTime() + 29 * 864e5);
  });

  it("cannot be used to write an arbitrary id: no parameter, the id is always the caller", async () => {
    const info = (await db.query<{ pronargs: number }>("SELECT pronargs FROM pg_proc WHERE proname = 'erase_my_account'")).rows;
    expect(info).toEqual([{ pronargs: 0 }]);
    await expect(asSession(db, bob, () => db.query("SELECT public.erase_my_account($1)", [carol]))).rejects.toThrow(/does not exist/);
    expect((await rows()).map((r) => r.user_id)).toEqual([alice]);
  });
});

describe("who reads and who writes the table", () => {
  it("shows an ordinary person no row, and an admin every row", async () => {
    const read = (user: string) => asSession(db, user, () => db.query("SELECT user_id FROM public.erasure_tombstones"));
    expect((await read(bob)).rows).toEqual([]);
    expect((await read(carol)).rows).toEqual([]);
    expect((await read(admin)).rows).toEqual([{ user_id: alice }]);
  });

  it("shows an erased person nothing of the log, and a coach nothing either", async () => {
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${carol}'`);
    const result = await asSession(db, carol, () => db.query("SELECT user_id FROM public.erasure_tombstones"));
    expect(result.rows).toEqual([]);
    await db.exec(`UPDATE public.profiles SET role = 'user' WHERE id = '${carol}'`);
  });

  it("refuses anon every statement", async () => {
    for (const statement of [
      "SELECT * FROM public.erasure_tombstones",
      `INSERT INTO public.erasure_tombstones (user_id) VALUES ('${bob}')`,
      "DELETE FROM public.erasure_tombstones",
    ]) {
      await expect(asSession(db, null, () => db.query(statement), { role: "anon" }), statement).rejects.toThrow(/permission denied/i);
    }
  });

  it("refuses insert, update, delete and truncate to a signed in person, an admin included", async () => {
    for (const user of [bob, admin]) {
      for (const statement of [
        `INSERT INTO public.erasure_tombstones (user_id) VALUES ('${bob}')`,
        `INSERT INTO public.erasure_tombstones (user_id, erased_at) VALUES ('${carol}', now())`,
        `UPDATE public.erasure_tombstones SET erased_at = now() - interval '1 year'`,
        `DELETE FROM public.erasure_tombstones`,
        `TRUNCATE public.erasure_tombstones`,
      ]) {
        await expect(asSession(db, user, () => db.query(statement)), `${user} ${statement}`).rejects.toThrow(/permission denied/i);
      }
    }
    expect((await rows()).map((r) => r.user_id)).toEqual([alice]);
  });
});

describe("purge_erasure_tombstones", () => {
  const setup = async () => {
    await db.exec("DELETE FROM public.erasure_tombstones");
    await db.exec(`INSERT INTO public.erasure_tombstones (user_id, erased_at) VALUES
      ('${uid(50)}', now() - interval '400 days'), ('${uid(51)}', now() - interval '181 days'),
      ('${uid(52)}', now() - interval '179 days'), ('${uid(53)}', now() - interval '1 day')`);
  };

  it("removes only the rows older than the window and says how many", async () => {
    await setup();
    const result = await purge(admin);
    expect(result.rows).toEqual([{ n: 2 }]);
    expect((await rows()).map((r) => r.user_id)).toEqual([uid(52), uid(53)]);
  });

  it("takes a longer window and keeps the rows inside it", async () => {
    await setup();
    expect((await purge(admin, 365)).rows).toEqual([{ n: 1 }]);
    expect(await rows()).toHaveLength(3);
  });

  it("refuses a window under 180 days, a null window and a negative one, and deletes nothing", async () => {
    await setup();
    for (const days of [0, 1, 179, -5]) await expect(purge(admin, days)).rejects.toThrow(/180 days/);
    await expect(asSession(db, admin, () => db.query("SELECT public.purge_erasure_tombstones(NULL)"))).rejects.toThrow(/180 days/);
    expect(await rows()).toHaveLength(4);
  });

  it("is for admins only: a person, a coach and anon are refused and nothing is deleted", async () => {
    await setup();
    await expect(purge(bob)).rejects.toThrow(/only an admin/);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${carol}'`);
    await expect(purge(carol)).rejects.toThrow(/only an admin/);
    await db.exec(`UPDATE public.profiles SET role = 'user' WHERE id = '${carol}'`);
    await expect(purge(null, undefined, { role: "anon" })).rejects.toThrow(/permission denied/i);
    expect(await rows()).toHaveLength(4);
  });

  it("is a definer with an empty search_path, closed to anon and PUBLIC, granted to authenticated", async () => {
    const info = (await db.query<{ prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean; public_can: boolean }>(
      `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
              EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
       FROM pg_proc p WHERE p.proname = 'purge_erasure_tombstones'`,
    )).rows[0];
    expect(info).toEqual({ prosecdef: true, proconfig: ["search_path=\"\""], anon: false, authenticated: true, public_can: false });
  });
});

describe("the migration on a database with data", () => {
  it("changes no row of any existing table, adds an empty log and keeps erase_my_account working", async () => {
    const old = await createTestDb({ migrations: index });
    try {
      await old.exec(`
        INSERT INTO auth.users (id, email) VALUES ('${admin}', 'ad@x.test'), ('${bob}', 'b@x.test'), ('${carol}', 'c@x.test');
        UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
        INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ('${bob}', '2026-11-01', now());
      `);
      const before = await pictureOfDatabase(old);
      await old.exec(readFileSync(migrationFiles()[index]!, "utf8"));
      const after = await pictureOfDatabase(old);
      for (const table of Object.keys(before)) expect(after[table], table).toEqual(before[table]);
      expect(after.erasure_tombstones).toEqual([]);
      await asSession(old, bob, () => old.query("SELECT public.erase_my_account()"));
      expect((await old.query("SELECT user_id FROM public.erasure_tombstones")).rows).toEqual([{ user_id: bob }]);
      expect((await old.query("SELECT 1 FROM auth.users WHERE id = $1", [bob])).rows).toEqual([]);
    } finally {
      await old.close();
    }
  });
});

describe("the rollback of the header", () => {
  const block = () => {
    const text = readFileSync(migrationFiles()[index]!, "utf8");
    const start = text.indexOf("-- ROLLBACK START\n");
    const end = text.indexOf("-- ROLLBACK END\n");
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    return text
      .slice(start + "-- ROLLBACK START\n".length, end)
      .split("\n")
      .map((line) => line.replace(/^-- {2} ?/, ""))
      .join("\n");
  };

  it("drops the table and the purge function and puts erase_my_account back to its old behaviour", async () => {
    const test = await createTestDb({ migrations: index + 1 });
    try {
      await test.exec(`INSERT INTO auth.users (id, email) VALUES ('${admin}', 'ad@x.test'), ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
      await test.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}'`);
      await asSession(test, alice, () => test.query("SELECT public.erase_my_account()"));
      expect((await test.query("SELECT 1 FROM public.erasure_tombstones")).rows).toHaveLength(1);

      await test.exec(block());

      expect((await test.query("SELECT to_regclass('public.erasure_tombstones') AS t")).rows).toEqual([{ t: null }]);
      expect((await test.query("SELECT 1 FROM pg_proc WHERE proname = 'purge_erasure_tombstones'")).rows).toEqual([]);
      // The same body, grants and flags as 0022 (erase_my_account) after the rollback
      const fn = (await test.query<{ prosecdef: boolean; proconfig: string[]; src: string; authenticated: boolean; anon: boolean }>(
        `SELECT prosecdef, proconfig, prosrc AS src, has_function_privilege('authenticated', oid, 'EXECUTE') AS authenticated,
                has_function_privilege('anon', oid, 'EXECUTE') AS anon FROM pg_proc WHERE proname = 'erase_my_account'`,
      )).rows[0]!;
      expect(fn).toMatchObject({ prosecdef: true, proconfig: ["search_path=\"\""], authenticated: true, anon: false });
      expect(fn.src).not.toContain("erasure_tombstones");
      await asSession(test, bob, () => test.query("SELECT public.erase_my_account()"));
      expect((await test.query("SELECT 1 FROM auth.users WHERE id = $1", [bob])).rows).toEqual([]);
    } finally {
      await test.close();
    }
  });

  it("keeps the body of the function equal to 0022 except the one insert", () => {
    const old = readFileSync(migrationFiles().find((f) => f.endsWith("0022_account_export_erasure.sql"))!, "utf8");
    const rolled = block();
    const strip = (text: string) => text.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").replace(/CREATE OR REPLACE FUNCTION/g, "CREATE FUNCTION");
    const m = /CREATE FUNCTION public\.erase_my_account\(\)[\s\S]*?\$\$;/;
    expect(m.exec(strip(rolled))![0]).toBe(m.exec(strip(old))![0]);
    const now = readFileSync(migrationFiles()[index]!, "utf8").replace(/^--.*$/gm, "");
    const withInsert = m.exec(strip(now))![0];
    expect(withInsert.replace(/ INSERT INTO public\.erasure_tombstones \(user_id, erased_at\) VALUES \(v_user, now\(\)\) ON CONFLICT \(user_id\) DO UPDATE SET erased_at = excluded\.erased_at;/, "")).toBe(m.exec(strip(old))![0]);
  });
});
