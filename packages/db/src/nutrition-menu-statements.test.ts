import type { PGlite } from "@electric-sql/pglite";
import { buildPlanLogInsert, MENU_COLUMNS, menuItemReadSchema, menuLinesForDay, menuReadSchema, visibleMenuItemColumns, type MenuLineForLog } from "@gym/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";
import { asSession } from "./testing/session";

// Issue 212: the statements that the server actions and pages of the menus send, run under the real roles, grants and policies of migrations 0038
// to 0040. The rows come from the SAME builders of packages/shared that the actions use (same columns, same shapes), so a column that the grants
// refuse fails here and not in production. The web tests mock Supabase and cannot see this. All data is fictitious.

const id = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coach = id(3);
const admin = id(4);
const rls = /row-level security/i;

let db: PGlite;
let today = "";
let planId = "";
let lineIds: Record<string, string> = {};

const q = <T extends object = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) => asSession(db, user, () => db.query<T>(sql, params));
const day = async (offset: number) => (await db.query<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [today, offset])).rows[0]!.d;
const count = async (sql: string, params: unknown[] = []) => Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM (${sql}) t`, params)).rows[0]!.n);

/** The insert that supabase-js sends for `.insert(row)`: the keys are the columns, so the column grant is checked on all of them */
const insert = (user: string | null, table: string, row: Record<string, unknown>, returning = "id") => {
  const keys = Object.keys(row);
  return q<Record<string, unknown>>(user, `INSERT INTO public.${table} (${keys.join(", ")}) VALUES (${keys.map((_, index) => `$${index + 1}`).join(", ")}) RETURNING ${returning}`, keys.map((key) => row[key]));
};

/** The read of the lines of one menu: `.from("meal_plan_items").select(columns).eq("meal_plan_id", id)` */
const readLines = (user: string | null, columns: string, plan = planId) => q<Record<string, unknown>>(user, `SELECT ${columns} FROM public.meal_plan_items WHERE meal_plan_id = $1 ORDER BY position`, [plan]);

const lineOf = async (name: string, columns: string) => {
  const rows = await db.query<Record<string, unknown>>(`SELECT ${columns} FROM public.meal_plan_items WHERE meal_plan_id = $1 AND name = $2`, [planId, name]);
  return menuItemReadSchema.parse(rows.rows[0]) as MenuLineForLog;
};
const ALL = { kcal: true, macros: true };

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test'), ('${admin}', 'ad@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training,body_metrics,health_samples}');
  `);
  today = (await db.query<{ d: string }>("SELECT (timezone('UTC', now()))::date::text AS d")).rows[0]!.d;
  // A fictitious menu made the way the importer makes it: one call to create_meal_plan, then activated through the function
  const made = await q<{ id: string }>(
    alice,
    "SELECT public.create_meal_plan($1::jsonb) AS id",
    [
      JSON.stringify({
        name: "Fictional week",
        items: [
          { meal: "breakfast", name: "Oats", entered_value: 50, entered_unit: "g", grams: 50, kcal: 190, protein_g: 8, carbs_g: 33, fat_g: 3.5, position: 0 },
          { meal: "lunch", name: "Rice and beans", entered_value: 200, entered_unit: "g", grams: 200, kcal: 260, protein_g: 9, carbs_g: 50, fat_g: 2, position: 0 },
          { weekday: 6, meal: "lunch", name: "Fish", entered_value: 150, entered_unit: "g", grams: 150, kcal: 200, position: 0 },
          { meal: "snack", name: "An apple", position: 0 },
        ],
      }),
    ],
  );
  planId = made.rows[0]!.id;
  await q(alice, "SELECT public.activate_meal_plan($1::uuid, $2::date)", [planId, today]);
  const rows = await db.query<{ id: string; name: string }>("SELECT id, name FROM public.meal_plan_items WHERE meal_plan_id = $1", [planId]);
  lineIds = Object.fromEntries(rows.rows.map((r) => [r.name, r.id]));
});

afterAll(async () => {
  await db.close();
});

describe("reading the menus: the list and the lines", () => {
  it("lists the menus of the owner with the columns of the list, and the schema reads them", async () => {
    const list = await q<Record<string, unknown>>(alice, `SELECT ${MENU_COLUMNS} FROM public.meal_plans WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`, [alice]);
    expect(list.rows).toHaveLength(1);
    // PostgREST sends dates as text, PGlite as Date objects
    const asText = Object.fromEntries(Object.entries(list.rows[0]!).map(([key, value]) => [key, value instanceof Date ? (key === "starts_on" || key === "ends_on" ? value.toISOString().slice(0, 10) : value.toISOString()) : value]));
    expect(menuReadSchema.parse(asText)).toMatchObject({ name: "Fictional week", status: "active", starts_on: today, ends_on: null, source: "manual" });
  });

  it("shows nothing of a menu to another person, a coach with an accepted link, an admin or anon", async () => {
    for (const user of [bob, coach, admin]) {
      expect((await q(user, `SELECT ${MENU_COLUMNS} FROM public.meal_plans`)).rows, user).toEqual([]);
      expect((await readLines(user, visibleMenuItemColumns(ALL))).rows, user).toEqual([]);
    }
    await expect(asSession(db, null, () => db.query(`SELECT ${MENU_COLUMNS} FROM public.meal_plans`), { role: "anon" })).rejects.toThrow(/permission denied/i);
  });

  it("reads the lines with the visible columns only: a hidden value is not in the statement and not in the rows", async () => {
    const hidden = visibleMenuItemColumns({ kcal: false, macros: false });
    expect(hidden).not.toMatch(/kcal|protein_g|carbs_g|fat_g/);
    const rows = (await readLines(alice, hidden)).rows;
    expect(rows).toHaveLength(4);
    for (const row of rows) for (const key of ["kcal", "protein_g", "carbs_g", "fat_g"]) expect(key in row, key).toBe(false);
    const macrosOnly = (await readLines(alice, visibleMenuItemColumns({ kcal: false, macros: true }))).rows;
    expect("kcal" in macrosOnly[0]!).toBe(false);
    expect("protein_g" in macrosOnly[0]!).toBe(true);
  });

  it("gives the lines of the weekday that replace the every-day lines of the same meal", async () => {
    const lines = (await readLines(alice, visibleMenuItemColumns(ALL))).rows.map((r) => menuItemReadSchema.parse(r));
    const saturday = await day((6 - Number((await db.query<{ d: number }>("SELECT extract(isodow FROM $1::date)::int AS d", [today])).rows[0]!.d) + 7) % 7);
    expect(menuLinesForDay(lines, saturday).find((g) => g.meal === "lunch")!.lines.map((l) => l.name)).toEqual(["Fish"]);
    expect(menuLinesForDay(lines, saturday).find((g) => g.meal === "breakfast")!.lines.map((l) => l.name)).toEqual(["Oats"]);
  });
});

describe("the statement of the copy: insert a food_logs row with plan_item_id", () => {
  it("is accepted for today, with the amount and the visible values of the line, and leaves the line as it was", async () => {
    const line = await lineOf("Oats", visibleMenuItemColumns(ALL));
    const row = buildPlanLogInsert({ userId: alice, day: today, line, visible: ALL })!;
    const before = await db.query("SELECT * FROM public.meal_plan_items WHERE id = $1", [lineIds.Oats]);
    const result = await insert(alice, "food_logs", row, "id, plan_item_id, kcal, protein_g, entered_unit, grams");
    expect(result.rows).toEqual([{ id: expect.any(String), plan_item_id: lineIds.Oats, kcal: expect.anything(), protein_g: expect.anything(), entered_unit: "g", grams: expect.anything() }]);
    // Prescribed data is untouched (a log row is its own row, in its own table)
    expect((await db.query("SELECT * FROM public.meal_plan_items WHERE id = $1", [lineIds.Oats])).rows).toEqual(before.rows);
    expect(await count("SELECT 1 FROM public.food_logs WHERE plan_item_id = $1", [lineIds.Oats])).toBe(1);
  });

  it("copies nothing hidden: with calories and macros hidden the row has null in all four columns, while the menu keeps its numbers", async () => {
    const line = await lineOf("Rice and beans", visibleMenuItemColumns({ kcal: false, macros: false }));
    expect("kcal" in line).toBe(false);
    const row = buildPlanLogInsert({ userId: alice, day: today, line, visible: { kcal: false, macros: false } })!;
    const made = await insert(alice, "food_logs", row, "id");
    const stored = (await db.query<{ kcal: string | null; protein_g: string | null; carbs_g: string | null; fat_g: string | null; plan_item_id: string }>("SELECT kcal, protein_g, carbs_g, fat_g, plan_item_id FROM public.food_logs WHERE id = $1", [made.rows[0]!.id])).rows[0]!;
    expect(stored).toEqual({ kcal: null, protein_g: null, carbs_g: null, fat_g: null, plan_item_id: lineIds["Rice and beans"] });
    expect(Number((await db.query<{ kcal: string }>("SELECT kcal FROM public.meal_plan_items WHERE id = $1", [lineIds["Rice and beans"]])).rows[0]!.kcal)).toBe(260);
  });

  it("copies a line with no amount and no values", async () => {
    const line = await lineOf("An apple", visibleMenuItemColumns(ALL));
    expect((await insert(alice, "food_logs", buildPlanLogInsert({ userId: alice, day: today, line, visible: ALL })!)).rows).toHaveLength(1);
  });

  it("allows the same line twice (the person ate twice) and never merges the two rows", async () => {
    const line = await lineOf("An apple", visibleMenuItemColumns(ALL));
    await insert(alice, "food_logs", buildPlanLogInsert({ userId: alice, day: today, line, visible: ALL })!);
    expect(await count("SELECT 1 FROM public.food_logs WHERE plan_item_id = $1", [lineIds["An apple"]])).toBeGreaterThanOrEqual(2);
  });

  it("is accepted 14 days back and refused 15 days back or in the future (the window of the log)", async () => {
    const line = await lineOf("Oats", visibleMenuItemColumns(ALL));
    await insert(alice, "food_logs", buildPlanLogInsert({ userId: alice, day: await day(-14), line, visible: ALL })!);
    await expect(insert(alice, "food_logs", buildPlanLogInsert({ userId: alice, day: await day(-15), line, visible: ALL })!)).rejects.toThrow(rls);
    await expect(insert(alice, "food_logs", buildPlanLogInsert({ userId: alice, day: await day(1), line, visible: ALL })!)).rejects.toThrow(rls);
  });

  it("is refused for another person's id, for a coach, an admin and anon", async () => {
    const line = await lineOf("Oats", visibleMenuItemColumns(ALL));
    await expect(insert(bob, "food_logs", buildPlanLogInsert({ userId: alice, day: today, line, visible: ALL })!)).rejects.toThrow(rls);
    for (const user of [coach, admin]) await expect(insert(user, "food_logs", buildPlanLogInsert({ userId: alice, day: today, line, visible: ALL })!)).rejects.toThrow(rls);
    await expect(asSession(db, null, () => db.query("INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'lunch', 'x')", [alice, today]), { role: "anon" })).rejects.toThrow(/permission denied/i);
  });

  it("refuses the food of another person on the copied row, and keeps the own food", async () => {
    const own = (await insert(alice, "foods", { name: "Own oats", created_by: alice, kcal_per_100g: 380 })).rows[0]!.id as string;
    const theirs = (await insert(bob, "foods", { name: "Their rice", created_by: bob })).rows[0]!.id as string;
    const base: MenuLineForLog = { id: lineIds.Oats!, meal: "breakfast", name: "Oats", entered_value: 50, entered_unit: "g", grams: 50 };
    expect((await insert(alice, "food_logs", buildPlanLogInsert({ userId: alice, day: today, line: { ...base, food_id: own }, visible: ALL })!)).rows).toHaveLength(1);
    await expect(insert(alice, "food_logs", buildPlanLogInsert({ userId: alice, day: today, line: { ...base, food_id: theirs }, visible: ALL })!)).rejects.toThrow(rls);
  });

  it("keeps the log row after the menu is removed, and plan_item_id is a plain uuid with no foreign key", async () => {
    const fk = await db.query("SELECT 1 FROM pg_constraint WHERE conrelid = 'public.food_logs'::regclass AND contype = 'f' AND pg_get_constraintdef(oid) ILIKE '%plan_item_id%'");
    expect(fk.rows).toHaveLength(0);
    const before = await count("SELECT 1 FROM public.food_logs WHERE plan_item_id IS NOT NULL");
    await q(alice, "SELECT public.remove_meal_plan($1::uuid)", [planId]);
    expect(await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1", [planId])).toBe(0);
    expect(await count("SELECT 1 FROM public.food_logs WHERE plan_item_id IS NOT NULL")).toBe(before);
  });
});
