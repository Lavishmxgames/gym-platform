import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";
import { asSession } from "./testing/session";

// One active program per person, activation with a start date and finishing (issue 128, ADR 0015, migration 0026).
// The index is the rule, activate_program and finish_program are the way the app uses it without ever showing an error
// just for switching. Both run as the person (SECURITY INVOKER), so row level security still applies.

const id = (n: number) => `00000000-0000-4000-b400-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const ahead = id(3); // UTC+14
const behind = id(4); // UTC-12
const coach = id(5);
const denied = /row-level security|permission denied/i;

let db: PGlite;

const today = async (zone = "UTC") => (await db.query<{ d: string }>("SELECT (timezone($1, now()))::date::text AS d", [zone])).rows[0]!.d;
const shift = async (day: string, days: number) => (await db.query<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [day, days])).rows[0]!.d;

async function program(user: string, name: string, status: "draft" | "active" | "finished" = "draft", dates: [string | null, string | null] = [null, null]): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "INSERT INTO public.programs (user_id, created_by, name, status, starts_on, ends_on) VALUES ($1, $1, $2, $3, $4, $5) RETURNING id",
    [user, name, status, dates[0], dates[1]],
  );
  return rows[0]!.id;
}
const row = async (programId: string) => (await db.query<{ status: string; starts_on: string | null; ends_on: string | null }>(
  "SELECT status, starts_on::text, ends_on::text FROM public.programs WHERE id = $1", [programId])).rows[0]!;
const activeCount = async (user: string) => Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM public.programs WHERE user_id = $1 AND status = 'active'", [user])).rows[0]!.n);
const activate = (user: string, programId: string, day: string) =>
  asUser(db, user, async () => (await db.query<{ p: string | null }>("SELECT public.activate_program($1::uuid, $2::date) AS p", [programId, day])).rows[0]!.p);
const finish = (user: string, programId: string) => asUser(db, user, () => db.query("SELECT public.finish_program($1::uuid)", [programId]));

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${ahead}', 'h@x.test'), ('${behind}', 'k@x.test'), ('${coach}', 'c@x.test');
    UPDATE public.profiles SET timezone = 'Pacific/Kiritimati' WHERE id = '${ahead}';
    UPDATE public.profiles SET timezone = 'Etc/GMT+12' WHERE id = '${behind}';
  `);
});

afterAll(async () => {
  await db.close();
});

describe("the unique index", () => {
  it("blocks a second active program of the same person, but not of another person, drafts or finished ones", async () => {
    const first = await program(alice, "first", "active");
    await expect(program(alice, "second", "active")).rejects.toThrow(/programs_one_active_per_user|unique/i);
    await program(alice, "draft", "draft");
    await program(alice, "old", "finished");
    await program(bob, "bobs", "active");
    expect(await activeCount(alice)).toBe(1);
    // Updating a draft to active through the table is blocked as well, whoever does it
    const draft = await program(alice, "another draft");
    await expect(asUser(db, alice, () => db.query("UPDATE public.programs SET status = 'active' WHERE id = $1", [draft]))).rejects.toThrow(/unique/i);
    await db.query("UPDATE public.programs SET status = 'finished' WHERE id = $1", [first]);
    await db.query("UPDATE public.programs SET status = 'active' WHERE id = $1", [draft]);
    expect(await activeCount(alice)).toBe(1);
  });

  it("is a partial unique index on user_id", async () => {
    const { rows } = await db.query<{ indexdef: string }>("SELECT indexdef FROM pg_indexes WHERE indexname = 'programs_one_active_per_user'");
    expect(rows[0]?.indexdef).toMatch(/UNIQUE INDEX .* \(user_id\) WHERE .*status.*active/i);
  });
});

describe("activate_program", () => {
  it("activates a draft with its start date and returns null when there was no other", async () => {
    const day = await today();
    // A person with no active program
    const fresh = id(20);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${fresh}', 'f@x.test')`);
    const mine = await program(fresh, "mine");
    expect(await activate(fresh, mine, day)).toBeNull();
    expect(await row(mine)).toEqual({ status: "active", starts_on: day, ends_on: null });
  });

  it("finishes the program that was active and returns its id, ends_on the day before a start of today", async () => {
    const person = id(21);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p21@x.test')`);
    const day = await today();
    const old = await program(person, "old", "active", [await shift(day, -30), null]);
    const next = await program(person, "next");
    expect(await activate(person, next, day)).toBe(old);
    expect(await row(old)).toEqual({ status: "finished", starts_on: await shift(day, -30), ends_on: await shift(day, -1) });
    expect(await row(next)).toEqual({ status: "active", starts_on: day, ends_on: null });
    expect(await activeCount(person)).toBe(1);
  });

  it("ends the old program today when the new one starts in the future, and the day before when it starts in the past", async () => {
    const person = id(22);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p22@x.test')`);
    const day = await today();
    const a = await program(person, "a", "active", [await shift(day, -40), null]);
    const b = await program(person, "b");
    const c = await program(person, "c");
    await activate(person, b, await shift(day, 10));
    expect((await row(a)).ends_on).toBe(day);
    // Switching back in time: b is active with a future start, c starts 5 days ago
    await activate(person, c, await shift(day, -5));
    // b had not started, so its end is its own start, never before it
    expect(await row(b)).toMatchObject({ status: "finished", ends_on: await shift(day, 10) });
    expect(await row(c)).toMatchObject({ status: "active", starts_on: await shift(day, -5) });
  });

  it("never sets ends_on before the start of the old program or after one it already had", async () => {
    const person = id(23);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p23@x.test')`);
    const day = await today();
    // The old one started yesterday and the new one starts 10 days ago: the end is clamped to the old start
    const old = await program(person, "old", "active", [await shift(day, -1), null]);
    const next = await program(person, "next");
    await activate(person, next, await shift(day, -10));
    expect((await row(old)).ends_on).toBe(await shift(day, -1));
    // An end the old program already had and that is earlier stays
    const person2 = id(24);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person2}', 'p24@x.test')`);
    const old2 = await program(person2, "old2", "active", [await shift(day, -20), await shift(day, -12)]);
    const next2 = await program(person2, "next2");
    await activate(person2, next2, day);
    expect((await row(old2)).ends_on).toBe(await shift(day, -12));
  });

  it("activating the active program again only moves the start date and finishes nothing", async () => {
    const person = id(25);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p25@x.test')`);
    const day = await today();
    const p = await program(person, "p", "active", [await shift(day, -3), null]);
    expect(await activate(person, p, day)).toBeNull();
    expect(await row(p)).toEqual({ status: "active", starts_on: day, ends_on: null });
  });

  it("refuses a finished program, an unknown one, another person's and a missing session", async () => {
    const person = id(26);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p26@x.test')`);
    const day = await today();
    const done = await program(person, "done", "finished");
    await expect(activate(person, done, day)).rejects.toThrow(/program_finished/);
    await expect(activate(person, id(999), day)).rejects.toThrow(/program_not_found/);
    const theirs = await program(bob, "theirs");
    await expect(activate(person, theirs, day)).rejects.toThrow(/program_not_found/);
    expect(await row(theirs)).toMatchObject({ status: "draft", starts_on: null });
    await expect(asUser(db, null, () => db.query("SELECT public.activate_program($1::uuid, $2::date)", [done, day]))).rejects.toThrow(/not signed in/);
  });

  it("does not touch a client's program for a coach with accepted consent and write scope on programs", async () => {
    const client = id(29);
    await db.exec(`
      INSERT INTO auth.users (id, email) VALUES ('${client}', 'p29@x.test');
      UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
      INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${client}', 'accepted', '{training}');
    `);
    const day = await today();
    const own = await program(client, "client active", "active", [await shift(day, -5), null]);
    // A program the coach made for the client: this is the one app.can_write_program lets the coach write
    const made = (await db.query<{ id: string }>(
      "INSERT INTO public.programs (user_id, created_by, origin, name) VALUES ($1, $2, 'coach', 'coach made') RETURNING id", [client, coach])).rows[0]!.id;

    // The consent is real: the coach reads the program and edits its name through the policies
    const seen = await asUser(db, coach, () => db.query("UPDATE public.programs SET name = 'renamed by coach' WHERE id = $1 RETURNING id", [made]));
    expect(seen.rows).toHaveLength(1);

    // The functions name the caller as owner, so for the coach both programs of the client are not found
    for (const target of [own, made]) {
      await expect(activate(coach, target, day)).rejects.toThrow(/program_not_found/);
      await expect(finish(coach, target)).rejects.toThrow(/program_not_found/);
    }
    expect(await row(own)).toMatchObject({ status: "active" });
    expect(await row(made)).toMatchObject({ status: "draft", starts_on: null });

    // A direct update through the table is allowed by the policy, but the index still holds one active program
    await expect(asUser(db, coach, () => db.query("UPDATE public.programs SET status = 'active' WHERE id = $1", [made]))).rejects.toMatchObject({ code: "23505" });
    expect(await activeCount(client)).toBe(1);
  });

  it("accepts the edge days of the window and refuses the day outside it (UTC profile)", async () => {
    const person = id(27);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p27@x.test')`);
    const day = await today();
    const p = await program(person, "p");
    await activate(person, p, await shift(day, -14));
    await activate(person, p, await shift(day, 90));
    await expect(activate(person, p, await shift(day, -15))).rejects.toThrow(/start_out_of_window/);
    await expect(activate(person, p, await shift(day, 91))).rejects.toThrow(/start_out_of_window/);
    expect(await row(p)).toMatchObject({ status: "active", starts_on: await shift(day, 90) });
    await expect(asUser(db, person, () => db.query("SELECT public.activate_program($1::uuid, NULL)", [p]))).rejects.toThrow(/invalid_input/);
  });

  it("uses the time zone of the profile for the window", async () => {
    for (const [user, zone] of [[ahead, "Pacific/Kiritimati"], [behind, "Etc/GMT+12"]] as const) {
      const day = await today(zone);
      const p = await program(user, `p ${zone}`);
      await activate(user, p, await shift(day, -14));
      await activate(user, p, await shift(day, 90));
      await expect(activate(user, p, await shift(day, -15)), `${zone} -15`).rejects.toThrow(/start_out_of_window/);
      await expect(activate(user, p, await shift(day, 91)), `${zone} +91`).rejects.toThrow(/start_out_of_window/);
    }
    // The first day outside the window of the person behind is inside the window of the person ahead
    const q = await program(ahead, "q");
    const limitBehind = await shift(await today("Etc/GMT+12"), 90);
    await expect(activate(behind, (await program(behind, "r")), await shift(limitBehind, 1))).rejects.toThrow(/start_out_of_window/);
    await activate(ahead, q, limitBehind);
  });

  // This is NOT real concurrency. PGlite runs one query at a time, so the advisory lock is never contended: the test covers
  // two calls one after the other (the second finishes the first) and the unique index as the guard. Real concurrency is
  // rehearsed on a test database with two connections.
  it("leaves one active program after two calls in a row, and the index refuses a second one", async () => {
    const person = id(28);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p28@x.test')`);
    const day = await today();
    const a = await program(person, "a");
    const b = await program(person, "b");
    const results = await Promise.allSettled([activate(person, a, day), activate(person, b, day)]);
    // Both calls finish, in order, and the second one finishes the first
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await activeCount(person)).toBe(1);
    await expect(db.query("UPDATE public.programs SET status = 'active' WHERE user_id = $1", [person])).rejects.toThrow(/unique/i);
    expect(await activeCount(person)).toBe(1);
  });

  it("is not executable by anon, and the functions run as the caller with an empty search path", async () => {
    await expect(asUser(db, alice, () => db.query("SELECT public.activate_program($1::uuid, current_date)", [id(1)]), "anon")).rejects.toThrow(denied);
    await expect(asUser(db, alice, () => db.query("SELECT public.finish_program($1::uuid)", [id(1)]), "anon")).rejects.toThrow(denied);
    const { rows } = await db.query<{ fn: string; definer: boolean; config: string[] | null }>(
      "SELECT p.proname AS fn, p.prosecdef AS definer, p.proconfig AS config FROM pg_proc p WHERE p.proname IN ('activate_program', 'finish_program') ORDER BY 1",
    );
    expect(rows).toEqual([
      { fn: "activate_program", definer: false, config: ["search_path=\"\""] },
      { fn: "finish_program", definer: false, config: ["search_path=\"\""] },
    ]);
  });
});

describe("finish_program", () => {
  it("finishes the own program and fills ends_on with today when empty, keeps one that was set", async () => {
    const person = id(30);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p30@x.test')`);
    const day = await today();
    const p = await program(person, "p", "active", [await shift(day, -5), null]);
    await finish(person, p);
    expect(await row(p)).toEqual({ status: "finished", starts_on: await shift(day, -5), ends_on: day });
    // A second call changes nothing
    await finish(person, p);
    expect(await row(p)).toEqual({ status: "finished", starts_on: await shift(day, -5), ends_on: day });
    const kept = await program(person, "kept", "active", [await shift(day, -30), await shift(day, 20)]);
    await finish(person, kept);
    expect((await row(kept)).ends_on).toBe(await shift(day, 20));
  });

  it("does not end a program that starts in the future before it starts", async () => {
    const person = id(31);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p31@x.test')`);
    const day = await today();
    const p = await program(person, "p", "active", [await shift(day, 7), null]);
    await finish(person, p);
    expect((await row(p)).ends_on).toBe(await shift(day, 7));
  });

  it("finishes a draft, and refuses another person's program, an unknown one and a missing session", async () => {
    const person = id(32);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p32@x.test')`);
    const draft = await program(person, "draft");
    await finish(person, draft);
    expect(await row(draft)).toMatchObject({ status: "finished" });
    const theirs = await program(bob, "bobs draft");
    await expect(finish(person, theirs)).rejects.toThrow(/program_not_found/);
    await expect(finish(person, id(998))).rejects.toThrow(/program_not_found/);
    expect((await row(theirs)).status).toBe("draft");
    await expect(asUser(db, null, () => db.query("SELECT public.finish_program($1::uuid)", [draft]))).rejects.toThrow(/not signed in/);
  });
});

describe("compatibility with what already exists", () => {
  it("create_program still makes a draft with no dates, and it can be activated afterwards", async () => {
    const person = id(40);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p40@x.test')`);
    const created = await asUser(db, person, async () => (await db.query<{ p: string }>("SELECT public.create_program('Plan', NULL, '{}'::jsonb) AS p")).rows[0]!.p);
    expect(await row(created)).toEqual({ status: "draft", starts_on: null, ends_on: null });
    await activate(person, created, await today());
    expect((await row(created)).status).toBe("active");
  });

  it("export and erasure still work for a person with an active program", async () => {
    const person = id(41);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p41@x.test')`);
    const day = await today();
    const p = await program(person, "mine");
    await activate(person, p, day);
    const exported = await asSession(db, person, async () => (await db.query<{ d: { programs: { status: string; starts_on: string }[] } }>("SELECT public.export_my_data() AS d")).rows[0]!.d);
    expect(exported.programs).toHaveLength(1);
    expect(exported.programs[0]).toMatchObject({ status: "active", starts_on: day });
    await asSession(db, person, () => db.query("SELECT public.erase_my_account()"));
    expect(Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM public.programs WHERE user_id = $1", [person])).rows[0]!.n)).toBe(0);
  });
});

describe("the migration on data that already exists", () => {
  const upTo0025 = async () => {
    const old = await createTestDb({ migrate: false });
    const files = migrationFiles();
    const index = files.findIndex((file) => file.endsWith("0026_one_active_program.sql"));
    for (const file of files.slice(0, index)) await old.exec(readFileSync(file, "utf8"));
    return { old, sql: readFileSync(files[index]!, "utf8") };
  };

  it("applies on a database with programs, keeping every row as it was", async () => {
    const { old, sql } = await upTo0025();
    await old.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
    await old.exec(`INSERT INTO public.programs (user_id, created_by, name, status) VALUES ('${alice}', '${alice}', 'one', 'active'), ('${alice}', '${alice}', 'two', 'draft'), ('${alice}', '${alice}', 'three', 'finished')`);
    const before = (await old.query("SELECT id, status, starts_on, ends_on FROM public.programs ORDER BY id")).rows;
    await old.exec(sql);
    expect((await old.query("SELECT id, status, starts_on, ends_on FROM public.programs ORDER BY id")).rows).toEqual(before);
    await old.close();
  });

  it("stops with a clear message, and changes nothing, when a person already has two active programs", async () => {
    const { old, sql } = await upTo0025();
    await old.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
    await old.exec(`INSERT INTO public.programs (user_id, created_by, name, status) VALUES ('${alice}', '${alice}', 'one', 'active'), ('${alice}', '${alice}', 'two', 'active')`);
    await expect(old.exec(sql)).rejects.toThrow(/1 person\(s\) have more than one active program/);
    expect((await old.query("SELECT count(*) AS n FROM pg_indexes WHERE indexname = 'programs_one_active_per_user'")).rows[0]).toEqual({ n: 0 });
    expect(Number((await old.query<{ n: string }>("SELECT count(*) AS n FROM public.programs WHERE status = 'active'")).rows[0]!.n)).toBe(2);
    await old.close();
  });
});
