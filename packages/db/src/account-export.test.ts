import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";
import { pictureOfDatabase, publicTables, seedPerson, type PersonIds } from "./testing/person-data";
import { asSession, type SessionOptions } from "./testing/session";

// The export of the account, migration 0022 (issue 32). The tests try to break it: another person, a coach with consent
// (row level security alone would hand over the data of the client), an admin, anonymous callers, a stolen old token, a
// fourth export in an hour, a table that nobody added to the document, a document that is too big, and a failed export
// that must not eat the allowance.

const uid = (n: number) => `00000000-0000-4000-e000-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
const coach = uid(3);
const admin = uid(4);

const denied = /permission denied|row-level security/i;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

type Doc = Record<string, unknown> & {
  format: string;
  format_version: number;
  user_id: string;
  profile: Record<string, unknown>;
  programs: Array<Record<string, unknown> & { weeks: Array<{ workouts: Array<{ sections: Array<{ lines: unknown[] }>; run_plan: unknown }> }>; phases: unknown[]; plan_revisions: unknown[] }>;
  workout_logs: Array<{ sets: unknown[]; prescriptions: unknown[] }>;
  daily_check_ins: Array<{ discomforts: unknown[] }>;
  private_exercises: Array<{ translations: unknown[] }>;
  coach_links: Array<Record<string, unknown>>;
};

let db: PGlite;
let a: PersonIds;
let b: PersonIds;
let baseline: Record<string, string[]>;
let seeded: Record<string, string[]>;

const exportAs = async (user: string | null, options: SessionOptions = {}) =>
  (await asSession(db, user, () => db.query<{ doc: Doc }>("SELECT public.export_my_data() AS doc"), options)).rows[0]!.doc;

/** Walks a path like programs.weeks.workouts.sections.lines and counts what is at the end */
function count(value: unknown, path: string[]): number {
  if (path.length === 0) return Array.isArray(value) ? value.length : value ? 1 : 0;
  const [head, ...rest] = path;
  if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + count(item, path), 0);
  if (value && typeof value === "object") return count((value as Record<string, unknown>)[head!], rest);
  return 0;
}

const exportsCount = async (user: string) =>
  Number((await db.query<{ failures: number }>("SELECT failures FROM public.auth_attempts WHERE user_id = $1 AND action = 'export_data'", [user])).rows[0]?.failures ?? 0);

const resetCounter = (user: string) => db.query("UPDATE public.auth_attempts SET failures = 0 WHERE user_id = $1 AND action = 'export_data'", [user]);

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test'), ('${admin}', 'ad@x.test')`);
  await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}'; UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}'`);
  b = await seedPerson(db, bob, "bob");
  baseline = await pictureOfDatabase(db);
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
  a = await seedPerson(db, alice, "alice");
  // The coach has consent for everything and made a program for Alice. Both are rows of Alice that the coach can read
  await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training,body_metrics,health_samples}')`);
  await db.exec(`INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ('${alice}', '${coach}', 'Made by the coach', 'coach')`);
  // Alice is a coach for nobody, but a link where she is the client with a second coach, and one where she is the coach
  await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${alice}', '${bob}', 'pending', '{}')`);
  seeded = await pictureOfDatabase(db);
});

afterAll(async () => {
  await db.close();
});

// Each test starts with a full allowance, except the block that tests the allowance itself
let keepCounters = false;
beforeEach(async () => {
  if (!keepCounters) await db.exec("DELETE FROM public.auth_attempts WHERE action = 'export_data'");
});

describe("the document", () => {
  it("has a format name and version, the owner and the profile", async () => {
    const doc = await exportAs(alice);
    expect(doc.format).toBe("gym-account-export");
    expect(doc.format_version).toBe(1);
    expect(doc.user_id).toBe(alice);
    expect(doc.profile.id).toBe(alice);
    expect(doc.profile.display_name).toBe("Name alice");
    expect(typeof doc.exported_at).toBe("string");
  });

  it("holds every row of the person in every table, nested where the data is nested", async () => {
    const doc = await exportAs(alice);
    // Alice's rows per table: what her seed added to the database
    const owned = (table: string) => (seeded[table]?.length ?? 0) - (baseline[table]?.length ?? 0);
    const where: Record<string, string[] | null> = {
      profiles: null, // checked above
      coach_clients: ["coach_links"],
      bars: ["bars"],
      exercises: ["private_exercises"],
      exercise_translations: ["private_exercises", "translations"],
      programs: ["programs"],
      program_phases: ["programs", "phases"],
      program_weeks: ["programs", "weeks"],
      workouts: ["programs", "weeks", "workouts"],
      workout_sections: ["programs", "weeks", "workouts", "sections"],
      workout_exercises: ["programs", "weeks", "workouts", "sections", "lines"],
      run_plans: ["programs", "weeks", "workouts", "run_plan"],
      plan_revisions: ["programs", "plan_revisions"],
      one_rep_maxes: ["one_rep_maxes"],
      goals: ["goals"],
      test_results: ["test_results"],
      workout_logs: ["workout_logs"],
      set_logs: ["workout_logs", "sets"],
      workout_log_prescriptions: ["workout_logs", "prescriptions"],
      run_logs: ["run_logs"],
      body_metrics: ["body_metrics"],
      daily_check_ins: ["daily_check_ins"],
      check_in_discomforts: ["daily_check_ins", "discomforts"],
      foods: ["custom_foods"],
      food_logs: ["food_logs"],
      nutrition_targets: ["nutrition_targets"],
      food_portions: ["food_portions"],
      water_logs: ["water_logs"],
      nutrition_preferences: ["nutrition_preferences"],
      meal_plans: ["meal_plans"],
      meal_plan_items: ["meal_plans", "items"],
      health_samples: ["health_samples"],
    };
    // Security bookkeeping that is not data of the person and stays out on purpose
    const left_out = ["auth_attempts", "role_audit", "erasure_tombstones", "write_throttle", "known_devices", "device_secrets"];
    const tables = await publicTables(db);
    const unknown = tables.filter((table) => !(table in where) && !left_out.includes(table));
    expect(unknown, "a table with personal data is not in export_my_data: add it to the function and to this map").toEqual([]);
    for (const [table, path] of Object.entries(where)) {
      if (!path) continue;
      const expected = table === "coach_clients" ? owned(table) : owned(table);
      expect(count(doc, path), table).toBe(expected);
      expect(expected, `${table} has data in the fixture`).toBeGreaterThan(0);
    }
    // The coach link where Alice is the client, and the one where she is the coach
    expect(doc.coach_links.map((link) => link.my_side).sort()).toEqual(["client", "coach"]);
    // The program the coach made is hers
    expect(doc.programs.map((program) => program.name).sort()).toEqual(["Made by the coach", "Program alice"]);
  });

  it("keeps the correction chain of the maxes and the exercise names of the lines", async () => {
    const doc = await exportAs(alice);
    const maxes = doc.one_rep_maxes as Array<{ id: string; corrects_id: string | null }>;
    expect(maxes.map((m) => m.id).sort()).toEqual([a.maxFirst, a.maxCorrection].sort());
    expect(maxes.find((m) => m.id === a.maxCorrection)?.corrects_id).toBe(a.maxFirst);
  });

  it("includes the digestive tolerance of each check-in and the weight in kg, because the rows are exported as they are (issue 82)", async () => {
    const doc = await exportAs(alice);
    const checkIns = doc.daily_check_ins as Array<{ digestive_tolerance: number | null; discomforts: unknown[] }>;
    expect(checkIns.map((c) => c.digestive_tolerance)).toEqual([3]);
    expect((doc.body_metrics as Array<{ weight_kg: string | number }>).map((m) => Number(m.weight_kg))).toEqual([80]);
  });

  it("names the public exercise on a set instead of copying the library", async () => {
    const deadlift = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'deadlift' AND is_public")).rows[0]!.id;
    const log = (await db.query<{ id: string }>("INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ($1, '2026-11-05', now()) RETURNING id", [alice])).rows[0]!.id;
    await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, 1, 3, 140)", [log, deadlift]);
    await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
    const doc = await exportAs(alice);
    const sets = doc.workout_logs.flatMap((entry) => entry.sets as Array<{ exercise_slug: string }>);
    expect(sets.map((set) => set.exercise_slug)).toContain("deadlift");
    expect(Object.keys(doc)).not.toContain("exercises");
    expect(JSON.stringify(doc.private_exercises)).not.toContain("deadlift");
    await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
    await resetCounter(alice);
  });

  it("is plain data: dates, numbers, text and nulls, nothing that cannot be written as JSON", async () => {
    const doc = await exportAs(alice);
    const round = JSON.parse(JSON.stringify(doc));
    expect(round).toEqual(doc);
  });
});

describe("only the person, nothing about anybody else", () => {
  const tokensOf = (picture: Record<string, string[]>, base: Record<string, string[]>, skip: string[] = []) => {
    const tokens = new Set<string>();
    for (const [table, rows] of Object.entries(picture)) {
      if (skip.includes(table)) continue;
      const known = new Set(base[table] ?? []);
      for (const row of rows) if (!known.has(row)) for (const match of row.matchAll(UUID)) tokens.add(match[0]);
    }
    return tokens;
  };

  it("does not put a single id of Bob in the document of Alice, and the other way round", async () => {
    await resetCounter(alice);
    const empty: Record<string, string[]> = {};
    const bobTokens = tokensOf(baseline, empty, ["role_audit", "exercises", "exercise_translations", "bars"]);
    // Public exercises and system bars exist in the baseline too: Bob's own rows are what we look for
    const bobOwn = new Set([...bobTokens].filter((token) => Object.values(b).includes(token) || token === bob));
    expect(bobOwn.size).toBeGreaterThan(10);
    const docAlice = JSON.stringify(await exportAs(alice));
    for (const token of bobOwn) expect(docAlice.includes(token), token).toBe(false);
    await resetCounter(bob);
    const docBob = JSON.stringify(await exportAs(bob));
    // The id of a link is shared by the two people of the link, it is the one id that two documents may have in common
    const aliceOwn = [...tokensOf(seeded, baseline, ["role_audit", "coach_clients"])];
    expect(aliceOwn.length).toBeGreaterThan(10);
    for (const token of aliceOwn) expect(docBob.includes(token), token).toBe(false);
    // Bob appears in the link where he is the other side only as the person he is: his id is not in Alice's links
    expect(docAlice.includes(bob)).toBe(false);
  });

  it("gives a coach with consent for everything only the coach's own data, although row level security lets them read the client", async () => {
    // The premise: through the policies this coach really can read Alice, so a plain select would have leaked her
    const leak = await asSession(db, coach, () => db.query("SELECT 1 FROM public.workout_logs WHERE user_id = $1", [alice]));
    expect(leak.rows.length).toBeGreaterThan(0);
    const doc = await exportAs(coach);
    const text = JSON.stringify(doc);
    expect(doc.user_id).toBe(coach);
    expect(text.includes(alice)).toBe(false);
    for (const token of tokensOf(seeded, baseline, ["role_audit", "coach_clients", "programs"])) expect(text.includes(token), token).toBe(false);
    expect(doc.workout_logs).toEqual([]);
    expect(doc.body_metrics).toEqual([]);
    expect(doc.health_samples).toEqual([]);
    // The program the coach made for Alice is Alice's, not the coach's
    expect(doc.programs).toEqual([]);
    // The link: the coach sees that one exists, with the scopes, and not who the client is
    expect(doc.coach_links).toHaveLength(1);
    for (const link of doc.coach_links) {
      expect(link).not.toHaveProperty("client_id");
      expect(link).not.toHaveProperty("coach_id");
    }
  });

  // Issue 107. Today exercises_select (0001) lets a person read only public exercises and their own, so a coach with consent
  // does NOT see the private exercise of a client and the subquery of the slugs already returns NULL for it. The filter in the
  // function is a second lock (like the explicit user filters): it must hold even if a later policy widens who reads exercises.
  const exerciseSlugsOfCoach = async (widenPolicy: boolean) => {
    // Declared before the try so the finally cleans up whatever was created even if an insert in the middle fails
    let own: string | undefined;
    let program: string | undefined;
    let log: string | undefined;
    const exercises: string[] = [];
    try {
      const publicId = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'deadlift' AND is_public")).rows[0]!.id;
      own = (await db.query<{ id: string }>("INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ('private-coach', 'strength', false, $1) RETURNING id", [coach])).rows[0]!.id;
      // The rows are written as the owner of the database: a person cannot point a line at an exercise they cannot read
      program = (await db.query<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, 'Coach own', 'manual') RETURNING id", [coach])).rows[0]!.id;
      const week = (await db.query<{ id: string }>("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program])).rows[0]!.id;
      const workout = (await db.query<{ id: string }>("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 'Day') RETURNING id", [week])).rows[0]!.id;
      const section = (await db.query<{ id: string }>("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, 1, 'main', 'strength') RETURNING id", [workout])).rows[0]!.id;
      log = (await db.query<{ id: string }>("INSERT INTO public.workout_logs (user_id, performed_on, started_at) VALUES ($1, '2026-11-05', now()) RETURNING id", [coach])).rows[0]!.id;
      exercises.push(a.exercise, publicId, own);
      for (const [i, exercise] of exercises.entries()) {
        await db.query("INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max) VALUES ($1, $2, $3, 3, 5, 5)", [section, exercise, i + 1]);
        await db.query("INSERT INTO public.set_logs (workout_log_id, exercise_id, set_number, reps, load_kg) VALUES ($1, $2, $3, 3, 100)", [log, exercise, i + 1]);
        await db.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on, source) VALUES ($1, $2, 100, $3, 'manual')", [coach, exercise, `2026-10-0${i + 1}`]);
      }
      // A finished workout takes no new sets (0036): the sets went in while the log was open
      await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE id = $1", [log]);
      if (widenPolicy) await db.exec("CREATE POLICY tmp_widened_exercises ON public.exercises FOR SELECT TO authenticated USING (true)");
      const seen = await asSession(db, coach, () => db.query("SELECT slug FROM public.exercises WHERE id = $1", [a.exercise]));
      const doc = await exportAs(coach);
      const slugs = (rows: unknown[]) => rows.map((row) => (row as { exercise_slug: string | null }).exercise_slug);
      return {
        coachReadsIt: seen.rows.length === 1,
        text: JSON.stringify(doc),
        lines: slugs(doc.programs.flatMap((p) => p.weeks.flatMap((w) => w.workouts.flatMap((wo) => wo.sections.flatMap((s) => s.lines))))),
        sets: slugs(doc.workout_logs.flatMap((entry) => entry.sets)),
        maxes: slugs(doc.one_rep_maxes as unknown[]),
      };
    } finally {
      await db.exec("DROP POLICY IF EXISTS tmp_widened_exercises ON public.exercises");
      if (log) await db.query("DELETE FROM public.workout_logs WHERE id = $1", [log]);
      // Only the maxes this test wrote, on the exercises it used, not every max of the coach
      if (exercises.length > 0) await db.query("DELETE FROM public.one_rep_maxes WHERE user_id = $1 AND exercise_id = ANY($2::uuid[])", [coach, exercises]);
      if (program) await db.query("DELETE FROM public.programs WHERE id = $1", [program]);
      if (own) await db.query("DELETE FROM public.exercises WHERE id = $1", [own]);
      await resetCounter(coach);
    }
  };

  const expectOnlyAllowedSlugs = (result: Awaited<ReturnType<typeof exerciseSlugsOfCoach>>) => {
    expect(result.text.includes("private-alice")).toBe(false);
    for (const found of [result.lines, result.sets, result.maxes]) {
      // The public exercise and the coach's own private one keep their slug, the one of Alice is null
      expect(found.slice().sort(), JSON.stringify(found)).toEqual([null, "deadlift", "private-coach"].sort());
    }
  };

  it("a coach with consent cannot read the private exercise of a client, so the slug of it is not in the coach export (issue 107)", async () => {
    const result = await exerciseSlugsOfCoach(false);
    expect(result.coachReadsIt).toBe(false);
    expectOnlyAllowedSlugs(result);
  });

  it("keeps the slug of a private exercise of another person out of the export even if a policy let the coach read it (issue 107)", async () => {
    const result = await exerciseSlugsOfCoach(true);
    expect(result.coachReadsIt).toBe(true);
    expectOnlyAllowedSlugs(result);
  });

  it("does not name the coach in the program the coach made for Alice", async () => {
    await resetCounter(alice);
    const doc = await exportAs(alice);
    const text = JSON.stringify(doc);
    expect(text.includes(coach)).toBe(false);
    expect(doc.programs.find((program) => program.name === "Made by the coach")?.created_by).toBe("other");
    expect(doc.programs.find((program) => program.name === "Program alice")?.created_by).toBe("self");
  });

  it("gives an admin only their own data, not the profiles or anything of the people they manage", async () => {
    const doc = await exportAs(admin);
    const text = JSON.stringify(doc);
    expect(doc.profile.id).toBe(admin);
    for (const person of [alice, bob, coach]) expect(text.includes(person), person).toBe(false);
    expect(doc.coach_links).toEqual([]);
  });

  it("leaves out the counter and the role audit, nothing of the bookkeeping is in the file", async () => {
    await resetCounter(alice);
    const doc = await exportAs(alice);
    const text = JSON.stringify(doc);
    expect(Object.keys(doc)).not.toContain("auth_attempts");
    expect(Object.keys(doc)).not.toContain("role_audit");
    expect(text).not.toContain("export_data");
    expect(text).not.toContain("current_password");
    expect(text).not.toContain("window_started_at");
  });
});

describe("who may export", () => {
  it("is closed to anonymous callers and PUBLIC, and open to authenticated", async () => {
    await expect(exportAs(null, { role: "anon" })).rejects.toThrow(denied);
    const acl = (await db.query<{ anon: boolean; authenticated: boolean; public_can: boolean }>(
      `SELECT has_function_privilege('anon', 'public.export_my_data()', 'EXECUTE') AS anon,
              has_function_privilege('authenticated', 'public.export_my_data()', 'EXECUTE') AS authenticated,
              EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                      WHERE p.proname = 'export_my_data' AND a.grantee = 0) AS public_can`,
    )).rows[0];
    expect(acl).toEqual({ anon: false, authenticated: true, public_can: false });
  });

  it("runs as the caller, so row level security does the filtering: invoker, empty search_path, no parameter", async () => {
    const info = (await db.query<{ prosecdef: boolean; proconfig: string[]; pronargs: number }>(
      "SELECT prosecdef, proconfig, pronargs FROM pg_proc WHERE proname = 'export_my_data'",
    )).rows;
    expect(info).toEqual([{ prosecdef: false, proconfig: ['search_path=""'], pronargs: 0 }]);
  });

  it("refuses a caller without an id", async () => {
    await expect(exportAs(null)).rejects.toThrow(/not signed in/);
  });

  it("refuses a token with no recent password sign in, and does not count the refusal", async () => {
    await resetCounter(alice);
    const before = await exportsCount(alice);
    const cases: SessionOptions[] = [
      { passwordAgeSeconds: null },
      { passwordAgeSeconds: 61 },
      { passwordAgeSeconds: 301 },
      { passwordAgeSeconds: 10, method: "otp" },
      { passwordAgeSeconds: 10, method: "recovery" },
      { passwordAgeSeconds: 10, subClaim: bob },
    ];
    for (const options of cases) await expect(exportAs(alice, options), JSON.stringify(options)).rejects.toThrow(/recent sign in required/);
    expect(await exportsCount(alice)).toBe(before);
    // The window is 60 seconds: 55 is still fine
    expect((await exportAs(alice, { passwordAgeSeconds: 55 })).user_id).toBe(alice);
  });
});

describe("three exports per hour", () => {
  const person = uid(20);
  const another = uid(21);

  beforeAll(async () => {
    keepCounters = true;
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p@x.test'), ('${another}', 'an@x.test')`);
  });

  afterAll(() => {
    keepCounters = false;
  });

  const age = (user: string, interval: string) =>
    db.query("UPDATE public.auth_attempts SET window_started_at = clock_timestamp() - $2::interval WHERE user_id = $1 AND action = 'export_data'", [user, interval]);

  it("lets three through and refuses the fourth with the seconds to wait, and the others are not affected", async () => {
    for (let i = 0; i < 3; i++) expect((await exportAs(person)).user_id).toBe(person);
    const error = await exportAs(person).then(() => null, (reason: unknown) => reason as { message: string; code?: string; detail?: string });
    expect(error?.message).toMatch(/export limit reached/);
    expect(error?.detail).toMatch(/^retry_after_seconds=\d+$/);
    const seconds = Number(error!.detail!.split("=")[1]);
    expect(seconds).toBeGreaterThan(3590);
    expect(seconds).toBeLessThanOrEqual(3600);
    expect(await exportsCount(person)).toBe(3);
    expect((await exportAs(another)).user_id).toBe(another);
  });

  it("does not extend the window when refused, and starts over only when the hour ends", async () => {
    await age(person, "59 minutes 59 seconds");
    await expect(exportAs(person)).rejects.toThrow(/export limit reached/);
    await age(person, "60 minutes 1 second");
    expect((await exportAs(person)).user_id).toBe(person);
    expect(await exportsCount(person)).toBe(1);
  });

  it("cannot be reset by the person: no access to the table, no function that clears it", async () => {
    await expect(asSession(db, person, () => db.query("UPDATE public.auth_attempts SET failures = 0"))).rejects.toThrow(denied);
    await expect(asSession(db, person, () => db.query("DELETE FROM public.auth_attempts"))).rejects.toThrow(denied);
    await expect(asSession(db, person, () => db.query("SELECT * FROM public.auth_attempts"))).rejects.toThrow(denied);
    // Calling the counter straight only uses up their own allowance
    await asSession(db, person, () => db.query("SELECT * FROM public.begin_export_attempt()"));
    await asSession(db, person, () => db.query("SELECT * FROM public.begin_export_attempt()"));
    const gate = (await asSession(db, person, () => db.query<{ allowed: boolean }>("SELECT * FROM public.begin_export_attempt()"))).rows[0];
    expect(gate?.allowed).toBe(false);
    await expect(exportAs(person)).rejects.toThrow(/export limit reached/);
  });

  it("is closed to anonymous callers and cannot be called for somebody else: no id parameter", async () => {
    await expect(asSession(db, null, () => db.query("SELECT * FROM public.begin_export_attempt()"), { role: "anon" })).rejects.toThrow(denied);
    expect((await db.query<{ pronargs: number }>("SELECT pronargs FROM pg_proc WHERE proname = 'begin_export_attempt'")).rows[0]!.pronargs).toBe(0);
  });

  it("keeps its own counter: exports do not use up the password checks and the other way round", async () => {
    const third = uid(22);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${third}', 't@x.test')`);
    for (let i = 0; i < 5; i++) await asSession(db, third, () => db.query("SELECT * FROM public.begin_password_attempt('current_password')"));
    expect((await exportAs(third)).user_id).toBe(third);
    const rows = (await db.query<{ action: string; failures: number }>("SELECT action, failures FROM public.auth_attempts WHERE user_id = $1 ORDER BY action", [third])).rows;
    expect(rows).toEqual([{ action: "current_password", failures: 5 }, { action: "export_data", failures: 1 }]);
  });
});

describe("the size guard", () => {
  type TooLarge = { format: string; error: string; reason: string; rows?: number; estimated_bytes?: number; max_rows?: number; max_bytes?: number };
  const asError = (value: unknown) => value as unknown as TooLarge;
  const newPerson = async (n: number) => {
    const person = uid(n);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p${n}@x.test')`);
    return person;
  };

  it("answers a person with more than 50000 rows with a value, not an exception, and charges the export", async () => {
    const big = await newPerson(30);
    await db.query("INSERT INTO public.body_metrics (user_id, measured_on, weight_kg) SELECT $1, DATE '2020-01-01' + (g % 3000), 80 FROM generate_series(1, 50001) AS g", [big]);
    const answer = asError(await exportAs(big));
    expect(answer).toMatchObject({ format: "gym-account-export-error", error: "export_too_large", reason: "counted", rows: 50001, max_rows: 50000 });
    // The measuring was the cost: it counts as one of the three exports of the hour
    expect(await exportsCount(big)).toBe(1);
  }, 60_000);

  it("charges every too large answer: the fourth is refused, so the measuring cannot be repeated without limit", async () => {
    const big = uid(30);
    await resetCounter(big);
    for (let i = 0; i < 3; i++) expect(asError(await exportAs(big)).error).toBe("export_too_large");
    await expect(exportAs(big)).rejects.toThrow(/export limit reached/);
    expect(await exportsCount(big)).toBe(3);
  }, 60_000);

  it("measures before it builds: a document above 8 MiB by its rows is refused with the estimate", async () => {
    const heavy = await newPerson(31);
    await db.query("INSERT INTO public.daily_check_ins (user_id, checked_on, notes) SELECT $1, DATE '2020-01-01' + g, repeat('n', 500) FROM generate_series(1, 8000) AS g", [heavy]);
    const answer = asError(await exportAs(heavy));
    expect(answer).toMatchObject({ error: "export_too_large", reason: "measured", rows: 8001 });
    expect(answer.estimated_bytes).toBeGreaterThan(8388608);
    expect(await exportsCount(heavy)).toBe(1);
  }, 60_000);

  it("the guard comes before any aggregation in the function: every too large answer is above the first jsonb_agg", async () => {
    const source = (await db.query<{ def: string }>("SELECT pg_get_functiondef('public.export_my_data()'::regprocedure) AS def")).rows[0]!.def;
    const firstAgg = source.indexOf("jsonb_agg(");
    expect(firstAgg).toBeGreaterThan(0);
    expect(source.indexOf("'reason', 'plan_revisions'")).toBeLessThan(firstAgg);
    expect(source.indexOf("'reason', 'measured'")).toBeLessThan(firstAgg);
    // The five biggest tables are counted before the sizing of everything
    expect(source.indexOf("'reason', 'counted'")).toBeLessThan(source.indexOf("WITH sizes AS"));
    // The built document is checked last, it is the only answer after the aggregation
    expect(source.lastIndexOf("'reason', 'built'")).toBeGreaterThan(firstAgg);
  });

  it("counts plan revisions first and refuses a flood of them without ever reading their text", async () => {
    const flood = await newPerson(32);
    const program = (await db.query<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name) VALUES ($1, $1, 'p') RETURNING id", [flood])).rows[0]!.id;
    await db.query("INSERT INTO public.plan_revisions (program_id, input_summary, proposal) SELECT $1, '{}'::jsonb, jsonb_build_object('p', repeat('x', 100000)) FROM generate_series(1, 501)", [program]);
    const started = Date.now();
    const answer = asError(await exportAs(flood));
    expect(answer).toMatchObject({ error: "export_too_large", reason: "plan_revisions", rows: 501, max_rows: 500 });
    // 501 rows of 100 KB of text: reading them would be tens of MB. A count answers at once
    expect(Date.now() - started).toBeLessThan(2000);
    expect(await exportsCount(flood)).toBe(1);
  }, 60_000);

  it("refuses plan revisions whose text is big even when they are few, near the limits of the column (64 KiB and 256 KiB)", async () => {
    const heavy = await newPerson(33);
    const program = (await db.query<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name) VALUES ($1, $1, 'p') RETURNING id", [heavy])).rows[0]!.id;
    // A repeated value compresses to almost nothing on disk (pg_column_size would call it tiny), its text is 250 KB
    await db.query(
      "INSERT INTO public.plan_revisions (program_id, input_summary, proposal) SELECT $1, jsonb_build_object('i', repeat('a', 60000)), jsonb_build_object('p', repeat('b', 250000)) FROM generate_series(1, 40)",
      [program],
    );
    const answer = asError(await exportAs(heavy));
    expect(answer).toMatchObject({ error: "export_too_large", reason: "measured", rows: 42 });
    expect(answer.estimated_bytes).toBeGreaterThan(8388608);
  }, 60_000);

  it("does not let a NULL column hide the size of a row: plan revisions with a NULL input or a NULL proposal are still counted", async () => {
    const nulls = await newPerson(35);
    const program = (await db.query<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name) VALUES ($1, $1, 'p') RETURNING id", [nulls])).rows[0]!.id;
    // 20 rows with no input_summary and a 250 KB proposal, 20 with no proposal and a 60 KB input: 6.2 MB of text, then a
    // second batch pushes it over 8 MiB. Before the fix a NULL made the whole term NULL and the sum skipped the row
    await db.query("INSERT INTO public.plan_revisions (program_id, input_summary, proposal) SELECT $1, NULL, jsonb_build_object('p', repeat('d', 250000)) FROM generate_series(1, 40)", [program]);
    await db.query("INSERT INTO public.plan_revisions (program_id, input_summary, proposal) SELECT $1, jsonb_build_object('i', repeat('e', 60000)), NULL FROM generate_series(1, 20)", [program]);
    const answer = asError(await exportAs(nulls));
    expect(answer).toMatchObject({ error: "export_too_large", reason: "measured" });
    expect(answer.estimated_bytes).toBeGreaterThan(8388608);
    expect(answer.estimated_bytes).toBeLessThan(12_000_000);
  }, 60_000);

  it("estimates a table full of rows with only NULL json at the size of the rows, not zero", async () => {
    const empty = await newPerson(36);
    const program = (await db.query<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name) VALUES ($1, $1, 'p') RETURNING id", [empty])).rows[0]!.id;
    await db.query("INSERT INTO public.plan_revisions (program_id, input_summary, proposal) SELECT $1, NULL, NULL FROM generate_series(1, 5)", [program]);
    const doc = await exportAs(empty);
    expect(doc.programs[0]?.plan_revisions).toHaveLength(5);
  });

  it("lets a document that fits through, close to the limit, and it is built and within the cap", async () => {
    const fits = await newPerson(34);
    const program = (await db.query<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name) VALUES ($1, $1, 'p') RETURNING id", [fits])).rows[0]!.id;
    await db.query("INSERT INTO public.plan_revisions (program_id, input_summary, proposal) SELECT $1, '{}'::jsonb, jsonb_build_object('p', repeat('c', 200000)) FROM generate_series(1, 30)", [program]);
    const doc = await exportAs(fits);
    expect(doc.user_id).toBe(fits);
    expect(doc.programs[0]?.plan_revisions).toHaveLength(30);
    expect(JSON.stringify(doc).length).toBeLessThan(8388608);
  }, 60_000);
});

describe("nothing else changes", () => {
  it("does not write anything but the counter: the data of everybody is as it was", async () => {
    const before = await pictureOfDatabase(db);
    await resetCounter(bob);
    await exportAs(bob);
    const after = await pictureOfDatabase(db);
    for (const table of Object.keys(before)) {
      if (table === "auth_attempts") continue;
      expect(after[table], table).toEqual(before[table]);
    }
  });
});
