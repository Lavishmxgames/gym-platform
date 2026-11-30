import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

// Status and dates of a program change only through activate_program and finish_program (issue 318, ADR 0036, migration 0045).
// The same direct writes run on the database before the migration, to show the gap, and after it. Fictitious data only.

const TAG = "0045_program_status_functions";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));

const id = (n: number) => `00000000-0000-4000-b450-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coach = id(3);
const noGrant = /permission denied/i;
const rls = /row-level security/i;

let db: PGlite;
let before: PGlite;

async function seedPeople(on: PGlite) {
  await on.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training}');
  `);
}
const as = <T = { id: string }>(who: string, sql: string, params: unknown[] = [], on: PGlite = db) => asUser(on, who, () => on.query<T>(sql, params));
/** Written by the owner of the database */
const stored = async (owner: string, status = "draft", dates: [string | null, string | null] = [null, null], on: PGlite = db, by = owner) =>
  (await on.query<{ id: string }>(
    "INSERT INTO public.programs (user_id, created_by, origin, name, status, starts_on, ends_on) VALUES ($1, $2, $3, 'p', $4, $5, $6) RETURNING id",
    [owner, by, by === owner ? "manual" : "coach", status, dates[0], dates[1]],
  )).rows[0]!.id;
const row = async (programId: string, on: PGlite = db) =>
  (await on.query<{ name: string; status: string; starts_on: string | null; ends_on: string | null }>("SELECT name, status::text, starts_on::text, ends_on::text FROM public.programs WHERE id = $1", [programId])).rows[0];

const insert = "INSERT INTO public.programs (user_id, created_by, origin, name, status, starts_on, ends_on) VALUES ($1, $2, $3, 'x', $4, $5, $6) RETURNING id";

beforeAll(async () => {
  db = await createTestDb();
  before = await createTestDb({ migrations: index });
  await seedPeople(db);
  await seedPeople(before);
});

afterAll(async () => {
  await db.close();
  await before.close();
});

describe("before the migration: what a direct write could do", () => {
  it("writes any date and any status on the own program, around the rules of the functions", async () => {
    const finished = await stored(alice, "finished", ["2026-01-01", "2026-01-31"], before);
    await as(alice, "UPDATE public.programs SET status = 'active', starts_on = '2099-01-01', ends_on = NULL WHERE id = $1", [finished], before);
    expect(await row(finished, before)).toMatchObject({ status: "active", starts_on: "2099-01-01", ends_on: null });
    expect((await as(alice, insert, [alice, alice, "manual", "finished", "2001-01-01", "2099-01-01"], before)).rows).toHaveLength(1);
  });

  it("never reached the program of another person", async () => {
    const mine = await stored(alice, "draft", [null, null], before);
    expect((await as(bob, "UPDATE public.programs SET status = 'finished' WHERE id = $1 RETURNING id", [mine], before)).rows).toHaveLength(0);
    await expect(as(bob, insert, [alice, bob, "manual", "draft", null, null], before)).rejects.toThrow(rls);
    expect(await row(mine, before)).toMatchObject({ status: "draft" });
  });
});

describe("after the migration: a direct write", () => {
  it("cannot update status or dates, by the owner or the coach, and the row stays", async () => {
    const own = await stored(alice, "finished", ["2026-01-01", "2026-01-31"]);
    const made = await stored(alice, "draft", [null, null], db, coach);
    const attempts: [string, string, unknown[]][] = [
      ["status", "UPDATE public.programs SET status = 'draft' WHERE id = $1", [own]],
      ["start", "UPDATE public.programs SET starts_on = '2099-01-01' WHERE id = $1", [own]],
      ["end", "UPDATE public.programs SET ends_on = NULL WHERE id = $1", [own]],
      ["name and status together", "UPDATE public.programs SET name = 'y', status = 'active' WHERE id = $1", [own]],
      ["an upsert", "INSERT INTO public.programs (id, user_id, created_by, name) VALUES ($1, $2, $2, 'x') ON CONFLICT (id) DO UPDATE SET status = 'active'", [own, alice]],
    ];
    for (const [label, sql, params] of attempts) await expect(as(alice, sql, params), label).rejects.toThrow(noGrant);
    await expect(as(coach, "UPDATE public.programs SET status = 'active' WHERE id = $1", [made])).rejects.toThrow(noGrant);
    expect(await row(own)).toMatchObject({ name: "p", status: "finished", starts_on: "2026-01-01", ends_on: "2026-01-31" });
    expect(await row(made)).toMatchObject({ status: "draft", starts_on: null });
  });

  it.each([
    ["an active program", "active", null, null],
    ["a finished program", "finished", null, null],
    ["a draft with a start", "draft", "2026-01-01", null],
    ["a draft with an end", "draft", null, "2026-01-31"],
  ])("cannot insert %s", async (_label, status, starts, ends) => {
    await expect(as(alice, insert, [alice, alice, "manual", status, starts, ends])).rejects.toThrow(rls);
    await expect(as(coach, insert, [alice, coach, "coach", status, starts, ends])).rejects.toThrow(rls);
  });

  it("still inserts a draft, by the owner, the coach and create_program, and renames it", async () => {
    expect((await as(alice, insert, [alice, alice, "manual", "draft", null, null])).rows).toHaveLength(1);
    const made = (await as(coach, insert, [alice, coach, "coach", "draft", null, null])).rows[0]!.id;
    expect((await as(coach, "UPDATE public.programs SET name = 'renamed', goal = 'g' WHERE id = $1 RETURNING id", [made])).rows).toHaveLength(1);
    expect((await as(alice, "SELECT public.create_program('Made', NULL, '{}'::jsonb) AS id")).rows).toHaveLength(1);
  });

  it("still cannot insert for another person, and still removes the own program", async () => {
    await expect(as(bob, insert, [alice, bob, "manual", "draft", null, null])).rejects.toThrow(rls);
    const own = await stored(alice, "finished", ["2026-01-01", "2026-01-31"]);
    expect((await as(bob, "DELETE FROM public.programs WHERE id = $1 RETURNING id", [own])).rows).toHaveLength(0);
    expect((await as(alice, "DELETE FROM public.programs WHERE id = $1 RETURNING id", [own])).rows).toHaveLength(1);
  });
});

describe("after the migration: the functions", () => {
  it("change only the programs of the caller, although they run as definer", async () => {
    const day = (await db.query<{ d: string }>("SELECT (timezone('UTC', now()))::date::text AS d")).rows[0]!.d;
    await db.query("DELETE FROM public.programs");
    const theirs = await stored(alice, "active", ["2026-01-01", null]);
    const draft = await stored(alice);
    const mine = await stored(bob);
    for (const target of [theirs, draft]) {
      await expect(as(bob, "SELECT public.activate_program($1::uuid, $2::date)", [target, day])).rejects.toThrow(/program_not_found/);
      await expect(as(bob, "SELECT public.finish_program($1::uuid)", [target])).rejects.toThrow(/program_not_found/);
    }
    await as(bob, "SELECT public.activate_program($1::uuid, $2::date)", [mine, day]);
    await as(bob, "SELECT public.finish_program($1::uuid)", [mine]);
    expect(await row(theirs)).toMatchObject({ status: "active", ends_on: null });
    expect(await row(draft)).toMatchObject({ status: "draft" });
    expect(await row(mine)).toMatchObject({ status: "finished", starts_on: day, ends_on: day });
  });
});

describe("the migration file", () => {
  const sql = () => readFileSync(migrationFiles()[index]!, "utf8");

  it("is in the journal right after 0044", () => {
    expect(index).toBe(45);
  });

  it("keeps the rows stored before, and its rollback restores what was there", async () => {
    const old = await createTestDb({ migrations: index });
    try {
      await seedPeople(old);
      const odd = await stored(alice, "finished", [null, null], old);
      await old.exec(sql());
      expect(await row(odd, old)).toMatchObject({ status: "finished", starts_on: null, ends_on: null });
      const lines = sql().split("\n");
      const start = lines.findIndex((line) => line.startsWith("-- ROLLBACK"));
      const end = lines.findIndex((line, i) => i > start && line.startsWith("-- DEPLOY ORDER"));
      const rollback = lines.slice(start + 1, end).filter((line) => /^--\s+(DROP|GRANT|ALTER) /.test(line)).map((line) => line.replace(/^--\s+/, ""));
      expect(rollback).toHaveLength(4);
      await old.exec(rollback.join("\n"));
      await as(alice, "UPDATE public.programs SET status = 'draft' WHERE id = $1", [odd], old);
      expect(await row(odd, old)).toMatchObject({ status: "draft" });
      expect((await as(alice, insert, [alice, alice, "manual", "finished", null, null], old)).rows).toHaveLength(1);
      const definer = await old.query<{ definer: boolean }>("SELECT prosecdef AS definer FROM pg_proc WHERE proname IN ('activate_program', 'finish_program')");
      expect(definer.rows).toEqual([{ definer: false }, { definer: false }]);
    } finally {
      await old.close();
    }
  });
});
