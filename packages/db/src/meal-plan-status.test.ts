import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { asSession } from "./testing/session";

// Migration 0040 (issue 212, ADR 0015): a menu changes status only through activate_meal_plan, finish_meal_plan and remove_meal_plan.
// Real roles and real policies on PGlite. The functions that write status are SECURITY DEFINER (the person has no UPDATE right on the column),
// so every test also tries the cases where a definer could leak: another person, a coach, an admin, anonymous, a forged token.
// All data is fictitious.

const id = (n: number) => `00000000-0000-4000-d200-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coach = id(3);
const admin = id(4);
const kiritimati = id(5); // UTC+14
const behind = id(6); // UTC-12
const lordHowe = id(7); // a half hour DST zone
const newYork = id(8); // DST zone
const noGrant = /permission denied/i;
const TAG = "0040_meal_plan_status_functions";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const drizzleDir = join(import.meta.dirname, "..", "drizzle");

let db: PGlite;

const today = async (zone = "UTC") => (await db.query<{ d: string }>("SELECT (timezone($1, now()))::date::text AS d", [zone])).rows[0]!.d;
const shift = async (day: string, days: number) => (await db.query<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [day, days])).rows[0]!.d;

/** A draft with one line, made with the owner of the database. `lines: 0` makes an empty draft */
async function plan(user: string, name: string, options: { status?: "draft" | "active" | "finished"; dates?: [string | null, string | null]; lines?: number } = {}): Promise<string> {
  const { status = "draft", dates = [null, null], lines = 1 } = options;
  const { rows } = await db.query<{ id: string }>("INSERT INTO public.meal_plans (user_id, name, starts_on, ends_on) VALUES ($1, $2, $3, $4) RETURNING id", [user, name, dates[0], dates[1]]);
  const planId = rows[0]!.id;
  for (let i = 0; i < lines; i++) await db.query("INSERT INTO public.meal_plan_items (meal_plan_id, meal, name, position) VALUES ($1, 'lunch', $2, $3)", [planId, `Line ${i}`, i]);
  if (status !== "draft") await db.query("UPDATE public.meal_plans SET status = $2 WHERE id = $1", [planId, status]);
  return planId;
}
const row = async (planId: string) =>
  (await db.query<{ status: string; starts_on: string | null; ends_on: string | null }>("SELECT status::text, starts_on::text, ends_on::text FROM public.meal_plans WHERE id = $1", [planId])).rows[0]!;
const activeCount = async (user: string) => Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM public.meal_plans WHERE user_id = $1 AND status = 'active'", [user])).rows[0]!.n);
const count = async (sql: string, params: unknown[] = []) => Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM (${sql}) t`, params)).rows[0]!.n);

type Role = "authenticated" | "anon";
const activate = (user: string | null, planId: string | null, day: string | null, role: Role = "authenticated") =>
  asSession(db, user, async () => (await db.query<{ p: string | null }>("SELECT public.activate_meal_plan($1::uuid, $2::date) AS p", [planId, day])).rows[0]!.p, { role });
const finish = (user: string | null, planId: string | null, role: Role = "authenticated") => asSession(db, user, () => db.query("SELECT public.finish_meal_plan($1::uuid)", [planId]), { role });
const remove = (user: string | null, planId: string | null, role: Role = "authenticated") => asSession(db, user, () => db.query("SELECT public.remove_meal_plan($1::uuid)", [planId]), { role });
const as = <T extends object = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) => asSession(db, user, () => db.query<T>(sql, params));
/** The error of a call with everything a client could read */
const failure = async (call: Promise<unknown>) => {
  try {
    await call;
  } catch (error) {
    const e = error as { message?: string; code?: string; detail?: string; hint?: string };
    return { message: e.message ?? "", code: e.code, all: JSON.stringify({ m: e.message, d: e.detail, h: e.hint }) };
  }
  throw new Error("expected the call to fail");
};

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test'), ('${admin}', 'ad@x.test'),
      ('${kiritimati}', 'k@x.test'), ('${behind}', 'g@x.test'), ('${lordHowe}', 'l@x.test'), ('${newYork}', 'n@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    UPDATE public.profiles SET timezone = 'Pacific/Kiritimati' WHERE id = '${kiritimati}';
    UPDATE public.profiles SET timezone = 'Etc/GMT+12' WHERE id = '${behind}';
    UPDATE public.profiles SET timezone = 'Australia/Lord_Howe' WHERE id = '${lordHowe}';
    UPDATE public.profiles SET timezone = 'America/New_York' WHERE id = '${newYork}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training,body_metrics,health_samples}');
  `);
});

afterAll(async () => {
  await db.close();
});

describe("the migration in the journal", () => {
  it("is number 40, after 0039, with a later `when`, and a snapshot that follows the one of 0039", () => {
    expect(index).toBe(40);
    const journal = JSON.parse(readFileSync(join(drizzleDir, "meta", "_journal.json"), "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    const entry = journal.entries[index]!;
    const previous = journal.entries[index - 1]!;
    expect(entry.idx).toBe(40);
    expect(previous.tag.startsWith("0039_")).toBe(true);
    expect(entry.when).toBeGreaterThan(previous.when);
    expect(journal.entries.map((e) => e.idx)).toEqual(journal.entries.map((_, i) => i));
    const snapshot = JSON.parse(readFileSync(join(drizzleDir, "meta", "0040_snapshot.json"), "utf8")) as { id: string; prevId: string };
    const before = JSON.parse(readFileSync(join(drizzleDir, "meta", "0039_snapshot.json"), "utf8")) as { id: string };
    expect(snapshot.prevId).toBe(before.id);
    expect(snapshot.id).not.toBe(before.id);
  });

  it("has the header the team asked for and no ALTER TYPE ... ADD VALUE", () => {
    const file = readFileSync(migrationFiles()[index]!, "utf8");
    const header = file.slice(0, file.indexOf("CREATE FUNCTION"));
    for (const part of ["AUDIT BEFORE APPLYING", "AUDIT AFTER APPLYING", "REHEARSAL", "ROLLBACK", "COMPATIBILITY", "APPLY THE MIGRATION FIRST, THEN DEPLOY THE APP", "plan_empty", "SECURITY DEFINER"]) {
      expect(header, part).toContain(part);
    }
    expect(header).not.toContain("statement-breakpoint");
    expect(file.split("\n").filter((line) => !line.startsWith("--")).join("\n")).not.toMatch(/ADD\s+VALUE/i);
  });
});

describe("the grants: the only way to change status is the functions", () => {
  it("leaves UPDATE of name and notes only, keeps INSERT as it was, and gives anon nothing", async () => {
    const grants = await db.query<{ privilege_type: string; columns: string }>(
      `SELECT privilege_type, string_agg(column_name, ',' ORDER BY column_name) AS columns FROM information_schema.column_privileges
       WHERE table_schema = 'public' AND table_name = 'meal_plans' AND grantee = 'authenticated' AND privilege_type IN ('INSERT', 'UPDATE') GROUP BY 1 ORDER BY 1`,
    );
    expect(grants.rows).toEqual([
      { privilege_type: "INSERT", columns: "ends_on,name,notes,source,starts_on,user_id" },
      { privilege_type: "UPDATE", columns: "name,notes" },
    ]);
    expect(await count("SELECT 1 FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee = 'anon' AND table_name IN ('meal_plans', 'meal_plan_items')")).toBe(0);
    // No table level UPDATE either
    expect(await count("SELECT 1 FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee = 'authenticated' AND table_name = 'meal_plans' AND privilege_type = 'UPDATE'")).toBe(0);
  });

  it("refuses a direct UPDATE of status, starts_on and ends_on, whatever the value, and keeps the row as it was", async () => {
    const draft = await plan(alice, "Direct draft");
    const finished = await plan(alice, "Direct finished", { status: "finished", dates: ["2026-01-01", "2026-01-31"] });
    const attempts: [string, string, unknown[]][] = [
      ["draft to active", "UPDATE public.meal_plans SET status = 'active' WHERE id = $1", [draft]],
      ["finished to active (ADR 0015)", "UPDATE public.meal_plans SET status = 'active' WHERE id = $1", [finished]],
      ["a start in 2099", "UPDATE public.meal_plans SET starts_on = '2099-01-01' WHERE id = $1", [draft]],
      ["an end date", "UPDATE public.meal_plans SET ends_on = '2099-01-01' WHERE id = $1", [draft]],
      ["status and name together", "UPDATE public.meal_plans SET name = 'x', status = 'finished' WHERE id = $1", [draft]],
      ["the status of every row", "UPDATE public.meal_plans SET status = 'draft'", []],
      ["status in an upsert", "INSERT INTO public.meal_plans (id, user_id, name) VALUES ($1, $2, 'x') ON CONFLICT (id) DO UPDATE SET status = 'active'", [draft, alice]],
    ];
    for (const [label, sql, params] of attempts) await expect(as(alice, sql, params), label).rejects.toThrow(noGrant);
    expect(await row(draft)).toEqual({ status: "draft", starts_on: null, ends_on: null });
    expect(await row(finished)).toEqual({ status: "finished", starts_on: "2026-01-01", ends_on: "2026-01-31" });
  });

  it("refuses a plan inserted as active, and still allows renaming and notes", async () => {
    await expect(as(alice, "INSERT INTO public.meal_plans (user_id, name, status) VALUES ($1, 'x', 'active')", [alice])).rejects.toThrow(noGrant);
    const draft = await plan(alice, "Rename me");
    expect((await as(alice, "UPDATE public.meal_plans SET name = 'Renamed', notes = 'A note' WHERE id = $1 RETURNING id", [draft])).rows).toHaveLength(1);
    expect((await db.query<{ name: string; notes: string }>("SELECT name, notes FROM public.meal_plans WHERE id = $1", [draft])).rows).toEqual([{ name: "Renamed", notes: "A note" }]);
  });

  it("does not let another person, a coach or an admin change the status either", async () => {
    const draft = await plan(alice, "Alice draft");
    for (const user of [bob, coach, admin]) {
      await expect(as(user, "UPDATE public.meal_plans SET status = 'active' WHERE id = $1", [draft])).rejects.toThrow(noGrant);
    }
    expect(await row(draft)).toMatchObject({ status: "draft" });
  });
});

describe("activate_meal_plan", () => {
  it("activates a draft with its start date, returns null when there was no other, and clears an old end date", async () => {
    const person = id(20);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p20@x.test')`);
    const day = await today();
    const mine = await plan(person, "mine", { dates: [null, await shift(day, 30)] });
    expect(await activate(person, mine, day)).toBeNull();
    expect(await row(mine)).toEqual({ status: "active", starts_on: day, ends_on: null });
  });

  it("finishes the menu that was active in the same call and returns its id, ends_on the day before a start of today", async () => {
    const person = id(21);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p21@x.test')`);
    const day = await today();
    const first = await plan(person, "first");
    const second = await plan(person, "second");
    await activate(person, first, await shift(day, -10));
    expect(await activate(person, second, day)).toBe(first);
    expect(await row(first)).toEqual({ status: "finished", starts_on: await shift(day, -10), ends_on: await shift(day, -1) });
    expect(await row(second)).toMatchObject({ status: "active", starts_on: day });
    expect(await activeCount(person)).toBe(1);
  });

  it("ends the old menu today when the new one starts in the future, and the day before when it starts in the past", async () => {
    const person = id(22);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p22@x.test')`);
    const day = await today();
    const a = await plan(person, "a");
    const b = await plan(person, "b");
    const c = await plan(person, "c");
    await activate(person, a, await shift(day, -12));
    await activate(person, b, await shift(day, 5));
    expect((await row(a)).ends_on).toBe(day);
    await activate(person, c, await shift(day, -3));
    // The new start is 3 days back, so the day before it is earlier than the old start (day + 5): the end is kept at its own start
    expect(await row(b)).toMatchObject({ status: "finished", starts_on: await shift(day, 5), ends_on: await shift(day, 5) });
  });

  it("never sets ends_on before the start of the old menu or after one it already had", async () => {
    const person = id(23);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p23@x.test')`);
    const day = await today();
    const old = await plan(person, "old", { status: "active", dates: [day, null] });
    const next = await plan(person, "next");
    await activate(person, next, await shift(day, -5));
    expect((await row(old)).ends_on).toBe(day);
    // The unique index forbids a second active row through the owner too
    await expect(plan(person, "second active", { status: "active" })).rejects.toThrow(/unique|duplicate key/i);
    expect(await activeCount(person)).toBe(1);
  });

  it("keeps an end date the old menu already had when it is earlier", async () => {
    const person = id(24);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p24@x.test')`);
    const day = await today();
    const old = await plan(person, "old", { dates: [await shift(day, -20), await shift(day, -15)] });
    await db.query("UPDATE public.meal_plans SET status = 'active' WHERE id = $1", [old]);
    const next = await plan(person, "next");
    await activate(person, next, day);
    expect(await row(old)).toEqual({ status: "finished", starts_on: await shift(day, -20), ends_on: await shift(day, -15) });
  });

  it("activating the active menu again only moves the start date and finishes nothing", async () => {
    const person = id(25);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p25@x.test')`);
    const day = await today();
    const mine = await plan(person, "mine");
    await activate(person, mine, day);
    expect(await activate(person, mine, await shift(day, 7))).toBeNull();
    expect(await row(mine)).toEqual({ status: "active", starts_on: await shift(day, 7), ends_on: null });
    expect(await activeCount(person)).toBe(1);
  });

  it("moves the date of an active menu that was emptied afterwards, but will not activate an empty draft", async () => {
    const person = id(26);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p26@x.test')`);
    const day = await today();
    const mine = await plan(person, "mine");
    await activate(person, mine, day);
    await db.query("DELETE FROM public.meal_plan_items WHERE meal_plan_id = $1", [mine]);
    await activate(person, mine, await shift(day, 1));
    expect(await row(mine)).toMatchObject({ status: "active", starts_on: await shift(day, 1) });
  });

  it("refuses an empty draft with plan_empty, changes nothing and keeps the active menu active", async () => {
    const person = id(27);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p27@x.test')`);
    const day = await today();
    const inUse = await plan(person, "in use");
    await activate(person, inUse, day);
    const empty = await plan(person, "empty", { lines: 0 });
    const error = await failure(activate(person, empty, day));
    expect(error).toMatchObject({ code: "23514" });
    expect(error.message).toMatch(/^plan_empty:/);
    expect(await row(empty)).toEqual({ status: "draft", starts_on: null, ends_on: null });
    expect(await row(inUse)).toMatchObject({ status: "active" });
    // Once it has a line it can be activated
    await db.query("INSERT INTO public.meal_plan_items (meal_plan_id, meal, name) VALUES ($1, 'dinner', 'Soup')", [empty]);
    expect(await activate(person, empty, day)).toBe(inUse);
  });

  it("refuses a finished menu for good (plan_finished), also with a valid date and when nothing else is active", async () => {
    const person = id(28);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p28@x.test')`);
    const day = await today();
    const done = await plan(person, "done");
    await activate(person, done, day);
    await finish(person, done);
    const error = await failure(activate(person, done, day));
    expect(error).toMatchObject({ code: "23514" });
    expect(error.message).toMatch(/^plan_finished:/);
    expect(await row(done)).toMatchObject({ status: "finished" });
    expect(await activeCount(person)).toBe(0);
    // Not even the owner of the database path through the functions: finished stays finished
    await expect(activate(person, done, await shift(day, 1))).rejects.toThrow(/plan_finished/);
  });

  it("refuses the days outside the window and accepts both edges (UTC profile)", async () => {
    const person = id(29);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p29@x.test')`);
    const day = await today();
    const mine = await plan(person, "mine");
    await activate(person, mine, await shift(day, -14));
    await activate(person, mine, await shift(day, 90));
    for (const out of [-15, 91, -400, 800]) {
      const error = await failure(activate(person, mine, await shift(day, out)));
      expect(error, String(out)).toMatchObject({ code: "23514" });
      expect(error.message).toMatch(/^start_out_of_window:/);
    }
    expect(await row(mine)).toMatchObject({ status: "active", starts_on: await shift(day, 90) });
    // 2099 and the year 1 are far outside, and so is infinity
    for (const far of ["2099-01-01", "0001-01-01", "infinity", "-infinity"]) await expect(activate(person, mine, far), far).rejects.toThrow(/start_out_of_window/);
  });

  it("uses the time zone of the person for the window: Pacific/Kiritimati, Etc/GMT+12 and two DST zones", async () => {
    for (const [user, zone] of [[kiritimati, "Pacific/Kiritimati"], [behind, "Etc/GMT+12"], [lordHowe, "Australia/Lord_Howe"], [newYork, "America/New_York"]] as const) {
      const day = await today(zone);
      const mine = await plan(user, `p ${zone}`);
      await activate(user, mine, await shift(day, -14));
      await activate(user, mine, await shift(day, 90));
      await expect(activate(user, mine, await shift(day, -15)), `${zone} -15`).rejects.toThrow(/start_out_of_window/);
      await expect(activate(user, mine, await shift(day, 91)), `${zone} +91`).rejects.toThrow(/start_out_of_window/);
    }
    // The first day outside the window of the person behind is inside the window of the person ahead (the zones are 26 hours apart)
    const limitBehind = await shift(await today("Etc/GMT+12"), 90);
    const outsideBehind = await shift(limitBehind, 1);
    const ahead = await plan(kiritimati, "ahead edge");
    const back = await plan(behind, "behind edge");
    await expect(activate(behind, back, outsideBehind)).rejects.toThrow(/start_out_of_window/);
    await activate(kiritimati, ahead, outsideBehind);
  });

  it("reads UTC for a profile whose zone is not valid", async () => {
    const person = id(30);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p30@x.test')`);
    // The trigger of 0035 refuses a bad zone on write, so the owner of the database skips it for the test
    await db.exec(`ALTER TABLE public.profiles DISABLE TRIGGER USER`);
    await db.query("UPDATE public.profiles SET timezone = 'Not/AZone' WHERE id = $1", [person]);
    await db.exec(`ALTER TABLE public.profiles ENABLE TRIGGER USER`);
    const day = await today();
    const mine = await plan(person, "mine");
    await activate(person, mine, day);
    await expect(activate(person, mine, await shift(day, 91))).rejects.toThrow(/start_out_of_window/);
    expect(await row(mine)).toMatchObject({ starts_on: day });
  });

  it("answers plan_not_found for an unknown menu and for the menu of another person, with the same text", async () => {
    const day = await today();
    const alices = await plan(alice, "Alice private");
    const unknown = await failure(activate(bob, "00000000-0000-4000-d200-ffffffffffff", day));
    const foreign = await failure(activate(bob, alices, day));
    expect(foreign).toEqual(unknown);
    expect(foreign).toMatchObject({ message: "plan_not_found", code: "P0002" });
    // Nothing about the menu of Alice leaks: not the name, not the status
    expect(foreign.all).not.toMatch(/Alice|draft|active/);
    expect(await row(alices)).toMatchObject({ status: "draft" });
  });

  it("does not let a coach with an accepted link, an admin, anonymous or a forged token touch the menu of a person", async () => {
    const day = await today();
    const alices = await plan(alice, "Alice protected");
    for (const user of [coach, admin]) await expect(activate(user, alices, day), user).rejects.toThrow(/plan_not_found/);
    await expect(finish(coach, alices)).rejects.toThrow(/plan_not_found/);
    await expect(remove(admin, alices)).rejects.toThrow(/plan_not_found/);
    // Anonymous: no right to run the function at all
    await expect(activate(null, alices, day, "anon")).rejects.toThrow(noGrant);
    await expect(finish(null, alices, "anon")).rejects.toThrow(noGrant);
    await expect(remove(null, alices, "anon")).rejects.toThrow(noGrant);
    // A signed in role with no person in the token: 42501
    expect(await failure(activate(null, alices, day))).toMatchObject({ code: "42501", message: "not signed in" });
    expect(await failure(finish(null, alices))).toMatchObject({ code: "42501", message: "not signed in" });
    expect(await failure(remove(null, alices))).toMatchObject({ code: "42501", message: "not signed in" });
    expect(await row(alices)).toMatchObject({ status: "draft" });
    expect(await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1", [alices])).toBe(1);
  });

  it("refuses a null menu or a null date with invalid_plan, before looking at anything", async () => {
    const day = await today();
    const mine = await plan(alice, "null checks");
    await expect(activate(alice, null, day)).rejects.toThrow(/^invalid_plan:/);
    await expect(activate(alice, mine, null)).rejects.toThrow(/^invalid_plan:/);
    await expect(finish(alice, null)).rejects.toThrow(/^invalid_plan:/);
    await expect(remove(alice, null)).rejects.toThrow(/^invalid_plan:/);
  });

  it("does not take a person as an argument: the functions have only the menu (and the date)", async () => {
    const rows = await db.query<{ proname: string; args: string }>(
      "SELECT proname, pg_get_function_identity_arguments(oid) AS args FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('activate_meal_plan', 'finish_meal_plan', 'remove_meal_plan') ORDER BY 1",
    );
    expect(rows.rows).toEqual([
      { proname: "activate_meal_plan", args: "p_plan uuid, p_starts_on date" },
      { proname: "finish_meal_plan", args: "p_plan uuid" },
      { proname: "remove_meal_plan", args: "p_plan uuid" },
    ]);
  });

  // This is NOT real concurrency. PGlite runs one query at a time, so the advisory lock is never contended: the test covers two calls one after the
  // other (the second finishes the first) and the unique index as the guard. Real concurrency is rehearsed on QAE with two connections (header)
  it("leaves one active menu after two calls started together, and the index refuses a second one", async () => {
    const person = id(31);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p31@x.test')`);
    const day = await today();
    const a = await plan(person, "a");
    const b = await plan(person, "b");
    const results = await Promise.allSettled([activate(person, a, day), activate(person, b, day)]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await activeCount(person)).toBe(1);
    await expect(db.query("UPDATE public.meal_plans SET status = 'active' WHERE user_id = $1", [person])).rejects.toThrow(/unique|duplicate key/i);
    expect(await activeCount(person)).toBe(1);
  });

  it("is serialised per person by an advisory lock that another person does not share", async () => {
    const file = readFileSync(migrationFiles()[index]!, "utf8");
    expect(file.match(/pg_advisory_xact_lock\(pg_catalog\.hashtextextended\('meal_plans:active:' \|\| v_user::text, 0\)\)/g)).toHaveLength(3);
    // The key holds the id of the person (auth.uid()), never an argument, so one person never waits for another
    expect(file.includes("'meal_plans:active:' || p_")).toBe(false);
  });
});

describe("finish_meal_plan", () => {
  it("finishes the active menu and fills ends_on with today when empty", async () => {
    const person = id(40);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p40@x.test')`);
    const day = await today();
    const mine = await plan(person, "mine");
    await activate(person, mine, await shift(day, -2));
    await finish(person, mine);
    expect(await row(mine)).toEqual({ status: "finished", starts_on: await shift(day, -2), ends_on: day });
    expect(await activeCount(person)).toBe(0);
  });

  it("is idempotent: a second call changes nothing and does not move the end date", async () => {
    const person = id(41);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p41@x.test')`);
    const day = await today();
    const mine = await plan(person, "mine");
    await activate(person, mine, day);
    await finish(person, mine);
    const first = await row(mine);
    await finish(person, mine);
    await finish(person, mine);
    expect(await row(mine)).toEqual(first);
  });

  it("does not end a menu that starts in the future before it starts", async () => {
    const person = id(42);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p42@x.test')`);
    const day = await today();
    const mine = await plan(person, "future");
    await activate(person, mine, await shift(day, 10));
    await finish(person, mine);
    expect(await row(mine)).toEqual({ status: "finished", starts_on: await shift(day, 10), ends_on: await shift(day, 10) });
  });

  it("refuses a draft (plan_not_active), another person's menu and an unknown one", async () => {
    const draft = await plan(alice, "just a draft");
    const error = await failure(finish(alice, draft));
    expect(error).toMatchObject({ code: "23514" });
    expect(error.message).toMatch(/^plan_not_active:/);
    expect(await row(draft)).toMatchObject({ status: "draft" });
    await expect(finish(bob, draft)).rejects.toThrow(/^plan_not_found$/);
    await expect(finish(bob, "00000000-0000-4000-d200-ffffffffffff")).rejects.toThrow(/^plan_not_found$/);
  });

  it("uses the zone of the person for today", async () => {
    const day = await today("Pacific/Kiritimati");
    const mine = await plan(kiritimati, "finish zone");
    await db.query("UPDATE public.meal_plans SET status = 'finished' WHERE user_id = $1 AND status = 'active'", [kiritimati]);
    await activate(kiritimati, mine, day);
    await finish(kiritimati, mine);
    expect((await row(mine)).ends_on).toBe(day);
  });
});

describe("remove_meal_plan", () => {
  it("removes a menu in any status and its lines with it (cascade), and leaves other menus alone", async () => {
    const person = id(50);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p50@x.test')`);
    const day = await today();
    const draft = await plan(person, "draft", { lines: 3 });
    const active = await plan(person, "active", { lines: 2 });
    const finished = await plan(person, "finished", { lines: 2 });
    const keeper = await plan(person, "keeper", { lines: 4 });
    await activate(person, finished, day);
    await activate(person, active, day);
    expect(await row(finished)).toMatchObject({ status: "finished" });
    for (const target of [draft, active, finished]) await remove(person, target);
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [person])).toBe(1);
    expect(await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = ANY($1::uuid[])", [[draft, active, finished]])).toBe(0);
    expect(await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1", [keeper])).toBe(4);
    expect(await activeCount(person)).toBe(0);
  });

  it("keeps what was eaten: a log row with plan_item_id survives the removal of the menu", async () => {
    const person = id(51);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p51@x.test')`);
    const day = await today();
    const mine = await plan(person, "logged from");
    const line = (await db.query<{ id: string }>("SELECT id FROM public.meal_plan_items WHERE meal_plan_id = $1", [mine])).rows[0]!.id;
    await db.query("INSERT INTO public.food_logs (user_id, logged_on, meal, name, plan_item_id) VALUES ($1, $2, 'lunch', 'Line 0', $3)", [person, day, line]);
    await remove(person, mine);
    expect((await db.query("SELECT plan_item_id FROM public.food_logs WHERE user_id = $1", [person])).rows).toEqual([{ plan_item_id: line }]);
  });

  it("answers plan_not_found for an unknown menu, for the menu of another person, and twice for the same one", async () => {
    const alices = await plan(alice, "Alice keeps this");
    const lines = await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1", [alices]);
    const unknown = await failure(remove(bob, "00000000-0000-4000-d200-ffffffffffff"));
    const foreign = await failure(remove(bob, alices));
    expect(foreign).toEqual(unknown);
    expect(foreign).toMatchObject({ message: "plan_not_found", code: "P0002" });
    expect(await count("SELECT 1 FROM public.meal_plans WHERE id = $1", [alices])).toBe(1);
    expect(await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1", [alices])).toBe(lines);
    const gone = await plan(alice, "gone");
    await remove(alice, gone);
    await expect(remove(alice, gone)).rejects.toThrow(/^plan_not_found$/);
  });

  it("runs as the caller (SECURITY INVOKER) and the activation functions as the definer, all with an empty search path", async () => {
    const info = await db.query<{ proname: string; prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean; pub: boolean; returns: string }>(
      `SELECT p.proname, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
              EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub, p.prorettype::regtype::text AS returns
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('activate_meal_plan', 'finish_meal_plan', 'remove_meal_plan') ORDER BY 1`,
    );
    expect(info.rows).toEqual([
      { proname: "activate_meal_plan", prosecdef: true, proconfig: ['search_path=""'], anon: false, authenticated: true, pub: false, returns: "uuid" },
      { proname: "finish_meal_plan", prosecdef: true, proconfig: ['search_path=""'], anon: false, authenticated: true, pub: false, returns: "void" },
      { proname: "remove_meal_plan", prosecdef: false, proconfig: ['search_path=""'], anon: false, authenticated: true, pub: false, returns: "void" },
    ]);
  });

  it("is not fooled by a table in the search path of the caller (definer hardening)", async () => {
    const person = id(52);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p52@x.test')`);
    const mine = await plan(person, "hardened");
    // A caller who puts a pg_temp table named meal_plans first in the search path cannot redirect the function
    await asSession(db, person, async () => {
      await db.exec("SET search_path = pg_temp, public");
      try {
        await db.exec("CREATE TEMP TABLE meal_plans (id uuid, user_id uuid, status text, starts_on date, ends_on date)");
      } catch {
        // creating a temp table may be refused: the point is that the function ignores it
      }
      await db.query("SELECT public.activate_meal_plan($1::uuid, $2::date)", [mine, await today()]);
      await db.exec("DROP TABLE IF EXISTS pg_temp.meal_plans");
      await db.exec("RESET search_path");
    });
    expect(await row(mine)).toMatchObject({ status: "active" });
  });
});

describe("compatibility with what already exists", () => {
  it("create_meal_plan still makes a draft with the dates of a file, and it can be activated afterwards", async () => {
    const person = id(60);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p60@x.test')`);
    const day = await today();
    const made = await as<{ id: string }>(person, "SELECT public.create_meal_plan($1::jsonb) AS id", [JSON.stringify({ name: "Imported", source: "import", starts_on: "2026-12-01", ends_on: "2026-12-31", items: [{ meal: "lunch", name: "Rice" }] })]);
    const planId = made.rows[0]!.id;
    expect(await row(planId)).toEqual({ status: "draft", starts_on: "2026-12-01", ends_on: "2026-12-31" });
    await activate(person, planId, day);
    expect(await row(planId)).toEqual({ status: "active", starts_on: day, ends_on: null });
  });

  it("export and erasure still work for a person with an active menu", async () => {
    const person = id(61);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p61@x.test')`);
    const day = await today();
    const mine = await plan(person, "mine", { lines: 2 });
    await activate(person, mine, day);
    const exported = await as<{ d: { meal_plans: { status: string; starts_on: string; items: unknown[] }[] } }>(person, "SELECT public.export_my_data() AS d");
    expect(exported.rows[0]!.d.meal_plans).toHaveLength(1);
    expect(exported.rows[0]!.d.meal_plans[0]).toMatchObject({ status: "active", starts_on: day });
    expect(exported.rows[0]!.d.meal_plans[0]!.items).toHaveLength(2);
    await as(person, "SELECT public.erase_my_account()");
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [person])).toBe(0);
  });
});

describe("applying 0040 to a database that already has menus (the upgrade of gym-dev and QAE)", () => {
  it("keeps every menu and line as it was, including an active menu with no start date, and the person can then use the functions", async () => {
    const upgrade = await createTestDb({ migrations: index });
    try {
      await upgrade.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
      const seed = async (user: string, name: string, status: string, starts: string | null, ends: string | null) => {
        const planId = (await upgrade.query<{ id: string }>("INSERT INTO public.meal_plans (user_id, name, starts_on, ends_on) VALUES ($1, $2, $3, $4) RETURNING id", [user, name, starts, ends])).rows[0]!.id;
        await upgrade.query("INSERT INTO public.meal_plan_items (meal_plan_id, meal, name) VALUES ($1, 'lunch', 'Rice')", [planId]);
        // 0039 let the owner set the status, which is how such rows can exist
        if (status !== "draft") await upgrade.query("UPDATE public.meal_plans SET status = $2 WHERE id = $1", [planId, status]);
        return planId;
      };
      const noStart = await seed(alice, "active, no start", "active", null, null);
      await seed(alice, "far start", "finished", "2099-01-01", null);
      await seed(alice, "a draft", "draft", null, null);
      await seed(bob, "bob active", "active", "2026-01-01", null);
      const picture = async () => ({
        plans: (await upgrade.query("SELECT id, user_id, name, status, starts_on, ends_on, source, created_at FROM public.meal_plans ORDER BY id")).rows,
        items: (await upgrade.query("SELECT * FROM public.meal_plan_items ORDER BY id")).rows,
      });
      const before = await picture();
      // Under 0039 the person could update the status: this is the gap
      await asSession(upgrade, alice, () => upgrade.query("UPDATE public.meal_plans SET status = 'draft' WHERE name = 'a draft'"));
      for (const file of migrationFiles().slice(index)) for (const chunk of readFileSync(file, "utf8").split("--> statement-breakpoint")) if (chunk.trim() !== "") await upgrade.exec(chunk);
      expect(await picture()).toEqual(before);
      await expect(asSession(upgrade, alice, () => upgrade.query("UPDATE public.meal_plans SET status = 'active' WHERE name = 'a draft'"))).rejects.toThrow(noGrant);
      // The active menu with no start date can be finished, or activated again with a date
      const day = (await upgrade.query<{ d: string }>("SELECT current_date::text AS d")).rows[0]!.d;
      await asSession(upgrade, alice, () => upgrade.query("SELECT public.activate_meal_plan($1::uuid, $2::date)", [noStart, day]));
      expect((await upgrade.query("SELECT status::text, starts_on::text FROM public.meal_plans WHERE id = $1", [noStart])).rows).toEqual([{ status: "active", starts_on: day }]);
    } finally {
      await upgrade.close();
    }
  });
});

describe("every migration on a fresh database, in ONE transaction like drizzle migrate()", () => {
  it("applies all the files inside a single BEGIN and COMMIT, and the functions work", async () => {
    const fresh = await createTestDb({ migrate: false });
    await fresh.exec("BEGIN");
    try {
      for (const file of migrationFiles()) {
        for (const chunk of readFileSync(file, "utf8").split("--> statement-breakpoint")) {
          if (chunk.trim() === "") continue;
          await fresh.exec(chunk);
        }
      }
      await fresh.exec("COMMIT");
    } catch (error) {
      await fresh.exec("ROLLBACK");
      throw error;
    }
    await fresh.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
    const made = await asSession(fresh, alice, () => fresh.query<{ id: string }>("SELECT public.create_meal_plan($1::jsonb) AS id", [JSON.stringify({ name: "Fresh", items: [{ meal: "lunch", name: "Rice" }] })]));
    const day = (await fresh.query<{ d: string }>("SELECT current_date::text AS d")).rows[0]!.d;
    await asSession(fresh, alice, () => fresh.query("SELECT public.activate_meal_plan($1::uuid, $2::date)", [made.rows[0]!.id, day]));
    await asSession(fresh, alice, () => fresh.query("SELECT public.finish_meal_plan($1::uuid)", [made.rows[0]!.id]));
    await asSession(fresh, alice, () => fresh.query("SELECT public.remove_meal_plan($1::uuid)", [made.rows[0]!.id]));
    expect((await fresh.query("SELECT 1 FROM public.meal_plans")).rows).toHaveLength(0);
    await fresh.close();
  }, 120_000);
});
