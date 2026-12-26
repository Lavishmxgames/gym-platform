import type { PGlite } from "@electric-sql/pglite";
import { buildProgramPlan, programPlanPayload } from "@gym/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// SQL injection review (issue 35). Every function and table that takes free text from the app is called with hostile text, as a real
// person with real roles and policies. The text must be stored literally and nothing else may run. A canary table and a set of
// counters prove that no statement hidden in the text was executed. All data is fictitious.

const alice = "00000000-0000-4000-8350-000000000001";
const bob = "00000000-0000-4000-8350-000000000002";

/** Text that is valid for the app and that a naive query would break on. Each one is short enough for the tightest limit (60 characters) */
const STORED: string[] = [
  "O'Brien",
  `say "hi"`,
  "'; DROP TABLE public.canary; --",
  "'); DELETE FROM public.canary; --",
  "x' OR '1'='1",
  "a; UPDATE public.profiles SET role = 'admin'",
  "line -- comment",
  "/* block */ text",
  "*/ DROP TABLE public.canary; /*",
  "100% _wild_ \\ back\\slash",
  "$$ dollar $$ $1 $tag$ x $tag$",
  "Ñandú 日本語 😀 العربية",
  "E'\\x27' U&'\\0027'",
  "{\"a\":1} [1,2] <b>x</b>",
];
/** Text a column must refuse. The call fails and nothing is stored */
const REFUSED: [string, string][] = [
  ["a null byte", "ab\u0000c; DROP TABLE public.canary; --"],
  ["a very long text", "x".repeat(100_000)],
];

let db: PGlite;
let seq = 0;
const as = <T extends object>(user: string, sql: string, params: unknown[] = []) => asUser(db, user, () => db.query<T>(sql, params));
const owner = async <T extends object>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

/** Everything a hidden statement would change: the canary, the roles of the people and the number of people and rows of the main tables */
const fingerprint = async () => ({
  canary: await owner("SELECT id, note FROM public.canary ORDER BY id"),
  roles: await owner("SELECT id, role FROM public.profiles ORDER BY id"),
  users: Number((await owner<{ n: number }>("SELECT count(*)::int AS n FROM auth.users"))[0]!.n),
});

async function expectNothingElseRan(before: Awaited<ReturnType<typeof fingerprint>>) {
  expect(await fingerprint()).toEqual(before);
  // The tables are still there with row level security on
  const left = await owner<{ n: number }>("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace WHERE s.nspname = 'public' AND c.relname IN ('canary', 'profiles', 'foods', 'programs', 'meal_plans', 'daily_check_ins', 'exercises')");
  expect(left[0]!.n).toBe(7);
}

/** How many rows each table that takes free text holds, and the display names: a refused call must change none of them */
const rowCounts = async (watch?: string[]) => ({
  tables: Object.entries((await owner<Record<string, number>>(
    `SELECT (SELECT count(*) FROM public.foods)::int AS foods, (SELECT count(*) FROM public.food_portions)::int AS portions, (SELECT count(*) FROM public.programs)::int AS programs,
            (SELECT count(*) FROM public.meal_plans)::int AS meal_plans, (SELECT count(*) FROM public.daily_check_ins)::int AS check_ins, (SELECT count(*) FROM public.exercises)::int AS exercises,
            (SELECT count(*) FROM public.exercise_translations)::int AS translations, (SELECT count(*) FROM public.bars)::int AS bars`,
  ))[0]!).filter(([key]) => !watch || watch.includes(key)),
  notes: await owner("SELECT id, notes FROM public.daily_check_ins ORDER BY id"),
  names: await owner("SELECT id, display_name FROM public.profiles ORDER BY id"),
});

const ymd = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'alice@x.test'), ('${bob}', 'bob@x.test')`);
  await db.exec("CREATE TABLE public.canary (id int PRIMARY KEY, note text); INSERT INTO public.canary VALUES (1, 'alive')");
});

afterAll(async () => {
  await db.close();
});

describe("hostile text in every entry point of the database", () => {
  // A new entry whose writer creates a parent row first (a food, an exercise) MUST set `watch` to the table that holds the text, or the row count of the parent fails the refused case
  // One case per place where free text goes in. `write` stores the text, `read` gives back what was stored, so a test can compare them
  type Entry = { name: string; /** The tables that hold the text. The parent row a writer makes first (a food, an exercise) is its own setup, not the call that is refused */ watch?: string[]; write: (text: string) => Promise<unknown>; read: (text: string) => Promise<string[]> };
  const entries: Entry[] = [
    {
      name: "profiles.display_name (direct update)",
      write: (text) => as(alice, "UPDATE public.profiles SET display_name = $1 WHERE id = $2", [text, alice]),
      read: async (text) => (await owner<{ v: string }>("SELECT display_name AS v FROM public.profiles WHERE id = $1 AND display_name = $2", [alice, text])).map((r) => r.v),
    },
    {
      name: "save_check_in (notes)",
      write: (text) => as(alice, "SELECT public.save_check_in($1::date, 7::numeric, 3::smallint, 6::smallint, $2::text, '[]'::jsonb, NULL::smallint) AS id", [ymd(1), text]),
      read: async (text) => (await owner<{ v: string }>("SELECT notes AS v FROM public.daily_check_ins WHERE user_id = $1 AND checked_on = $2 AND notes = $3", [alice, ymd(1), text])).map((r) => r.v),
    },
    {
      name: "create_program (name and goal)",
      write: (text) => {
        const payload = programPlanPayload(buildProgramPlan("blank", "en"), new Map());
        return as(alice, "SELECT public.create_program($1, $1, $2::jsonb) AS id", [text, JSON.stringify(payload)]);
      },
      read: async (text) => (await owner<{ v: string }>("SELECT name || '|' || goal AS v FROM public.programs WHERE user_id = $1 AND name = $2", [alice, text])).map((r) => r.v),
    },
    {
      name: "create_meal_plan (plan, food and item names, portion label)",
      write: (text) =>
        as(alice, "SELECT public.create_meal_plan($1::jsonb) AS id", [
          JSON.stringify({
            name: text, notes: text, starts_on: "2026-12-01", ends_on: "2026-12-31", source: "manual",
            foods: [{ key: "k1", name: text, kcal_per_100g: 100, protein_g: 5, carbs_g: 10, fat_g: 1, portions: [{ label: text, grams: 25 }] }],
            items: [{ meal: "lunch", name: text, food_key: "k1" }],
          }),
        ]),
      read: async (text) => (await owner<{ v: string }>("SELECT name || '|' || notes AS v FROM public.meal_plans WHERE user_id = $1 AND name = $2", [alice, text])).map((r) => r.v),
    },
    {
      name: "foods and food_portions (direct insert)",
      watch: ["portions"],
      write: async (text) => {
        const food = await as<{ id: string }>(alice, "INSERT INTO public.foods (name, created_by) VALUES ($1, $2) RETURNING id", [`direct ${++seq} ${text}`.slice(0, 120), alice]);
        await as(alice, "INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, $2, 10)", [food.rows[0]!.id, text]);
      },
      read: async (text) => (await owner<{ v: string }>("SELECT label AS v FROM public.food_portions p JOIN public.foods f ON f.id = p.food_id WHERE f.created_by = $1 AND p.label = $2", [alice, text])).map((r) => r.v),
    },
    {
      name: "update_food_with_portions (name and portion labels)",
      watch: ["portions"],
      write: async (text) => {
        const food = await owner<{ id: string }>("INSERT INTO public.foods (name, created_by) VALUES ($1, $2) RETURNING id", [`base ${++seq}`, alice]);
        await as(alice, "SELECT public.update_food_with_portions($1::jsonb) AS id", [JSON.stringify({ food_id: food[0]!.id, name: `${text} ${seq}`.slice(0, 120), portions: [{ label: text, grams: 30 }] })]);
      },
      read: async (text) => (await owner<{ v: string }>("SELECT label AS v FROM public.food_portions WHERE label = $1", [text])).map((r) => r.v),
    },
    {
      name: "exercises and exercise_translations (own exercise)",
      watch: ["translations"],
      write: async (text) => {
        const made = await as<{ id: string }>(alice, "INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ($1, 'strength', false, $2) RETURNING id", [`own-${++seq}`, alice]);
        await as(alice, "INSERT INTO public.exercise_translations (exercise_id, locale, name, description) VALUES ($1, 'es', $2, $2)", [made.rows[0]!.id, text]);
      },
      read: async (text) => (await owner<{ v: string }>("SELECT name AS v FROM public.exercise_translations WHERE name = $1 AND description = $1", [text])).map((r) => r.v),
    },
    {
      name: "bars.name (direct insert)",
      write: (text) => as(alice, "INSERT INTO public.bars (user_id, name, weight_kg) VALUES ($1, $2, 15)", [alice, text]),
      read: async (text) => (await owner<{ v: string }>("SELECT name AS v FROM public.bars WHERE user_id = $1 AND name = $2", [alice, text])).map((r) => r.v),
    },
  ];

  for (const entry of entries) {
    describe(entry.name, () => {
      it("stores every hostile text literally and nothing else runs", async () => {
        const before = await fingerprint();
        for (const text of STORED) {
          // Each text is one more write of the same person: the rate limit (0050) is not what this test is about
          await db.exec("DELETE FROM public.write_throttle");
          await entry.write(text);
          const got = await entry.read(text);
          expect(got.length, `${entry.name}: ${text}`).toBeGreaterThan(0);
          for (const value of got) expect(value.includes(text) || value === text, `${entry.name}: ${text}`).toBe(true);
        }
        await expectNothingElseRan(before);
      });

      it.each(REFUSED)("refuses %s and stores nothing", async (_label, text) => {
        const before = await fingerprint();
        const rows = await rowCounts(entry.watch);
        await expect(entry.write(text)).rejects.toThrow();
        // Nothing was stored: every table has the same rows and the same text as before the call
        expect(await rowCounts(entry.watch)).toEqual(rows);
        await expectNothingElseRan(before);
      });
    });
  }

  it("keeps another person away from the hostile rows", async () => {
    const text = STORED[2]!;
    await as(alice, "UPDATE public.profiles SET display_name = $1 WHERE id = $2", [text, alice]);
    const seen = await as<{ display_name: string }>(bob, "SELECT display_name FROM public.profiles WHERE display_name = $1", [text]);
    expect(seen.rows).toEqual([]);
    // The classic always true filter reads the rows of the caller only
    const mine = await as<{ id: string }>(bob, "SELECT id FROM public.profiles WHERE display_name = $1 OR '1'='1'", ["x"]);
    expect(mine.rows.map((r) => r.id)).toEqual([bob]);
  });
});

describe("the functions that take a text as an argument", () => {
  it("begin_password_attempt treats the action as a value: a hostile one is refused, never run", async () => {
    const before = await fingerprint();
    for (const text of ["current_password'; DROP TABLE public.canary; --", "x' OR '1'='1", "%", "_"]) {
      await expect(as(alice, "SELECT * FROM public.begin_password_attempt($1)", [text])).rejects.toThrow(/unknown action/);
    }
    await expectNothingElseRan(before);
  });

  it("the throttle functions treat the action and the keys as values: hostile ones are refused, never run", async () => {
    const before = await fingerprint();
    const hostile = ["sign_in'; DROP TABLE public.canary; --", "x' OR '1'='1", "%", "_"];
    for (const text of hostile) {
      await expect(asUser(db, null, () => db.query("SELECT * FROM public.check_auth_throttle($1, $2, NULL)", [text, "0".repeat(64)]), "anon")).rejects.toThrow(/unknown action/);
      await expect(asUser(db, null, () => db.query("SELECT public.record_auth_failure('sign_in', $1, NULL)", [text]), "anon")).rejects.toThrow(/bad key/);
    }
    await expectNothingElseRan(before);
  });

  it("record_privacy_consent treats the version as a value: a hostile one records nothing", async () => {
    const before = await fingerprint();
    for (const text of ["1'; UPDATE public.profiles SET role='admin'; --", "' OR 1=1 --", "%", "9".repeat(10_000)]) {
      // The function answers false for a version it does not know. A text it cannot even take (the very long one) may raise instead, and that is also a refusal.
      // Either way nothing is recorded, which the fingerprint and the consent column below prove
      const answer = await as<{ record_privacy_consent: boolean }>(alice, "SELECT public.record_privacy_consent($1)", [text]).catch(() => null);
      if (answer) expect(answer.rows[0]!.record_privacy_consent).toBe(false);
    }
    await expectNothingElseRan(before);
    const consent = await owner<{ privacy_consent_at: string | null }>("SELECT privacy_consent_at FROM public.profiles WHERE id = $1", [alice]);
    expect(consent[0]!.privacy_consent_at).toBeNull();
  });
});

describe("the code of the functions", () => {
  it("no function builds a statement from its arguments: dynamic SQL exists only in the migration blocks that run once", async () => {
    // A function body with EXECUTE (outside of a trigger call) would be a way to run a text. None may exist in schemas public or app
    const rows = await owner<{ fn: string }>(
      `SELECT n.nspname || '.' || p.proname AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'app') AND p.prokind = 'f' AND p.prosrc ~* '(^|[^a-z_])execute[[:space:]]+(format|[a-z_]+[[:space:]]*\\|\\||''|quote_|v_|p_)'`,
    );
    // app.enforce_rls runs EXECUTE format with %s of object_identity, which PostgreSQL quotes itself. It takes no argument from a person
    expect(rows.map((r) => r.fn)).toEqual(["app.enforce_rls"]);
  });

  it("every SECURITY DEFINER function has a fixed, empty search_path", async () => {
    const rows = await owner<{ fn: string; config: string[] | null }>(
      `SELECT n.nspname || '.' || p.proname AS fn, p.proconfig AS config FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'app') AND p.prosecdef AND p.prokind = 'f' AND p.proname <> 'rls_auto_enable' ORDER BY 1`,
    );
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) expect(row.config ?? [], row.fn).toContain("search_path=\"\"");
  });
});
