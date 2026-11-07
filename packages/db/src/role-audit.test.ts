import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";
import { seedPerson } from "./testing/person-data";
import { asSession } from "./testing/session";

// The audit log of role changes and the support list for admins, migration 0022 (issue 32). The tests try to break
// both: a person who is not an admin, anonymous callers, forged rows, updates, deletes, truncates, a flood, and an admin
// who tries to read health data through the support list.

const uid = (n: number) => `00000000-0000-4000-d000-${String(n).padStart(12, "0")}`;
const admin = uid(1);
const admin2 = uid(2);
const coach = uid(3);
const user = uid(4);
const other = uid(5);

const denied = /permission denied|row-level security/i;

let db: PGlite;

const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asSession(db, who, () => db.query<T>(sql, params), { role });

const byKey = (x: object, y: object) => JSON.stringify(x).localeCompare(JSON.stringify(y));

const audit = async () =>
  (
    await db.query<{ target_user_id: string | null; actor_user_id: string | null; old_role: string; new_role: string; reason: string | null }>(
      "SELECT target_user_id, actor_user_id, old_role, new_role, reason FROM public.role_audit ORDER BY changed_at, id",
    )
  ).rows;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${admin}', 'a@x.test'), ('${admin2}', 'a2@x.test'), ('${coach}', 'c@x.test'), ('${user}', 'u@x.test'), ('${other}', 'o@x.test');
    UPDATE public.profiles SET role = 'admin' WHERE id IN ('${admin}', '${admin2}');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
  `);
  // The setup above was done as the owner of the database: those changes are in the log with no actor. Start clean
  await db.exec("SET session_replication_role = replica");
  await db.exec("DELETE FROM public.role_audit");
  await db.exec("SET session_replication_role = origin");
});

afterAll(async () => {
  await db.close();
});

describe("what is recorded", () => {
  it("records a change made through app.set_role with the admin as actor, the target and both roles", async () => {
    await q(admin, "SELECT app.set_role($1, 'coach')", [user]);
    const rows = await audit();
    expect(rows).toEqual([{ target_user_id: user, actor_user_id: admin, old_role: "user", new_role: "coach", reason: null }]);
  });

  it("records the removal of a role too, and a change made in the SQL editor with no actor", async () => {
    await q(admin, "SELECT app.set_role($1, 'user')", [user]);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${user}'`);
    await db.exec(`UPDATE public.profiles SET role = 'user' WHERE id = '${user}'`);
    const rows = await audit();
    // Changes within the same millisecond have no fixed order, the content is what counts
    expect(rows).toHaveLength(4);
    expect(rows.slice(1).sort(byKey)).toEqual([
      { target_user_id: user, actor_user_id: admin, old_role: "coach", new_role: "user", reason: null },
      { target_user_id: user, actor_user_id: null, old_role: "coach", new_role: "user", reason: null },
      { target_user_id: user, actor_user_id: null, old_role: "user", new_role: "coach", reason: null },
    ].sort(byKey));
  });

  it("does not record a change that changes nothing", async () => {
    const before = (await audit()).length;
    await q(admin, "SELECT app.set_role($1, 'user')", [user]);
    await db.exec(`UPDATE public.profiles SET role = 'user', display_name = 'x' WHERE id = '${user}'`);
    expect((await audit()).length).toBe(before);
  });

  it("records nothing when the change is refused, and the actor cannot be named by the caller", async () => {
    const before = (await audit()).length;
    await expect(q(user, "SELECT app.set_role($1, 'admin')", [user])).rejects.toThrow(/only an admin/);
    await expect(q(coach, "SELECT app.set_role($1, 'admin')", [other])).rejects.toThrow(/only an admin/);
    await expect(q(admin, "SELECT app.set_role($1, 'user')", [admin])).rejects.toThrow(/own role/);
    await expect(q(admin, "SELECT app.set_role($1, 'user')", [uid(99)])).rejects.toThrow(/unknown profile/);
    expect((await audit()).length).toBe(before);
    // The function takes no actor: the signature is a target and a role
    expect((await db.query<{ args: string }>("SELECT pg_get_function_identity_arguments('app.set_role(uuid, public.role)'::regprocedure) AS args")).rows[0]!.args).toBe("target uuid, new_role role");
  });

  it("cannot be skipped by a person updating their own role through the API", async () => {
    await expect(q(other, "UPDATE public.profiles SET role = 'admin' WHERE id = $1", [other])).rejects.toThrow(denied);
    expect((await db.query("SELECT 1 FROM public.profiles WHERE id = $1 AND role = 'user'", [other])).rows).toHaveLength(1);
  });
});

describe("who reads it", () => {
  it("shows the log to an admin, with the ids of the people", async () => {
    const rows = await q<{ target_user_id: string }>(admin, "SELECT target_user_id FROM public.role_audit");
    expect(rows.rows.length).toBeGreaterThan(3);
  });

  it("shows nothing to a user, a coach, the person who was changed, or an admin who was demoted", async () => {
    for (const who of [user, coach, other]) {
      expect((await q(who, "SELECT * FROM public.role_audit")).rows, who).toEqual([]);
    }
    await q(admin, "SELECT app.set_role($1, 'user')", [admin2]);
    expect((await q(admin2, "SELECT * FROM public.role_audit")).rows).toEqual([]);
    await q(admin, "SELECT app.set_role($1, 'admin')", [admin2]);
    expect((await q(admin2, "SELECT * FROM public.role_audit")).rows.length).toBeGreaterThan(0);
  });

  it("is closed to anonymous callers", async () => {
    await expect(q(null, "SELECT * FROM public.role_audit", [], "anon")).rejects.toThrow(denied);
  });

  it("has row level security on and a single policy, for reading", async () => {
    const table = (await db.query<{ relrowsecurity: boolean }>("SELECT relrowsecurity FROM pg_class WHERE oid = 'public.role_audit'::regclass")).rows[0];
    expect(table?.relrowsecurity).toBe(true);
    const policies = (await db.query<{ policyname: string; cmd: string }>("SELECT policyname, cmd FROM pg_policies WHERE tablename = 'role_audit'")).rows;
    expect(policies).toEqual([{ policyname: "role_audit_select", cmd: "SELECT" }]);
    const grants = (await db.query<{ r: string; w: boolean; s: boolean }>(
      `SELECT r, has_table_privilege(r, 'public.role_audit', 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') AS w,
              has_table_privilege(r, 'public.role_audit', 'SELECT') AS s FROM unnest(ARRAY['anon', 'authenticated']) AS r`,
    )).rows;
    expect(grants).toEqual([{ r: "anon", w: false, s: false }, { r: "authenticated", w: false, s: true }]);
  });
});

describe("append only", () => {
  const sql = {
    forge: `INSERT INTO public.role_audit (target_user_id, actor_user_id, old_role, new_role) VALUES ('${other}', '${admin}', 'user', 'admin')`,
    update: "UPDATE public.role_audit SET new_role = 'user'",
    erase: "UPDATE public.role_audit SET actor_user_id = NULL",
    del: "DELETE FROM public.role_audit",
    truncate: "TRUNCATE public.role_audit",
  };

  it("lets nobody forge, update, delete or truncate through the API: admins, coaches, users and anonymous", async () => {
    const before = await audit();
    for (const who of [admin, admin2, coach, user]) {
      for (const [name, statement] of Object.entries(sql)) {
        await expect(q(who, statement), `${who} ${name}`).rejects.toThrow(denied);
      }
    }
    for (const statement of Object.values(sql)) await expect(q(null, statement, [], "anon")).rejects.toThrow(denied);
    expect(await audit()).toEqual(before);
  });

  it("holds even for the owner of the database: the trigger refuses deletes, truncates and rewrites", async () => {
    const before = await audit();
    await expect(db.exec("DELETE FROM public.role_audit")).rejects.toThrow(/append only/);
    await expect(db.exec("TRUNCATE public.role_audit")).rejects.toThrow(/append only/);
    for (const change of ["new_role = 'user'", "old_role = 'coach'", "reason = 'x'", "changed_at = now()", `id = '${uid(77)}'`, `target_user_id = '${other}'`, `actor_user_id = '${other}'`]) {
      await expect(db.exec(`UPDATE public.role_audit SET ${change} WHERE actor_user_id IS NOT NULL`), change).rejects.toThrow(/append only|violates/);
    }
    expect(await audit()).toEqual(before);
  });

  it("lets the owner null a person id ONLY for the person named by the setting that erase_my_account sets", async () => {
    const nullTarget = (who: string) => `UPDATE public.role_audit SET target_user_id = NULL WHERE target_user_id = '${who}'`;
    const nullActor = (who: string) => `UPDATE public.role_audit SET actor_user_id = NULL WHERE actor_user_id = '${who}'`;
    const rowsOf = async () => (await audit()).filter((row) => row.actor_user_id === admin || row.target_user_id === user).length;
    const before = await rowsOf();
    expect(before).toBeGreaterThan(0);
    const setting = (value: string) => db.query("SELECT set_config('app.erasing_user', $1, false)", [value]);
    try {
      // No setting: hiding who changed a role is refused, for the actor and for the target
      await expect(db.exec(nullActor(admin))).rejects.toThrow(/append only/);
      await expect(db.exec(nullTarget(user))).rejects.toThrow(/append only/);
      // A setting that names somebody else changes nothing for these rows
      await setting(other);
      await expect(db.exec(nullActor(admin))).rejects.toThrow(/append only/);
      await expect(db.exec(nullTarget(user))).rejects.toThrow(/append only/);
      // A setting of the right person but a second change in the same statement is still refused
      await setting(admin);
      await expect(db.exec(`UPDATE public.role_audit SET actor_user_id = NULL, new_role = 'user' WHERE actor_user_id = '${admin}'`)).rejects.toThrow(/append only/);
      await expect(db.exec(`UPDATE public.role_audit SET actor_user_id = NULL, target_user_id = NULL WHERE actor_user_id = '${admin}' AND target_user_id IS NOT NULL`)).rejects.toThrow(/append only/);
      // The person named may be removed from the rows where they appear, and only from those
      await setting(admin2);
      await db.exec(nullActor(admin2));
      expect((await audit()).some((row) => row.actor_user_id === admin2)).toBe(false);
      expect((await audit()).some((row) => row.actor_user_id === admin)).toBe(true);
      await setting(uid(98));
      await db.exec(nullTarget(uid(98)));
    } finally {
      await setting("");
    }
    expect(await rowsOf()).toBe(before);
    // And a person id can never be changed to ANOTHER id, with or without the setting
    await expect(db.exec(`UPDATE public.role_audit SET actor_user_id = '${other}' WHERE actor_user_id = '${admin}'`)).rejects.toThrow(/append only/);
  });

  it("clears the setting after the two updates of the erasure, so nothing else in the transaction can use it", async () => {
    const def = (await db.query<{ def: string }>("SELECT pg_get_functiondef('public.erase_my_account()'::regprocedure) AS def")).rows[0]!.def;
    const set = def.indexOf("set_config('app.erasing_user', v_user::text, true)");
    const clear = def.indexOf("set_config('app.erasing_user', '', true)");
    const deleteUser = def.indexOf("DELETE FROM auth.users");
    expect(set).toBeGreaterThan(0);
    expect(clear).toBeGreaterThan(set);
    expect(clear).toBeLessThan(deleteUser);
    // The setting is local to the transaction (the third argument is true), a plain session never keeps it
    expect(def).not.toMatch(/set_config\('app\.erasing_user', [^)]*, false\)/);
  });

  it("keeps its constraints: a role must change, the reason is short", async () => {
    await expect(db.exec(`INSERT INTO public.role_audit (old_role, new_role) VALUES ('user', 'user')`)).rejects.toThrow(/role_audit_role_changed/);
    await expect(db.exec(`INSERT INTO public.role_audit (old_role, new_role, reason) VALUES ('user', 'coach', '${"x".repeat(201)}')`)).rejects.toThrow(/role_audit_reason_len/);
    await db.exec(`INSERT INTO public.role_audit (old_role, new_role, reason) VALUES ('user', 'coach', '${"x".repeat(200)}')`);
  });

  it("is not reachable through a function the API can call: the only writer is the trigger of profiles", async () => {
    const writers = await db.query<{ proname: string }>(
      `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('public', 'app') AND p.prosrc ILIKE '%role_audit%' ORDER BY 1`,
    );
    expect(writers.rows.map((row) => row.proname)).toEqual(["audit_role_change", "erase_my_account", "role_audit_guard"]);
    // The trigger function is not callable by the API roles
    await expect(q(admin, "SELECT app.audit_role_change()")).rejects.toThrow(denied);
    await expect(q(admin, "SELECT app.role_audit_guard()")).rejects.toThrow(denied);
  });
});

describe("the cap", () => {
  it("refuses the 101st role change of an actor within an hour, and the role stays as it was", async () => {
    const flooder = uid(50);
    const target = uid(51);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${flooder}', 'fl@x.test'), ('${target}', 'ta@x.test')`);
    await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${flooder}'`);
    await asSession(db, flooder, async () => {
      for (let i = 0; i < 100; i++) await db.query("SELECT app.set_role($1, $2)", [target, i % 2 === 0 ? "coach" : "user"]);
    });
    const role = async () => (await db.query<{ role: string }>("SELECT role FROM public.profiles WHERE id = $1", [target])).rows[0]!.role;
    const was = await role();
    await expect(q(flooder, "SELECT app.set_role($1, $2)", [target, was === "coach" ? "user" : "coach"])).rejects.toThrow(/too many role changes/);
    expect(await role()).toBe(was);
    // Another admin is not limited by this one
    await q(admin, "SELECT app.set_role($1, 'user')", [target]);
  });
});

describe("never zero admins through app.set_role", () => {
  it("lets an admin demote another admin, who then cannot act, and the caller stays admin", async () => {
    await q(admin, "SELECT app.set_role($1, 'user')", [admin2]);
    await expect(q(admin2, "SELECT app.set_role($1, 'user')", [admin])).rejects.toThrow(/only an admin/);
    expect((await db.query<{ n: string }>("SELECT count(*)::text AS n FROM public.profiles WHERE role = 'admin' AND id IN ($1)", [admin])).rows[0]!.n).toBe("1");
    await q(admin, "SELECT app.set_role($1, 'admin')", [admin2]);
  });

  it("takes the same lock as the erasure and checks the admin again after it, and again that one admin is left", async () => {
    const def = (await db.query<{ def: string }>("SELECT pg_get_functiondef('app.set_role(uuid, public.role)'::regprocedure) AS def")).rows[0]!.def;
    expect(def).toContain("pg_advisory_xact_lock(hashtextextended('gym.admin_changes', 0))");
    expect(def.match(/app\.is_admin\(\)/g)).toHaveLength(2);
    expect(def).toContain("there must always be an admin");
  });
});

describe("the support list for admins", () => {
  beforeAll(async () => {
    await seedPerson(db, other, "other");
    await seedPerson(db, user, "user");
    await db.exec(`UPDATE public.profiles SET display_name = 'Visible Name' WHERE id = '${other}'`);
    await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${other}', 'accepted', '{training,nutrition,body_metrics,health_samples}')`);
  });

  it("returns basic fields only: id, role, created_at, display_name and locale", async () => {
    const { rows, fields } = await q<Record<string, unknown>>(admin, "SELECT * FROM public.admin_support_profiles()");
    expect(fields.map((field) => field.name)).toEqual(["id", "role", "created_at", "display_name", "locale"]);
    expect(rows.length).toBe(7);
    const mine = rows.find((row) => row.id === other);
    expect(mine?.display_name).toBe("Visible Name");
    expect(Object.keys(mine!)).toEqual(["id", "role", "created_at", "display_name", "locale"]);
  });

  it("never carries birth date, sex, height, units, time zone or anything from the health tables", async () => {
    const text = JSON.stringify((await q(admin, "SELECT * FROM public.admin_support_profiles(100, 0)")).rows);
    for (const secret of ["1990-05-05", "knee hurts", "felt fine", "170", "Program other", "private-other", "Bar other", "ext-other", "timezone", "birth", "sex", "height", "weight_unit"]) {
      expect(text.includes(secret), secret).toBe(false);
    }
  });

  it("does not widen what an admin can read: other profiles and every health table stay closed to them", async () => {
    expect((await q(admin, "SELECT * FROM public.profiles WHERE id = $1", [other])).rows).toEqual([]);
    for (const table of ["workout_logs", "set_logs", "one_rep_maxes", "daily_check_ins", "check_in_discomforts", "body_metrics", "health_samples", "food_logs", "nutrition_targets", "goals", "test_results", "run_logs", "programs", "workout_log_prescriptions", "plan_revisions", "auth_attempts"]) {
      let found = 0;
      try {
        found = (await q(admin, `SELECT * FROM public.${table}`)).rows.length;
      } catch (error) {
        expect(String(error)).toMatch(denied);
      }
      expect(found, table).toBe(0);
    }
  });

  it("answers a person who is not an admin with an error and no data: user, coach with every scope, anonymous", async () => {
    for (const who of [user, other, coach]) {
      await expect(q(who, "SELECT * FROM public.admin_support_profiles()"), who).rejects.toThrow(/only an admin/);
    }
    await expect(q(null, "SELECT * FROM public.admin_support_profiles()", [], "anon")).rejects.toThrow(denied);
  });

  it("holds an admin who was demoted to the same refusal", async () => {
    await q(admin, "SELECT app.set_role($1, 'user')", [admin2]);
    await expect(q(admin2, "SELECT * FROM public.admin_support_profiles()")).rejects.toThrow(/only an admin/);
    await q(admin, "SELECT app.set_role($1, 'admin')", [admin2]);
  });

  it("caps the page at 100 rows and ignores silly values", async () => {
    for (let i = 0; i < 110; i++) await db.query("INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), $1)", [`bulk${i}@x.test`]);
    expect((await q(admin, "SELECT * FROM public.admin_support_profiles(100000, 0)")).rows).toHaveLength(100);
    expect((await q(admin, "SELECT * FROM public.admin_support_profiles(0, -5)")).rows).toHaveLength(1);
    expect((await q(admin, "SELECT * FROM public.admin_support_profiles(NULL, NULL)")).rows).toHaveLength(50);
    expect((await q(admin, "SELECT * FROM public.admin_support_profiles(100, 100)")).rows.length).toBeGreaterThan(0);
  });

  it("is a definer function with an empty search_path that names its columns, and nothing but authenticated can run it", async () => {
    const info = (await db.query<{ prosecdef: boolean; proconfig: string[]; src: string }>(
      "SELECT prosecdef, proconfig, prosrc AS src FROM pg_proc WHERE proname = 'admin_support_profiles'",
    )).rows[0]!;
    expect(info.prosecdef).toBe(true);
    expect(info.proconfig).toEqual(['search_path=""']);
    expect(info.src).toContain("app.is_admin()");
    expect(info.src).not.toMatch(/p\.\*|SELECT \*/);
  });
});
