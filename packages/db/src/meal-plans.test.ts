import type { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync, type Dirent } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase, seedPerson } from "./testing/person-data";
import { asSession } from "./testing/session";

// Migration 0039 (issue 208, ADR 0030 and 0029): the prescribed menu and public.create_meal_plan(jsonb). Real roles and real policies on PGlite.
// The tests try to break it: other people, a coach with an accepted link, an admin, anonymous, the food of somebody else, a second active plan,
// the caps, every range and CHECK, hostile and malformed payloads, a failure in the middle, the upgrade of a database that has data, and a fresh
// database in ONE transaction. All data is fictitious (the example in docs/examples).

const id = (n: number) => `00000000-0000-4000-f000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coach = id(3);
const admin = id(4);
const rls = /row-level security/i;
const noGrant = /permission denied/i;
const TAG = "0039_meal_plans_and_create_meal_plan";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const drizzleDir = join(import.meta.dirname, "..", "drizzle");
const sql39 = () => readFileSync(migrationFiles()[index]!, "utf8");

let db: PGlite;
let aliceFood = "";
let bobFood = "";

type Role = "authenticated" | "anon";
const q = <T extends object = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = [], role: Role = "authenticated") =>
  asSession(db, user, () => db.query<T>(sql, params), { role });
const create = (user: string | null, payload: unknown, role: Role = "authenticated") =>
  q<{ id: string }>(user, "SELECT public.create_meal_plan($1::jsonb) AS id", [JSON.stringify(payload)], role);
const count = async (sql: string, params: unknown[] = []) => Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM (${sql}) t`, params)).rows[0]!.n);
/** The error of a call, with everything a client could read: message, code and detail */
const failure = async (call: Promise<unknown>) => {
  try {
    await call;
  } catch (error) {
    const e = error as { message?: string; code?: string; detail?: string; hint?: string };
    return { message: e.message ?? "", code: e.code, all: JSON.stringify({ m: e.message, d: e.detail, h: e.hint }) };
  }
  throw new Error("expected the call to fail");
};

const planOf = (user: string, name = "Plan") => q<{ id: string }>(user, "INSERT INTO public.meal_plans (user_id, name) VALUES ($1, $2) RETURNING id", [user, name]);
const itemOf = (user: string, plan: string, columns = "", values = "") =>
  q<{ id: string }>(user, `INSERT INTO public.meal_plan_items (meal_plan_id, meal, name${columns}) VALUES ($1, 'lunch', 'Test item'${values}) RETURNING id`, [plan]);

const example = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "docs", "examples", "nutrition-import.example.json"), "utf8")) as {
  name: string;
  notes: string;
  foods: { name: string; kcalPer100g: number; proteinPer100g: number; carbsPer100g: number; fatPer100g: number; portions: { label: string; grams: number }[] }[];
  menu: { weekday?: number; meals: { meal: string; items: { food?: string; text?: string; amount?: number; unit?: string; portion?: string; kcal?: number; notes?: string }[] }[] }[];
};

/** What the import screen (issue 211) will send: the file mapped to the payload, canonical grams and ml included. Targets are not part of it */
function payloadFromExample() {
  const foods = example.foods.map((f) => ({
    key: f.name, name: f.name, kcal_per_100g: f.kcalPer100g, protein_g: f.proteinPer100g, carbs_g: f.carbsPer100g, fat_g: f.fatPer100g,
    portions: f.portions,
  }));
  const items = example.menu.flatMap((day) =>
    day.meals.flatMap((m) =>
      m.items.map((it) => {
        const out: Record<string, unknown> = { meal: m.meal, name: it.text ?? it.food };
        if (day.weekday) out.weekday = day.weekday;
        if (it.food) out.food_key = it.food;
        if (it.amount !== undefined && it.unit) {
          out.entered_value = it.amount;
          out.entered_unit = it.unit;
          if (it.unit === "portion") {
            out.portion_label = it.portion;
            out.grams = it.amount * example.foods.find((f) => f.name === it.food)!.portions.find((p) => p.label === it.portion)!.grams;
          } else if (it.unit === "g") out.grams = it.amount;
          else if (it.unit === "cup_liquid") out.ml = it.amount * 240;
        }
        if (it.kcal !== undefined) out.kcal = it.kcal;
        if (it.notes) out.notes = it.notes;
        return out;
      }),
    ),
  );
  return { name: example.name, notes: example.notes, source: "import", foods, items };
}

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test'), ('${admin}', 'ad@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    -- The coach has an accepted link with every scope that can still be granted
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training,body_metrics,health_samples}');
  `);
  aliceFood = (await db.query<{ id: string }>("INSERT INTO public.foods (name, kcal_per_100g, created_by) VALUES ('Alice oats', 380, $1) RETURNING id", [alice])).rows[0]!.id;
  bobFood = (await db.query<{ id: string }>("INSERT INTO public.foods (name, kcal_per_100g, created_by) VALUES ('Bob rice', 130, $1) RETURNING id", [bob])).rows[0]!.id;
});

afterAll(async () => {
  await db.close();
});

describe("the migration in the journal", () => {
  it("is number 39, after 0038, with a later `when` and a snapshot that follows the one of 0038", () => {
    expect(index).toBe(39);
    const journal = JSON.parse(readFileSync(join(drizzleDir, "meta", "_journal.json"), "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    const entry = journal.entries[index]!;
    const previous = journal.entries[index - 1]!;
    expect(entry.idx).toBe(39);
    expect(previous.tag.startsWith("0038_")).toBe(true);
    expect(entry.when).toBeGreaterThan(previous.when);
    expect(journal.entries.map((e) => e.idx)).toEqual(journal.entries.map((_, i) => i));
    const snapshot = JSON.parse(readFileSync(join(drizzleDir, "meta", "0039_snapshot.json"), "utf8")) as { id: string; prevId: string; tables: Record<string, unknown>; enums: Record<string, unknown> };
    const before = JSON.parse(readFileSync(join(drizzleDir, "meta", "0038_snapshot.json"), "utf8")) as { id: string };
    expect(snapshot.prevId).toBe(before.id);
    expect(snapshot.id).not.toBe(before.id);
    expect(Object.keys(snapshot.tables)).toEqual(expect.arrayContaining(["public.meal_plans", "public.meal_plan_items"]));
    expect(Object.keys(snapshot.enums)).toContain("public.meal_plan_source");
  });

  it("has the header the team asked for, creates the enum in this file and never uses ALTER TYPE ... ADD VALUE", () => {
    const file = sql39();
    const header = file.slice(0, file.indexOf("CREATE TYPE"));
    for (const part of ["AUDIT BEFORE APPLYING", "AUDIT AFTER APPLYING", "REHEARSAL", "ROLLBACK", "COMPATIBILITY", "APPLY THE MIGRATION FIRST, THEN DEPLOY THE APP"]) expect(header, part).toContain(part);
    expect(file).toContain('CREATE TYPE "public"."meal_plan_source" AS ENUM(\'manual\', \'import\')');
    const code = file.split("\n").filter((line) => !line.startsWith("--")).join("\n");
    expect(code).not.toMatch(/ADD\s+VALUE/i);
    expect(header).not.toContain("statement-breakpoint");
  });

  // The exact files that may name the menu tables or the functions: the import (issue 211, inserts drafts only) and the menus screens (issue 212, which
  // change status ONLY through the functions of 0040, see the test below). Nothing else, and no entry that is not needed
  const ALLOWED_CALLERS = [
    "apps/web/src/app/[locale]/app/home-page-nutrition.test.ts",
    "apps/web/src/app/[locale]/app/nutrition/menus/[id]/page.tsx",
    "apps/web/src/app/[locale]/app/nutrition/menus/page.tsx",
    "apps/web/src/app/[locale]/app/nutrition/nutrition-log-pages.test.ts",
    "apps/web/src/app/[locale]/app/nutrition/nutrition-menus-pages.test.ts",
    "apps/web/src/app/[locale]/app/nutrition/nutrition-saved-data-page.test.ts",
    "apps/web/src/app/[locale]/app/nutrition/saved-data/page.tsx",
    "apps/web/src/app/actions/nutrition-import.test.ts",
    "apps/web/src/app/actions/nutrition-import.ts",
    "apps/web/src/app/actions/nutrition-menus.test.ts",
    "apps/web/src/app/actions/nutrition-menus.ts",
    "apps/web/src/components/nutrition/menu-actions.tsx",
    "apps/web/src/lib/nutrition-menus.ts",
    "packages/shared/src/nutrition-import-plan.test.ts",
    "packages/shared/src/nutrition-import-plan.ts",
    "packages/shared/src/nutrition-import.test.ts",
    "packages/shared/src/nutrition-import.ts",
    "packages/shared/src/nutrition-menu.test.ts",
    "packages/shared/src/nutrition-menu.ts",
  ];
  it("is used only by the import of issue 211: nothing else in apps or in the other packages names the tables or the function", () => {
    // The compatibility claim of the header (apply the migration first, then deploy) holds only while this is true
    const roots = [join(import.meta.dirname, "..", "..", "..", "apps"), join(import.meta.dirname, "..", "..", "shared", "src")];
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSafe(dir)) {
        if (entry.name === "node_modules" || entry.name === ".next") continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.(ts|tsx|sql|mjs)$/.test(entry.name) && /meal_plan|create_meal_plan|mealPlan/.test(readFileSync(path, "utf8"))) hits.push(path.replaceAll("\\", "/").replace(/^.*\/(apps|packages)\//, "$1/"));
      }
    };
    roots.forEach(walk);
    // The import (issue 211) is the one caller: the app is deployed after the migration, as the header says
    expect(hits.sort()).toEqual(ALLOWED_CALLERS);
  });
});

function readdirSafe(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

describe("owner only: nobody but the person reads or writes a menu", () => {
  let plan = "";
  let item = "";
  beforeAll(async () => {
    plan = (await planOf(alice, "Alice menu")).rows[0]!.id;
    item = (await itemOf(alice, plan)).rows[0]!.id;
  });

  it("lets the owner read, edit and delete the own plan and its items", async () => {
    expect((await q(alice, "SELECT id FROM public.meal_plans WHERE id = $1", [plan])).rows).toHaveLength(1);
    expect((await q(alice, "SELECT id FROM public.meal_plan_items WHERE id = $1", [item])).rows).toHaveLength(1);
    expect((await q(alice, "UPDATE public.meal_plans SET name = 'Renamed', notes = 'n' WHERE id = $1 RETURNING id", [plan])).rows).toHaveLength(1);
    expect((await q(alice, "UPDATE public.meal_plan_items SET name = 'Renamed item', position = 3 WHERE id = $1 RETURNING id", [item])).rows).toHaveLength(1);
    const extra = (await planOf(alice, "To delete")).rows[0]!.id;
    await itemOf(alice, extra);
    expect((await q(alice, "DELETE FROM public.meal_plans WHERE id = $1 RETURNING id", [extra])).rows).toHaveLength(1);
    // The items go with the plan (ON DELETE CASCADE)
    expect(await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1", [extra])).toBe(0);
  });

  it("shows another person, a coach with an accepted link and every scope, and an admin no row", async () => {
    for (const user of [bob, coach, admin]) {
      expect((await q(user, "SELECT id FROM public.meal_plans")).rows, `plans of ${user}`).toHaveLength(0);
      expect((await q(user, "SELECT id FROM public.meal_plan_items")).rows, `items of ${user}`).toHaveLength(0);
      expect((await q(user, "SELECT id FROM public.meal_plans WHERE id = $1", [plan])).rows).toHaveLength(0);
    }
  });

  it("lets nobody else change, delete or add to the plan of the person", async () => {
    for (const user of [bob, coach, admin]) {
      expect((await q(user, "UPDATE public.meal_plans SET name = 'Hacked' WHERE id = $1 RETURNING id", [plan])).rows, user).toHaveLength(0);
      expect((await q(user, "UPDATE public.meal_plan_items SET name = 'Hacked' WHERE id = $1 RETURNING id", [item])).rows, user).toHaveLength(0);
      expect((await q(user, "DELETE FROM public.meal_plan_items WHERE id = $1 RETURNING id", [item])).rows, user).toHaveLength(0);
      expect((await q(user, "DELETE FROM public.meal_plans WHERE id = $1 RETURNING id", [plan])).rows, user).toHaveLength(0);
      await expect(q(user, "INSERT INTO public.meal_plans (user_id, name) VALUES ($1, 'Planted')", [alice]), user).rejects.toThrow(rls);
      await expect(itemOf(user, plan), user).rejects.toThrow(rls);
    }
    const stillThere = await db.query<{ name: string }>("SELECT name FROM public.meal_plans WHERE id = $1", [plan]);
    expect(stillThere.rows).toEqual([{ name: "Renamed" }]);
  });

  it("gives anonymous nothing: every operation is denied", async () => {
    for (const table of ["meal_plans", "meal_plan_items"]) await expect(q(null, `SELECT * FROM public.${table}`, [], "anon"), table).rejects.toThrow(noGrant);
    await expect(q(null, "INSERT INTO public.meal_plans (user_id, name) VALUES ($1, 'x')", [alice], "anon")).rejects.toThrow(noGrant);
    await expect(q(null, "DELETE FROM public.meal_plans", [], "anon")).rejects.toThrow(noGrant);
  });

  it("has no coach policy and no admin policy, and anon has no grant (the audit queries of the header)", async () => {
    const policies = await db.query<{ tablename: string; policyname: string; permissive: string }>(
      "SELECT tablename, policyname, permissive FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('meal_plans', 'meal_plan_items')",
    );
    expect(policies.rows.filter((p) => p.tablename === "meal_plans")).toHaveLength(4);
    expect(policies.rows.filter((p) => p.tablename === "meal_plan_items")).toHaveLength(6);
    expect(policies.rows.filter((p) => p.permissive !== "PERMISSIVE").map((p) => p.policyname).sort()).toEqual(["meal_plan_items_refs_insert", "meal_plan_items_refs_update"]);
    const withRoles = await db.query(
      `SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('meal_plans', 'meal_plan_items')
       AND (coalesce(qual, '') || coalesce(with_check, '')) ~ '(coach_can|is_coach|is_admin|''coach'')'`,
    );
    expect(withRoles.rows).toEqual([]);
    const anon = await db.query("SELECT 1 FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee = 'anon' AND table_name IN ('meal_plans', 'meal_plan_items')");
    expect(anon.rows).toEqual([]);
    const rlsOn = await db.query<{ relrowsecurity: boolean }>("SELECT relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('meal_plans', 'meal_plan_items')");
    expect(rlsOn.rows.map((r) => r.relrowsecurity)).toEqual([true, true]);
  });

  it("lets nobody write the owner, the origin or the creation time of a plan, nor move an item to another plan", async () => {
    for (const column of [`user_id = '${bob}'`, "source = 'import'", "created_at = now() - interval '9 days'", `id = '${id(99)}'`]) {
      await expect(q(alice, `UPDATE public.meal_plans SET ${column} WHERE id = $1`, [plan]), column).rejects.toThrow(noGrant);
    }
    const other = (await planOf(alice, "Other")).rows[0]!.id;
    await expect(q(alice, "UPDATE public.meal_plan_items SET meal_plan_id = $2 WHERE id = $1", [item, other])).rejects.toThrow(noGrant);
    // Not even the plan of somebody else can be the target of an insert
    await expect(itemOf(alice, (await planOf(bob)).rows[0]!.id)).rejects.toThrow(rls);
  });

  it("starts every plan as a draft: status cannot be written on insert", async () => {
    await expect(q(alice, "INSERT INTO public.meal_plans (user_id, name, status) VALUES ($1, 'Active at once', 'active')", [alice])).rejects.toThrow(noGrant);
    expect((await q<{ status: string }>(alice, "SELECT status::text FROM public.meal_plans WHERE id = $1", [plan])).rows).toEqual([{ status: "draft" }]);
  });
});

describe("the food of another person is refused", () => {
  it("refuses an item that names the food id of somebody else, on insert and on update", async () => {
    const plan = (await planOf(alice, "Refs")).rows[0]!.id;
    await expect(itemOf(alice, plan, ", food_id", `, '${bobFood}'`)).rejects.toThrow(rls);
    const own = (await itemOf(alice, plan, ", food_id", `, '${aliceFood}'`)).rows[0]!.id;
    await expect(q(alice, "UPDATE public.meal_plan_items SET food_id = $2 WHERE id = $1", [own, bobFood])).rejects.toThrow(rls);
    expect((await q<{ food_id: string }>(alice, "SELECT food_id FROM public.meal_plan_items WHERE id = $1", [own])).rows).toEqual([{ food_id: aliceFood }]);
    // An item with no food is fine, and the own food can be set and cleared
    expect((await q(alice, "UPDATE public.meal_plan_items SET food_id = NULL WHERE id = $1 RETURNING id", [own])).rows).toHaveLength(1);
  });

  it("keeps the line when its food is deleted (ON DELETE SET NULL) and the copied values stay", async () => {
    const plan = (await planOf(alice, "Deleted food")).rows[0]!.id;
    const food = (await q<{ id: string }>(alice, "INSERT INTO public.foods (name, created_by) VALUES ('Short lived', $1) RETURNING id", [alice])).rows[0]!.id;
    const line = (await itemOf(alice, plan, ", food_id, entered_value, entered_unit, grams, kcal", `, '${food}', 100, 'g', 100, 90`)).rows[0]!.id;
    await q(alice, "DELETE FROM public.foods WHERE id = $1", [food]);
    expect((await q(alice, "SELECT food_id, grams::float, kcal::float, name FROM public.meal_plan_items WHERE id = $1", [line])).rows).toEqual([{ food_id: null, grams: 100, kcal: 90, name: "Test item" }]);
  });
});

describe("one active plan per person (ADR 0015)", () => {
  it("allows one active plan and refuses a second one, whoever sets the status", async () => {
    const a = (await planOf(alice, "One")).rows[0]!.id;
    const b = (await planOf(alice, "Two")).rows[0]!.id;
    // The owner of the database sets the status (the person cannot since 0040): the index is the rule for every path
    await db.query("UPDATE public.meal_plans SET status = 'active', starts_on = '2026-11-16' WHERE id = $1", [a]);
    await expect(db.query("UPDATE public.meal_plans SET status = 'active' WHERE id = $1", [b])).rejects.toThrow(/meal_plans_one_active_per_user|duplicate key/i);
    // A draft next to the active one is fine, and so is a finished one
    await db.query("UPDATE public.meal_plans SET status = 'finished', ends_on = '2026-11-20' WHERE id = $1", [a]);
    await db.query("UPDATE public.meal_plans SET status = 'active' WHERE id = $1", [b]);
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1 AND status = 'active'", [alice])).toBe(1);
  });

  it("holds for every path: even the owner of the database cannot make two active, and another person has their own", async () => {
    await expect(db.exec(`UPDATE public.meal_plans SET status = 'active' WHERE user_id = '${alice}'`)).rejects.toThrow(/duplicate key|meal_plans_one_active_per_user/i);
    const bobPlan = (await planOf(bob, "Bob active")).rows[0]!.id;
    await db.query("UPDATE public.meal_plans SET status = 'active' WHERE id = $1", [bobPlan]);
    expect(await count("SELECT 1 FROM public.meal_plans WHERE status = 'active'")).toBe(2);
    await q(bob, "DELETE FROM public.meal_plans WHERE id = $1", [bobPlan]);
  });

  it("is a partial unique index on user_id where status is active", async () => {
    const def = await db.query<{ indexdef: string }>("SELECT indexdef FROM pg_indexes WHERE indexname = 'meal_plans_one_active_per_user'");
    expect(def.rows[0]!.indexdef).toMatch(/UNIQUE INDEX.*\(user_id\).*status = 'active'/);
  });
});

describe("caps per person, with the prefix limit_reached:", () => {
  it("allows 20 plans per person and refuses the 21st", async () => {
    const user = id(30);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${user}', 'cap@x.test')`);
    for (let i = 0; i < 20; i++) await planOf(user, `Plan ${i}`);
    const refused = await failure(planOf(user, "One too many"));
    expect(refused.message).toMatch(/^limit_reached:/);
    expect(refused.code).toBe("23514");
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [user])).toBe(20);
  });

  it("allows 600 items per plan and refuses the 601st", async () => {
    const plan = (await planOf(alice, "Big")).rows[0]!.id;
    await q(alice, "INSERT INTO public.meal_plan_items (meal_plan_id, meal, name, position) SELECT $1, 'snack', 'Item ' || n, n FROM generate_series(1, 600) n", [plan]);
    expect(await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1", [plan])).toBe(600);
    const refused = await failure(itemOf(alice, plan));
    expect(refused.message).toMatch(/^limit_reached:/);
    expect(refused.code).toBe("23514");
  });

  it("tells a stranger nothing about a full person: the answer for somebody else is the usual policy error, never limit_reached", async () => {
    const full = id(30);
    const plan = (await db.query<{ id: string }>("SELECT id FROM public.meal_plans WHERE user_id = $1 LIMIT 1", [full])).rows[0]!.id;
    const bigPlan = (await db.query<{ id: string }>("SELECT meal_plan_id AS id FROM public.meal_plan_items GROUP BY 1 HAVING count(*) = 600")).rows[0]!.id;
    const asBob = await failure(q(bob, "INSERT INTO public.meal_plans (user_id, name) VALUES ($1, 'probe')", [full]));
    expect(asBob.message).toMatch(rls);
    expect(asBob.message).not.toMatch(/limit_reached/);
    const asBobItem = await failure(itemOf(bob, bigPlan));
    expect(asBobItem.message).toMatch(rls);
    expect(asBobItem.message).not.toMatch(/limit_reached/);
    expect(plan).toBeTruthy();
  });

  it("applies the cap to the function too, and a refused call leaves nothing behind (not even the foods it would create)", async () => {
    const full = id(30);
    const foodsBefore = await count("SELECT 1 FROM public.foods WHERE created_by = $1", [full]);
    const refused = await failure(create(full, { name: "Plan 21", foods: [{ key: "k", name: "Created in the call" }], items: [{ meal: "lunch", name: "x", food_key: "k" }] }));
    expect(refused.message).toMatch(/^limit_reached:/);
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [full])).toBe(20);
    expect(await count("SELECT 1 FROM public.foods WHERE created_by = $1", [full])).toBe(foodsBefore);
  });
});

describe("ranges and CHECKs on the plan and its lines", () => {
  let plan = "";
  beforeAll(async () => {
    plan = (await planOf(alice, "Checks")).rows[0]!.id;
  });
  const line = (columns: string, values: string) => itemOf(alice, plan, `, ${columns}`, `, ${values}`);

  it("accepts the valid shapes: every unit with its canonical amount, a portion with a label, only a name", async () => {
    await itemOf(alice, plan);
    await line("entered_value, entered_unit, grams", "250, 'g', 250");
    await line("entered_value, entered_unit, grams", "2, 'oz', 56.7");
    await line("entered_value, entered_unit, ml", "250, 'ml', 250");
    await line("entered_value, entered_unit, ml", "8, 'fl_oz', 236.59");
    await line("entered_value, entered_unit, ml", "1.5, 'cup_liquid', 360");
    await line("entered_value, entered_unit, portion_label, grams, food_id", `1.5, 'portion', 'cup', 135, '${aliceFood}'`);
    await line("weekday, position, kcal, protein_g, carbs_g, fat_g, notes", "7, 9999, 0, 0, 0, 0, 'ok'");
  });

  const bad: [string, string, string][] = [
    ["weekday 0", "weekday", "0"],
    ["weekday 8", "weekday", "8"],
    ["position below 0", "position", "-1"],
    ["position above 9999", "position", "10000"],
    ["value without unit", "entered_value", "100"],
    ["unit without value", "entered_unit", "'g'"],
    ["entered_value 0", "entered_value, entered_unit, grams", "0, 'g', 0"],
    ["entered_value above 100000", "entered_value, entered_unit, ml", "100001, 'ml', 100"],
    ["grams above 5000", "entered_value, entered_unit, grams", "5001, 'g', 5001"],
    ["ml above 5000", "entered_value, entered_unit, ml", "5001, 'ml', 5001"],
    ["grams and ml together", "grams, ml", "10, 10"],
    ["grams that do not match the unit", "entered_value, entered_unit, grams", "100, 'g', 120"],
    ["ml for a unit in grams", "entered_value, entered_unit, ml", "100, 'g', 100"],
    ["cup_liquid that is not 240 ml", "entered_value, entered_unit, ml", "1, 'cup_liquid', 200"],
    ["kcal above 8000", "kcal", "8001"],
    ["negative kcal", "kcal", "-1"],
    ["protein above 1000", "protein_g", "1001"],
    ["carbs above 1000", "carbs_g", "1001"],
    ["fat above 1000", "fat_g", "1001"],
    ["notes above 200 characters", "notes", "'x' || repeat('y', 200)"],
  ];
  for (const [label, columns, values] of bad) {
    it(`refuses ${label}`, async () => {
      await expect(line(columns, values)).rejects.toThrow(/violates check constraint|violates row-level|numeric field overflow/i);
    });
  }

  it("makes portion_label non null if and only if the unit is portion", async () => {
    // portion without a label, a label without portion, a label with another unit, a label with no unit
    await expect(line("entered_value, entered_unit, grams", "1, 'portion', 100")).rejects.toThrow(/meal_plan_items_portion_label_iff_portion/);
    await expect(line("portion_label", "'cup'")).rejects.toThrow(/meal_plan_items_portion_label_iff_portion/);
    await expect(line("entered_value, entered_unit, portion_label, grams", "100, 'g', 'cup', 100")).rejects.toThrow(/meal_plan_items_portion_label_iff_portion/);
    await expect(line("entered_value, entered_unit, portion_label, grams", "1, 'portion', '', 100")).rejects.toThrow(/portion_label_len/);
    await expect(line("entered_value, entered_unit, portion_label, grams", `1, 'portion', '${"p".repeat(61)}', 100`)).rejects.toThrow(/portion_label_len/);
    // And the same rule holds on update
    const ok = (await line("entered_value, entered_unit, grams", "100, 'g', 100")).rows[0] as { id: string };
    await expect(q(alice, "UPDATE public.meal_plan_items SET portion_label = 'cup' WHERE id = $1", [ok.id])).rejects.toThrow(/meal_plan_items_portion_label_iff_portion/);
    await expect(q(alice, "UPDATE public.meal_plan_items SET entered_unit = 'portion' WHERE id = $1", [ok.id])).rejects.toThrow(/violates check constraint/);
  });

  it("limits the text columns", async () => {
    await expect(itemOf(alice, plan, ", notes", `, '${"n".repeat(201)}'`)).rejects.toThrow(/meal_plan_items_notes_len/);
    await expect(q(alice, "INSERT INTO public.meal_plan_items (meal_plan_id, meal, name) VALUES ($1, 'lunch', $2)", [plan, "x".repeat(121)])).rejects.toThrow(/meal_plan_items_name_len/);
    await expect(q(alice, "INSERT INTO public.meal_plan_items (meal_plan_id, meal, name) VALUES ($1, 'lunch', '   ')", [plan])).rejects.toThrow(/meal_plan_items_name_len/);
    await expect(q(alice, "INSERT INTO public.meal_plans (user_id, name) VALUES ($1, $2)", [alice, "x".repeat(121)])).rejects.toThrow(/meal_plans_name_len/);
    await expect(q(alice, "INSERT INTO public.meal_plans (user_id, name) VALUES ($1, '')", [alice])).rejects.toThrow(/meal_plans_name_len/);
    await expect(q(alice, "INSERT INTO public.meal_plans (user_id, name, notes) VALUES ($1, 'ok', $2)", [alice, "n".repeat(501)])).rejects.toThrow(/meal_plans_notes_len/);
    await expect(q(alice, "INSERT INTO public.meal_plans (user_id, name, ends_on, starts_on) VALUES ($1, 'ok', '2026-01-01', '2026-02-01')", [alice])).rejects.toThrow(/meal_plans_dates_order/);
    await expect(q(alice, "INSERT INTO public.meal_plans (user_id, name, source) VALUES ($1, 'ok', 'coach')", [alice])).rejects.toThrow(/invalid input value for enum/);
  });

  it("refuses a mass unit that needs a food to be liquid: a food with ml is refused", async () => {
    await expect(line("entered_value, entered_unit, ml, food_id", `250, 'ml', 250, '${aliceFood}'`)).rejects.toThrow(/meal_plan_items_food_needs_mass_unit/);
  });
});

describe("public.create_meal_plan: the happy path with the fictitious example", () => {
  it("creates a draft with its foods, portions and lines in one call, and writes no targets", async () => {
    const user = id(40);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${user}', 'happy@x.test')`);
    const payload = payloadFromExample();
    const targetsBefore = await count("SELECT 1 FROM public.nutrition_targets");
    const result = await create(user, payload);
    const plan = result.rows[0]!.id;
    expect(plan).toMatch(/^[0-9a-f-]{36}$/);

    const row = (await db.query<{ user_id: string; name: string; status: string; source: string; notes: string | null }>("SELECT user_id, name, status::text, source::text, notes FROM public.meal_plans WHERE id = $1", [plan])).rows[0]!;
    expect(row).toMatchObject({ user_id: user, name: "Fictional example menu", status: "draft", source: "import" });
    const items = (await db.query<{ weekday: number | null; meal: string; position: number; name: string; food_id: string | null; entered_unit: string | null; portion_label: string | null; grams: string | null; ml: string | null; kcal: string | null }>(
      "SELECT weekday, meal::text, position, name, food_id, entered_unit::text, portion_label, grams::text, ml::text, kcal::text FROM public.meal_plan_items WHERE meal_plan_id = $1 ORDER BY weekday NULLS FIRST, position",
      [plan],
    )).rows;
    expect(items).toHaveLength(13);
    expect(items.filter((i) => i.weekday === 6)).toHaveLength(4);
    // 1.5 portions of a 90 g cup of oatmeal is 135 g, the cup of coffee is a liquid cup of 240 ml with no food, the free text has no amount
    const oatmeal = items.find((i) => i.name === "Example oatmeal")!;
    expect(oatmeal).toMatchObject({ meal: "breakfast", entered_unit: "portion", portion_label: "cup", grams: "135.00" });
    expect(oatmeal.food_id).not.toBeNull();
    expect(items.find((i) => i.name === "Coffee or tea")).toMatchObject({ entered_unit: "cup_liquid", ml: "240.00", grams: null, food_id: null });
    expect(items.find((i) => i.name === "Something sweet")).toMatchObject({ entered_unit: null, grams: null, ml: null, food_id: null });
    expect(items.find((i) => i.weekday === 6 && i.name === "Example banana")).toMatchObject({ entered_unit: "g", grams: "120.00", kcal: "108.00" });
    // The order of the list is kept when no position is sent
    expect(items.filter((i) => i.weekday === null).map((i) => i.position)).toEqual([...Array(9).keys()]);

    // The foods the person chose to create belong to them, with their portions, and the lines point at them
    const foods = (await db.query<{ id: string; name: string; source: string; kcal_per_100g: string }>("SELECT id, name, source::text, kcal_per_100g::text FROM public.foods WHERE created_by = $1 ORDER BY name", [user])).rows;
    expect(foods.map((f) => f.name)).toEqual(["Example banana", "Example cooked rice", "Example lentil stew", "Example oatmeal", "Example plain yogurt"]);
    expect(foods.every((f) => f.source === "custom")).toBe(true);
    expect(await count("SELECT 1 FROM public.food_portions p JOIN public.foods f ON f.id = p.food_id WHERE f.created_by = $1", [user])).toBe(5);
    expect(new Set(foods.map((f) => f.id))).toEqual(new Set(items.map((i) => i.food_id).filter((f): f is string => f !== null)));

    // Targets are a separate explicit step: the call wrote none, even though the file has them
    expect(await count("SELECT 1 FROM public.nutrition_targets")).toBe(targetsBefore);
    expect(example).toHaveProperty("menu");
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [user])).toBe(1);
  });

  it("works with an own food by id, with no foods section, with a plan of dates, and with no items at all", async () => {
    const full = await create(alice, {
      name: "By id", notes: "n", starts_on: "2026-12-01", ends_on: "2026-12-31",
      items: [{ meal: "dinner", name: "Alice oats", food_id: aliceFood, entered_value: 80, entered_unit: "g", grams: 80, weekday: 3, position: 5 }],
    });
    const plan = full.rows[0]!.id;
    expect((await db.query("SELECT 1 FROM public.meal_plans WHERE id = $1 AND source = 'manual' AND status = 'draft' AND starts_on = '2026-12-01' AND ends_on = '2026-12-31'", [plan])).rows).toHaveLength(1);
    expect((await db.query("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1 AND food_id = $2 AND weekday = 3 AND position = 5", [plan, aliceFood])).rows).toHaveLength(1);
    const empty = await create(alice, { name: "Empty draft" });
    expect(await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1", [empty.rows[0]!.id])).toBe(0);
    // null is the same as absent for the optional parts
    await create(alice, { name: "Nulls", notes: null, starts_on: null, ends_on: null, source: null, foods: null, items: null });
  });

  it("makes the new plan a draft even next to an active one, so it never breaks the one active plan rule", async () => {
    const user = id(41);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${user}', 'two@x.test')`);
    const first = (await create(user, { name: "First" })).rows[0]!.id;
    await db.query("UPDATE public.meal_plans SET status = 'active' WHERE id = $1", [first]);
    await create(user, { name: "Second" });
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1 AND status = 'active'", [user])).toBe(1);
  });
});

describe("public.create_meal_plan: refusals, each with its fixed prefix", () => {
  const item = { meal: "lunch", name: "Fine" };
  const refused: [string, unknown, RegExp][] = [
    ["a payload that is not an object", [], /^invalid_plan:/],
    ["a string payload", "text", /^invalid_plan:/],
    ["a null payload", null, /^invalid_plan:/],
    ["a key that is not in the format (the owner)", { name: "x", user_id: bob }, /^invalid_plan:.*key/],
    ["a key that is not in the format (status)", { name: "x", status: "active" }, /^invalid_plan:.*key/],
    ["no name", { items: [] }, /^invalid_plan:.*name/],
    ["a name that is a number", { name: 5 }, /^invalid_plan:.*name/],
    ["a blank name", { name: "   " }, /^invalid_plan:.*name/],
    ["a name above 120 characters", { name: "x".repeat(121) }, /^invalid_plan:.*name/],
    ["notes that are a number", { name: "x", notes: 3 }, /^invalid_plan:/],
    ["a date in another format", { name: "x", starts_on: "01/12/2026" }, /^invalid_plan:.*dates/],
    ["a date that does not exist", { name: "x", starts_on: "2026-13-45" }, /^invalid_plan:.*format/],
    ["an end before the start", { name: "x", starts_on: "2026-12-02", ends_on: "2026-12-01" }, /^invalid_plan:.*meal_plans_dates_order/],
    ["a source that is not manual or import", { name: "x", source: "coach" }, /^invalid_plan:.*source/],
    ["foods that are not a list", { name: "x", foods: {} }, /^invalid_plan:.*lists/],
    ["items that are not a list", { name: "x", items: "no" }, /^invalid_plan:.*lists/],
    ["more than 600 items", { name: "x", items: Array.from({ length: 601 }, () => item) }, /^limit_reached:/],
    ["more than 200 foods", { name: "x", foods: Array.from({ length: 201 }, (_, i) => ({ key: `k${i}`, name: `F${i}` })) }, /^limit_reached:/],
    ["more than 20 portions in a food", { name: "x", foods: [{ key: "k", name: "F", portions: Array.from({ length: 21 }, (_, i) => ({ label: `p${i}`, grams: 1 })) }] }, /^limit_reached:/],
    ["an item that is not an object", { name: "x", items: ["a"] }, /^invalid_plan:.*object/],
    ["an item key that is not in the format (meal_plan_id)", { name: "x", items: [{ ...item, meal_plan_id: bob }] }, /^invalid_plan:.*key/],
    ["a meal that is not one of the four", { name: "x", items: [{ meal: "brunch", name: "x" }] }, /^invalid_plan:.*meal/],
    ["no meal", { name: "x", items: [{ name: "x" }] }, /^invalid_plan:.*meal/],
    ["an item with no name", { name: "x", items: [{ meal: "lunch" }] }, /^invalid_plan:.*name/],
    ["an item name above 120 characters", { name: "x", items: [{ meal: "lunch", name: "x".repeat(121) }] }, /^invalid_plan:.*name/],
    ["weekday 0", { name: "x", items: [{ ...item, weekday: 0 }] }, /^invalid_plan:.*weekday/],
    ["weekday 8", { name: "x", items: [{ ...item, weekday: 8 }] }, /^invalid_plan:.*weekday/],
    ["weekday 1.5", { name: "x", items: [{ ...item, weekday: 1.5 }] }, /^invalid_plan:.*weekday/],
    ["weekday as text", { name: "x", items: [{ ...item, weekday: "1" }] }, /^invalid_plan:.*numbers/],
    ["a negative position", { name: "x", items: [{ ...item, position: -1 }] }, /^invalid_plan:.*position/],
    ["an amount written as text", { name: "x", items: [{ ...item, entered_value: "100", entered_unit: "g", grams: 100 }] }, /^invalid_plan:.*numbers/],
    ["a kcal written as text", { name: "x", items: [{ ...item, kcal: "100" }] }, /^invalid_plan:.*numbers/],
    ["a unit that does not exist", { name: "x", items: [{ ...item, entered_value: 1, entered_unit: "cup", grams: 1 }] }, /^invalid_plan:.*entered_unit/],
    ["a value without a unit", { name: "x", items: [{ ...item, entered_value: 100 }] }, /^invalid_plan:.*together/],
    ["a unit without a value", { name: "x", items: [{ ...item, entered_unit: "g" }] }, /^invalid_plan:.*together/],
    ["a portion without a label", { name: "x", foods: [{ key: "k", name: "F" }], items: [{ ...item, food_key: "k", entered_value: 1, entered_unit: "portion", grams: 10 }] }, /^invalid_plan:.*portion_label/],
    ["a label without the unit portion", { name: "x", items: [{ ...item, entered_value: 1, entered_unit: "g", grams: 1, portion_label: "cup" }] }, /^invalid_plan:.*portion_label/],
    ["a portion without a food", { name: "x", items: [{ ...item, entered_value: 1, entered_unit: "portion", portion_label: "cup", grams: 10 }] }, /^invalid_plan:.*portion needs a food/],
    ["food_id and food_key together", { name: "x", foods: [{ key: "k", name: "F" }], items: [{ ...item, food_id: "ALICE_FOOD", food_key: "k" }] }, /^invalid_plan:.*not both/],
    ["a food_id that is not an id", { name: "x", items: [{ ...item, food_id: "nope" }] }, /^invalid_plan:.*food_id/],
    ["a food key that does not exist", { name: "x", items: [{ ...item, food_key: "missing" }] }, /^invalid_plan:.*unknown food/],
    ["an id that is no food", { name: "x", items: [{ ...item, food_id: id(777) }] }, /^invalid_plan:.*unknown food/],
    ["the food id of ANOTHER person", { name: "x", items: [{ ...item, food_id: "BOB_FOOD" }] }, /^invalid_plan:.*unknown food/],
    ["a food that is not an object", { name: "x", foods: [3] }, /^invalid_plan:.*object/],
    ["a food key that is not in the format", { name: "x", foods: [{ key: "k", name: "F", created_by: bob }] }, /^invalid_plan:.*key/],
    ["a food without a key", { name: "x", foods: [{ name: "F" }] }, /^invalid_plan:.*key/],
    ["two foods with the same key", { name: "x", foods: [{ key: "k", name: "A" }, { key: "k", name: "B" }] }, /^invalid_plan:.*key/],
    ["a food without a name", { name: "x", foods: [{ key: "k" }] }, /^invalid_plan:.*food name/],
    ["a food value written as text", { name: "x", foods: [{ key: "k", name: "F", kcal_per_100g: "380" }] }, /^invalid_plan:.*numbers/],
    ["a food out of range", { name: "x", foods: [{ key: "k", name: "F", kcal_per_100g: 1001 }] }, /^invalid_plan:.*foods_kcal_range/],
    ["a food whose macros add up above 105", { name: "x", foods: [{ key: "k", name: "F", protein_g: 60, carbs_g: 60 }] }, /^invalid_plan:.*foods_macro_sum/],
    ["a portion that is not an object", { name: "x", foods: [{ key: "k", name: "F", portions: ["a"] }] }, /^invalid_plan:.*portion/],
    ["a portion with grams as text", { name: "x", foods: [{ key: "k", name: "F", portions: [{ label: "cup", grams: "90" }] }] }, /^invalid_plan:.*portion/],
    ["a portion out of range", { name: "x", foods: [{ key: "k", name: "F", portions: [{ label: "cup", grams: 5001 }] }] }, /^invalid_plan:.*food_portions_grams_range/],
    ["a food that repeats an own food name, whatever the case", { name: "x", foods: [{ key: "k", name: "ALICE OATS" }] }, /^invalid_plan:.*repeated/],
    ["two portions with the same label", { name: "x", foods: [{ key: "k", name: "F", portions: [{ label: "Cup", grams: 1 }, { label: "cup", grams: 2 }] }] }, /^invalid_plan:.*repeated/],
    ["a kcal out of range", { name: "x", items: [{ ...item, kcal: 8001 }] }, /^invalid_plan:.*meal_plan_items_kcal_range/],
    ["grams that do not match the unit", { name: "x", items: [{ ...item, entered_value: 100, entered_unit: "g", grams: 150 }] }, /^invalid_plan:.*amount_matches_unit/],
    ["a food with a liquid unit", { name: "x", foods: [{ key: "k", name: "F" }], items: [{ ...item, food_key: "k", entered_value: 100, entered_unit: "ml", ml: 100 }] }, /^invalid_plan:.*food_needs_mass_unit/],
    ["notes above 200 characters", { name: "x", items: [{ ...item, notes: "n".repeat(201) }] }, /^invalid_plan:.*notes_len/],
    ["a number too big for the column", { name: "x", items: [{ ...item, entered_value: 1e300, entered_unit: "g", grams: 1 }] }, /^invalid_plan:/],
    ["a plan that is too large", { name: "x", notes: "n", items: [{ ...item, notes: "n".repeat(200) }], pad: "z".repeat(600000) }, /^limit_reached: plan too large/],
  ];
  for (const [label, payload, message] of refused) {
    it(`refuses ${label}`, async () => {
      const plansBefore = await count("SELECT 1 FROM public.meal_plans");
      const foodsBefore = await count("SELECT 1 FROM public.foods");
      const real = JSON.parse(JSON.stringify(payload).replaceAll("ALICE_FOOD", aliceFood).replaceAll("BOB_FOOD", bobFood)) as unknown;
      const error = await failure(create(alice, real));
      expect(error.message).toMatch(message);
      expect(error.code).toBe("23514");
      // All or nothing: no plan, no line, no food, no portion
      expect(await count("SELECT 1 FROM public.meal_plans")).toBe(plansBefore);
      expect(await count("SELECT 1 FROM public.foods")).toBe(foodsBefore);
    });
  }

  it("refuses a caller with no session with 42501, and anonymous with no EXECUTE", async () => {
    const noSession = await failure(create(null, { name: "x" }));
    expect(noSession.message).toBe("not signed in");
    expect(noSession.code).toBe("42501");
    const anon = await failure(create(null, { name: "x" }, "anon"));
    expect(anon.message).toMatch(/permission denied for function create_meal_plan/);
    expect(anon.code).toBe("42501");
  });

  it("never repeats what the person sent: the message, the detail and the hint carry no text of the payload", async () => {
    const secret = "SECRET-SENTINEL-1234";
    const probes: unknown[] = [
      { name: "x", items: [{ meal: "lunch", name: secret, kcal: 9999999 }] },
      { name: "x", items: [{ meal: "lunch", name: secret, notes: "n".repeat(300) }] },
      { name: "x", items: [{ meal: secret, name: "x" }] },
      { name: "x", items: [{ meal: "lunch", name: "x", food_key: secret }] },
      { name: "x", items: [{ meal: "lunch", name: "x", food_id: secret }] },
      { name: "x", items: [{ meal: "lunch", name: "x", entered_unit: secret }] },
      { name: "x", [secret]: 1 },
      { name: "x", foods: [{ key: secret, name: "F", kcal_per_100g: 5000 }] },
      { name: "x", foods: [{ key: "a", name: secret }, { key: "b", name: secret }] },
      { name: "x", starts_on: secret },
      { name: secret, starts_on: "2026-13-45" },
      { name: secret, starts_on: "2026-12-02", ends_on: "2026-12-01" },
    ];
    for (const probe of probes) {
      const error = await failure(create(alice, probe));
      expect(error.all).not.toContain(secret);
    }
  });
});

describe("public.create_meal_plan: portion consistency", () => {
  const foods = [{ key: "k", name: "Portion food", portions: [{ label: "Bowl", grams: 300 }] }];
  const portionItem = (over: Record<string, unknown>) => ({ meal: "lunch", name: "Soup", food_key: "k", entered_value: 2, entered_unit: "portion", portion_label: "bowl", grams: 600, ...over });
  const run = (over: Record<string, unknown>, extraFoods = foods) => create(alice, { name: "Portions", foods: extraFoods.map((f) => ({ ...f, name: `${f.name} ${Math.random()}` })), items: [portionItem(over)] });

  it("accepts a label of the food (any case) with grams equal to the amount times the portion", async () => {
    await run({});
    await run({ entered_value: 0.5, grams: 150 });
    await run({ portion_label: "BOWL", grams: 600.01 });
  });

  it("refuses the probe: a huge amount, a label that no portion has and 1 gram", async () => {
    const error = await failure(run({ entered_value: 100000, portion_label: "bowl", grams: 1 }, [{ key: "k", name: "Food", portions: [] }]));
    expect(error.message).toMatch(/^invalid_plan:.*not a portion of that food/);
  });

  it("refuses a label that is not a portion of the food, and grams that do not match", async () => {
    await expect(run({ portion_label: "plate" })).rejects.toThrow(/^invalid_plan:.*not a portion of that food/);
    await expect(run({ grams: 1 })).rejects.toThrow(/^invalid_plan:.*portion grams/);
    await expect(run({ grams: 600.5 })).rejects.toThrow(/^invalid_plan:.*portion grams/);
    await expect(run({ grams: null })).rejects.toThrow(/^invalid_plan:/);
  });

  it("reads the portions of an own food by id under row level security", async () => {
    const food = (await db.query<{ id: string }>("INSERT INTO public.foods (name, created_by) VALUES ('Own with portion', $1) RETURNING id", [alice])).rows[0]!.id;
    await db.query("INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, 'slice', 40)", [food]);
    const item = (over: Record<string, unknown>) => ({ meal: "snack", name: "Bread", food_id: food, entered_value: 3, entered_unit: "portion", portion_label: "slice", grams: 120, ...over });
    await create(alice, { name: "By id", items: [item({})] });
    await expect(create(alice, { name: "By id", items: [item({ grams: 100 })] })).rejects.toThrow(/portion grams/);
    await expect(create(alice, { name: "By id", items: [item({ portion_label: "loaf" })] })).rejects.toThrow(/not a portion of that food/);
    // The food and the portions of somebody else do not exist for the caller
    await db.query("INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, 'bobcup', 50)", [bobFood]);
    await expect(create(alice, { name: "x", items: [item({ food_id: bobFood, portion_label: "bobcup", grams: 150 })] })).rejects.toThrow(/unknown food/);
  });
});

describe("public.create_meal_plan: text hygiene", () => {
  const bad = ["\u0001", "\u0007", "\u007f", "\u0085", " ", " ", "‪", "‮", "⁦", "⁩", "\t", "\n", "\r"];
  const invisible = ["", "   ", " ", "​", "​  ⁠﻿", "­", "ㅤ"];
  const hygiene = /^invalid_plan:.*(characters|empty)/;

  it("refuses control, separator and bidi characters in every name, label and the plan name", async () => {
    for (const c of bad) {
      const label = `U+${c.charCodeAt(0).toString(16)}`;
      for (const payload of [
        { name: `a${c}b` },
        { name: "x", foods: [{ key: "k", name: `a${c}b` }] },
        { name: "x", foods: [{ key: "k", name: "F", portions: [{ label: `a${c}b`, grams: 10 }] }] },
        { name: "x", items: [{ meal: "lunch", name: `a${c}b` }] },
        { name: "x", foods: [{ key: "k", name: "F2", portions: [{ label: "ok", grams: 1 }] }], items: [{ meal: "lunch", name: "x", food_key: "k", entered_value: 1, entered_unit: "portion", portion_label: `a${c}b`, grams: 1 }] },
      ]) {
        const error = await failure(create(alice, payload));
        expect(error.message, label).toMatch(hygiene);
      }
    }
  });

  it("allows tab and line breaks in notes only, and still refuses the dangerous ones there", async () => {
    await create(alice, { name: "Notes", notes: "line one\nline two\ttab\r\n", items: [{ meal: "lunch", name: "x", notes: "a\nb" }] });
    for (const c of ["\u0001", " ", " ", "‮", "⁦", "\u0085"]) {
      await expect(create(alice, { name: "x", notes: `a${c}b` })).rejects.toThrow(hygiene);
      await expect(create(alice, { name: "x", items: [{ meal: "lunch", name: "x", notes: `a${c}b` }] })).rejects.toThrow(hygiene);
    }
  });

  it("refuses names that are empty once whitespace and invisible characters are removed", async () => {
    for (const blank of invisible) {
      await expect(create(alice, { name: blank }), JSON.stringify(blank)).rejects.toThrow(/^invalid_plan:/);
      await expect(create(alice, { name: "x", foods: [{ key: "k", name: blank }] }), JSON.stringify(blank)).rejects.toThrow(/^invalid_plan:/);
      await expect(create(alice, { name: "x", items: [{ meal: "lunch", name: blank }] }), JSON.stringify(blank)).rejects.toThrow(/^invalid_plan:/);
      await expect(create(alice, { name: "x", foods: [{ key: "k", name: "F", portions: [{ label: blank, grams: 1 }] }] }), JSON.stringify(blank)).rejects.toThrow(/^invalid_plan:/);
    }
  });

  it("accepts ordinary text with accents, emoji and a name that contains spaces", async () => {
    await create(alice, { name: "Menú de la semana", items: [{ meal: "lunch", name: "Pan integral 🍞" }] });
  });

  it("does not echo the offending value", async () => {
    const error = await failure(create(alice, { name: "SECRET-SENTINEL-9‮" }));
    expect(error.all).not.toContain("SECRET-SENTINEL-9");
  });
});

describe("public.create_meal_plan: integers, and errors that carry no row", () => {
  it("treats 1.0 and 5.0 as whole numbers for weekday and position, and refuses 1.5 for both", async () => {
    const plan = (await create(alice, { name: "Whole", items: [{ meal: "lunch", name: "x", weekday: 1.0, position: 5.0 }, { meal: "lunch", name: "y", weekday: 7.0, position: 0.0 }] })).rows[0]!.id;
    const rows = (await db.query<{ weekday: number; position: number }>("SELECT weekday, position FROM public.meal_plan_items WHERE meal_plan_id = $1 ORDER BY position", [plan])).rows;
    expect(rows).toEqual([{ weekday: 7, position: 0 }, { weekday: 1, position: 5 }]);
    // The JSON text 1.0 itself, as a client that writes decimals would send it
    const text = '{"name":"Decimals","items":[{"meal":"lunch","name":"x","weekday":2.0,"position":3.0}]}';
    const viaText = (await q<{ id: string }>(alice, "SELECT public.create_meal_plan($1::jsonb) AS id", [text])).rows[0]!.id;
    expect((await db.query("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1 AND weekday = 2 AND position = 3", [viaText])).rows).toHaveLength(1);
    await expect(create(alice, { name: "x", items: [{ meal: "lunch", name: "x", weekday: 1.5 }] })).rejects.toThrow(/weekday/);
    await expect(create(alice, { name: "x", items: [{ meal: "lunch", name: "x", position: 1.5 }] })).rejects.toThrow(/position/);
    await expect(create(alice, { name: "x", items: [{ meal: "lunch", name: "x", weekday: 1e30 }] })).rejects.toThrow(/^invalid_plan:/);
  });

  it("turns a not null or foreign key violation into a fixed message with no detail", async () => {
    // Not reachable with the checks above, so a trigger of the test raises them the way the table would, with a DETAIL that carries the row
    await db.exec(`
      CREATE FUNCTION public.test_raise_detail() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.name = 'TRIGGER-NN' THEN RAISE EXCEPTION 'null value' USING ERRCODE = '23502', DETAIL = 'Failing row contains (SECRET-ROW)'; END IF;
        IF NEW.name = 'TRIGGER-FK' THEN RAISE EXCEPTION 'fk' USING ERRCODE = '23503', DETAIL = 'Key (food_id)=(SECRET-ROW) is not present'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER test_raise_detail BEFORE INSERT ON public.meal_plan_items FOR EACH ROW EXECUTE FUNCTION public.test_raise_detail();
    `);
    try {
      for (const name of ["TRIGGER-NN", "TRIGGER-FK"]) {
        const plans = await count("SELECT 1 FROM public.meal_plans");
        const error = await failure(create(alice, { name: "x", items: [{ meal: "lunch", name }] }));
        expect(error.message).toBe("invalid_plan: a required value is missing or a reference is not valid");
        expect(error.code).toBe("23514");
        expect(error.all).not.toContain("SECRET-ROW");
        expect(await count("SELECT 1 FROM public.meal_plans")).toBe(plans);
      }
    } finally {
      await db.exec("DROP TRIGGER test_raise_detail ON public.meal_plan_items; DROP FUNCTION public.test_raise_detail()");
    }
  });
});

describe("the gap of 0039 is closed by 0040 (issue 212)", () => {
  it("refuses the direct update of status that 0039 allowed, see meal-plan-status.test.ts for the functions", async () => {
    const user = id(70);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${user}', 'doc@x.test')`);
    const plan = (await create(user, { name: "Was finished" })).rows[0]!.id;
    await expect(q(user, "UPDATE public.meal_plans SET status = 'finished' WHERE id = $1", [plan])).rejects.toThrow(noGrant);
    expect(sql39()).toContain("Issue 212 closes it");
  });
});

describe("public.create_meal_plan: all or nothing", () => {
  it("rolls back the whole plan when a late line is bad: no plan, no early lines, no foods, no portions", async () => {
    const user = id(50);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${user}', 'atomic@x.test')`);
    const before = await pictureOfDatabase(db);
    const payload = payloadFromExample();
    // The last line is the bad one: everything before it was valid and written
    (payload.items as Record<string, unknown>[]).push({ meal: "dinner", name: "Bad last line", kcal: 99999 });
    const error = await failure(create(user, payload));
    expect(error.message).toMatch(/^invalid_plan:.*kcal_range/);
    const after = await pictureOfDatabase(db);
    for (const table of ["meal_plans", "meal_plan_items", "foods", "food_portions"]) expect(after[table], table).toEqual(before[table]);
    expect(await count("SELECT 1 FROM public.foods WHERE created_by = $1", [user])).toBe(0);
  });

  it("rolls back when the failure is in the middle of the foods, and when the plan itself is refused after the foods", async () => {
    const user = id(51);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${user}', 'atomic2@x.test')`);
    const before = await pictureOfDatabase(db);
    await expect(create(user, { name: "x", foods: [{ key: "a", name: "First", portions: [{ label: "cup", grams: 10 }] }, { key: "b", name: "Second", kcal_per_100g: 5000 }], items: [] })).rejects.toThrow(/^invalid_plan:/);
    await expect(create(user, { name: "x", starts_on: "2026-12-02", ends_on: "2026-12-01", foods: [{ key: "a", name: "First" }] })).rejects.toThrow(/dates_order/);
    expect(await pictureOfDatabase(db)).toEqual(before);
  });

  it("leaves no half plan after any refusal: a bad line at every position", async () => {
    const user = id(52);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${user}', 'atomic3@x.test')`);
    for (const at of [0, 1, 4]) {
      const items = Array.from({ length: 5 }, (_, i) => (i === at ? { meal: "lunch", name: "bad", protein_g: 5000 } : { meal: "lunch", name: `ok ${i}` }));
      await expect(create(user, { name: "Half", items })).rejects.toThrow(/^invalid_plan:/);
      expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [user])).toBe(0);
    }
  });
});

describe("public.create_meal_plan: no owner argument, invoker, empty search path, closed to anon", () => {
  it("takes one jsonb argument, is SECURITY INVOKER with an empty search_path, and anon cannot run it", async () => {
    const fn = (await db.query<{ args: string; nargs: number; prosecdef: boolean; proconfig: string[] | null; anon: boolean; auth: boolean; pub: boolean; returns: string }>(
      `SELECT (SELECT string_agg(t::regtype::text, ',') FROM unnest(p.proargtypes::oid[]) t) AS args, p.pronargs AS nargs, p.prosecdef, p.proconfig, p.prorettype::regtype::text AS returns,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
              EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
       FROM pg_proc p WHERE p.oid = 'public.create_meal_plan(jsonb)'::regprocedure`,
    )).rows[0]!;
    expect(fn).toMatchObject({ args: "jsonb", nargs: 1, prosecdef: false, anon: false, auth: true, pub: false, returns: "uuid" });
    expect(fn.proconfig).toEqual(['search_path=""']);
    // Only that signature exists: there is no overload that takes an owner
    const all = await db.query("SELECT 1 FROM pg_proc WHERE proname = 'create_meal_plan'");
    expect(all.rows).toHaveLength(1);
    await expect(q(alice, "SELECT public.create_meal_plan($1::uuid, $2::jsonb)", [bob, JSON.stringify({ name: "x" })])).rejects.toThrow(/does not exist/);
  });

  it("always makes the plan of the caller: an owner in the payload is refused and the plan is never somebody else's", async () => {
    const plansOfBob = await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [bob]);
    await expect(create(alice, { name: "x", user_id: bob })).rejects.toThrow(/^invalid_plan:/);
    await expect(create(alice, { name: "x", owner: bob })).rejects.toThrow(/^invalid_plan:/);
    const plan = (await create(alice, { name: "Mine" })).rows[0]!.id;
    expect((await db.query<{ user_id: string }>("SELECT user_id FROM public.meal_plans WHERE id = $1", [plan])).rows).toEqual([{ user_id: alice }]);
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [bob])).toBe(plansOfBob);
    // The plan is invisible to others
    expect((await q(bob, "SELECT 1 FROM public.meal_plans WHERE id = $1", [plan])).rows).toHaveLength(0);
  });

  it("keeps the two cap functions as invoker trigger functions with an empty search_path, closed to everybody", async () => {
    const rows = await db.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null; returns: string; anon: boolean; auth: boolean }>(
      `SELECT proname, prosecdef, proconfig, prorettype::regtype::text AS returns, has_function_privilege('anon', oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', oid, 'EXECUTE') AS auth
       FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname IN ('limit_meal_plans', 'limit_meal_plan_items') ORDER BY 1`,
    );
    expect(rows.rows.map((r) => r.proname)).toEqual(["limit_meal_plan_items", "limit_meal_plans"]);
    for (const r of rows.rows) expect(r, r.proname).toMatchObject({ prosecdef: false, proconfig: ['search_path=""'], returns: "trigger", anon: false, auth: false });
  });
});

describe("no menu table shares columns with food_logs", () => {
  it("has no foreign key between the menu and the log in either direction, and no logging column in the menu", async () => {
    const fks = await db.query<{ conrelid: string; confrelid: string }>(
      `SELECT conrelid::regclass::text AS conrelid, confrelid::regclass::text AS confrelid FROM pg_constraint
       WHERE contype = 'f' AND (conrelid::regclass::text IN ('food_logs', 'meal_plans', 'meal_plan_items') OR confrelid::regclass::text IN ('food_logs', 'meal_plans', 'meal_plan_items'))`,
    );
    const pairs = fks.rows.map((r) => `${r.conrelid}>${r.confrelid}`);
    expect(pairs.filter((p) => p.startsWith("food_logs>meal") || p.endsWith(">food_logs"))).toEqual([]);
    const columns = async (table: string) => (await db.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1", [table])).rows.map((r) => r.column_name);
    const menu = [...(await columns("meal_plans")), ...(await columns("meal_plan_items"))];
    for (const logOnly of ["logged_on", "plan_item_id"]) expect(menu, logOnly).not.toContain(logOnly);
    expect(await columns("food_logs")).not.toContain("meal_plan_id");
    // plan_item_id stays a copy with no foreign key
    expect(pairs.some((p) => p.startsWith("food_logs>meal_plan"))).toBe(false);
  });
});

describe("export and erasure include the menu", () => {
  const person = id(60);
  const exportAs = async (user: string) => (await q<{ doc: Record<string, unknown> }>(user, "SELECT public.export_my_data() AS doc")).rows[0]!.doc;

  beforeAll(async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'exp@x.test')`);
    await seedPerson(db, person, "exp");
    await create(person, payloadFromExample());
  });

  it("adds meal_plans with their items and keeps every key the export had before", async () => {
    const before = await createTestDb({ migrations: index });
    await before.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'exp@x.test')`);
    const oldDoc = (await asSession(before, person, () => before.query<{ doc: Record<string, unknown> }>("SELECT public.export_my_data() AS doc"))).rows[0]!.doc;
    await before.close();
    const doc = await exportAs(person);
    expect(Object.keys(oldDoc).length).toBeGreaterThan(20);
    for (const key of Object.keys(oldDoc)) expect(Object.keys(doc), key).toContain(key);
    expect(Object.keys(doc).filter((k) => !(k in oldDoc))).toEqual(["meal_plans"]);
    expect(Object.keys(doc)).toEqual(expect.arrayContaining(["custom_foods", "food_portions", "water_logs", "nutrition_preferences", "food_logs", "nutrition_targets", "programs"]));

    const plans = doc.meal_plans as { name: string; user_id: string; items: { name: string; meal_plan_id: string; weekday: number | null }[] }[];
    // The seed has one plan and the call made another
    expect(plans.map((p) => p.name).sort()).toEqual(["Fictional example menu", "Menu exp"]);
    const imported = plans.find((p) => p.name === "Fictional example menu")!;
    expect(imported.items).toHaveLength(13);
    expect(imported.items.every((i) => i.meal_plan_id !== undefined)).toBe(true);
    expect(plans.every((p) => p.user_id === person)).toBe(true);
  });

  it("exports only the plans of the caller", async () => {
    const mine = await exportAs(person);
    const bobsDoc = await exportAs(alice);
    const ids = (d: Record<string, unknown>) => (d.meal_plans as { id: string }[]).map((p) => p.id);
    expect(ids(bobsDoc).filter((x) => ids(mine).includes(x))).toEqual([]);
  });

  it("erases every row of the new tables with the account, and leaves the plans of others", async () => {
    const others = await count("SELECT 1 FROM public.meal_plans WHERE user_id <> $1", [person]);
    const otherItems = await count("SELECT 1 FROM public.meal_plan_items i JOIN public.meal_plans m ON m.id = i.meal_plan_id WHERE m.user_id <> $1", [person]);
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [person])).toBe(2);
    expect(await count("SELECT 1 FROM public.meal_plan_items i JOIN public.meal_plans m ON m.id = i.meal_plan_id WHERE m.user_id = $1", [person])).toBeGreaterThan(10);
    await q(person, "SELECT public.erase_my_account()");
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [person])).toBe(0);
    expect(await count("SELECT 1 FROM public.meal_plans")).toBe(others);
    expect(await count("SELECT 1 FROM public.meal_plan_items")).toBe(otherItems);
    // No orphan line is left in the table
    expect(await count("SELECT 1 FROM public.meal_plan_items i WHERE NOT EXISTS (SELECT 1 FROM public.meal_plans m WHERE m.id = i.meal_plan_id)")).toBe(0);
    expect(await count("SELECT 1 FROM public.foods WHERE created_by = $1", [person])).toBe(0);
  });
});

describe("applying 0039 to a database that already has data (the upgrade of gym-dev and QAE)", () => {
  let upgrade: PGlite;
  let before: Record<string, string[]>;

  beforeAll(async () => {
    upgrade = await createTestDb({ migrations: index });
    await upgrade.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test')`);
    await upgrade.exec(`UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}'`);
    await seedPerson(upgrade, alice, "alice", { nutritionSchema: "before-0039" });
    await seedPerson(upgrade, bob, "bob", { nutritionSchema: "before-0039" });
    await upgrade.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training,body_metrics}')`);
    before = await pictureOfDatabase(upgrade);
    await upgrade.exec(sql39());
  });

  afterAll(async () => {
    await upgrade.close();
  });

  it("keeps every existing row of every table as it was, and the new tables are empty", async () => {
    const after = await pictureOfDatabase(upgrade);
    for (const table of Object.keys(before)) expect(after[table], table).toEqual(before[table]);
    expect(Object.keys(after)).toEqual(expect.arrayContaining(["meal_plans", "meal_plan_items"]));
    expect(after.meal_plans).toEqual([]);
    expect(after.meal_plan_items).toEqual([]);
    expect(before.food_logs!.length).toBeGreaterThan(0);
  });

  it("keeps the old data readable by its owner and closed to the others, and the new function works on it", async () => {
    const own = await asSession(upgrade, alice, () => upgrade.query("SELECT id FROM public.food_logs"));
    expect(own.rows).toHaveLength(1);
    const coachSees = await asSession(upgrade, coach, () => upgrade.query("SELECT id FROM public.food_logs"));
    expect(coachSees.rows).toHaveLength(0);
    const foodOfAlice = (await upgrade.query<{ id: string }>("SELECT id FROM public.foods WHERE created_by = $1", [alice])).rows[0]!.id;
    const made = await asSession(upgrade, alice, () =>
      upgrade.query<{ id: string }>("SELECT public.create_meal_plan($1::jsonb) AS id", [JSON.stringify({ name: "After upgrade", items: [{ meal: "lunch", name: "Old food", food_id: foodOfAlice }] })]),
    );
    expect(made.rows).toHaveLength(1);
    // The food of the other person is refused by the function on the upgraded database too
    const foodOfBob = (await upgrade.query<{ id: string }>("SELECT id FROM public.foods WHERE created_by = $1", [bob])).rows[0]!.id;
    await expect(
      asSession(upgrade, alice, () => upgrade.query("SELECT public.create_meal_plan($1::jsonb)", [JSON.stringify({ name: "x", items: [{ meal: "lunch", name: "x", food_id: foodOfBob }] })])),
    ).rejects.toThrow(/^invalid_plan:.*unknown food/);
  });
});

describe("every migration on a fresh database, in ONE transaction like drizzle migrate()", () => {
  it("applies all the files, split on the statement breakpoints, inside a single BEGIN and COMMIT, and the menu works", async () => {
    const fresh = await createTestDb({ migrate: false });
    await fresh.exec("BEGIN");
    try {
      for (const file of migrationFiles()) {
        for (const chunk of readFileSync(file, "utf8").split("--> statement-breakpoint")) {
          if (chunk.trim() === "") continue;
          await fresh.exec(chunk);
        }
      }
      await fresh.exec("COMMIT");
    } catch (error) {
      await fresh.exec("ROLLBACK");
      throw error;
    }
    const type = await fresh.query<{ labels: string }>("SELECT string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) AS labels FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid WHERE t.typname = 'meal_plan_source'");
    expect(type.rows[0]!.labels).toBe("manual,import");
    await fresh.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
    const made = await asSession(fresh, alice, () =>
      fresh.query<{ id: string }>("SELECT public.create_meal_plan($1::jsonb) AS id", [JSON.stringify(payloadFromExample())]),
    );
    expect(made.rows).toHaveLength(1);
    const items = await fresh.query<{ n: number }>("SELECT count(*)::int AS n FROM public.meal_plan_items");
    expect(items.rows[0]!.n).toBe(13);
    await fresh.close();
  }, 120_000);
});
