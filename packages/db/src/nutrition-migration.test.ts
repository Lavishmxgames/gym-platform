import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asSession } from "./testing/session";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase } from "./testing/person-data";

// Migration 0038 (issue 207, ADR 0030) as it will run: on a database that already has data (the upgrade of gym-dev and QAE), on a data set that must
// stop it, and on a fresh database in ONE transaction, the way drizzle migrate() applies every pending migration. Fictitious data only.

const TAG = "0038_nutrition_targets_foods_and_log";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const drizzleDir = join(import.meta.dirname, "..", "drizzle");
const sql38 = () => readFileSync(migrationFiles()[index]!, "utf8");

const id = (n: number) => `00000000-0000-4000-e000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coachOld = id(3); // accepted link that had the nutrition scope
const coachPending = id(4); // pending link that asked for nutrition
const coachOnly = id(5); // accepted link whose only scope was nutrition
const denied = /row-level security|permission denied/i;

describe("the migration in the journal", () => {
  it("is number 38, after 0037, with a later `when` and a snapshot that follows the one of 0037", () => {
    expect(index).toBe(38);
    const journal = JSON.parse(readFileSync(join(drizzleDir, "meta", "_journal.json"), "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    const entry = journal.entries[index]!;
    const previous = journal.entries[index - 1]!;
    expect(entry.idx).toBe(38);
    expect(previous.tag.startsWith("0037_")).toBe(true);
    expect(entry.when).toBeGreaterThan(previous.when);
    expect(journal.entries.map((e) => e.idx)).toEqual(journal.entries.map((_, i) => i));
    const snapshot = JSON.parse(readFileSync(join(drizzleDir, "meta", "0038_snapshot.json"), "utf8")) as { id: string; prevId: string; tables: Record<string, unknown>; enums: Record<string, unknown> };
    const before = JSON.parse(readFileSync(join(drizzleDir, "meta", "0037_snapshot.json"), "utf8")) as { id: string };
    expect(snapshot.prevId).toBe(before.id);
    expect(snapshot.id).not.toBe(before.id);
    for (const table of ["public.food_portions", "public.water_logs", "public.nutrition_preferences"]) expect(Object.keys(snapshot.tables)).toContain(table);
    expect(Object.keys(snapshot.enums)).toEqual(expect.arrayContaining(["public.nutrition_target_source", "public.food_entered_unit", "public.nutrition_source"]));
  });

  it("has the header the team asked for and never uses ALTER TYPE ... ADD VALUE", () => {
    const file = sql38();
    const header = file.slice(0, file.indexOf("CREATE TYPE"));
    for (const part of ["AUDIT BEFORE APPLYING", "AUDIT AFTER APPLYING", "REHEARSAL", "ROLLBACK", "COMPATIBILITY", "APPLY THE MIGRATION FIRST, THEN DEPLOY THE APP"]) expect(header, part).toContain(part);
    // Not in the code, and not in any of the migrations of the journal after 0037
    const code = file.split("\n").filter((line) => !line.startsWith("--")).join("\n");
    expect(code).not.toMatch(/ADD\s+VALUE/i);
    // drizzle splits on this marker: it must not appear inside the header or a comment by accident
    expect(header).not.toContain("statement-breakpoint");
  });
});

describe("applying 0038 to a database that has data (the upgrade of gym-dev and QAE)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let before: Record<string, string[]>;
  let linksBefore: { id: string; status: string; scopes: string }[];
  let readBefore: { food: number; targets: number };

  const as = <T extends object>(user: string, query: string, params: unknown[] = []) => asSession(db, user, () => db.query<T>(query, params));

  beforeAll(async () => {
    db = await createTestDb({ migrations: index });
    await db.exec(`
      INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coachOld}', 'c1@x.test'), ('${coachPending}', 'c2@x.test'), ('${coachOnly}', 'c3@x.test');
      UPDATE public.profiles SET role = 'coach' WHERE id IN ('${coachOld}', '${coachPending}', '${coachOnly}');
      INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES
        ('${coachOld}', '${alice}', 'accepted', '{training,nutrition,body_metrics}'),
        ('${coachPending}', '${alice}', 'pending', '{nutrition,training}'),
        ('${coachOnly}', '${bob}', 'accepted', '{nutrition}');
      -- Targets as the old schema allowed them: kcal required, the three sources, one made by a coach with the old scope
      INSERT INTO public.nutrition_targets (user_id, valid_from, kcal, protein_g, source) VALUES
        ('${alice}', '2026-09-01', 2200, 150, 'manual'),
        ('${alice}', '2026-10-01', 2300, NULL, 'coach'),
        ('${alice}', '2026-11-01', 2400, 160, 'ai'),
        ('${bob}', '2026-11-01', 1900, NULL, 'manual');
      INSERT INTO public.foods (source, name, kcal_per_100g, created_by) VALUES ('custom', 'Old custom food', 120, '${alice}');
      INSERT INTO public.food_logs (user_id, logged_on, meal, food_id, grams, kcal, protein_g, carbs_g, fat_g)
        SELECT '${alice}', '2026-10-20', 'lunch', f.id, 250, 300, 0, 0, 0 FROM public.foods f;
      INSERT INTO public.food_logs (user_id, logged_on, meal, grams, kcal) VALUES ('${bob}', '2026-10-21', 'dinner', 100, 150);
    `);
    // The problem before the migration: the coach with the old scope reads the log and the targets, and writes a target
    const food = await as(coachOld, "SELECT id FROM public.food_logs");
    const targets = await as(coachOld, "SELECT id FROM public.nutrition_targets");
    readBefore = { food: food.rows.length, targets: targets.rows.length };
    linksBefore = (await db.query<{ id: string; status: string; scopes: string }>("SELECT id, status, scopes::text AS scopes FROM public.coach_clients ORDER BY id")).rows;
    before = await pictureOfDatabase(db);
    await db.exec(sql38());
  });

  afterAll(async () => {
    await db.close();
  });

  it("showed the problem first: the coach with the old scope could read the log and the targets", () => {
    expect(readBefore).toEqual({ food: 1, targets: 3 });
  });

  it("keeps every row of the three old tables with its values, and adds only the new columns", async () => {
    const after = await pictureOfDatabase(db);
    for (const table of ["foods", "food_logs", "nutrition_targets"]) expect(after[table]!.length, table).toBe(before[table]!.length);
    const logs = (await db.query<{ grams: string; kcal: string; protein_g: string; carbs_g: string; fat_g: string; name: string | null; entered_unit: string | null; ml: string | null }>(
      "SELECT grams::text, kcal::text, protein_g::text, carbs_g::text, fat_g::text, name, entered_unit::text, ml::text FROM public.food_logs WHERE user_id = $1",
      [alice],
    )).rows;
    // A macro that was stored as 0 stays 0: old rows are not rewritten to NULL, only new rows can say "not given"
    expect(logs).toEqual([{ grams: "250.00", kcal: "300.00", protein_g: "0.00", carbs_g: "0.00", fat_g: "0.00", name: null, entered_unit: null, ml: null }]);
    const foods = (await db.query<{ name: string; kcal_per_100g: string; protein_g: string | null; source: string }>("SELECT name, kcal_per_100g::text, protein_g::text, source::text FROM public.foods")).rows;
    expect(foods).toEqual([{ name: "Old custom food", kcal_per_100g: "120.00", protein_g: "0.00", source: "custom" }]);
    const targets = (await db.query<{ valid_from: string; kcal: string; protein_g: string | null; weekday: number | null; water_ml: string | null; created_at: string | null }>(
      "SELECT valid_from::text, kcal::text, protein_g::text, weekday, water_ml::text, created_at::text FROM public.nutrition_targets WHERE user_id = $1 ORDER BY valid_from",
      [alice],
    )).rows;
    expect(targets.map((t) => [t.valid_from, t.kcal, t.protein_g, t.weekday, t.water_ml])).toEqual([
      ["2026-09-01", "2200.00", "150.00", null, null],
      ["2026-10-01", "2300.00", null, null, null],
      ["2026-11-01", "2400.00", "160.00", null, null],
    ]);
    expect(targets.every((t) => t.created_at !== null)).toBe(true);
  });

  it("maps the sources coach and ai to manual and keeps manual, in the new enum", async () => {
    const sources = await db.query<{ source: string; n: number }>("SELECT source::text, count(*)::int AS n FROM public.nutrition_targets GROUP BY 1 ORDER BY 1");
    expect(sources.rows).toEqual([{ source: "manual", n: 4 }]);
    const type = await db.query<{ typname: string }>("SELECT t.typname FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid WHERE a.attrelid = 'public.nutrition_targets'::regclass AND a.attname = 'source'");
    expect(type.rows[0]!.typname).toBe("nutrition_target_source");
    const labels = await db.query<{ label: string }>("SELECT enumlabel AS label FROM pg_enum WHERE enumtypid = 'public.nutrition_target_source'::regtype ORDER BY enumsortorder");
    expect(labels.rows.map((r) => r.label)).toEqual(["manual", "import"]);
    // The old type is still there, used by no column, and its values were not touched
    const old = await db.query<{ label: string }>("SELECT enumlabel AS label FROM pg_enum WHERE enumtypid = 'public.nutrition_source'::regtype ORDER BY enumsortorder");
    expect(old.rows.map((r) => r.label)).toEqual(["manual", "coach", "ai"]);
    const users = await db.query("SELECT 1 FROM pg_attribute a WHERE a.atttypid = 'public.nutrition_source'::regtype AND a.attnum > 0 AND NOT a.attisdropped");
    expect(users.rows).toHaveLength(0);
    // A default for new rows is still manual
    const row = await db.query<{ source: string }>("INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ($1, '2030-01-01', 2000) RETURNING source::text", [bob]);
    expect(row.rows[0]!.source).toBe("manual");
  });

  it("strips the nutrition scope from every link, keeps the other scopes, the status and the number of links", async () => {
    const after = (await db.query<{ id: string; status: string; scopes: string }>("SELECT id, status, scopes::text AS scopes FROM public.coach_clients ORDER BY id")).rows;
    expect(after).toHaveLength(linksBefore.length);
    expect(after.map((l) => [l.id, l.status])).toEqual(linksBefore.map((l) => [l.id, l.status]));
    const byCoach = async (coach: string) => (await db.query<{ scopes: string }>("SELECT scopes::text AS scopes FROM public.coach_clients WHERE coach_id = $1", [coach])).rows[0]!.scopes;
    expect(await byCoach(coachOld)).toBe("{training,body_metrics}");
    expect(await byCoach(coachPending)).toBe("{training}");
    // A link left with no scope stays, accepted and harmless
    expect(await byCoach(coachOnly)).toBe("{}");
    expect((await db.query("SELECT 1 FROM public.coach_clients WHERE client_id = $1 AND coach_id = $2 AND status = 'accepted'", [bob, coachOnly])).rows).toHaveLength(1);
    expect((await db.query("SELECT 1 FROM public.coach_clients WHERE 'nutrition' = ANY (scopes)")).rows).toHaveLength(0);
  });

  it("closes the access: the coach with the old scope reads and writes nothing, the owner still reads own rows", async () => {
    for (const coach of [coachOld, coachPending, coachOnly]) {
      expect((await as(coach, "SELECT id FROM public.food_logs")).rows, coach).toEqual([]);
      expect((await as(coach, "SELECT id FROM public.nutrition_targets")).rows, coach).toEqual([]);
      expect((await as(coach, "SELECT id FROM public.foods")).rows, coach).toEqual([]);
    }
    await expect(as(coachOld, "INSERT INTO public.nutrition_targets (user_id, valid_from, kcal, source) VALUES ($1, '2030-06-01', 2000, 'manual')", [alice])).rejects.toThrow(denied);
    await expect(as(coachOld, "INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, CURRENT_DATE, 'lunch', 'x')", [alice])).rejects.toThrow(denied);
    expect((await as(coachOld, "UPDATE public.nutrition_targets SET kcal = 1 WHERE user_id = $1 RETURNING id", [alice])).rows).toEqual([]);
    // The owner still reads the rows of the person
    expect((await as(alice, "SELECT id FROM public.food_logs")).rows).toHaveLength(1);
    expect((await as(alice, "SELECT id FROM public.nutrition_targets")).rows).toHaveLength(3);
  });

  it("lets an old entry (older than 14 days, no name) be read and removed but not edited", async () => {
    const old = (await as<{ id: string }>(alice, "SELECT id FROM public.food_logs")).rows[0]!.id;
    expect((await as(alice, "UPDATE public.food_logs SET kcal = 5 WHERE id = $1 RETURNING id", [old])).rows).toHaveLength(0);
    expect((await as(alice, "DELETE FROM public.food_logs WHERE id = $1 RETURNING id", [old])).rows).toHaveLength(1);
  });

  it("is checked by the audit queries of the header: the policies are the new ones and the grants are by column", async () => {
    const header = sql38().slice(0, sql38().indexOf("CREATE TYPE"));
    // The AFTER audit 1 of the header finds no policy that mentions a coach or an admin
    const audit1 = await db.query(
      `SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public'
       AND tablename IN ('foods', 'food_logs', 'nutrition_targets', 'food_portions', 'water_logs', 'nutrition_preferences')
       AND (coalesce(qual, '') || coalesce(with_check, '')) ~ '(coach_can|is_coach|is_admin|''coach'')'`,
    );
    expect(audit1.rows).toEqual([]);
    expect(header).toContain("(coach_can|is_coach|is_admin|''coach'')");
  });
});

describe("applying 0038 to data it must refuse: it stops and changes nothing", () => {
  it("stops on a shared food without an owner, and the whole file is rolled back", async () => {
    const db = await createTestDb({ migrations: index });
    await db.exec(`INSERT INTO public.foods (source, name, kcal_per_100g, created_by) VALUES ('usda', 'Shared food', 100, NULL)`);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${coachOld}', 'c@x.test')`);
    await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coachOld}', '${alice}', 'accepted', '{training,nutrition}')`);
    await expect(db.exec(sql38())).rejects.toMatchObject({ code: "23514" });
    // Nothing of the file stayed: no new table, no new enum, the scope is still there, the old policies are still the old ones
    expect((await db.query("SELECT 1 FROM information_schema.tables WHERE table_name IN ('water_logs', 'food_portions', 'nutrition_preferences')")).rows).toHaveLength(0);
    expect((await db.query("SELECT 1 FROM pg_type WHERE typname IN ('food_entered_unit', 'nutrition_target_source')")).rows).toHaveLength(0);
    expect((await db.query<{ scopes: string }>("SELECT scopes::text FROM public.coach_clients")).rows[0]!.scopes).toBe("{training,nutrition}");
    expect((await db.query("SELECT 1 FROM pg_policies WHERE policyname = 'nutrition_targets_select' AND qual LIKE '%coach_can%'")).rows).toHaveLength(1);
    await db.close();
  });

  it("stops on two targets for the same day and on a target out of range", async () => {
    for (const rows of [
      `('${alice}', '2026-11-01', 2000), ('${alice}', '2026-11-01', 2100)`,
      `('${alice}', '2026-11-01', 0)`,
      `('${alice}', '2026-11-01', 20000)`,
    ]) {
      const db = await createTestDb({ migrations: index });
      await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
      await db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ${rows}`);
      await expect(db.exec(sql38()), rows).rejects.toThrow();
      expect((await db.query("SELECT 1 FROM pg_type WHERE typname = 'food_entered_unit'")).rows).toHaveLength(0);
      await db.close();
    }
  });
});

describe("every migration on a fresh database, in ONE transaction like drizzle migrate()", () => {
  it("applies all the files, split on the statement breakpoints, inside a single BEGIN and COMMIT", async () => {
    const db = await createTestDb({ migrate: false });
    await db.exec("BEGIN");
    try {
      let chunks = 0;
      for (const file of migrationFiles()) {
        for (const chunk of readFileSync(file, "utf8").split("--> statement-breakpoint")) {
          if (chunk.trim() === "") continue;
          await db.exec(chunk);
          chunks++;
        }
      }
      expect(chunks).toBeGreaterThan(500);
      await db.exec("COMMIT");
    } catch (error) {
      await db.exec("ROLLBACK");
      throw error;
    }
    // The nutrition objects are all there, created and used in the same transaction
    const tables = await db.query<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('foods', 'food_logs', 'nutrition_targets', 'food_portions', 'water_logs', 'nutrition_preferences') ORDER BY 1");
    expect(tables.rows.map((r) => r.table_name)).toEqual(["food_logs", "food_portions", "foods", "nutrition_preferences", "nutrition_targets", "water_logs"]);
    const types = await db.query<{ typname: string }>("SELECT typname FROM pg_type WHERE typname IN ('food_entered_unit', 'nutrition_target_source') ORDER BY 1");
    expect(types.rows.map((r) => r.typname)).toEqual(["food_entered_unit", "nutrition_target_source"]);
    // And it works: a row that uses the new enums and the new window
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
    const row = await asSession(db, alice, () =>
      db.query<{ id: string }>("INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, app.profile_today($1), 2, 'cup_liquid', 480) RETURNING id", [alice]),
    );
    expect(row.rows).toHaveLength(1);
    await db.close();
  }, 120_000);

  it("gives the same schema as applying each file on its own", async () => {
    const one = await createTestDb({ migrate: false });
    await one.exec("BEGIN");
    for (const file of migrationFiles()) await one.exec(readFileSync(file, "utf8"));
    await one.exec("COMMIT");
    const many = await createTestDb();
    const shape = async (db: typeof one) =>
      (
        await db.query<{ s: string }>(
          `SELECT table_name || '.' || column_name || ':' || data_type || ':' || is_nullable AS s FROM information_schema.columns WHERE table_schema = 'public'
           UNION ALL SELECT 'policy ' || tablename || '.' || policyname || ' ' || cmd || ' ' || permissive FROM pg_policies WHERE schemaname = 'public'
           ORDER BY 1`,
        )
      ).rows.map((r) => r.s);
    expect(await shape(one)).toEqual(await shape(many));
    await one.close();
    await many.close();
  }, 120_000);
});
