import type { PGlite } from "@electric-sql/pglite";
import { programStartProblem, programStartWindow } from "@gym/shared";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pictureOfDatabase, seedPerson } from "./testing/person-data";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

// Migration 0043 (issue 314, ADR 0034): the start date of a program may go back 14 days, or further while today is still inside
// the program, seven days per week it has. The limit ahead stays 90 days. Menus and the check-in window keep their own rules.

const TAG = "0043_program_activation_window";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const uid = (n: number) => `00000000-0000-4000-e430-${String(n).padStart(12, "0")}`;

let db: PGlite; // every migration applied

const one = async <T extends object>(sql: string, params: unknown[] = [], on: PGlite = db) => (await on.query<T>(sql, params)).rows[0]!;
const fail = (promise: Promise<unknown>) => promise.then(() => null, (e: unknown) => e as { message: string; code?: string });
const today = async (zone = "UTC") => (await one<{ d: string }>("SELECT (timezone($1, now()))::date::text AS d", [zone])).d;
const shift = async (day: string, days: number) => (await one<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [day, days])).d;

let people = 0;
async function person(zone = "UTC", on: PGlite = db): Promise<string> {
  const id = uid(++people);
  await on.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [id, `w${people}@x.test`]);
  await on.query("UPDATE public.profiles SET timezone = $1 WHERE id = $2", [zone, id]);
  return id;
}

async function program(owner: string, weeks: number | number[], status: "draft" | "active" | "finished" = "draft", startsOn: string | null = null): Promise<string> {
  const { id } = await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, status, starts_on) VALUES ($1, $1, 'p', $2, $3) RETURNING id", [owner, status, startsOn]);
  const numbers = Array.isArray(weeks) ? weeks : Array.from({ length: weeks }, (_, i) => i + 1);
  for (const number of numbers) await db.query("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, $2)", [id, number]);
  return id;
}

const row = (id: string) => one<{ status: string; starts_on: string | null; ends_on: string | null }>("SELECT status, starts_on::text, ends_on::text FROM public.programs WHERE id = $1", [id]);
const activate = (who: string | null, programId: string | null, day: string | null, role: "authenticated" | "anon" = "authenticated") =>
  asUser(db, who, async () => (await db.query<{ p: string | null }>("SELECT public.activate_program($1::uuid, $2::date) AS p", [programId, day])).rows[0]!.p, role);
const outside = { code: "23514", message: expect.stringMatching(/^start_out_of_window:/) };
const notFound = { code: "P0002", message: "program_not_found" };

beforeAll(async () => {
  expect(index, "the migration must stay in the journal").toBe(43);
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

describe("the limit back: 14 days, or the weeks of the program when they reach further", () => {
  for (const [weeks, back] of [[0, 14], [1, 14], [2, 14], [3, 20], [4, 27], [8, 55], [60, 419]] as const) {
    it(`${weeks} week(s): ${back} days back is accepted, ${back + 1} is refused`, async () => {
      const who = await person();
      const day = await today();
      const p = await program(who, weeks);
      expect(await fail(activate(who, p, await shift(day, -(back + 1))))).toMatchObject(outside);
      expect(await row(p)).toEqual({ status: "draft", starts_on: null, ends_on: null });
      await activate(who, p, await shift(day, -back));
      expect(await row(p)).toEqual({ status: "active", starts_on: await shift(day, -back), ends_on: null });
    });
  }

  it("activates a block of 4 weeks that started 26 days ago, with its real date", async () => {
    const who = await person();
    const start = await shift(await today(), -26);
    const p = await program(who, 4);
    await activate(who, p, start);
    expect(await row(p)).toEqual({ status: "active", starts_on: start, ends_on: null });
  });

  it("counts the weeks the program has, not the highest week number, like the app does", async () => {
    const who = await person();
    const day = await today();
    const p = await program(who, [1, 30, 60]);
    expect(await fail(activate(who, p, await shift(day, -21)))).toMatchObject(outside);
    await activate(who, p, await shift(day, -20));
  });
});

describe("the limit ahead", () => {
  it("stays at 90 days, whatever the number of weeks", async () => {
    for (const weeks of [0, 1, 2, 3, 60]) {
      const who = await person();
      const day = await today();
      const p = await program(who, weeks);
      expect(await fail(activate(who, p, await shift(day, 91))), `${weeks} +91`).toMatchObject(outside);
      await activate(who, p, await shift(day, 90));
    }
  });
});

describe("the same rule in the app and in the database", () => {
  it("agrees with programStartProblem of packages/shared around both limits", async () => {
    const day = await today();
    for (const weeks of [0, 1, 2, 3, 4, 12]) {
      const who = await person();
      const p = await program(who, weeks);
      const { min, max } = programStartWindow(day, weeks);
      for (const start of [await shift(min, -1), min, await shift(min, 1), await shift(max, -1), max, await shift(max, 1)]) {
        const refused = (await fail(activate(who, p, start))) !== null;
        expect(refused, `${weeks} weeks, ${start}`).toBe(programStartProblem(start, day, weeks) !== null);
      }
    }
  });

  for (const zone of ["Pacific/Kiritimati", "Etc/GMT+12"]) {
    it(`reads today in the time zone of the profile (${zone})`, async () => {
      const who = await person(zone);
      const day = await today(zone);
      const p = await program(who, 4);
      expect(await fail(activate(who, p, await shift(day, -28)))).toMatchObject(outside);
      expect(await fail(activate(who, p, await shift(day, 91)))).toMatchObject(outside);
      await activate(who, p, await shift(day, -27));
      await activate(who, p, await shift(day, 90));
    });
  }
});

describe("changing the start date of the active program", () => {
  it("follows the same window, finishes nothing and leaves the row as it was when refused", async () => {
    const who = await person();
    const day = await today();
    const done = await program(who, 4, "finished");
    const active = await program(who, 4, "active", day);
    expect(await activate(who, active, await shift(day, -26))).toBeNull();
    expect(await fail(activate(who, active, await shift(day, -28)))).toMatchObject(outside);
    expect(await row(active)).toEqual({ status: "active", starts_on: await shift(day, -26), ends_on: null });
    expect((await row(done)).status).toBe("finished");
  });

  it("lets a program whose block is over move forward again, not further back", async () => {
    const who = await person();
    const day = await today();
    const p = await program(who, 2, "active", await shift(day, -100));
    expect(await fail(activate(who, p, await shift(day, -100)))).toMatchObject(outside);
    await activate(who, p, await shift(day, -14));
  });

  it("ends the other program the day before the new start, never before its own start", async () => {
    const day = await today();
    const who = await person();
    const older = await program(who, 12, "active", await shift(day, -50));
    const next = await program(who, 8);
    expect(await activate(who, next, await shift(day, -26))).toBe(older);
    expect(await row(older)).toEqual({ status: "finished", starts_on: await shift(day, -50), ends_on: await shift(day, -27) });
    const third = await program(who, 8);
    await activate(who, third, await shift(day, -40));
    expect(await row(next)).toEqual({ status: "finished", starts_on: await shift(day, -26), ends_on: await shift(day, -26) });
  });

  it("changes nothing else when the date is refused: the other program stays active", async () => {
    const day = await today();
    const who = await person();
    const current = await program(who, 4, "active", await shift(day, -3));
    const draft = await program(who, 4);
    expect(await fail(activate(who, draft, await shift(day, -28)))).toMatchObject(outside);
    expect(await row(current)).toEqual({ status: "active", starts_on: await shift(day, -3), ends_on: null });
  });
});

describe("another person's program", () => {
  it("is not found for any date inside 90 days ahead, so its number of weeks is not revealed", async () => {
    const day = await today();
    const owner = await person();
    const other = await person();
    const theirs = await program(owner, 4);
    for (const by of [-500, -28, -27, 0, 90]) expect(await fail(activate(other, theirs, await shift(day, by))), `${by}`).toMatchObject(notFound);
    // The limit ahead is checked before any program is read, the same answer as for an id that does not exist
    expect(await fail(activate(other, theirs, await shift(day, 91)))).toMatchObject(outside);
    expect(await fail(activate(other, uid(999999), await shift(day, 91)))).toMatchObject(outside);
    expect(await fail(activate(other, uid(999999), await shift(day, -500)))).toMatchObject(notFound);
    expect(await row(theirs)).toEqual({ status: "draft", starts_on: null, ends_on: null });
  });

  it("stays not found for a coach who can read and write it", async () => {
    const day = await today();
    const client = await person();
    const coach = await person();
    await db.query("UPDATE public.profiles SET role = 'coach' WHERE id = $1", [coach]);
    await db.query("INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ($1, $2, 'accepted', '{training}')", [coach, client]);
    const made = (await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, origin, name) VALUES ($1, $2, 'coach', 'c') RETURNING id", [client, coach])).id;
    await db.query("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1)", [made]);
    expect(await fail(activate(coach, made, day))).toMatchObject(notFound);
    expect((await row(made)).status).toBe("draft");
  });

  it("refuses a finished program as finished, also with a date further back than its weeks", async () => {
    const who = await person();
    const p = await program(who, 1, "finished");
    expect(await fail(activate(who, p, await shift(await today(), -30)))).toMatchObject({ code: "23514", message: expect.stringMatching(/^program_finished:/) });
  });
});

describe("what was already logged does not change", () => {
  it("keeps every row of every table but the program that was activated, workouts, sets and copies included", async () => {
    const who = await person();
    const seeded = await seedPerson(db, who, "window");
    for (const week of [2, 3, 4]) await db.query("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, $2)", [seeded.program, week]);
    const before = await pictureOfDatabase(db);
    expect(before.workout_logs!.length).toBeGreaterThan(0);
    expect(before.set_logs!.length).toBeGreaterThan(0);
    expect(before.workout_log_prescriptions!.length).toBeGreaterThan(0);

    const day = await today();
    await activate(who, seeded.program, await shift(day, -26));
    await activate(who, seeded.program, await shift(day, -10));

    const after = await pictureOfDatabase(db);
    const programsBefore = before.programs;
    const programsAfter = after.programs;
    // write_throttle (0050) counts the activations themselves, it is not data that must stay as it was
    const rest = (picture: typeof before) => Object.fromEntries(Object.entries(picture).filter(([table]) => table !== "programs" && table !== "write_throttle"));
    const restBefore = rest(before);
    const restAfter = rest(after);
    expect(restAfter).toEqual(restBefore);
    expect(programsAfter!.filter((text) => !text.includes(seeded.program))).toEqual(programsBefore!.filter((text) => !text.includes(seeded.program)));
  });
});

describe("the security of the function", () => {
  it("is definer since 0045, with an empty search path, for authenticated only, and keeps both locks", async () => {
    const fn = await one<{ prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean; public_can: boolean; src: string }>(
      `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
              EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can,
              pg_get_functiondef(p.oid) AS src
         FROM pg_proc p WHERE p.oid = 'public.activate_program(uuid, date)'::regprocedure`,
    );
    expect(fn).toMatchObject({ prosecdef: true, proconfig: ['search_path=""'], anon: false, authenticated: true, public_can: false });
    expect(fn.src).toContain("v_today := app.profile_today(v_user)");
    expect(fn.src).toContain("pg_advisory_xact_lock(pg_catalog.hashtextextended('programs:active:' || v_user::text, 0))");
    expect(fn.src).toContain("p.user_id = v_user FOR UPDATE");
    expect(fn.src.indexOf("pg_advisory_xact_lock")).toBeLessThan(fn.src.indexOf("public.program_weeks"));
  });

  it("keeps the errors for no session, a missing input and anon", async () => {
    const who = await person();
    const day = await today();
    const p = await program(who, 1);
    expect(await fail(activate(null, p, day))).toMatchObject({ code: "42501", message: "not signed in" });
    expect(await fail(activate(who, null, day))).toMatchObject({ code: "23514", message: expect.stringMatching(/^invalid_input:/) });
    expect(await fail(activate(who, p, null))).toMatchObject({ code: "23514", message: expect.stringMatching(/^invalid_input:/) });
    expect(await fail(activate(null, p, day, "anon"))).toMatchObject({ code: "42501", message: expect.stringMatching(/permission denied/) });
  });

  it("leaves the window of the menus as it was, 14 days back", async () => {
    const who = await person();
    const day = await today();
    const refused = async (by: number) => fail(asUser(db, who, async () => db.query("SELECT public.activate_meal_plan($1::uuid, $2::date)", [uid(888888), await shift(day, by)])));
    expect(await refused(-15)).toMatchObject(outside);
    expect(await refused(-14)).toMatchObject({ code: "P0002", message: "plan_not_found" });
  });
});

describe("the migration file", () => {
  const sql = () => readFileSync(migrationFiles()[index]!, "utf8");
  const DEFINITION = "SELECT pg_get_functiondef('public.activate_program(uuid, date)'::regprocedure) AS d";

  /** The statements written as comments under a title of the header, with the comment marks removed */
  const block = (from: string, to: string) => {
    const lines = sql().split("\n");
    const start = lines.findIndex((line) => line.startsWith(`-- ${from}`));
    const end = lines.findIndex((line, i) => i > start && line.startsWith(`-- ${to}`));
    expect(start, from).toBeGreaterThanOrEqual(0);
    expect(end, to).toBeGreaterThan(start);
    return lines.slice(start, end);
  };

  it("has a journal and a snapshot chain that fit (prevId is the id of 0042, the date is later)", () => {
    const dir = new URL("../drizzle/meta/", import.meta.url);
    const read = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { id: string; prevId: string };
    const journal = JSON.parse(readFileSync(new URL("_journal.json", dir), "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    expect(journal.entries[43]).toMatchObject({ idx: 43, tag: TAG });
    expect(journal.entries[43]!.when).toBeGreaterThan(journal.entries[42]!.when);
    expect(read("0043_snapshot.json").prevId).toBe(read("0042_snapshot.json").id);
  });

  it("changes only activate_program on a database with data, and every audit query and the rollback of the header run", async () => {
    const old = await createTestDb({ migrations: index });
    try {
      const who = await person("UTC", old);
      await seedPerson(old, who, "upgrade");
      const others = `SELECT p.oid::regprocedure::text AS fn, pg_get_functiondef(p.oid) AS d, p.proacl::text AS acl FROM pg_proc p
        WHERE p.pronamespace IN ('public'::regnamespace, 'app'::regnamespace) AND p.prokind = 'f' AND p.proname <> 'activate_program' ORDER BY 1`;
      const before = { data: await pictureOfDatabase(old), others: (await old.query(others)).rows, definition: (await one<{ d: string }>(DEFINITION, [], old)).d };
      const audits = async (from: string, to: string) => {
        // The first line is the title, the lines that are still comments once the outer marks go name each query
        const text = block(from, to).slice(1).map((line) => line.replace(/^--\s*/, "")).filter((line) => !line.startsWith("--")).join("\n");
        const queries = text.split(";").map((query) => query.trim()).filter((query) => query.startsWith("SELECT"));
        const results = [];
        for (const query of queries) results.push((await old.query<Record<string, unknown>>(query)).rows);
        return results;
      };

      const was = await audits("AUDIT BEFORE APPLYING", "AUDIT AFTER APPLYING");
      expect(was).toHaveLength(4);
      expect(was[0]).toEqual([{ back_14_days: true, reads_weeks: false }]);

      await old.exec(sql());
      const now = await audits("AUDIT AFTER APPLYING", "REHEARSAL");
      expect(now).toHaveLength(5);
      expect(now[0]).toEqual([{ back_14_days: false, reads_weeks: true, uses_profile_today: true }]);
      expect(now[1]).toEqual(was[1]);
      expect(now[2]).toEqual(was[2]);
      expect(now[3]).toEqual(was[3]);
      expect(now[4]).toEqual([{ menu_back_14_days: true }]);
      expect(await pictureOfDatabase(old)).toEqual(before.data);
      expect((await old.query(others)).rows).toEqual(before.others);

      // The rollback is the statement written under its title, up to the deploy order
      const rollback = block("ROLLBACK", "DEPLOY ORDER").map((line) => line.replace(/^-- ? ?/, ""));
      await old.exec(rollback.slice(rollback.findIndex((line) => line.trimStart().startsWith("CREATE OR REPLACE"))).join("\n"));
      // The same function as before, comments and indentation aside
      const flat = (text: string) => text.replace(/^\s+/gm, "").replace(/\n{2,}/g, "\n");
      expect(flat((await one<{ d: string }>(DEFINITION, [], old)).d)).toBe(flat(before.definition));
    } finally {
      await old.close();
    }
  });
});
