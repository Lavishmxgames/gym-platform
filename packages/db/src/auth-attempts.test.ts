import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

// The counter of wrong current passwords, migration 0019 (issue 72). The tests try to get around it: another person,
// forged ids, the anonymous role, direct access to the table, attempts at once, and the window.

const uid = (n: number) => `00000000-0000-4000-9100-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
const carol = uid(3);
const ACTION = "current_password";

const denied = /permission denied/i;

let db: PGlite;

type Gate = { allowed: boolean; retry_after_seconds: number };

const begin = async (userId: string | null, action: string | null = ACTION, role: "authenticated" | "anon" = "authenticated") =>
  (await asUser(db, userId, () => db.query<Gate>("SELECT * FROM public.begin_password_attempt($1)", [action]), role)).rows[0]!;

/** What the table holds, read as the owner of the database, the way an audit would */
const row = async (userId: string) =>
  (await db.query<{ failures: number; window_started_at: string }>(
    "SELECT failures, window_started_at::text AS window_started_at FROM public.auth_attempts WHERE user_id = $1 AND action = $2",
    [userId, ACTION],
  )).rows[0];

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(
    `INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${carol}', 'c@x.test')`,
  );
});

beforeEach(async () => {
  await db.exec("DELETE FROM public.auth_attempts");
});

afterAll(async () => {
  await db.close();
});

describe("counting attempts", () => {
  it("lets five attempts through and refuses the sixth", async () => {
    for (let i = 1; i <= 5; i++) expect(await begin(alice), `attempt ${i}`).toEqual({ allowed: true, retry_after_seconds: 0 });
    const sixth = await begin(alice);
    expect(sixth.allowed).toBe(false);
    // The window is 30 minutes, the answer says how long is left
    expect(sixth.retry_after_seconds).toBeGreaterThan(1790);
    expect(sixth.retry_after_seconds).toBeLessThanOrEqual(1800);
  });

  it("counts the attempt before the password is checked, a call that is never closed still counts", async () => {
    await begin(alice);
    await begin(alice);
    expect((await row(alice))?.failures).toBe(2);
  });

  it("does not count or extend anything once refused", async () => {
    for (let i = 0; i < 5; i++) await begin(alice);
    const before = await row(alice);
    for (let i = 0; i < 20; i++) expect((await begin(alice)).allowed).toBe(false);
    expect(await row(alice)).toEqual(before);
    expect(before?.failures).toBe(5);
  });

  it("keeps a counter per person, a locked account does not lock the others", async () => {
    for (let i = 0; i < 6; i++) await begin(alice);
    expect((await begin(alice)).allowed).toBe(false);
    expect((await begin(bob)).allowed).toBe(true);
    expect((await row(bob))?.failures).toBe(1);
    expect((await row(alice))?.failures).toBe(5);
  });

  it("twelve queued calls on one connection: exactly five are allowed (the lock for real connections is checked in the next test)", async () => {
    // One connection in PGlite, so the calls queue up. The lock on the row (FOR UPDATE) is what keeps real
    // connections honest, it is checked below in the definition of the function
    const answers = await asUser(db, alice, () =>
      Promise.all(Array.from({ length: 12 }, () => db.query<Gate>("SELECT * FROM public.begin_password_attempt($1)", [ACTION]))),
    );
    expect(answers.filter((answer) => answer.rows[0]?.allowed)).toHaveLength(5);
    expect(answers.filter((answer) => answer.rows[0]?.allowed === false)).toHaveLength(7);
    expect((await row(alice))?.failures).toBe(5);
  });

  it("serializes real connections: the function locks the row it counts on", async () => {
    const source = (await db.query<{ def: string }>("SELECT pg_get_functiondef('public.begin_password_attempt(text)'::regprocedure) AS def")).rows[0]!.def;
    expect(source).toMatch(/FOR UPDATE/);
    expect(source).toMatch(/ON CONFLICT \(user_id, action\) DO NOTHING/);
  });
});

describe("the window", () => {
  const age = (userId: string, interval: string) =>
    db.query("UPDATE public.auth_attempts SET window_started_at = clock_timestamp() - $2::interval WHERE user_id = $1", [userId, interval]);

  beforeEach(async () => {
    for (let i = 0; i < 6; i++) await begin(alice);
  });

  it("stays closed until the window ends, even one second before", async () => {
    await age(alice, "29 minutes 59 seconds");
    const gate = await begin(alice);
    expect(gate.allowed).toBe(false);
    expect(gate.retry_after_seconds).toBeGreaterThanOrEqual(1);
    expect(gate.retry_after_seconds).toBeLessThanOrEqual(2);
  });

  it("starts over once the window ended, with a fresh count of one", async () => {
    await age(alice, "30 minutes 1 second");
    expect(await begin(alice)).toEqual({ allowed: true, retry_after_seconds: 0 });
    const after = await row(alice);
    expect(after?.failures).toBe(1);
    // The new window starts now, so the old time cannot be used to open another one right away
    for (let i = 0; i < 4; i++) await begin(alice);
    expect((await begin(alice)).allowed).toBe(false);
  });

  it("does not take an attempt from a window that ended for a different person", async () => {
    await age(alice, "2 hours");
    expect((await begin(bob)).allowed).toBe(true);
    expect((await row(bob))?.failures).toBe(1);
  });
});


describe("resetting the counter", () => {
  it("is not possible for a signed in person: a right password changes nothing, there is no function and no table access", async () => {
    for (let i = 0; i < 5; i++) await begin(alice);
    // Only the two counters (begin_password_attempt, and begin_export_attempt from migration 0022) mention the table
    const writers = await db.query<{ proname: string }>(
      `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('public', 'app') AND p.prosrc ILIKE '%auth_attempts%' ORDER BY 1`,
    );
    expect(writers.rows).toEqual([{ proname: "begin_export_attempt" }, { proname: "begin_password_attempt" }]);
    const clear = await db.query("SELECT 1 FROM pg_proc WHERE proname ILIKE '%clear%password%' OR proname ILIKE '%reset%attempt%'");
    expect(clear.rows).toHaveLength(0);
    await expect(asUser(db, alice, () => db.query("DELETE FROM public.auth_attempts"))).rejects.toThrow(denied);
    await expect(asUser(db, alice, () => db.query("UPDATE public.auth_attempts SET failures = 0"))).rejects.toThrow(denied);
    await expect(asUser(db, alice, () => db.query("TRUNCATE public.auth_attempts"))).rejects.toThrow(denied);
    expect((await begin(alice)).allowed).toBe(false);
    expect((await row(alice))?.failures).toBe(5);
  });

  it("keeps counting right passwords: the count only grows inside a window", async () => {
    // The database cannot know if the password was right, every check counts
    for (let i = 1; i <= 5; i++) expect((await begin(carol)).allowed).toBe(true);
    expect((await begin(carol)).allowed).toBe(false);
  });
});

describe("who can do what", () => {
  it("refuses the anonymous role, even with a forged id of a real person", async () => {
    await expect(begin(alice, ACTION, "anon")).rejects.toThrow(denied);
    await expect(begin(null, ACTION, "anon")).rejects.toThrow(denied);
    expect(await row(alice)).toBeUndefined();
  });

  it("refuses a request with no person, the counter cannot be fed without an identity", async () => {
    await expect(begin(null)).rejects.toThrow(/not signed in/i);
    const rows = await db.query("SELECT count(*)::int AS n FROM public.auth_attempts");
    expect(rows.rows[0]).toEqual({ n: 0 });
  });

  it("takes no id from the caller: the only parameter is the action, so the row is always the own one", async () => {
    // A uuid in the place of the action is not a known action and creates no row for that person
    await expect(begin(alice, bob)).rejects.toThrow(/unknown action/i);
    await expect(db.query("SELECT * FROM public.begin_password_attempt($1, $2)", [ACTION, bob])).rejects.toThrow(/does not exist/i);
    expect(await row(bob)).toBeUndefined();
    await begin(alice);
    expect(await row(bob)).toBeUndefined();
    expect((await row(alice))?.failures).toBe(1);
  });

  it("accepts only the known action, written exactly", async () => {
    for (const action of ["", "Current_Password", "current_password ", "email_change", "current_password'; DELETE FROM public.auth_attempts; --"]) {
      await expect(begin(alice, action), action).rejects.toThrow(/unknown action/i);
    }
    await expect(begin(alice, null)).rejects.toThrow(/unknown action/i);
    const rows = await db.query("SELECT count(*)::int AS n FROM public.auth_attempts");
    expect(rows.rows[0]).toEqual({ n: 0 });
  });

  it("gives the API roles no access to the table at all, not even to the own row", async () => {
    await begin(alice);
    for (const role of ["authenticated", "anon"] as const) {
      const as = (sql: string) => asUser(db, alice, () => db.query(sql), role);
      await expect(as("SELECT * FROM public.auth_attempts"), role).rejects.toThrow(denied);
      await expect(as(`INSERT INTO public.auth_attempts (user_id, action) VALUES ('${alice}', '${ACTION}')`), role).rejects.toThrow(denied);
      await expect(as("UPDATE public.auth_attempts SET failures = 0"), role).rejects.toThrow(denied);
      await expect(as("DELETE FROM public.auth_attempts"), role).rejects.toThrow(denied);
    }
    expect((await row(alice))?.failures).toBe(1);
  });

  it("would still show nothing if a grant were added by mistake: row level security has no policy", async () => {
    const copy = await createTestDb();
    try {
      await copy.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
      await copy.exec(`INSERT INTO public.auth_attempts (user_id, action, failures) VALUES ('${alice}', '${ACTION}', 5)`);
      await copy.exec("GRANT SELECT, INSERT, UPDATE, DELETE ON public.auth_attempts TO authenticated");
      const seen = await asUser(copy, alice, () => copy.query("SELECT * FROM public.auth_attempts"));
      expect(seen.rows).toHaveLength(0);
      await expect(
        asUser(copy, alice, () => copy.exec(`INSERT INTO public.auth_attempts (user_id, action) VALUES ('${alice}', 'current_password')`)),
      ).rejects.toThrow(/row-level security/i);
      const removed = await asUser(copy, alice, () => copy.query("DELETE FROM public.auth_attempts RETURNING *"));
      expect(removed.rows).toHaveLength(0);
    } finally {
      await copy.close();
    }
  });

  it("has row level security on and no grant for anon, authenticated or PUBLIC", async () => {
    const flags = await db.query<{ relrowsecurity: boolean }>("SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auth_attempts'::regclass");
    expect(flags.rows[0]?.relrowsecurity).toBe(true);
    const policies = await db.query("SELECT * FROM pg_policies WHERE tablename = 'auth_attempts'");
    expect(policies.rows).toHaveLength(0);
    const grants = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM information_schema.role_table_grants WHERE table_name = 'auth_attempts' AND grantee IN ('anon', 'authenticated', 'PUBLIC')",
    );
    expect(grants.rows[0]?.n).toBe(0);
  });

  it("defines the function with an empty search_path and execute for authenticated only", async () => {
    const functions = await db.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null; anon: boolean; authenticated: boolean; public_run: boolean }>(`
      SELECT p.proname, p.prosecdef, p.proconfig,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
             has_function_privilege('public', p.oid, 'EXECUTE') AS public_run
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'begin_password_attempt'
      ORDER BY p.proname`);
    expect(functions.rows).toHaveLength(1);
    for (const fn of functions.rows) {
      expect(fn.prosecdef, fn.proname).toBe(true);
      expect(fn.proconfig, fn.proname).toContain('search_path=""');
      expect(fn.anon, fn.proname).toBe(false);
      expect(fn.public_run, fn.proname).toBe(false);
      expect(fn.authenticated, fn.proname).toBe(true);
    }
  });
});

describe("the table itself", () => {
  it("accepts only the known action and a bounded count", async () => {
    await expect(db.exec(`INSERT INTO public.auth_attempts (user_id, action) VALUES ('${alice}', 'anything')`)).rejects.toThrow(/auth_attempts_action_known/);
    await expect(db.exec(`INSERT INTO public.auth_attempts (user_id, action, failures) VALUES ('${alice}', '${ACTION}', 101)`)).rejects.toThrow(/auth_attempts_failures_range/);
    await expect(db.exec(`INSERT INTO public.auth_attempts (user_id, action, failures) VALUES ('${alice}', '${ACTION}', -1)`)).rejects.toThrow(/auth_attempts_failures_range/);
  });

  it("holds one row per person and action, so it cannot grow with the calls", async () => {
    for (let i = 0; i < 50; i++) await begin(alice);
    const rows = await db.query("SELECT * FROM public.auth_attempts WHERE user_id = $1", [alice]);
    expect(rows.rows).toHaveLength(1);
    await expect(db.exec(`INSERT INTO public.auth_attempts (user_id, action) VALUES ('${alice}', '${ACTION}')`)).rejects.toThrow(/auth_attempts_pk/);
  });

  it("goes away with the account", async () => {
    const dave = uid(4);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${dave}', 'd@x.test')`);
    await begin(dave);
    expect(await row(dave)).toBeDefined();
    await db.exec(`DELETE FROM auth.users WHERE id = '${dave}'`);
    expect(await row(dave)).toBeUndefined();
  });

  it("is added on top of the previous schema without touching its data", async () => {
    const files = migrationFiles();
    const index = files.findIndex((file) => file.endsWith("0019_auth_attempts.sql"));
    expect(index).toBeGreaterThan(0);
    const before = await createTestDb({ migrations: index });
    try {
      await before.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
      await before.exec(readFileSync(files[index]!, "utf8"));
      const profile = await before.query("SELECT id FROM public.profiles WHERE id = $1", [alice]);
      expect(profile.rows).toHaveLength(1);
      const empty = await before.query("SELECT count(*)::int AS n FROM public.auth_attempts");
      expect(empty.rows[0]).toEqual({ n: 0 });
    } finally {
      await before.close();
    }
  });
});
