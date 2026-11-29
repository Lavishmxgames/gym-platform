import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const alice = id(1); // user, has a coach who may see training only
const bob = id(2); // user, coach request still pending
const carol = id(3); // coach of alice (training) and pending with bob
const dan = id(4); // coach without any link
const root = id(5); // admin

const exerciseSquat = id(100);
const exerciseAlicePrivate = id(101);
const barSystem = id(110);
const barAlice = id(111);
const programAlice = id(200);
const weekAlice = id(201);
const workoutAlice = id(202);
const sectionAlice = id(203);
const workoutLogAlice = id(210);
const workoutLogBob = id(211);

let db: PGlite;

const count = async (table: string): Promise<number> => {
  const result = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.${table}`);
  return result.rows[0]?.n ?? 0;
};

const permissionError = /permission denied|row-level security/i;

beforeAll(async () => {
  db = await createTestDb();

  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${alice}', 'alice@example.test'), ('${bob}', 'bob@example.test'),
      ('${carol}', 'carol@example.test'), ('${dan}', 'dan@example.test'),
      ('${root}', 'root@example.test');
    UPDATE public.profiles SET role = 'coach' WHERE id IN ('${carol}', '${dan}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${root}';

    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES
      ('${carol}', '${alice}', 'accepted', '{training}'),
      ('${carol}', '${bob}', 'pending', '{training,health_samples}');

    INSERT INTO public.bars (id, user_id, name, weight_kg) VALUES
      ('${barSystem}', NULL, 'Test system bar', 20),
      ('${barAlice}', '${alice}', 'My trap bar', 27.5);

    INSERT INTO public.exercises (id, slug, category, is_public, created_by) VALUES
      ('${exerciseSquat}', 'squat', 'strength', true, NULL),
      ('${exerciseAlicePrivate}', 'alice-special', 'strength', false, '${alice}');
    INSERT INTO public.exercise_translations (exercise_id, locale, name) VALUES
      ('${exerciseSquat}', 'en', 'Squat'), ('${exerciseSquat}', 'es', 'Sentadilla'),
      ('${exerciseAlicePrivate}', 'en', 'Alice special');

    INSERT INTO public.programs (id, user_id, created_by, name) VALUES
      ('${programAlice}', '${alice}', '${alice}', 'Alice block');
    INSERT INTO public.program_weeks (id, program_id, week_number) VALUES ('${weekAlice}', '${programAlice}', 1);
    INSERT INTO public.workouts (id, program_week_id, weekday, title) VALUES ('${workoutAlice}', '${weekAlice}', 1, 'Legs');
    INSERT INTO public.workout_sections (id, workout_id, position, label, kind) VALUES ('${sectionAlice}', '${workoutAlice}', 1, 'A', 'strength');
    INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, load_type, percent_1rm)
      VALUES ('${sectionAlice}', '${exerciseSquat}', 1, 5, 'percent_1rm', 85);

    INSERT INTO public.workout_logs (id, user_id, performed_on) VALUES
      ('${workoutLogAlice}', '${alice}', '2026-11-04'), ('${workoutLogBob}', '${bob}', '2026-11-04');
    INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg, bar_kg)
      VALUES ('${workoutLogAlice}', '${exerciseSquat}', 1, 5, 100, 20), ('${workoutLogBob}', '${exerciseSquat}', 1, 5, 60, 20);
    INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES
      ('${alice}', '2026-11-04', 80), ('${bob}', '2026-11-04', 90);
    INSERT INTO public.food_logs (user_id, logged_on, meal, name, grams, kcal) VALUES
      ('${alice}', '2026-11-04', 'lunch', 'Test food', 200, 300);
    INSERT INTO public.health_samples (user_id, type, value, unit, start_at, source, external_id) VALUES
      ('${alice}', 'resting_heart_rate', 55, 'bpm', now(), 'apple_health', 'a-1');
    INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ('${alice}', '2026-11-01', 2500);
  `);
});

afterAll(async () => {
  await db.close();
});

describe("new accounts", () => {
  it("get a profile with the user role", async () => {
    const result = await db.query<{ role: string }>(
      `SELECT role FROM public.profiles WHERE id = '${alice}'`,
    );
    expect(result.rows[0]?.role).toBe("user");
  });

  it("cannot become admin by editing their own profile", async () => {
    await expect(
      asUser(db, alice, () => db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${alice}'`)),
    ).rejects.toThrow(permissionError);
  });

  it("cannot create a profile by hand", async () => {
    await expect(
      asUser(db, alice, () =>
        db.exec(`INSERT INTO public.profiles (id, role) VALUES ('${id(99)}', 'admin')`),
      ),
    ).rejects.toThrow(permissionError);
  });

  it("only an admin can change a role", async () => {
    await expect(
      asUser(db, alice, () => db.exec(`SELECT app.set_role('${alice}', 'coach')`)),
    ).rejects.toThrow(/only an admin/);

    await asUser(db, root, () => db.exec(`SELECT app.set_role('${dan}', 'coach')`));
    const result = await db.query<{ role: string }>(`SELECT role FROM public.profiles WHERE id = '${dan}'`);
    expect(result.rows[0]?.role).toBe("coach");
  });
});

describe("anonymous visitors", () => {
  it("cannot read any table", async () => {
    for (const table of ["profiles", "workout_logs", "body_metrics", "exercises", "foods"]) {
      await expect(
        asUser(db, null, () => db.query(`SELECT * FROM public.${table}`), "anon"),
      ).rejects.toThrow(/permission denied/i);
    }
  });
});

describe("owners", () => {
  it("see only their own rows", async () => {
    const own = await asUser(db, alice, () => db.query("SELECT user_id FROM public.workout_logs"));
    expect(own.rows).toHaveLength(1);
    expect(own.rows[0]).toEqual({ user_id: alice });
  });

  it("cannot write rows for someone else", async () => {
    await expect(
      asUser(db, alice, () =>
        db.exec(`INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ('${bob}', '2026-11-05', 1)`),
      ),
    ).rejects.toThrow(permissionError);
  });

  it("cannot move their own row to someone else", async () => {
    await expect(
      asUser(db, alice, () =>
        db.exec(`UPDATE public.body_metrics SET user_id = '${bob}' WHERE user_id = '${alice}'`),
      ),
    ).rejects.toThrow(permissionError);
  });

  it("cannot change or delete rows of someone else", async () => {
    const updated = await asUser(db, alice, () =>
      db.query(`UPDATE public.body_metrics SET weight_kg = 1 WHERE user_id = '${bob}' RETURNING id`),
    );
    expect(updated.rows).toHaveLength(0);
    const deleted = await asUser(db, alice, () =>
      db.query(`DELETE FROM public.workout_logs WHERE user_id = '${bob}' RETURNING id`),
    );
    expect(deleted.rows).toHaveLength(0);
  });

  it("cannot add set logs to the workout of someone else", async () => {
    await expect(
      asUser(db, alice, () =>
        db.exec(
          `INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number) VALUES ('${workoutLogBob}', '${exerciseSquat}', 9)`,
        ),
      ),
    ).rejects.toThrow(permissionError);
  });

  it("cannot reassign the owner of a program", async () => {
    await expect(
      asUser(db, alice, () => db.exec(`UPDATE public.programs SET user_id = '${bob}' WHERE id = '${programAlice}'`)),
    ).rejects.toThrow(permissionError);
  });
});

describe("a coach with an accepted link", () => {
  it("reads the training data the client allowed", async () => {
    const logs = await asUser(db, carol, () => db.query("SELECT user_id FROM public.workout_logs"));
    expect(logs.rows).toEqual([{ user_id: alice }]);

    const sets = await asUser(db, carol, () => db.query("SELECT id FROM public.set_logs"));
    expect(sets.rows).toHaveLength(1);

    const program = await asUser(db, carol, () => db.query("SELECT id FROM public.programs"));
    expect(program.rows).toHaveLength(1);

    const week = await asUser(db, carol, () => db.query("SELECT id FROM public.workouts"));
    expect(week.rows).toHaveLength(1);
  });

  it("does not see scopes the client did not allow", async () => {
    for (const table of ["body_metrics", "food_logs", "health_samples", "nutrition_targets"]) {
      const result = await asUser(db, carol, () => db.query(`SELECT * FROM public.${table}`));
      expect(result.rows, table).toHaveLength(0);
    }
  });

  it("cannot read data of a client whose request is still pending", async () => {
    const result = await asUser(db, carol, () =>
      db.query(`SELECT * FROM public.body_metrics WHERE user_id = '${bob}'`),
    );
    expect(result.rows).toHaveLength(0);
  });

  it("cannot write the logs of a client", async () => {
    await expect(
      asUser(db, carol, () =>
        db.exec(`INSERT INTO public.workout_logs (user_id, performed_on) VALUES ('${alice}', (timezone('UTC', now()))::date)`),
      ),
    ).rejects.toThrow(permissionError);
    await expect(
      asUser(db, carol, () =>
        db.exec(
          `INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number) VALUES ('${workoutLogAlice}', '${exerciseSquat}', 9)`,
        ),
      ),
    ).rejects.toThrow(permissionError);
  });

  it("cannot accept a link or widen its scopes", async () => {
    const result = await asUser(db, carol, () =>
      db.query(`UPDATE public.coach_clients SET scopes = '{training,body_metrics,health_samples}' WHERE coach_id = '${carol}' RETURNING id`),
    );
    expect(result.rows).toHaveLength(0);
    await expect(
      asUser(db, carol, () =>
        db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status) VALUES ('${carol}', '${dan}', 'accepted')`),
      ),
    ).rejects.toThrow(permissionError);
  });

  it("creates and edits a program for the client", async () => {
    const programId = id(300);
    await asUser(db, carol, () =>
      db.exec(
        `INSERT INTO public.programs (id, user_id, created_by, name, origin) VALUES ('${programId}', '${alice}', '${carol}', 'Coach block', 'coach')`,
      ),
    );
    await asUser(db, carol, () =>
      db.exec(`INSERT INTO public.program_weeks (program_id, week_number) VALUES ('${programId}', 1)`),
    );
    await asUser(db, carol, () =>
      db.exec(`UPDATE public.programs SET goal = 'Strength' WHERE id = '${programId}'`),
    );
    const seenByAlice = await asUser(db, alice, () =>
      db.query(`SELECT id FROM public.program_weeks WHERE program_id = '${programId}'`),
    );
    expect(seenByAlice.rows).toHaveLength(1);
  });

  it("cannot edit the own program of a client, only the ones the coach created", async () => {
    const result = await asUser(db, carol, () =>
      db.query(`UPDATE public.programs SET name = 'Hacked' WHERE id = '${programAlice}' RETURNING id`),
    );
    expect(result.rows).toHaveLength(0);
    await expect(
      asUser(db, carol, () =>
        db.exec(`INSERT INTO public.program_weeks (program_id, week_number) VALUES ('${programAlice}', 9)`),
      ),
    ).rejects.toThrow(permissionError);
  });

  it("cannot create a program for a client without a link", async () => {
    await expect(
      asUser(db, carol, () =>
        db.exec(`INSERT INTO public.programs (user_id, created_by, name) VALUES ('${bob}', '${carol}', 'Nope')`),
      ),
    ).rejects.toThrow(permissionError);
  });

  it("loses access as soon as the client revokes", async () => {
    await asUser(db, alice, () =>
      db.exec(`UPDATE public.coach_clients SET status = 'revoked' WHERE client_id = '${alice}'`),
    );
    const logs = await asUser(db, carol, () => db.query("SELECT id FROM public.workout_logs"));
    expect(logs.rows).toHaveLength(0);
    const profile = await asUser(db, carol, () =>
      db.query(`SELECT id FROM public.profiles WHERE id = '${alice}'`),
    );
    expect(profile.rows).toHaveLength(0);

    await asUser(db, alice, () =>
      db.exec(`UPDATE public.coach_clients SET status = 'accepted' WHERE client_id = '${alice}'`),
    );
  });
});

describe("people without a link", () => {
  it("cannot read other people through a coach role", async () => {
    for (const table of ["workout_logs", "set_logs", "programs", "body_metrics", "food_logs", "health_samples"]) {
      const result = await asUser(db, dan, () => db.query(`SELECT * FROM public.${table}`));
      expect(result.rows, table).toHaveLength(0);
    }
  });

  it("cannot ask to be the coach of someone when not a coach", async () => {
    await expect(
      asUser(db, bob, () =>
        db.exec(`INSERT INTO public.coach_clients (coach_id, client_id) VALUES ('${bob}', '${alice}')`),
      ),
    ).rejects.toThrow(permissionError);
  });

  it("cannot ask to be their own client", async () => {
    await expect(
      asUser(db, dan, () =>
        db.exec(`INSERT INTO public.coach_clients (coach_id, client_id) VALUES ('${dan}', '${dan}')`),
      ),
    ).rejects.toThrow(permissionError);
  });
});

describe("admins", () => {
  it("cannot read personal health or training data", async () => {
    for (const table of [
      "profiles_other",
      "workout_logs",
      "set_logs",
      "programs",
      "body_metrics",
      "food_logs",
      "health_samples",
      "nutrition_targets",
    ]) {
      const source = table === "profiles_other" ? `public.profiles WHERE id <> '${root}'` : `public.${table}`;
      const result = await asUser(db, root, () => db.query(`SELECT * FROM ${source}`));
      expect(result.rows, table).toHaveLength(0);
    }
  });

  it("can see coach links and manage the public library", async () => {
    const links = await asUser(db, root, () => db.query("SELECT id FROM public.coach_clients"));
    expect(links.rows.length).toBeGreaterThan(0);

    await asUser(db, root, () =>
      db.exec(`INSERT INTO public.exercises (slug, category, is_public) VALUES ('admin-added-exercise', 'strength', true)`),
    );
  });
});

describe("library", () => {
  it("shows public exercises and your own, hides the private ones of others", async () => {
    const bobSees = await asUser(db, bob, () => db.query("SELECT slug FROM public.exercises ORDER BY slug"));
    expect(bobSees.rows.map((r) => (r as { slug: string }).slug)).not.toContain("alice-special");
    expect(bobSees.rows.map((r) => (r as { slug: string }).slug)).toContain("squat");

    const aliceSees = await asUser(db, alice, () => db.query("SELECT slug FROM public.exercises"));
    expect(aliceSees.rows.map((r) => (r as { slug: string }).slug)).toContain("alice-special");

    const names = await asUser(db, bob, () => db.query("SELECT name FROM public.exercise_translations"));
    expect(names.rows.map((r) => (r as { name: string }).name)).not.toContain("Alice special");
  });

  it("does not let people publish exercises or edit public ones", async () => {
    await expect(
      asUser(db, alice, () =>
        db.exec(`INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ('mine', 'core', true, '${alice}')`),
      ),
    ).rejects.toThrow(permissionError);

    const result = await asUser(db, alice, () =>
      db.query(`UPDATE public.exercises SET slug = 'hacked' WHERE id = '${exerciseSquat}' RETURNING id`),
    );
    expect(result.rows).toHaveLength(0);
  });

  it("shares system bars and keeps custom bars private", async () => {
    const names = async (userId: string) =>
      (await asUser(db, userId, () => db.query("SELECT name FROM public.bars"))).rows.map((r) => (r as { name: string }).name);

    // Everyone sees the system bars, the seeded ones and the one of this test, the custom bar only its owner
    expect(await names(alice)).toEqual(expect.arrayContaining(["Test system bar", "Olympic bar", "My trap bar"]));
    const bobSees = await names(bob);
    expect(bobSees).toEqual(expect.arrayContaining(["Test system bar", "Olympic bar"]));
    expect(bobSees).not.toContain("My trap bar");

    const edit = await asUser(db, bob, () =>
      db.query(`UPDATE public.bars SET weight_kg = 1 WHERE id = '${barSystem}' RETURNING id`),
    );
    expect(edit.rows).toHaveLength(0);
  });

  it("lets people define their own bar weight", async () => {
    await asUser(db, bob, () =>
      db.exec(`INSERT INTO public.bars (user_id, name, weight_kg) VALUES ('${bob}', 'Gym trap bar', 25)`),
    );
    const mine = await asUser(db, bob, () => db.query("SELECT weight_kg FROM public.bars WHERE user_id IS NOT NULL"));
    expect(mine.rows).toHaveLength(1);
    await expect(
      asUser(db, bob, () => db.exec(`INSERT INTO public.bars (user_id, name, weight_kg) VALUES ('${alice}', 'Spoof', 1)`)),
    ).rejects.toThrow(permissionError);
  });
});

describe("safety net", () => {
  it("enables row level security on any table created later", async () => {
    await db.exec("CREATE TABLE public.forgotten (id int)");
    const result = await db.query<{ relrowsecurity: boolean }>(
      "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.forgotten'::regclass",
    );
    expect(result.rows[0]?.relrowsecurity).toBe(true);
  });

  it("does not grant new tables to the API roles", async () => {
    await expect(
      asUser(db, alice, () => db.query("SELECT * FROM public.forgotten")),
    ).rejects.toThrow(/permission denied/i);
  });

  it("has row level security on every table of the schema", async () => {
    const result = await db.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`,
    );
    expect(result.rows).toEqual([]);
  });
});

describe("account deletion", () => {
  it("removes every row of the person", async () => {
    const erin = id(50);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${erin}', 'erin@example.test')`);
    await db.exec(`
      INSERT INTO public.workout_logs (id, user_id, performed_on) VALUES ('${id(51)}', '${erin}', '2026-11-04');
      INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number) VALUES ('${id(51)}', '${exerciseSquat}', 1);
      INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) VALUES ('${erin}', '2026-11-04', 70);
      INSERT INTO public.food_logs (user_id, logged_on, meal, name, grams, kcal) VALUES ('${erin}', '2026-11-04', 'lunch', 'Test food', 100, 100);
      INSERT INTO public.health_samples (user_id, type, value, unit, start_at, source, external_id)
        VALUES ('${erin}', 'steps', 1, 'count', now(), 'apple_health', 'e-1');
      INSERT INTO public.programs (user_id, created_by, name) VALUES ('${erin}', '${erin}', 'Erin block');
    `);
    const before = await count("workout_logs");

    await db.exec(`DELETE FROM auth.users WHERE id = '${erin}'`);

    for (const table of ["profiles", "workout_logs", "body_metrics", "food_logs", "health_samples", "programs"]) {
      const result = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM public.${table} WHERE ${table === "profiles" ? "id" : "user_id"} = '${erin}'`,
      );
      expect(result.rows[0]?.n, table).toBe(0);
    }
    const orphanSets = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.set_logs WHERE workout_log_id = '${id(51)}'`,
    );
    expect(orphanSets.rows[0]?.n).toBe(0);
    expect(await count("workout_logs")).toBe(before - 1);
  });
});
