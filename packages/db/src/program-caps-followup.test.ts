import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Follow up of the review of the program caps, migration 0021 (issue 70): caps on every level, total lines and phases,
// parents that cannot move, the message that tells a limit from a bad value, the size of the plan, and the shape of
// create_program that PostgREST needs.

const id = (n: number) => `00000000-0000-4000-d000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const carol = id(3);
const coach = id(4);
const client = id(5);
const dave = id(6);
const limit = /limit_reached: too many/;

let db: PGlite;
let exercise = "";

// These tests fill the caps with many calls of one person: the write rate limit (0050) is not what they check, so the counter starts empty each call
const q = async <T extends object>(userId: string, sql: string, params: unknown[] = []) => {
  await db.exec("DELETE FROM public.write_throttle");
  return asUser(db, userId, () => db.query<T>(sql, params));
};

const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0]!.id;

/** The error a statement raises, so the code and the message can both be read */
const failure = async (run: () => Promise<unknown>) => (await run().then(() => null, (e: unknown) => e)) as (Error & { code?: string }) | null;

async function program(owner: string) {
  return one("INSERT INTO public.programs (user_id, created_by, origin, name) VALUES ($1, $1, 'manual', 'p') RETURNING id", [owner]);
}
async function week(programId: string, number = 1) {
  return one("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, $2) RETURNING id", [programId, number]);
}
async function workout(weekId: string) {
  return one("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [weekId]);
}
async function section(workoutId: string, position = 1) {
  return one("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, $2, 'l', 'strength') RETURNING id", [workoutId, position]);
}

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(
    `INSERT INTO auth.users (id, email) VALUES ${[alice, bob, carol, coach, client, dave].map((u, i) => `('${u}', 'u${i}@x.test')`).join(", ")}`,
  );
  exercise = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE is_public LIMIT 1")).rows[0]!.id;
});

afterAll(async () => {
  await db.close();
});

describe("caps on sessions, sections and lines", () => {
  it("allow 14 sessions in a week and refuse the 15th with the limit message", async () => {
    const w = await week(await program(alice));
    for (let i = 0; i < 14; i++) await q(alice, "INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't')", [w]);
    const error = await failure(() => q(alice, "INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't')", [w]));
    expect(error?.message).toMatch(limit);
    expect(error?.code).toBe("23514");
  });

  it("allow 12 sections in a session and refuse the 13th", async () => {
    const wo = await workout(await week(await program(alice)));
    for (let i = 1; i <= 12; i++) await q(alice, "INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, $2, 'l', 'strength')", [wo, i]);
    const error = await failure(() => q(alice, "INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 13, 'l', 'strength')", [wo]));
    expect(error?.message).toMatch(limit);
    expect(error?.code).toBe("23514");
  });

  it("allow 30 lines in a section and refuse the 31st", async () => {
    const s = await section(await workout(await week(await program(alice))));
    for (let i = 1; i <= 30; i++) {
      await q(alice, "INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ($1, $2, $3)", [s, exercise, i]);
    }
    const error = await failure(() => q(alice, "INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ($1, $2, 31)", [s, exercise]));
    expect(error?.message).toMatch(limit);
    expect(error?.code).toBe("23514");
  });

  it("allow 60 phases in a program and refuse the 61st", async () => {
    const p = await program(bob);
    for (let i = 1; i <= 60; i++) await q(bob, "INSERT INTO public.program_phases (program_id, name, kind, first_week, last_week) VALUES ($1, 'f', 'strength', $2, $2)", [p, i]);
    const error = await failure(() => q(bob, "INSERT INTO public.program_phases (program_id, name, kind, first_week, last_week) VALUES ($1, 'f', 'strength', 1, 1)", [p]));
    expect(error?.message).toMatch(limit);
    expect(error?.code).toBe("23514");
  });
});

describe("the total of lines in one program", () => {
  it("is 3000: the 3001st line is refused even when its section and week have room", async () => {
    const p = await program(carol);
    const w1 = await week(p, 1);
    const w2 = await week(p, 2);
    // 9 sessions with 12 sections each, 30 lines in the first 100 sections: exactly 3000 lines. The row triggers are
    // skipped for this bulk load only, every later insert goes through them as the person
    await db.exec("SET session_replication_role = replica");
    try {
      await db.query(
        "INSERT INTO public.workouts (program_week_id, weekday, title) SELECT CASE WHEN n <= 7 THEN $1::uuid ELSE $2::uuid END, 1, 't' FROM generate_series(1, 9) n",
        [w1, w2],
      );
      await db.exec(
        "INSERT INTO public.workout_sections (workout_id, position, label, kind) SELECT w.id, p, 'l', 'strength' FROM public.workouts w, generate_series(1, 12) p WHERE w.program_week_id IN (SELECT id FROM public.program_weeks WHERE program_id = '" + p + "')",
      );
      await db.query(
        `INSERT INTO public.workout_exercises (section_id, exercise_id, position)
         SELECT s.id, $2::uuid, n FROM (
           SELECT s.id, row_number() OVER (ORDER BY s.id) AS r FROM public.workout_sections s JOIN public.workouts w ON w.id = s.workout_id
            JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1 ORDER BY s.id LIMIT 100
         ) s, generate_series(1, 30) n`,
        [p, exercise],
      );
    } finally {
      await db.exec("SET session_replication_role = origin");
    }
    const total = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1",
      [p],
    );
    expect(total.rows[0]!.n).toBe(3000);
    const empty = await one(
      "SELECT s.id FROM public.workout_sections s JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1 AND NOT EXISTS (SELECT 1 FROM public.workout_exercises e WHERE e.section_id = s.id) LIMIT 1",
      [p],
    );
    const error = await failure(() => q(carol, "INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ($1, $2, 1)", [empty, exercise]));
    expect(error?.message).toMatch(/limit_reached: too many lines in the program/);
    expect(error?.code).toBe("23514");

    // One line less and exactly one more fits: the cap is 3000, not 2999
    await db.query("DELETE FROM public.workout_exercises WHERE id = (SELECT id FROM public.workout_exercises e WHERE e.section_id <> $1 AND e.section_id IN (SELECT s.id FROM public.workout_sections s JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $2) LIMIT 1)", [empty, p]);
    await expect(q(carol, "INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ($1, $2, 1)", [empty, exercise])).resolves.toBeDefined();
    await expect(q(carol, "INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ($1, $2, 2)", [empty, exercise])).rejects.toThrow(/too many lines/);
  }, 60_000);

  it("does not count the lines of another program", async () => {
    const s = await section(await workout(await week(await program(alice))));
    await expect(q(alice, "INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ($1, $2, 1)", [s, exercise])).resolves.toBeDefined();
  });
});

describe("the parent of a row", () => {
  it("cannot change: moving a row cannot skip a cap", async () => {
    const p1 = await program(dave);
    const p2 = await program(dave);
    const w1 = await week(p1);
    const w2 = await week(p2);
    const wo1 = await workout(w1);
    const wo2 = await workout(w2);
    const s1 = await section(wo1);
    const s2 = await section(wo2);
    const ph = await one("INSERT INTO public.program_phases (program_id, name, kind, first_week, last_week) VALUES ($1, 'f', 'strength', 1, 1) RETURNING id", [p1]);
    const line = await one("INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ($1, $2, 1) RETURNING id", [s1, exercise]);
    const moves: [string, string, string, string][] = [
      ["program_phases", "program_id", ph, p2],
      ["program_weeks", "program_id", w1, p2],
      ["workouts", "program_week_id", wo1, w2],
      ["workout_sections", "workout_id", s1, wo2],
      ["workout_exercises", "section_id", line, s2],
    ];
    for (const [table, column, row, target] of moves) {
      const error = await failure(() => q(dave, `UPDATE public.${table} SET ${column} = $1 WHERE id = $2`, [target, row]));
      expect(error?.message, table).toMatch(/cannot move to another parent/);
      expect(error?.code, table).toBe("42501");
    }
  });

  it("does not get in the way of other updates, nor of setting the same parent", async () => {
    const p = await program(dave);
    const w = await week(p);
    const wo = await workout(w);
    await expect(q(dave, "UPDATE public.workouts SET title = 'new' WHERE id = $1", [wo])).resolves.toBeDefined();
    await expect(q(dave, "UPDATE public.workouts SET program_week_id = $1, title = 'same' WHERE id = $2", [w, wo])).resolves.toBeDefined();
    await expect(q(dave, "UPDATE public.program_weeks SET notes = 'n' WHERE id = $1", [w])).resolves.toBeDefined();
  });
});

describe("the cap of programs", () => {
  it("counts every program of the person, also the ones a coach made", async () => {
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}'`);
    await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${client}', 'accepted', '{training}')`);
    for (let i = 0; i < 10; i++) {
      await q(coach, "INSERT INTO public.programs (user_id, created_by, origin, name) VALUES ($1, $2, 'coach', 'c')", [client, coach]);
    }
    for (let i = 0; i < 10; i++) await q(client, "INSERT INTO public.programs (user_id, created_by, origin, name) VALUES ($1, $1, 'manual', 'm')", [client]);
    const own = await failure(() => q(client, "INSERT INTO public.programs (user_id, created_by, origin, name) VALUES ($1, $1, 'manual', 'm')", [client]));
    expect(own?.message).toMatch(limit);
    const byCoach = await failure(() => q(coach, "INSERT INTO public.programs (user_id, created_by, origin, name) VALUES ($1, $2, 'coach', 'c')", [client, coach]));
    expect(byCoach?.message).toMatch(limit);
    // The person frees a slot by deleting one, whoever made it
    await q(client, "DELETE FROM public.programs WHERE id = (SELECT id FROM public.programs WHERE origin = 'coach' AND user_id = $1 LIMIT 1)", [client]);
    await expect(q(client, "INSERT INTO public.programs (user_id, created_by, origin, name) VALUES ($1, $1, 'manual', 'm')", [client])).resolves.toBeDefined();
  });
});

describe("a limit and a value out of range", () => {
  it("answer with the same code and a message the app can tell apart", async () => {
    const p = await program(alice);
    const w = await week(p, 7);
    const wo = await workout(w);
    const s = await section(wo);
    const range = await failure(() => q(alice, "INSERT INTO public.workout_exercises (section_id, exercise_id, position, target_rpe) VALUES ($1, $2, 1, 11)", [s, exercise]));
    expect(range?.code).toBe("23514");
    expect(range?.message).toMatch(/check constraint/);
    expect(range?.message).not.toMatch(/^limit_reached:/);
  });

  it("make create_program raise the limit message for a 61st week, and nothing stays", async () => {
    const before = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [bob])).rows[0]!.n;
    const weeks = Array.from({ length: 61 }, (_, i) => ({ week_number: Math.min(i + 1, 60), workouts: [] }));
    const error = await failure(() => q(bob, "SELECT public.create_program('x', NULL, $1::jsonb)", [JSON.stringify({ phases: [], weeks })]));
    expect(error?.message).toMatch(/^limit_reached:/);
    expect((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.programs WHERE user_id = $1", [bob])).rows[0]!.n).toBe(before);
  });

  it("make create_program refuse the example plan of docs/programs.md with a range message, and accept it with a valid effort", async () => {
    const plan = (rpe: number) => ({
      phases: [{ name: "Block", kind: "strength", first_week: 1, last_week: 1 }],
      weeks: [{ week_number: 1, phase_index: 0, workouts: [{ weekday: 1, title: "Day 1", kind: "gym", sections: [{ position: 1, label: "Main", kind: "strength", duration_minutes: 40, exercises: [{ exercise_id: exercise, position: 1, sets: 3, reps_min: 5, reps_max: 5, load_type: "rpe", target_rpe: rpe }] }] }] }],
    });
    const error = await failure(() => q(alice, "SELECT public.create_program(p_name => 'check', p_goal => NULL, p_plan => $1::jsonb)", [JSON.stringify(plan(11))]));
    expect(error?.code).toBe("23514");
    expect(error?.message).toMatch(/check constraint/);
    await expect(q(alice, "SELECT public.create_program(p_name => 'check', p_goal => NULL, p_plan => $1::jsonb)", [JSON.stringify(plan(8))])).resolves.toBeDefined();
  });

  it("make create_program raise a plain bad value message for a plan that is not an object", async () => {
    const error = await failure(() => q(alice, "SELECT public.create_program('x', NULL, '[]'::jsonb)"));
    expect(error?.code).toBe("23514");
    expect(error?.message).toBe("invalid plan");
  });
});

describe("the size of the plan", () => {
  const withPadding = (bytes: number) => JSON.stringify({ phases: [], weeks: [], padding: "x".repeat(bytes) });

  it("accepts a plan below 600000 bytes (the limit was 200000 before migration 0027)", async () => {
    await expect(q(alice, "SELECT public.create_program('size', NULL, $1::jsonb)", [withPadding(450_000)])).resolves.toBeDefined();
  });

  it("refuses a plan above 600000 bytes with the limit message, before writing anything", async () => {
    const error = await failure(() => q(alice, "SELECT public.create_program('size', NULL, $1::jsonb)", [withPadding(650_000)]));
    expect(error?.code).toBe("23514");
    expect(error?.message).toBe("limit_reached: plan too large");
  });

  it("measures the size of a repetitive plan too, not its compressed size", async () => {
    const error = await failure(() => q(alice, "SELECT public.create_program('size', NULL, $1::jsonb)", [withPadding(2_000_000)]));
    expect(error?.message).toBe("limit_reached: plan too large");
  });
});

describe("concurrency, as far as an in memory PostgreSQL can show", () => {
  // pglite has a single connection, two transactions cannot run at the same time here. What can be proved is that
  // each insert takes a transaction level advisory lock before it counts, and that the lock goes with the transaction.
  // That the second writer really waits is a property of PostgreSQL's advisory locks, not proven by this suite. A manual
  // check on a real database with two sessions is described in docs/programs.md
  const advisory = async () => (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory'")).rows[0]!.n;

  it("takes the locks of the level and of the program total while a line is inserted, and frees them at the end", async () => {
    const s = await section(await workout(await week(await program(alice))));
    expect(await advisory()).toBe(0);
    await asUser(db, alice, async () => {
      await db.exec("BEGIN");
      await db.query("INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ($1, $2, 1)", [s, exercise]);
      // The lock of the section and the lock of the lines of the program
      expect(await advisory()).toBe(2);
      await db.exec("COMMIT");
    });
    expect(await advisory()).toBe(0);
  });

  it("counts under the lock: the function takes each lock before the count of its branch", async () => {
    const source = (await db.query<{ src: string }>("SELECT pg_get_functiondef('app.limit_program_rows'::regproc) AS src")).rows[0]!.src;
    expect([...source.matchAll(/pg_advisory_xact_lock/g)]).toHaveLength(7);
    // Every branch: its lock comes before the first count that follows it
    for (const key of ["programs:user:", "program_phases:", "program_weeks:", "workouts:", "workout_sections:", "workout_exercises:"]) {
      const lock = source.indexOf(`'${key}'`);
      expect(lock, key).toBeGreaterThan(-1);
      const count = source.indexOf("count(*)", lock);
      expect(count, key).toBeGreaterThan(lock);
    }
    expect(source).toMatch(/SECURITY DEFINER/);
    expect(source).toMatch(/search_path TO ''/);
  });

  it("takes the lock of the program lines BEFORE the lock of the section, so two transactions cannot deadlock", async () => {
    const source = (await db.query<{ src: string }>("SELECT pg_get_functiondef('app.limit_program_rows'::regproc) AS src")).rows[0]!.src;
    const lines = source.indexOf("'program_lines:'");
    const sectionLock = source.indexOf("'workout_exercises:'");
    const firstCount = source.indexOf("count(*)");
    expect(lines).toBeGreaterThan(-1);
    expect(lines).toBeLessThan(sectionLock);
    expect(lines).toBeLessThan(firstCount);
    // Only the line trigger takes two locks, and the lock of the program is the only one it takes before the section
    expect([...source.matchAll(/'program_lines:'/g)]).toHaveLength(1);

    // And the keys that are really held in a transaction are exactly those two, the program one among them
    const p = await program(alice);
    const s = await section(await workout(await week(p)));
    const keys = (await db.query<{ program: string; section: string }>(
      "SELECT hashtextextended('program_lines:' || $1::text, 0)::text AS program, hashtextextended('workout_exercises:' || $2::text, 0)::text AS section",
      [p, s],
    )).rows[0]!;
    const held = async () =>
      (await db.query<{ key: string }>("SELECT ((classid::bigint << 32) | (objid::bigint & 4294967295))::text AS key FROM pg_locks WHERE locktype = 'advisory'")).rows.map((r) => r.key);
    await asUser(db, alice, async () => {
      await db.exec("BEGIN");
      await db.query("INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ($1, $2, 1)", [s, exercise]);
      expect((await held()).sort()).toEqual([keys.program, keys.section].sort());
      await db.exec("COMMIT");
    });
  });

  // What pglite cannot prove: pg_locks does not record the order in which locks were taken, and with one connection
  // nothing can wait. The order is pinned by reading the function source above. A real deadlock check needs two sessions
  // on a real database: both insert into two sections of one program in opposite order, neither may fail with 40P01.
});

describe("create_program as PostgREST needs it", () => {
  const fn = async () =>
    (
      await db.query<{
        args: string[]; types: string[]; returns: string; definer: boolean; volatile: string; config: string[] | null; anon: boolean; authenticated: boolean; public_can: boolean;
      }>(
        `SELECT p.proargnames AS args, (SELECT array_agg(t::regtype::text) FROM unnest(p.proargtypes::oid[]) t) AS types, p.prorettype::regtype::text AS returns, p.prosecdef AS definer, p.provolatile AS volatile, p.proconfig AS config,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
                EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS public_can
           FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'create_program'`,
      )
    ).rows;

  it("is one function in public, with the argument names the app sends", async () => {
    const rows = await fn();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.args).toEqual(["p_name", "p_goal", "p_plan"]);
    expect(rows[0]!.types).toEqual(["text", "text", "jsonb"]);
    expect(rows[0]!.returns).toBe("uuid");
  });

  it("is volatile and runs as the caller with an empty search path", async () => {
    const row = (await fn())[0]!;
    expect(row.volatile).toBe("v");
    expect(row.definer).toBe(false);
    expect(row.config).toEqual(["search_path=\"\""]);
  });

  it("can be executed by authenticated, not by anon and not through PUBLIC", async () => {
    const row = (await fn())[0]!;
    expect(row).toMatchObject({ authenticated: true, anon: false, public_can: false });
  });

  it("is callable with named arguments, the way PostgREST calls it", async () => {
    const created = await q<{ id: string }>(alice, "SELECT public.create_program(p_name => 'named', p_goal => NULL, p_plan => '{}'::jsonb) AS id");
    expect(created.rows[0]!.id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
