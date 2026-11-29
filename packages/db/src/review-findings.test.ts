import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Findings from the independent security review of the first migration.
// Each test reproduces the finding, so it must fail before the fix and pass after.

const id = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const carol = id(3);
const root = id(4);
const frank = id(5);

const denied = /permission denied|row-level security/i;

let db: PGlite;

const rows = async (userId: string, sql: string) =>
  (await asUser(db, userId, () => db.query(sql))).rows;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${carol}', 'c@x.test'),
      ('${root}', 'r@x.test'), ('${frank}', 'f@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${carol}';
    UPDATE public.profiles SET role = 'admin' WHERE id = '${root}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes)
      VALUES ('${carol}', '${alice}', 'accepted', '{training,body_metrics,health_samples}');
    INSERT INTO public.programs (id, user_id, created_by, name) VALUES ('${id(200)}', '${alice}', '${alice}', 'A');
    INSERT INTO public.exercises (id, slug, category, is_public, created_by)
      VALUES ('${id(100)}', 'alice-knee-rehab', 'mobility', false, '${alice}'),
             ('${id(101)}', 'squat', 'strength', true, NULL);
    INSERT INTO public.exercise_translations (exercise_id, locale, name, cues)
      VALUES ('${id(100)}', 'en', 'Knee surgery rehab', 'after ACL');
    INSERT INTO public.bars (id, user_id, name, weight_kg) VALUES ('${id(110)}', '${alice}', 'Alice bar', 22);
    INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ('${alice}', '2026-11-04', 80);
    INSERT INTO public.food_logs (user_id, logged_on, meal, name, grams, kcal) VALUES ('${alice}', '2026-11-04', 'lunch', 'Test food', 100, 100);
    INSERT INTO public.health_samples (user_id, type, value, unit, start_at, source, external_id)
      VALUES ('${alice}', 'hr', 55, 'bpm', now(), 'apple_health', 'h1');
  `);
});

afterAll(async () => {
  await db.close();
});

describe("finding 1: a demoted coach keeps access", () => {
  it("loses every read and write once the role is no longer coach", async () => {
    expect(await rows(carol, "SELECT id FROM public.programs")).toHaveLength(1);
    await asUser(db, root, () => db.exec(`SELECT app.set_role('${carol}', 'user')`));
    expect(await rows(carol, "SELECT id FROM public.programs")).toHaveLength(0);
    expect(await rows(carol, "SELECT id FROM public.body_metrics")).toHaveLength(0);
    const links = await db.query("SELECT id FROM public.coach_clients WHERE coach_id = $1", [carol]);
    expect(links.rows).toHaveLength(0);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${carol}'`);
  });
});

describe("finding 2: the admin reads private user content", () => {
  it("does not see private exercises or their translations", async () => {
    const slugs = (await rows(root, "SELECT slug FROM public.exercises")).map((r) => (r as { slug: string }).slug);
    expect(slugs).not.toContain("alice-knee-rehab");
    const names = (await rows(root, "SELECT name FROM public.exercise_translations")).map(
      (r) => (r as { name: string }).name,
    );
    expect(names).not.toContain("Knee surgery rehab");
  });
});

describe("finding 3: slugs leak existence and can be squatted", () => {
  it("lets another person use the same private slug without an error", async () => {
    await asUser(db, bob, () =>
      db.exec(`INSERT INTO public.exercises (slug, category, created_by) VALUES ('alice-knee-rehab', 'mobility', '${bob}')`),
    );
  });

  it("does not let a private slug block a public one", async () => {
    await asUser(db, bob, () =>
      db.exec(`INSERT INTO public.exercises (slug, category, created_by) VALUES ('same-slug-test', 'strength', '${bob}')`),
    );
    await asUser(db, root, () =>
      db.exec(`INSERT INTO public.exercises (slug, category, is_public) VALUES ('same-slug-test', 'strength', true)`),
    );
  });
});

describe("finding 4: foreign keys ignore row level security", () => {
  it("rejects a prescription that points to a private exercise of someone else", async () => {
    await db.exec(`
      INSERT INTO public.program_weeks (id, program_id, week_number) VALUES ('${id(210)}', '${id(200)}', 1);
      INSERT INTO public.workouts (id, program_week_id, weekday, title) VALUES ('${id(211)}', '${id(210)}', 1, 'W');
      INSERT INTO public.workout_sections (id, workout_id, position, label, kind) VALUES ('${id(212)}', '${id(211)}', 1, 'A', 'strength');
    `);
    await expect(
      asUser(db, alice, () =>
        db.exec(`INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ('${id(212)}', '${id(100)}', 1)`),
      ),
    ).resolves.toBeDefined(); // own exercise is fine

    await db.exec(`INSERT INTO public.programs (id, user_id, created_by, name) VALUES ('${id(201)}', '${bob}', '${bob}', 'B')`);
    await db.exec(`
      INSERT INTO public.program_weeks (id, program_id, week_number) VALUES ('${id(220)}', '${id(201)}', 1);
      INSERT INTO public.workouts (id, program_week_id, weekday, title) VALUES ('${id(221)}', '${id(220)}', 1, 'W');
      INSERT INTO public.workout_sections (id, workout_id, position, label, kind) VALUES ('${id(222)}', '${id(221)}', 1, 'A', 'strength');
    `);
    await expect(
      asUser(db, bob, () =>
        db.exec(`INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ('${id(222)}', '${id(100)}', 1)`),
      ),
    ).rejects.toThrow(denied);
  });

  it("rejects set logs, bars and goals that reference rows of someone else", async () => {
    await db.exec(`INSERT INTO public.workout_logs (id, user_id, performed_on) VALUES ('${id(230)}', '${bob}', '2026-11-04')`);
    await expect(
      asUser(db, bob, () =>
        db.exec(`INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number) VALUES ('${id(230)}', '${id(100)}', 1)`),
      ),
    ).rejects.toThrow(denied);
    await expect(
      asUser(db, bob, () =>
        db.exec(
          `INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, bar_id) VALUES ('${id(230)}', '${id(101)}', 1, '${id(110)}')`,
        ),
      ),
    ).rejects.toThrow(denied);
    await expect(
      asUser(db, bob, () =>
        db.exec(
          `INSERT INTO public.goals (user_id, program_id, metric, target, unit) VALUES ('${bob}', '${id(200)}', 'squat', 100, 'kg')`,
        ),
      ),
    ).rejects.toThrow(denied);
    await expect(
      asUser(db, bob, () =>
        db.exec(`INSERT INTO public.workout_logs (user_id, workout_id, performed_on) VALUES ('${bob}', '${id(211)}', (timezone('UTC', now()))::date)`),
      ),
    ).rejects.toThrow(denied);
  });

  it("rejects a phase that belongs to another program", async () => {
    await db.exec(`INSERT INTO public.program_phases (id, program_id, name, kind, first_week, last_week) VALUES ('${id(240)}', '${id(200)}', 'P', 'strength', 1, 4)`);
    await expect(
      asUser(db, bob, () =>
        db.exec(`INSERT INTO public.program_weeks (program_id, phase_id, week_number) VALUES ('${id(201)}', '${id(240)}', 2)`),
      ),
    ).rejects.toThrow(denied);
  });
});

describe("finding 5: account deletion leaves data behind or destroys client data", () => {
  it("removes private exercises and their translations with the account", async () => {
    await db.exec(`DELETE FROM auth.users WHERE id = '${alice}'`);
    const left = await db.query("SELECT id FROM public.exercises WHERE id = $1", [id(100)]);
    expect(left.rows).toHaveLength(0);
    const translations = await db.query("SELECT 1 FROM public.exercise_translations WHERE exercise_id = $1", [id(100)]);
    expect(translations.rows).toHaveLength(0);
  });

  it("keeps the programs a coach built for clients when the coach is deleted", async () => {
    await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${carol}', '${frank}', 'accepted', '{training}')`);
    await asUser(db, carol, () =>
      db.exec(`INSERT INTO public.programs (id, user_id, created_by, name, origin) VALUES ('${id(250)}', '${frank}', '${carol}', 'Coach block', 'coach')`),
    );
    await db.exec(`DELETE FROM auth.users WHERE id = '${carol}'`);
    const kept = await db.query("SELECT id FROM public.programs WHERE id = $1", [id(250)]);
    expect(kept.rows).toHaveLength(1);
  });
});

describe("finding 6: helper functions are over exposed", () => {
  it("only authenticated can run the helpers, and never the trigger functions", async () => {
    const check = async (role: string, fn: string) =>
      (await db.query<{ ok: boolean }>(`SELECT has_function_privilege('${role}', '${fn}', 'EXECUTE') AS ok`)).rows[0]?.ok;
    expect(await check("anon", "app.set_role(uuid, public.role)")).toBe(false);
    expect(await check("anon", "app.is_admin()")).toBe(false);
    expect(await check("authenticated", "app.handle_new_user()")).toBe(false);
    expect(await check("authenticated", "app.enforce_rls()")).toBe(false);
    expect(await check("authenticated", "app.is_admin()")).toBe(true);
  });

  it("does not reveal who owns a program or log to a stranger", async () => {
    await db.exec(`INSERT INTO public.programs (id, user_id, created_by, name) VALUES ('${id(260)}', '${frank}', '${frank}', 'F')`);
    const leak = await rows(bob, `SELECT app.program_user('${id(260)}') AS owner`);
    expect((leak[0] as { owner: string | null }).owner).toBeNull();
  });
});

describe("finding 7: provenance fields are forgeable", () => {
  it("does not let a person mark their own nutrition target as coach made", async () => {
    await expect(
      asUser(db, frank, () =>
        db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, kcal, source) VALUES ('${frank}', '2030-11-01', 2000, 'coach')`),
      ),
      // Since migration 0038 the value does not exist in the enum nutrition_target_source (manual, import), so it cannot be written at all
    ).rejects.toThrow(/invalid input value for enum nutrition_target_source: "coach"/);
  });

  it("does not let a person create a program that claims to come from a coach", async () => {
    await expect(
      asUser(db, frank, () =>
        db.exec(`INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ('${frank}', '${frank}', 'X', 'coach')`),
      ),
    ).rejects.toThrow(denied);
  });
});

describe("finding 8: a link with no scope exposes the profile", () => {
  it("shows the profile only when the link carries at least one scope", async () => {
    const dan = id(6);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${dan}', 'd@x.test')`);
    await db.exec(`INSERT INTO public.profiles (id) VALUES ('${dan}') ON CONFLICT DO NOTHING`);
    const erin = id(7);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${erin}', 'e@x.test')`);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${erin}'`);
    await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${erin}', '${dan}', 'accepted', '{}')`);
    expect(await rows(erin, `SELECT id FROM public.profiles WHERE id = '${dan}'`)).toHaveLength(0);
  });
});

describe("finding 9: role changes have no safeguards", () => {
  it("rejects self demotion, unknown targets and removing the last admin", async () => {
    await expect(asUser(db, root, () => db.exec(`SELECT app.set_role('${root}', 'user')`))).rejects.toThrow();
    await expect(asUser(db, root, () => db.exec(`SELECT app.set_role('${id(999)}', 'user')`))).rejects.toThrow();
  });
});
