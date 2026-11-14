import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase } from "./testing/person-data";

// Migration 0035: issue 123 (the six argument save_check_in is dropped) and issue 124 (profile time zones are validated in the
// database and the window of the check-in uses one fast function). ADR 0025.

const TAG = "0035_checkin_cleanup_and_time_zones";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const uid = (n: number) => `00000000-0000-4000-e350-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);

const SIX = "public.save_check_in(date, numeric, smallint, smallint, text, jsonb)";
const SEVEN = "public.save_check_in(date, numeric, smallint, smallint, text, jsonb, smallint)";

let old: PGlite; // a database as it was right before the migration, with check-ins written by the six and the seven argument functions
let db: PGlite; // every migration applied
let before: Record<string, string[]>;
let migrated: Record<string, string[]>;

const today = new Date().toISOString().slice(0, 10);
const back = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const save7 = (on: PGlite, who: string, day: string, notes: string) =>
  asUser(on, who, () => on.query<{ id: string }>("SELECT public.save_check_in($1::date, 7::numeric, 3::smallint, 5::smallint, $2::text, '[{\"zone\":\"knee\",\"intensity\":2}]'::jsonb, 4::smallint) AS id", [day, notes]));

beforeAll(async () => {
  expect(index, "the migration must stay in the journal").toBe(35);
  old = await createTestDb({ migrations: index });
  await old.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
  // Written by the six argument function (the previous app) and by the seven argument one
  await asUser(old, alice, () => old.query("SELECT public.save_check_in($1::date, 6::numeric, 2::smallint, 4::smallint, 'six'::text, '[]'::jsonb)", [back(3)]));
  await save7(old, alice, back(2), "seven");
  await save7(old, bob, back(2), "bob");
  before = await pictureOfDatabase(old);
  await old.exec(readFileSync(migrationFiles()[index]!, "utf8"));
  migrated = await pictureOfDatabase(old);

  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
});

afterAll(async () => {
  await old.close();
  await db.close();
});

describe("the migration", () => {
  it("has a journal and a snapshot chain that fit (prevId is the id of 0034, the date is later)", () => {
    const dir = new URL("../drizzle/meta/", import.meta.url);
    const read = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { id: string; prevId: string };
    const journal = JSON.parse(readFileSync(new URL("_journal.json", dir), "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    expect(journal.entries[35]).toMatchObject({ idx: 35, tag: TAG });
    expect(journal.entries[35]!.when).toBeGreaterThan(journal.entries[34]!.when);
    expect(read("0035_snapshot.json").prevId).toBe(read("0034_snapshot.json").id);
    expect(read("0035_snapshot.json").id).not.toBe(read("0034_snapshot.json").id);
  });

  it("changes no row of any table on a database with check-ins from both functions", () => {
    expect(before.daily_check_ins).toHaveLength(3);
    for (const table of Object.keys(before)) {
      expect([...migrated[table]!].sort(), table).toEqual([...before[table]!].sort());
    }
  });
});

describe("the six argument save_check_in (issue 123)", () => {
  const exists = async (on: PGlite, sig: string) =>
    (await on.query<{ ok: boolean }>("SELECT to_regprocedure($1) IS NOT NULL AS ok", [sig])).rows[0]?.ok;

  it("exists right before the migration and is gone after it, on a fresh database and on a migrated one", async () => {
    const without = await createTestDb({ migrations: index });
    expect(await exists(without, SIX)).toBe(true);
    await without.close();
    expect(await exists(old, SIX)).toBe(false);
    expect(await exists(db, SIX)).toBe(false);
  });

  it("leaves exactly one save_check_in, the seven argument one, closed to anon and PUBLIC and open to authenticated", async () => {
    const all = await db.query<{ sig: string }>("SELECT p.oid::regprocedure::text AS sig FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'save_check_in'");
    expect(all.rows).toHaveLength(1);
    const info = await db.query<{ prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean; public_: boolean }>(
      `SELECT prosecdef, proconfig, has_function_privilege('anon', oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', oid, 'EXECUTE') AS authenticated, has_function_privilege('public', oid, 'EXECUTE') AS public_
       FROM pg_proc WHERE oid = '${SEVEN}'::regprocedure`,
    );
    expect(info.rows[0]).toMatchObject({ prosecdef: false, anon: false, authenticated: true, public_: false });
    expect(info.rows[0]?.proconfig).toContain('search_path=""');
  });

  it("refuses a call with six arguments as a function that does not exist", async () => {
    const call = (on: PGlite) =>
      asUser(on, alice, () => on.query("SELECT public.save_check_in($1::date, 6::numeric, 2::smallint, 4::smallint, 'old'::text, '[]'::jsonb)", [today]));
    await expect(call(db)).rejects.toThrow(/does not exist/i);
    await expect(call(old)).rejects.toThrow(/does not exist/i);
  });

  it("keeps the seven argument function working: creates, edits the same day, and the check-ins from before are still there", async () => {
    const first = await save7(old, alice, back(2), "edited");
    const rows = await old.query<{ notes: string; digestive_tolerance: number }>("SELECT notes, digestive_tolerance FROM public.daily_check_ins WHERE user_id = $1 ORDER BY checked_on", [alice]);
    expect(rows.rows).toEqual([{ notes: "six", digestive_tolerance: null }, { notes: "edited", digestive_tolerance: 4 }]);
    expect(first.rows[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    const fresh = await save7(db, alice, today, "new");
    expect(fresh.rows[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
