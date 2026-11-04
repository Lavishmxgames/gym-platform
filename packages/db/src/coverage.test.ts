import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Extra coverage: every consent scope, link states on write paths, column grants,
// anonymous writes, schema isolation and account deletion of a coach.

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const client = id(1); // allows everything to coachAll, nothing to coachNone
const coachAll = id(2);
const coachNone = id(3);
const coachPending = id(4);
const coachRevoked = id(5);
const other = id(6);

const denied = /permission denied|row-level security/i;

let db: PGlite;
const rows = async (userId: string, sql: string) => (await asUser(db, userId, () => db.query(sql))).rows;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${client}', 'c@x.test'), ('${coachAll}', 'a@x.test'), ('${coachNone}', 'n@x.test'),
      ('${coachPending}', 'p@x.test'), ('${coachRevoked}', 'r@x.test'), ('${other}', 'o@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id IN ('${coachAll}', '${coachNone}', '${coachPending}', '${coachRevoked}');
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES
      ('${coachAll}', '${client}', 'accepted', '{training,nutrition,body_metrics,health_samples}'),
      ('${coachNone}', '${client}', 'accepted', '{training}'),
      ('${coachPending}', '${client}', 'pending', '{training,nutrition,body_metrics,health_samples}'),
      ('${coachRevoked}', '${client}', 'revoked', '{training,nutrition,body_metrics,health_samples}');
    INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ('${client}', '2026-11-04', 80);
    INSERT INTO public.food_logs (user_id, logged_on, meal, grams, kcal) VALUES ('${client}', '2026-11-04', 'lunch', 100, 100);
    INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ('${client}', '2026-11-01', 2500);
    INSERT INTO public.health_samples (user_id, type, value, unit, start_at, source, external_id)
      VALUES ('${client}', 'hr', 55, 'bpm', now(), 'apple_health', 'h1');
    INSERT INTO public.workout_logs (user_id, performed_on) VALUES ('${client}', '2026-11-04');
  `);
});

afterAll(async () => {
  await db.close();
});

describe("each consent scope", () => {
  it("lets a coach read exactly the scopes that were granted", async () => {
    for (const table of ["body_metrics", "food_logs", "nutrition_targets", "health_samples", "workout_logs"]) {
      expect((await rows(coachAll, `SELECT id FROM public.${table}`)).length, table).toBe(1);
    }
    expect((await rows(coachNone, "SELECT id FROM public.workout_logs")).length).toBe(1);
    for (const table of ["body_metrics", "food_logs", "nutrition_targets", "health_samples"]) {
      expect((await rows(coachNone, `SELECT id FROM public.${table}`)).length, table).toBe(0);
    }
  });

  it("gives no access at all to pending or revoked links", async () => {
    for (const coach of [coachPending, coachRevoked]) {
      for (const table of ["body_metrics", "food_logs", "nutrition_targets", "health_samples", "workout_logs", "profiles"]) {
        const found = await rows(coach, `SELECT id FROM public.${table} WHERE ${table === "profiles" ? "id" : "user_id"} = '${client}'`);
        expect(found.length, `${coach} ${table}`).toBe(0);
      }
    }
  });

  it("lets a coach set nutrition targets only with the nutrition scope, and only as a coach", async () => {
    await asUser(db, coachAll, () =>
      db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, kcal, source) VALUES ('${client}', '2026-11-10', 2300, 'coach')`),
    );
    for (const coach of [coachNone, coachPending, coachRevoked]) {
      await expect(
        asUser(db, coach, () =>
          db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, kcal, source) VALUES ('${client}', '2026-11-11', 1, 'coach')`),
        ),
      ).rejects.toThrow(denied);
    }
    await expect(
      asUser(db, coachAll, () =>
        db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, kcal, source) VALUES ('${client}', '2026-11-12', 1, 'manual')`),
      ),
    ).rejects.toThrow(denied);
  });

  it("does not let a coach write body, food or health data of a client", async () => {
    await expect(
      asUser(db, coachAll, () =>
        db.exec(`INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ('${client}', '2026-11-05', 1)`),
      ),
    ).rejects.toThrow(denied);
    const changed = await asUser(db, coachAll, () =>
      db.query(`UPDATE public.food_logs SET kcal = 1 WHERE user_id = '${client}' RETURNING id`),
    );
    expect(changed.rows).toHaveLength(0);
  });

  it("does not let a coach with only the training scope create programs for health scopes", async () => {
    await asUser(db, coachNone, () =>
      db.exec(`INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ('${client}', '${coachNone}', 'Ok', 'coach')`),
    );
    for (const coach of [coachPending, coachRevoked]) {
      await expect(
        asUser(db, coach, () =>
          db.exec(`INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ('${client}', '${coach}', 'No', 'coach')`),
        ),
      ).rejects.toThrow(denied);
    }
  });
});

describe("column grants on coach links", () => {
  it("does not let a coach touch the status or the scopes of their own link", async () => {
    // Only the client may update the link, so the coach matches no row
    const result = await asUser(db, coachPending, () =>
      db.query(`UPDATE public.coach_clients SET status = 'accepted' WHERE coach_id = '${coachPending}' RETURNING id`),
    );
    expect(result.rows).toHaveLength(0);
    const status = await db.query<{ status: string }>(
      `SELECT status FROM public.coach_clients WHERE coach_id = '${coachPending}'`,
    );
    expect(status.rows[0]?.status).toBe("pending");
  });

  it("does not let anyone change who the link connects", async () => {
    await expect(
      asUser(db, client, () => db.exec(`UPDATE public.coach_clients SET coach_id = '${other}' WHERE client_id = '${client}'`)),
    ).rejects.toThrow(denied);
    await expect(
      asUser(db, client, () => db.exec(`UPDATE public.coach_clients SET client_id = '${other}' WHERE client_id = '${client}'`)),
    ).rejects.toThrow(denied);
  });

  it("does not let a coach insert a link that is already accepted", async () => {
    await expect(
      asUser(db, coachNone, () =>
        db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coachNone}', '${other}', 'accepted', '{training}')`),
      ),
    ).rejects.toThrow(denied);
  });
});

describe("anonymous visitors and the helper schema", () => {
  it("cannot write anything", async () => {
    for (const sql of [
      "INSERT INTO public.exercises (slug, category, is_public) VALUES ('x', 'core', true)",
      `UPDATE public.profiles SET display_name = 'x' WHERE id = '${client}'`,
      "DELETE FROM public.workout_logs",
    ]) {
      await expect(asUser(db, null, () => db.exec(sql), "anon")).rejects.toThrow(/permission denied/i);
    }
  });

  it("cannot use or even see the helper schema", async () => {
    await expect(asUser(db, null, () => db.query("SELECT app.is_admin()"), "anon")).rejects.toThrow(/permission denied/i);
    await expect(
      asUser(db, null, () => db.query(`SELECT app.set_role('${client}', 'admin')`), "anon"),
    ).rejects.toThrow(/permission denied/i);
  });

  it("does not let a signed in person call the trigger functions", async () => {
    await expect(asUser(db, client, () => db.query("SELECT app.enforce_rls()"))).rejects.toThrow(/permission denied|trigger/i);
  });
});

describe("helpers that Supabase adds in public", () => {
  const canRun = async (database: PGlite, role: string) =>
    (
      await database.query<{ ok: boolean }>(
        `SELECT has_function_privilege('${role}', 'public.rls_auto_enable()', 'EXECUTE') AS ok`,
      )
    ).rows[0]?.ok;

  it("starts open to anonymous visitors, which is the problem found on the real project", async () => {
    const bare = await createTestDb({ migrate: false });
    expect(await canRun(bare, "anon")).toBe(true);
    await bare.close();
  });

  it("is closed to anon and authenticated after the migrations", async () => {
    expect(await canRun(db, "anon")).toBe(false);
    expect(await canRun(db, "authenticated")).toBe(false);
  });
});

describe("safety net", () => {
  it("also covers tables created with CREATE TABLE AS", async () => {
    await db.exec("CREATE TABLE public.copied AS SELECT 1 AS x");
    const result = await db.query<{ relrowsecurity: boolean }>(
      "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.copied'::regclass",
    );
    expect(result.rows[0]?.relrowsecurity).toBe(true);
  });
});

describe("coach account deletion", () => {
  it("works when a private exercise of the coach is used in a client program", async () => {
    const exerciseId = id(500);
    const programId = id(501);
    await asUser(db, coachAll, () =>
      db.exec(`INSERT INTO public.exercises (id, slug, category, created_by) VALUES ('${exerciseId}', 'coach-move', 'core', '${coachAll}')`),
    );
    await asUser(db, coachAll, () =>
      db.exec(`INSERT INTO public.programs (id, user_id, created_by, name, origin) VALUES ('${programId}', '${client}', '${coachAll}', 'Plan', 'coach')`),
    );
    await asUser(db, coachAll, () => db.exec(`INSERT INTO public.program_weeks (id, program_id, week_number) VALUES ('${id(502)}', '${programId}', 1)`));
    await asUser(db, coachAll, () => db.exec(`INSERT INTO public.workouts (id, program_week_id, weekday, title) VALUES ('${id(503)}', '${id(502)}', 1, 'W')`));
    await asUser(db, coachAll, () =>
      db.exec(`INSERT INTO public.workout_sections (id, workout_id, position, label, kind) VALUES ('${id(504)}', '${id(503)}', 1, 'A', 'core')`),
    );
    await asUser(db, coachAll, () =>
      db.exec(`INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ('${id(504)}', '${exerciseId}', 1)`),
    );

    await db.exec(`DELETE FROM auth.users WHERE id = '${coachAll}'`);

    const program = await db.query("SELECT id, created_by FROM public.programs WHERE id = $1", [programId]);
    expect(program.rows).toEqual([{ id: programId, created_by: null }]);
    const lines = await db.query("SELECT id FROM public.workout_exercises WHERE section_id = $1", [id(504)]);
    expect(lines.rows).toHaveLength(0);
    const exercise = await db.query("SELECT id FROM public.exercises WHERE id = $1", [exerciseId]);
    expect(exercise.rows).toHaveLength(0);
  });

  it("removes the logs, sets and private exercises of a client in any order", async () => {
    const exerciseId = id(600);
    const logId = id(601);
    await asUser(db, other, () =>
      db.exec(`INSERT INTO public.exercises (id, slug, category, created_by) VALUES ('${exerciseId}', 'mine', 'core', '${other}')`),
    );
    await asUser(db, other, () => db.exec(`INSERT INTO public.workout_logs (id, user_id, performed_on) VALUES ('${logId}', '${other}', '2026-11-04')`));
    await asUser(db, other, () =>
      db.exec(`INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number) VALUES ('${logId}', '${exerciseId}', 1)`),
    );
    await db.exec(`DELETE FROM auth.users WHERE id = '${other}'`);
    for (const table of ["exercises", "workout_logs"]) {
      const left = await db.query(`SELECT 1 FROM public.${table} WHERE id IN ('${exerciseId}', '${logId}')`);
      expect(left.rows, table).toHaveLength(0);
    }
    const sets = await db.query("SELECT 1 FROM public.set_logs WHERE workout_log_id = $1", [logId]);
    expect(sets.rows).toHaveLength(0);
  });
});
