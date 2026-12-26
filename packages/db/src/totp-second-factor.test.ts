import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedPerson } from "./testing/person-data";
import { asUser, createTestDb } from "./testing/pglite";

// The second factor for coach and admin is enforced by the database, migration 0051 (issue 130, ADR 0041, option B).
// Supabase puts the claim `aal` in the token: 'aal1' after the password, 'aal2' after a verified TOTP code. These tests act as
// each person with each level and try to read or change something. Invented people only.

const uid = (n: number) => `00000000-0000-4000-e000-${String(n).padStart(12, "0")}`;
const coach = uid(1);
const athlete = uid(2);
const stranger = uid(3);
const admin = uid(4);
const admin2 = uid(5);
const plain = uid(6);
const client2 = uid(7);

const refusedFactor = /a second factor is required/;
const onlyAdmin = /only an admin can/;

type Level = "aal1" | "aal2" | null;
let db: PGlite;

const as = <T>(who: string, level: Level, fn: () => Promise<T>) => asUser(db, who, fn, "authenticated", { aal: level });
const count = async (who: string, level: Level, sql: string) => as(who, level, async () => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM (${sql}) q`)).rows[0]!.n);

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${coach}', 'coach@x.test'), ('${athlete}', 'athlete@x.test'), ('${stranger}', 'stranger@x.test'),
      ('${admin}', 'admin@x.test'), ('${admin2}', 'admin2@x.test'), ('${plain}', 'plain@x.test'), ('${client2}', 'client2@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    UPDATE public.profiles SET role = 'admin' WHERE id IN ('${admin}', '${admin2}');
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes, responded_at)
      VALUES ('${coach}', '${athlete}', 'accepted', ARRAY['training']::public.coach_scope[], now()),
             ('${coach}', '${client2}', 'accepted', ARRAY['training', 'body_metrics']::public.coach_scope[], now());
    INSERT INTO public.programs (user_id, created_by, name, goal, origin) VALUES
      ('${athlete}', '${athlete}', 'Athlete own program', 'goal', 'manual'),
      ('${athlete}', '${coach}', 'Program by the coach', 'goal', 'manual'),
      ('${coach}', '${coach}', 'Coach own program', 'goal', 'manual'),
      ('${stranger}', '${stranger}', 'Stranger program', 'goal', 'manual');
  `);
  await seedPerson(db, client2, "c2");
  await db.exec("SET session_replication_role = replica");
  await db.exec("DELETE FROM public.role_audit");
  await db.exec("SET session_replication_role = origin");
});

afterAll(async () => {
  await db.close();
});

describe("a coach reads other people only at aal2", () => {
  const athleteRows = `SELECT id FROM public.programs WHERE user_id = '${athlete}'`;

  it("reads nothing of the athlete with a password only session (aal1)", async () => {
    expect(await count(coach, "aal1", athleteRows)).toBe(0);
  });

  it("reads nothing when the token has no aal claim at all (fails closed)", async () => {
    expect(await count(coach, null, athleteRows)).toBe(0);
  });

  it("reads what the grant allows at aal2, and nothing outside the grant", async () => {
    expect(await count(coach, "aal2", athleteRows)).toBe(2);
    expect(await count(coach, "aal2", `SELECT id FROM public.programs WHERE user_id = '${stranger}'`)).toBe(0);
  });

  it("answers false from the helper at aal1 and true at aal2, for the same accepted link", async () => {
    const ask = (level: Level) => as(coach, level, async () => (await db.query<{ ok: boolean | null }>(`SELECT app.coach_can('${athlete}', 'training') AS ok`)).rows[0]!.ok);
    expect(await ask("aal1")).toBe(false);
    expect(await ask(null)).toBe(false);
    expect(await ask("aal2")).toBe(true);
  });

  it("keeps the own rows of the coach at aal1, so a coach with no factor yet is not locked out of their own data", async () => {
    expect(await count(coach, "aal1", `SELECT id FROM public.programs WHERE user_id = '${coach}'`)).toBe(1);
    expect(await count(coach, "aal1", `SELECT id FROM public.profiles WHERE id = '${coach}'`)).toBe(1);
  });

  it("does not let a coach at aal1 change a program of the athlete, and does at aal2", async () => {
    const touch = (level: Level) => as(coach, level, async () => (await db.query(`UPDATE public.programs SET name = 'Changed by the coach' WHERE user_id = '${athlete}' AND created_by = '${coach}'`)).affectedRows);
    expect(await touch("aal1")).toBe(0);
    expect(await touch("aal2")).toBe(1);
  });

  it("does not show the link rows (the ids of the clients) to a coach at aal1", async () => {
    expect(await count(coach, "aal1", "SELECT 1 FROM public.coach_clients")).toBe(0);
    expect(await count(coach, "aal2", "SELECT 1 FROM public.coach_clients")).toBe(2);
  });
});

describe("the rows of a client with real data (a coach with the granted scopes)", () => {
  const tables: [string, string][] = [
    ["profiles", `SELECT id FROM public.profiles WHERE id = '${client2}'`],
    ["workout_logs", `SELECT id FROM public.workout_logs WHERE user_id = '${client2}'`],
    ["set_logs", `SELECT s.id FROM public.set_logs s JOIN public.workout_logs l ON l.id = s.workout_log_id WHERE l.user_id = '${client2}'`],
    ["body_metrics", `SELECT id FROM public.body_metrics WHERE user_id = '${client2}'`],
  ];

  it.each(tables)("%s: a coach at aal1 reads 0 rows, with no claim 0 rows, at aal2 the granted client", async (_name, sql) => {
    expect(await count(coach, "aal1", sql)).toBe(0);
    expect(await count(coach, null, sql)).toBe(0);
    expect(await count(coach, "aal2", sql)).toBeGreaterThan(0);
  });

  it.each(tables)("%s: the client still reads their own rows at aal1", async (_name, sql) => {
    expect(await count(client2, "aal1", sql)).toBeGreaterThan(0);
  });

  it("the profile of a client who gave no scope is never read, at any level", async () => {
    expect(await count(coach, "aal2", `SELECT id FROM public.profiles WHERE id = '${stranger}'`)).toBe(0);
  });

  it("the coach reads the own profile at aal1", async () => {
    expect(await count(coach, "aal1", `SELECT id FROM public.profiles WHERE id = '${coach}'`)).toBe(1);
  });
});

describe("an athlete is not affected", () => {
  it("reads and writes own rows at aal1, with no claim, and at aal2", async () => {
    for (const level of ["aal1", null, "aal2"] as const) {
      expect(await count(athlete, level, `SELECT id FROM public.programs WHERE user_id = '${athlete}'`), String(level)).toBe(2);
    }
    const saved = await as(athlete, "aal1", async () => (await db.query(`UPDATE public.programs SET name = 'Mine' WHERE user_id = '${athlete}' AND created_by = '${athlete}'`)).affectedRows);
    expect(saved).toBe(1);
  });

  it("still sees the own link row at aal1, so the athlete can answer a request of a coach", async () => {
    expect(await count(athlete, "aal1", "SELECT 1 FROM public.coach_clients")).toBe(1);
    const answered = await as(athlete, "aal1", async () => (await db.query(`UPDATE public.coach_clients SET status = 'accepted' WHERE client_id = '${athlete}'`)).affectedRows);
    expect(answered).toBe(1);
  });

  it("does not read the data of another person at any level", async () => {
    for (const level of ["aal1", "aal2"] as const) {
      expect(await count(athlete, level, `SELECT id FROM public.programs WHERE user_id = '${stranger}'`), level).toBe(0);
    }
  });

  it("does not become a coach by sending aal2: the role still decides", async () => {
    expect(await count(stranger, "aal2", `SELECT id FROM public.programs WHERE user_id = '${athlete}'`)).toBe(0);
  });
});

describe("role changes need aal2", () => {
  const change = (who: string, level: Level, target: string, role: string) => as(who, level, () => db.query(`SELECT app.set_role('${target}', '${role}')`));
  const roleOf = async (id: string) => (await db.query<{ role: string }>(`SELECT role FROM public.profiles WHERE id = '${id}'`)).rows[0]!.role;

  it("refuses an admin at aal1 and with no claim, and changes nothing", async () => {
    await expect(change(admin, "aal1", plain, "coach")).rejects.toThrow(refusedFactor);
    await expect(change(admin, null, plain, "coach")).rejects.toThrow(refusedFactor);
    expect(await roleOf(plain)).toBe("user");
  });

  it("lets the admin change a role at aal2, and records it", async () => {
    await change(admin, "aal2", plain, "coach");
    expect(await roleOf(plain)).toBe("coach");
    await change(admin, "aal2", plain, "user");
    expect(await roleOf(plain)).toBe("user");
  });

  it("keeps the old answer for a person who is not an admin, at any level", async () => {
    for (const level of ["aal1", "aal2"] as const) {
      await expect(change(coach, level, plain, "admin"), level).rejects.toThrow(onlyAdmin);
      await expect(change(athlete, level, plain, "admin"), level).rejects.toThrow(onlyAdmin);
    }
    expect(await roleOf(plain)).toBe("user");
  });

  it("keeps the other rules at aal2: not the own role, an unknown profile, at least one admin", async () => {
    await expect(change(admin, "aal2", admin, "user")).rejects.toThrow(/own role/);
    await expect(change(admin, "aal2", uid(999), "user")).rejects.toThrow(/unknown profile/);
  });

  it("refuses the list of people for the screen of roles at aal1 and shows it at aal2", async () => {
    const list = (level: Level) => as(admin, level, () => db.query("SELECT * FROM public.admin_support_profiles(10, 0)"));
    await expect(list("aal1")).rejects.toThrow(refusedFactor);
    await expect(list(null)).rejects.toThrow(refusedFactor);
    expect((await list("aal2")).rows.length).toBeGreaterThan(0);
    await expect(as(athlete, "aal2", () => db.query("SELECT * FROM public.admin_support_profiles(10, 0)"))).rejects.toThrow(/only an admin can list profiles/);
  });

  it("shows the audit of role changes only at aal2", async () => {
    expect(await count(admin, "aal1", "SELECT 1 FROM public.role_audit")).toBe(0);
    expect(await count(admin, "aal2", "SELECT 1 FROM public.role_audit")).toBeGreaterThan(0);
  });

  it("shows the admin every link row only at aal2", async () => {
    expect(await count(admin, "aal1", "SELECT 1 FROM public.coach_clients")).toBe(0);
    expect(await count(admin, "aal2", "SELECT 1 FROM public.coach_clients")).toBe(2);
  });
});

describe("the shape of migration 0051", () => {
  const sql = readFileSync(join(import.meta.dirname, "..", "drizzle", "0051_totp_second_factor.sql"), "utf8");

  it("has a rollback note, an audit before and after, a rehearsal and says an agent does not apply it", () => {
    for (const heading of ["ROLLBACK", "AUDIT BEFORE APPLYING", "AUDIT AFTER APPLYING", "REHEARSAL", "AGENTS DO NOT APPLY THIS FILE"]) expect(sql).toContain(heading);
  });

  it("creates no table, no function and no grant: it only replaces what exists", () => {
    const code = sql.split("\n").filter((line) => !line.startsWith("--")).join("\n");
    expect(code).not.toMatch(/CREATE\s+(TABLE|FUNCTION)\b/i);
    expect(code).not.toMatch(/\b(GRANT|REVOKE)\b/i);
  });

  it("keeps the three functions definer with an empty search_path and the grants as they were", async () => {
    const rows = await db.query<{ fn: string; definer: boolean; cfg: string[] | null; authenticated_can: boolean; anon_can: boolean; has_aal2: boolean }>(`
      SELECT p.oid::regprocedure::text AS fn, p.prosecdef AS definer, p.proconfig AS cfg,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can, p.prosrc LIKE '%aal2%' AS has_aal2
      FROM pg_proc p WHERE p.oid IN ('app.coach_can(uuid, public.coach_scope)'::regprocedure, 'app.set_role(uuid, public.role)'::regprocedure, 'public.admin_support_profiles(integer, integer)'::regprocedure)
      ORDER BY 1`);
    expect(rows.rows).toHaveLength(3);
    for (const row of rows.rows) {
      expect(row.definer, row.fn).toBe(true);
      expect(row.cfg, row.fn).toEqual(["search_path=\"\""]);
      expect(row.authenticated_can, row.fn).toBe(true);
      expect(row.anon_can, row.fn).toBe(false);
      expect(row.has_aal2, row.fn).toBe(true);
    }
  });

  it("is the only place in the database that reads aal: exactly three functions and three policies", async () => {
    const functions = await db.query<{ fn: string }>(`SELECT p.oid::regprocedure::text AS fn FROM pg_proc p WHERE p.pronamespace IN ('app'::regnamespace, 'public'::regnamespace) AND p.prosrc LIKE '%aal2%' ORDER BY 1`);
    expect(functions.rows.map((r) => r.fn.replace(/\(.*/, ""))).toEqual(["admin_support_profiles", "app.coach_can", "app.set_role"]);
    const policies = await db.query<{ policyname: string }>(`SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%aal2%' ORDER BY 1`);
    expect(policies.rows.map((r) => r.policyname)).toEqual(["coach_clients_select", "profiles_select", "role_audit_select"]);
  });
});
