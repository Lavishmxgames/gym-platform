import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";
import { pictureOfDatabase, publicTables, seedPerson, type PersonIds } from "./testing/person-data";
import { asSession } from "./testing/session";

// Erasure of an account, migration 0022 (issue 32). The tests try to break it: another person, a stolen old token, no
// recent sign in, anonymous callers, the last admin, two calls at once, a failure in the middle, rows of other people
// that point at the erased one, and the claim that "nothing of the person is left in any table".

const uid = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
const carol = uid(3); // admin
const dave = uid(4);
const erin = uid(5); // coach
const frank = uid(6); // client of erin

// The erasure log keeps the opaque id and the date of an erased account on purpose (migration 0048, ADR 0042, erasure-tombstones.test.ts)
const KEPT_BY_DESIGN = ["role_audit", "erasure_tombstones"];

const erase = (user: string | null, options: Parameters<typeof asSession>[3] = {}) =>
  asSession(db, user, () => db.query("SELECT public.erase_my_account()"), options);

let db: PGlite;
let b: PersonIds;

const exists = async (user: string) => (await db.query("SELECT 1 FROM auth.users WHERE id = $1", [user])).rows.length === 1;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

describe("what an erasure removes", () => {
  it("removes every row of the person in every table of schema public and changes nothing of another person", async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${bob}', 'b@x.test'), ('${carol}', 'c@x.test'), ('${dave}', 'd@x.test')`);
    await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${carol}'`);
    b = await seedPerson(db, bob, "bob");
    const baseline = await pictureOfDatabase(db);

    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
    await seedPerson(db, alice, "alice");
    // Role changes with Alice on both sides: the target of one and the actor of another (admin Carol, then Alice herself)
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '${carol}', false)`);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${alice}'`);
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '', false)`);
    await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${alice}'`);
    await asSession(db, alice, () => db.query("SELECT app.set_role($1, 'coach')", [dave]));
    // Alice is also a client of Carol and a coach of Bob's link request, both sides of a link
    await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${carol}', '${alice}', 'accepted', '{training}')`);
    const seeded = await pictureOfDatabase(db);

    // The fixture must cover the whole schema: a table with no row of Alice is a table the test would not look at
    const tables = await publicTables(db);
    const uncovered = tables.filter((table) => !KEPT_BY_DESIGN.includes(table)).filter((table) => (seeded[table]?.length ?? 0) === (baseline[table]?.length ?? 0));
    expect(uncovered, "tables without data of Alice: add them to src/testing/person-data.ts").toEqual([]);

    const mine = "SELECT (SELECT count(*) FROM public.daily_check_ins WHERE digestive_tolerance IS NOT NULL AND user_id = $1)::int + (SELECT count(*) FROM public.body_metrics WHERE weight_kg IS NOT NULL AND user_id = $1)::int AS n";
    expect((await db.query<{ n: number }>(mine, [alice])).rows[0]?.n, "digestive tolerance and weight exist before (issue 82)").toBe(2);

    await erase(alice);
    expect((await db.query<{ n: number }>(mine, [alice])).rows[0]?.n, "digestive tolerance and weight are gone after (issue 82)").toBe(0);

    expect(await exists(alice)).toBe(false);
    const after = await pictureOfDatabase(db);
    // The ids that belong to Alice only: her user id and every id of her rows, found in the picture taken before
    const tokens = new Set<string>([alice]);
    for (const table of tables) {
      // The audit rows stay on purpose (anonymised), their own ids say nothing about a person
      if (KEPT_BY_DESIGN.includes(table)) continue;
      const before = new Set(baseline[table]);
      for (const row of seeded[table] ?? []) {
        if (before.has(row)) continue;
        for (const match of row.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g)) tokens.add(match[0]);
      }
    }
    // The shared references (the public exercises, the people who are not Alice) are in the baseline and are not tokens
    for (const table of tables) {
      for (const row of baseline[table] ?? []) for (const token of tokens) if (row.includes(token)) tokens.delete(token);
    }
    expect(tokens.has(alice)).toBe(true);
    expect(tokens.size).toBeGreaterThan(20);

    for (const table of tables) {
      if (table === "erasure_tombstones") continue;
      const text = (after[table] ?? []).join("\n");
      for (const token of tokens) expect(text.includes(token), `${table} still holds ${token}`).toBe(false);
    }

    // Bob and the others: every table is exactly as it was, except what pointed at Alice (her links and her audit rows)
    for (const table of tables) {
      if (KEPT_BY_DESIGN.includes(table) || table === "profiles" || table === "coach_clients") continue;
      expect(after[table], table).toEqual(baseline[table]);
    }
    // Carol, Dave and Bob keep their profile. Dave lost nothing, only the role the audit says Alice gave him
    expect((after.profiles ?? []).filter((row) => row.includes(alice))).toEqual([]);
    expect((after.profiles ?? []).length).toBe(baseline.profiles!.length + 0);
    expect((after.coach_clients ?? []).filter((row) => row.includes(alice))).toEqual([]);

    // The audit rows stay and are anonymised: no person id of Alice, the roles and the dates are kept
    const audit = (await db.query<{ target_user_id: string | null; actor_user_id: string | null; old_role: string; new_role: string }>(
      "SELECT target_user_id, actor_user_id, old_role, new_role FROM public.role_audit ORDER BY changed_at, old_role",
    )).rows;
    expect(audit.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(audit)).not.toContain(alice);
    expect(audit.some((row) => row.target_user_id === null && row.new_role === "coach")).toBe(true);
    expect(audit.some((row) => row.actor_user_id === null && row.target_user_id === dave)).toBe(true);
  });

  it("the second person is untouched down to the last row of every table, and can still erase their own account", async () => {
    // Bob was seeded in the test above, Alice is gone. Bob's data is complete
    const bobRows = (await db.query<{ n: string }>("SELECT count(*)::text AS n FROM public.set_logs WHERE workout_log_id = $1", [b.log])).rows[0]!.n;
    expect(bobRows).toBe("2");
    await erase(bob);
    expect(await exists(bob)).toBe(false);
    for (const table of await publicTables(db)) {
      if (KEPT_BY_DESIGN.includes(table)) continue;
      const picture = (await db.query<{ row: string }>(`SELECT to_jsonb(t)::text AS row FROM public.${table} t`)).rows.map((row) => row.row);
      expect(picture.filter((row) => row.includes(bob)), table).toEqual([]);
    }
  });
});

describe("who may erase", () => {
  const person = uid(10);
  const other = uid(11);

  beforeAll(async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p@x.test'), ('${other}', 'o@x.test')`);
    await seedPerson(db, person, "person");
    await seedPerson(db, other, "other");
  });

  const untouched = async () => {
    expect(await exists(person)).toBe(true);
    expect(await exists(other)).toBe(true);
    expect((await db.query("SELECT 1 FROM public.workout_logs WHERE user_id = $1", [person])).rows).toHaveLength(1);
  };

  it("has no parameter: the function can only erase the caller", async () => {
    const info = (await db.query<{ pronargs: number; prosecdef: boolean; proconfig: string[] }>(
      "SELECT pronargs, prosecdef, proconfig FROM pg_proc WHERE proname = 'erase_my_account'",
    )).rows;
    expect(info).toEqual([{ pronargs: 0, prosecdef: true, proconfig: ["search_path=\"\""] }]);
  });

  it("is closed to anonymous callers and to PUBLIC", async () => {
    await expect(erase(null, { role: "anon" })).rejects.toThrow(/permission denied/i);
    const acl = (await db.query<{ anon: boolean; authenticated: boolean; public_can: boolean }>(
      `SELECT has_function_privilege('anon', 'public.erase_my_account()', 'EXECUTE') AS anon,
              has_function_privilege('authenticated', 'public.erase_my_account()', 'EXECUTE') AS authenticated,
              EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                      WHERE p.proname = 'erase_my_account' AND a.grantee = 0) AS public_can`,
    )).rows[0];
    expect(acl).toEqual({ anon: false, authenticated: true, public_can: false });
    await untouched();
  });

  it("refuses a caller without an id", async () => {
    await expect(erase(null)).rejects.toThrow(/not signed in/);
    await untouched();
  });

  it("refuses a token with no recent password sign in: no claim, an old one, another method, another person, the future", async () => {
    const cases: Parameters<typeof asSession>[3][] = [
      { passwordAgeSeconds: null },
      { passwordAgeSeconds: 61 },
      { passwordAgeSeconds: 301 },
      { passwordAgeSeconds: 86_400 },
      { passwordAgeSeconds: 10, method: "otp" },
      { passwordAgeSeconds: 10, method: "recovery" },
      { passwordAgeSeconds: 10, subClaim: other },
      { passwordAgeSeconds: -3600 },
    ];
    for (const options of cases) {
      await expect(erase(person, options), JSON.stringify(options)).rejects.toThrow(/recent sign in required/);
    }
    await untouched();
  });

  it("refuses claims that are not an object or an amr that is not a list, and the claims of nobody", async () => {
    for (const claims of ['{"sub":"' + person + '"}', '{"sub":"' + person + '","amr":"password"}', '{"sub":"' + person + '","amr":[{"method":"password","timestamp":"now"}]}', "[1]", "not json"]) {
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [person]);
      await db.query("SELECT set_config('request.jwt.claims', $1, false)", [claims]);
      await db.exec("SET ROLE authenticated");
      try {
        await expect(db.query("SELECT public.erase_my_account()"), claims).rejects.toThrow(/recent sign in required/);
      } finally {
        await db.exec("RESET ROLE");
        await db.query("SELECT set_config('request.jwt.claims', '', false)");
      }
    }
    await untouched();
  });

  it("erases only the caller, whatever is in the claims about somebody else", async () => {
    // Claims for Other but the id of the connection says Person: the database trusts auth.uid() and the match of both
    await expect(erase(person, { subClaim: other })).rejects.toThrow(/recent sign in required/);
    await untouched();
  });

  it("cannot be bypassed by deleting from auth.users or the profile directly", async () => {
    for (const sql of [`DELETE FROM auth.users WHERE id = '${person}'`, `DELETE FROM public.profiles WHERE id = '${person}'`]) {
      await expect(asSession(db, person, () => db.exec(sql))).rejects.toThrow(/permission denied/i);
    }
    await untouched();
  });
});

describe("the last admin", () => {
  const first = uid(20);
  const second = uid(21);

  beforeAll(async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${first}', 'f@x.test'), ('${second}', 's@x.test')`);
    await seedPerson(db, first, "first");
    await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id IN ('${first}', '${second}')`);
  });

  it("refuses the last admin, with a clear error, and removes nothing", async () => {
    // The admins of the earlier tests are gone or never admins: make these two the only ones
    await db.exec(`UPDATE public.profiles SET role = 'user' WHERE role = 'admin' AND id NOT IN ('${first}', '${second}')`);
    await erase(second); // there are two admins, the second leaves
    expect(await exists(second)).toBe(false);
    await expect(erase(first)).rejects.toThrow(/cannot erase the last admin/);
    expect(await exists(first)).toBe(true);
    expect((await db.query("SELECT 1 FROM public.set_logs s JOIN public.workout_logs l ON l.id = s.workout_log_id WHERE l.user_id = $1", [first])).rows).toHaveLength(2);
    const admins = (await db.query<{ n: string }>("SELECT count(*)::text AS n FROM public.profiles WHERE role = 'admin'")).rows[0]!.n;
    expect(admins).toBe("1");
  });

  it("lets the last admin leave once somebody else is an admin", async () => {
    const heir = uid(22);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${heir}', 'h@x.test')`);
    await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${heir}'`);
    await erase(first);
    expect(await exists(first)).toBe(false);
    expect((await db.query<{ n: string }>("SELECT count(*)::text AS n FROM public.profiles WHERE role = 'admin'")).rows[0]!.n).toBe("1");
    // And now the heir is the last one
    await expect(erase(heir)).rejects.toThrow(/cannot erase the last admin/);
  });

  it("does not count a coach or a user as an admin", async () => {
    const lone = uid(23);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE role = 'admin'`);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${lone}', 'l@x.test')`);
    await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${lone}'`);
    await expect(erase(lone)).rejects.toThrow(/cannot erase the last admin/);
  });

  it("serialises with app.set_role: the same advisory lock is taken by both functions", async () => {
    const erasing = (await db.query<{ def: string }>("SELECT pg_get_functiondef('public.erase_my_account()'::regprocedure) AS def")).rows[0]!.def;
    const setting = (await db.query<{ def: string }>("SELECT pg_get_functiondef('app.set_role(uuid, public.role)'::regprocedure) AS def")).rows[0]!.def;
    for (const def of [erasing, setting]) expect(def).toContain("pg_advisory_xact_lock(hashtextextended('gym.admin_changes', 0))");
    // The profile row is locked too, so two clicks of the same person wait for each other
    expect(erasing).toMatch(/FOR UPDATE/);
  });
});

describe("double clicks and failures", () => {
  const twin = uid(30);
  const keeper = uid(31);

  beforeAll(async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${twin}', 't@x.test'), ('${keeper}', 'k@x.test')`);
    await seedPerson(db, twin, "twin");
    await seedPerson(db, keeper, "keeper");
  });

  it("ten calls queued on ONE connection: the first erases, the other nine find no account (not a test of real concurrency)", async () => {
    // PGlite has one connection, so the ten statements run one after the other in the same session. It proves that a
    // repeated call is a harmless no op with a precise error. That two real connections wait for each other is proven
    // only by the definition: the advisory lock and the row lock (see the test of the last admin)
    const before = await pictureOfDatabase(db);
    const results = await asSession(db, twin, () => Promise.allSettled(Array.from({ length: 10 }, () => db.query("SELECT public.erase_my_account()"))));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((entry): entry is PromiseRejectedResult => entry.status === "rejected");
    expect(rejected).toHaveLength(9);
    for (const result of rejected) expect(String(result.reason)).toMatch(/account not found/);
    expect(await exists(twin)).toBe(false);
    const after = await pictureOfDatabase(db);
    expect(after.set_logs!.length).toBe(before.set_logs!.length - 2);
    expect((after.set_logs ?? []).filter((row) => row.includes(keeper)).length).toBe((before.set_logs ?? []).filter((row) => row.includes(keeper)).length);
    // The ghost: the same token a moment later is refused with a plain error, and cannot write or read anything
    await expect(erase(twin)).rejects.toThrow(/account not found/);
  });

  it("a token of an erased account cannot create rows again, the profile is gone and nothing can recreate it", async () => {
    await expect(asSession(db, twin, () => db.query("INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ($1, '2026-11-05', 80)", [twin]))).rejects.toThrow(/foreign key|violates/i);
    await expect(asSession(db, twin, () => db.query("INSERT INTO public.profiles (id) VALUES ($1)", [twin]))).rejects.toThrow(/permission denied/i);
    expect((await db.query("SELECT 1 FROM public.body_metrics WHERE user_id = $1", [twin])).rows).toHaveLength(0);
  });

  it("is atomic: a failure in the middle of the cascade restores everything, even the anonymised audit rows", async () => {
    const victim = uid(32);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${victim}', 'v@x.test')`);
    await seedPerson(db, victim, "victim");
    await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${keeper}'`);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${victim}'`); // audit row with the victim as target
    const auditBefore = (await db.query<{ n: string }>("SELECT count(*)::text AS n FROM public.role_audit WHERE target_user_id = $1", [victim])).rows[0]!.n;
    expect(auditBefore).toBe("1");
    // A table that refuses the cascade at the very end: the profile is deleted after almost everything else
    await db.exec(`
      CREATE FUNCTION public.test_block_profile_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'blocked on purpose'; END $$;
      CREATE TRIGGER test_block BEFORE DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.test_block_profile_delete();
    `);
    try {
      await expect(erase(victim)).rejects.toThrow(/blocked on purpose/);
    } finally {
      await db.exec("DROP TRIGGER test_block ON public.profiles; DROP FUNCTION public.test_block_profile_delete()");
    }
    expect(await exists(victim)).toBe(true);
    expect((await db.query("SELECT 1 FROM public.workout_logs WHERE user_id = $1", [victim])).rows).toHaveLength(1);
    expect((await db.query("SELECT 1 FROM public.set_logs s JOIN public.workout_logs l ON l.id = s.workout_log_id WHERE l.user_id = $1", [victim])).rows).toHaveLength(2);
    const auditAfter = (await db.query<{ n: string }>("SELECT count(*)::text AS n FROM public.role_audit WHERE target_user_id = $1", [victim])).rows[0]!.n;
    expect(auditAfter).toBe("1");
    // And once the failure is gone it works
    await erase(victim);
    expect(await exists(victim)).toBe(false);
  });
});

describe("rows of other people that point at the person who leaves", () => {
  const coach = erin;
  const client = frank;

  beforeAll(async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${coach}', 'e@x.test'), ('${client}', 'fr@x.test')`);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}'`);
  });

  it("erasing a coach keeps the programs and data of the client, only the link and the coach lines go", async () => {
    const c = await seedPerson(db, coach, "coach");
    const f = await seedPerson(db, client, "client");
    await db.query("INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ($1, $2, 'accepted', '{training,body_metrics,health_samples}')", [coach, client]);
    // A program the coach made for the client, with a line that uses an exercise private to the coach
    const made = (await db.query<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $2, 'From coach', 'coach') RETURNING id", [client, coach])).rows[0]!.id;
    const week = (await db.query<{ id: string }>("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [made])).rows[0]!.id;
    const workout = (await db.query<{ id: string }>("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 2, 't') RETURNING id", [week])).rows[0]!.id;
    const section = (await db.query<{ id: string }>("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 's', 'strength') RETURNING id", [workout])).rows[0]!.id;
    await db.query("INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ($1, $2, 1)", [section, c.exercise]);
    const before = await pictureOfDatabase(db);

    await erase(coach);

    const after = await pictureOfDatabase(db);
    // The client still has the program the coach made, with the creator emptied, and every row of their own
    const program = (await db.query<{ created_by: string | null; name: string }>("SELECT created_by, name FROM public.programs WHERE id = $1", [made])).rows[0];
    expect(program).toEqual({ created_by: null, name: "From coach" });
    for (const table of ["workout_logs", "set_logs", "one_rep_maxes", "body_metrics", "daily_check_ins", "check_in_discomforts", "health_samples", "food_logs", "nutrition_targets", "goals", "test_results", "run_logs", "bars", "workout_log_prescriptions"]) {
      expect((after[table] ?? []).filter((row) => row.includes(f.user)).length, table).toBe((before[table] ?? []).filter((row) => row.includes(f.user)).length);
    }
    expect((after.coach_clients ?? []).filter((row) => row.includes(coach))).toEqual([]);
    // The line that used the private exercise of the coach goes with that exercise (documented, ADR 0011)
    expect((await db.query("SELECT 1 FROM public.workout_exercises WHERE section_id = $1", [section])).rows).toHaveLength(0);
    expect((await db.query("SELECT 1 FROM public.workout_sections WHERE id = $1", [section])).rows).toHaveLength(1);
  });

  it("a client cannot block the erasure of a coach by logging sets with an exercise private to the coach", async () => {
    const coach2 = uid(40);
    const client2 = uid(41);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${coach2}', 'e2@x.test'), ('${client2}', 'f2@x.test')`);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${coach2}'`);
    const c = await seedPerson(db, coach2, "coach2");
    const f = await seedPerson(db, client2, "client2");
    await db.query("INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ($1, $2, 'accepted', '{training}')", [coach2, client2]);
    // The client opens a workout and tries to log a set of the coach's private exercise (they cannot see it)
    const open = (await db.query<{ id: string }>("INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ($1, '2026-11-04', now()) RETURNING id", [client2])).rows[0]!.id;
    await expect(
      asSession(db, client2, () => db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 5, 50)", [open, c.exercise])),
    ).rejects.toThrow(/row-level security|permission denied/i);
    await erase(coach2);
    expect(await exists(coach2)).toBe(false);
    expect(await exists(client2)).toBe(true);
    expect((await db.query("SELECT 1 FROM public.workout_logs WHERE user_id = $1", [f.user])).rows.length).toBe(2);
  });
});

describe("the rows Supabase keeps next to auth.users (best effort)", () => {
  const leaver = uid(60);
  const stayer = uid(61);
  const flow = (user: string) => db.query("INSERT INTO auth.flow_state (user_id, auth_code) VALUES ($1, 'code')", [user]);
  const audit = (user: string) => db.query("INSERT INTO auth.audit_log_entries (payload) VALUES ($1::json)", [JSON.stringify({ actor_id: user, action: "login" })]);
  const rows = async (table: string) => (await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM auth.${table}`)).rows[0]!.n;

  const people = async (n: number) => {
    const a = uid(n);
    const b = uid(n + 1);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${a}', 'l${n}@x.test'), ('${b}', 's${n}@x.test')`);
    await flow(a);
    await flow(a);
    await flow(b);
    await audit(a);
    await audit(b);
    return { a, b };
  };

  it("deletes the audit log entries and flow states of the person and of nobody else", async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${leaver}', 'l@x.test'), ('${stayer}', 's@x.test')`);
    await flow(leaver);
    await flow(leaver);
    await flow(stayer);
    await audit(leaver);
    await audit(stayer);
    // An entry whose actor looks alike, one with no actor and one with no payload stay
    await db.query(`INSERT INTO auth.audit_log_entries (payload) VALUES ('{"actor_id":"x"}'::json), ('{}'::json), (NULL)`);
    const flowBefore = Number(await rows("flow_state"));
    const auditBefore = Number(await rows("audit_log_entries"));
    await erase(leaver);
    expect(Number(await rows("flow_state"))).toBe(flowBefore - 2);
    expect(Number(await rows("audit_log_entries"))).toBe(auditBefore - 1);
    expect((await db.query("SELECT 1 FROM auth.flow_state WHERE user_id = $1", [stayer])).rows).toHaveLength(1);
    expect((await db.query("SELECT 1 FROM auth.audit_log_entries WHERE payload->>'actor_id' = $1", [stayer])).rows).toHaveLength(1);
    expect(await exists(leaver)).toBe(false);
  });

  it("never blocks the erasure when the privilege is missing: the account goes, the rows stay, and the rest of the erasure holds", async () => {
    const { a, b } = await people(70);
    await seedPerson(db, a, "noprivilege");
    await db.exec(`
      CREATE FUNCTION public.test_no_privilege() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'permission denied for table' USING ERRCODE = '42501'; END $$;
      CREATE TRIGGER test_no_privilege BEFORE DELETE ON auth.flow_state FOR EACH ROW EXECUTE FUNCTION public.test_no_privilege();
      CREATE TRIGGER test_no_privilege BEFORE DELETE ON auth.audit_log_entries FOR EACH ROW EXECUTE FUNCTION public.test_no_privilege();
    `);
    try {
      await erase(a);
    } finally {
      await db.exec("DROP TRIGGER test_no_privilege ON auth.flow_state; DROP TRIGGER test_no_privilege ON auth.audit_log_entries; DROP FUNCTION public.test_no_privilege()");
    }
    expect(await exists(a)).toBe(false);
    expect((await db.query("SELECT 1 FROM public.workout_logs WHERE user_id = $1", [a])).rows).toHaveLength(0);
    // What could not be deleted is still there, nothing was half done, and the other person is untouched
    expect((await db.query("SELECT 1 FROM auth.flow_state WHERE user_id = $1", [a])).rows).toHaveLength(2);
    expect((await db.query("SELECT 1 FROM auth.flow_state WHERE user_id = $1", [b])).rows).toHaveLength(1);
  });

  it("does not block the erasure when the tables or the columns are not there (another version of Supabase)", async () => {
    const { a } = await people(80);
    await db.exec("ALTER TABLE auth.flow_state RENAME COLUMN user_id TO owner_id; DROP TABLE auth.audit_log_entries");
    try {
      await erase(a);
    } finally {
      await db.exec(
        "ALTER TABLE auth.flow_state RENAME COLUMN owner_id TO user_id; CREATE TABLE auth.audit_log_entries (instance_id uuid, id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payload json, created_at timestamptz DEFAULT now(), ip_address varchar(64) NOT NULL DEFAULT '')",
      );
    }
    expect(await exists(a)).toBe(false);
  });

  it("reports the skipped cleanup in the definition: a notice without personal data, in two subtransactions", async () => {
    const def = (await db.query<{ def: string }>("SELECT pg_get_functiondef('public.erase_my_account()'::regprocedure) AS def")).rows[0]!.def;
    expect(def.match(/EXCEPTION WHEN insufficient_privilege/g)).toHaveLength(2);
    // Every kind of failure of the cleanup is caught in both subtransactions
    for (const kind of ["undefined_table", "undefined_column", "undefined_function", "query_canceled"]) expect(def.match(new RegExp(kind, "g"))?.length, kind).toBeGreaterThanOrEqual(2);
    expect(def).toContain("RAISE NOTICE 'erase_my_account: auth.audit_log_entries was not cleaned (%)', SQLSTATE");
    expect(def).not.toMatch(/RAISE NOTICE[^;]*v_user/);
  });
});
