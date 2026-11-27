import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";
import { seedPerson } from "./testing/person-data";
import { asSession } from "./testing/session";

// Migration 0038 (issue 207, ADR 0029 and 0030): targets, foods, the daily log, water and preferences. Real roles and real policies on PGlite.
// The tests try to break the access: other people, a coach with every scope, an admin, anonymous, the window of 14 days, the past targets, the
// columns that have no grant, the ranges, the caps and the references to the food of somebody else. All data is fictitious.

const id = (n: number) => `00000000-0000-4000-d000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coach = id(3);
const admin = id(4);
const ahead = id(5); // UTC+14
const behind = id(6); // UTC-12
const rls = /row-level security/i;
const noGrant = /permission denied/i;

let db: PGlite;
let today = "";
let aliceFood = "";
let bobFood = "";

const q = <T extends object = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asSession(db, user, () => db.query<T>(sql, params), { role });
const day = async (offset: number) => (await db.query<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [today, offset])).rows[0]!.d;
const localToday = async (zone: string) => (await db.query<{ d: string }>("SELECT (timezone($1, now()))::date::text AS d", [zone])).rows[0]!.d;
const count = async (sql: string, params: unknown[] = []) => Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM (${sql}) t`, params)).rows[0]!.n);

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test'), ('${admin}', 'ad@x.test'), ('${ahead}', 'h@x.test'), ('${behind}', 'k@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    UPDATE public.profiles SET timezone = 'Pacific/Kiritimati' WHERE id = '${ahead}';
    UPDATE public.profiles SET timezone = 'Etc/GMT+12' WHERE id = '${behind}';
    -- The coach has an accepted link with every scope that can still be granted
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training,body_metrics,health_samples}');
  `);
  today = await localToday("UTC");
  aliceFood = (await db.query<{ id: string }>("INSERT INTO public.foods (name, kcal_per_100g, protein_g, carbs_g, fat_g, created_by) VALUES ('Oats test', 380, 13, 66, 7, $1) RETURNING id", [alice])).rows[0]!.id;
  bobFood = (await db.query<{ id: string }>("INSERT INTO public.foods (name, kcal_per_100g, created_by) VALUES ('Rice test', 130, $1) RETURNING id", [bob])).rows[0]!.id;
});

afterAll(async () => {
  await db.close();
});

const logOf = (user: string, on: string) => q(user, "INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'lunch', 'Test meal') RETURNING id", [user, on]);
const waterOf = (user: string, on: string) => q(user, "INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, $2, 250, 'ml', 250) RETURNING id", [user, on]);
const targetOf = (user: string, from: string, columns = "kcal", values = "2000", weekday: number | null = null) =>
  q(user, `INSERT INTO public.nutrition_targets (user_id, valid_from, weekday, ${columns}) VALUES ($1, $2, $3, ${values}) RETURNING id`, [user, from, weekday]);

describe("the window of 14 days on the log and on water", () => {
  it("accepts today and 14 days back, refuses 15 and 20 days back and tomorrow", async () => {
    await logOf(alice, today);
    await logOf(alice, await day(-14));
    await expect(logOf(alice, await day(-15))).rejects.toThrow(rls);
    await expect(logOf(alice, await day(-20))).rejects.toThrow(rls);
    await expect(logOf(alice, await day(1))).rejects.toThrow(rls);
  });

  it("applies the same window to water", async () => {
    await waterOf(alice, today);
    await waterOf(alice, await day(-14));
    await expect(waterOf(alice, await day(-20))).rejects.toThrow(rls);
    await expect(waterOf(alice, await day(1))).rejects.toThrow(rls);
  });

  it("uses the time zone of the profile, as app.profile_today does", async () => {
    const dateAhead = await localToday("Pacific/Kiritimati");
    const dateBehind = await localToday("Etc/GMT+12");
    expect(dateAhead).not.toBe(dateBehind);
    await logOf(ahead, dateAhead);
    await logOf(behind, dateBehind);
    await expect(logOf(ahead, (await db.query<{ d: string }>("SELECT ($1::date + 1)::text AS d", [dateAhead])).rows[0]!.d)).rejects.toThrow(rls);
    await expect(logOf(behind, dateAhead)).rejects.toThrow(rls);
  });

  it("does not let an entry older than 14 days be edited, and lets it be read and removed", async () => {
    const old = (await db.query<{ id: string }>("INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'lunch', 'Old meal') RETURNING id", [alice, await day(-20)])).rows[0]!.id;
    const edited = await q(alice, "UPDATE public.food_logs SET name = 'Changed' WHERE id = $1 RETURNING id", [old]);
    expect(edited.rows).toHaveLength(0);
    expect((await q(alice, "SELECT name FROM public.food_logs WHERE id = $1", [old])).rows).toEqual([{ name: "Old meal" }]);
    const oldWater = (await db.query<{ id: string }>("INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, $2, 300, 'ml', 300) RETURNING id", [alice, await day(-20)])).rows[0]!.id;
    expect((await q(alice, "UPDATE public.water_logs SET ml = 1, entered_value = 1 WHERE id = $1 RETURNING id", [oldWater])).rows).toHaveLength(0);
    expect((await q(alice, "DELETE FROM public.food_logs WHERE id = $1 RETURNING id", [old])).rows).toHaveLength(1);
    expect((await q(alice, "DELETE FROM public.water_logs WHERE id = $1 RETURNING id", [oldWater])).rows).toHaveLength(1);
  });

  it("lets an entry inside the window be edited, but never moved to another day, another owner or a new creation time", async () => {
    const row = (await logOf(alice, today)).rows[0] as { id: string };
    expect((await q(alice, "UPDATE public.food_logs SET name = 'Edited', notes = 'ok' WHERE id = $1 RETURNING id", [row.id])).rows).toHaveLength(1);
    for (const column of ["logged_on = CURRENT_DATE", `user_id = '${bob}'`, "created_at = now() - interval '30 days'", `id = '${id(99)}'`]) {
      await expect(q(alice, `UPDATE public.food_logs SET ${column} WHERE id = $1`, [row.id]), column).rejects.toThrow(noGrant);
    }
    // And the window cannot be skipped by editing an old row into the window or the reverse
    const water = (await waterOf(alice, today)).rows[0] as { id: string };
    for (const column of ["logged_on = CURRENT_DATE", `user_id = '${bob}'`]) {
      await expect(q(alice, `UPDATE public.water_logs SET ${column} WHERE id = $1`, [water.id]), column).rejects.toThrow(noGrant);
    }
  });
});

describe("targets: no earlier valid_from, no edit of the past, the owner can delete old rows", () => {
  it("accepts a target from today on and refuses an earlier valid_from", async () => {
    await targetOf(alice, today, "kcal, protein_g", "2200, 150");
    await targetOf(alice, await day(7), "kcal", "2400");
    await expect(targetOf(alice, await day(-1), "kcal", "2000")).rejects.toThrow(rls);
    await expect(targetOf(alice, await day(-400), "kcal", "2000")).rejects.toThrow(rls);
  });

  it("uses the time zone of the profile for today", async () => {
    const dateBehind = await localToday("Etc/GMT+12");
    const dateAhead = await localToday("Pacific/Kiritimati");
    await targetOf(behind, dateBehind);
    await targetOf(ahead, dateAhead);
    await expect(targetOf(ahead, dateBehind)).rejects.toThrow(rls);
  });

  it("does not let a past target be edited and lets a current one change its values only", async () => {
    const past = (await db.query<{ id: string }>("INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ($1, $2, 1800) RETURNING id", [alice, await day(-30)])).rows[0]!.id;
    expect((await q(alice, "UPDATE public.nutrition_targets SET kcal = 3000 WHERE id = $1 RETURNING id", [past])).rows).toHaveLength(0);
    expect((await db.query<{ kcal: string }>("SELECT kcal FROM public.nutrition_targets WHERE id = $1", [past])).rows[0]!.kcal).toBe("1800.00");

    const current = (await targetOf(alice, await day(30), "kcal", "2100")).rows[0] as { id: string };
    expect((await q(alice, "UPDATE public.nutrition_targets SET kcal = 2150, protein_g = 140, water_ml = 2500 WHERE id = $1 RETURNING id", [current.id])).rows).toHaveLength(1);
  });

  it("refuses to update user_id, valid_from, weekday and source through the missing column grant", async () => {
    const row = (await targetOf(alice, await day(60), "kcal", "2000")).rows[0] as { id: string };
    for (const set of [`user_id = '${bob}'`, `valid_from = '${await day(61)}'`, "weekday = 3", "source = 'import'", `id = '${id(98)}'`, "created_at = now()"]) {
      await expect(q(alice, `UPDATE public.nutrition_targets SET ${set} WHERE id = $1`, [row.id]), set).rejects.toThrow(noGrant);
    }
  });

  it("lets the owner delete a past target and nobody else", async () => {
    const past = (await db.query<{ id: string }>("INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ($1, $2, 1700) RETURNING id", [alice, await day(-90)])).rows[0]!.id;
    expect((await q(bob, "DELETE FROM public.nutrition_targets WHERE id = $1 RETURNING id", [past])).rows).toHaveLength(0);
    expect((await q(coach, "DELETE FROM public.nutrition_targets WHERE id = $1 RETURNING id", [past])).rows).toHaveLength(0);
    expect((await q(alice, "DELETE FROM public.nutrition_targets WHERE id = $1 RETURNING id", [past])).rows).toHaveLength(1);
  });

  it("refuses a second row for the same day, with or without a weekday, so a NULL weekday does not escape the rule", async () => {
    const from = await day(120);
    await targetOf(alice, from, "kcal", "2000");
    await expect(targetOf(alice, from, "kcal", "2100")).rejects.toMatchObject({ code: "23505" });
    await targetOf(alice, from, "kcal", "2300", 6);
    await expect(targetOf(alice, from, "kcal", "2400", 6)).rejects.toMatchObject({ code: "23505" });
    // Another weekday of the same date is a different row, and so is the same date of another person
    await targetOf(alice, from, "kcal", "2500", 7);
    await targetOf(bob, from, "kcal", "1900");
    const found = await q(alice, "SELECT weekday FROM public.nutrition_targets WHERE valid_from = $1 ORDER BY weekday NULLS FIRST", [from]);
    expect(found.rows).toEqual([{ weekday: null }, { weekday: 6 }, { weekday: 7 }]);
  });

  it("finds the target of a day with the one rule: newest valid_from first, then the weekday row over the every day row", async () => {
    const person = id(40);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'rule@x.test')`);
    await db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, weekday, kcal) VALUES
      ('${person}', '2026-01-01', NULL, 2000), ('${person}', '2026-01-01', 6, 2600), ('${person}', '2026-06-01', 6, 1900)`);
    const pick = async (d: string) =>
      (
        await db.query<{ kcal: string }>(
          `WITH grp AS (SELECT max(valid_from) AS vf FROM public.nutrition_targets WHERE user_id = $1 AND valid_from <= $2::date)
           SELECT t.kcal::text FROM public.nutrition_targets t, grp
           WHERE t.user_id = $1 AND t.valid_from = grp.vf AND (t.weekday IS NULL OR t.weekday = extract(isodow FROM $2::date))
           ORDER BY (t.weekday IS NOT NULL) DESC LIMIT 1`,
          [person, d],
        )
      ).rows[0]?.kcal;
    expect(await pick("2026-03-07")).toBe("2600.00"); // a Saturday in the first group, the weekday row wins
    expect(await pick("2026-03-09")).toBe("2000.00"); // a Monday, the every day row
    expect(await pick("2026-06-06")).toBe("1900.00"); // a Saturday after the newer group: it replaces the whole older group
    expect(await pick("2026-06-08")).toBeUndefined(); // a Monday after the newer group has NO target, nothing merges
    expect(await pick("2025-12-31")).toBeUndefined();
  });
});

describe("the old policies are gone and nothing is open to a coach, an admin or anonymous", () => {
  const tables = ["foods", "food_logs", "nutrition_targets", "food_portions", "water_logs", "nutrition_preferences"];

  it("has exactly the new policies, with no coach or admin branch (pg_policies)", async () => {
    const policies = (
      await db.query<{ tablename: string; policyname: string; permissive: string; roles: string; text: string }>(
        `SELECT tablename, policyname, permissive, roles::text AS roles, coalesce(qual, '') || ' ' || coalesce(with_check, '') AS text
         FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY ($1) ORDER BY 1, 2`,
        [tables],
      )
    ).rows;
    const names = (table: string) => policies.filter((p) => p.tablename === table).map((p) => p.policyname);
    expect(names("food_logs")).toEqual(["food_logs_delete", "food_logs_insert", "food_logs_refs_insert", "food_logs_refs_update", "food_logs_select", "food_logs_update"]);
    expect(names("nutrition_targets")).toEqual([
      "nutrition_targets_delete",
      "nutrition_targets_insert",
      "nutrition_targets_provenance_insert",
      "nutrition_targets_provenance_update",
      "nutrition_targets_select",
      "nutrition_targets_update",
    ]);
    expect(names("foods")).toEqual(["foods_delete", "foods_insert", "foods_select", "foods_update"]);
    expect(names("food_portions")).toEqual(["food_portions_delete", "food_portions_insert", "food_portions_refs_insert", "food_portions_refs_update", "food_portions_select", "food_portions_update"]);
    expect(names("water_logs")).toEqual(["water_logs_delete", "water_logs_insert", "water_logs_select", "water_logs_update"]);
    expect(names("nutrition_preferences")).toEqual(["nutrition_preferences_delete", "nutrition_preferences_insert", "nutrition_preferences_select", "nutrition_preferences_update"]);
    // The policies of 0001 section 10 and 13 and of 0003 that opened these tables to a coach or to an admin
    expect(policies.map((p) => p.policyname)).not.toContain("nutrition_targets_coach_insert");
    expect(policies.map((p) => p.policyname)).not.toContain("nutrition_targets_coach_update");
    for (const p of policies) {
      expect(p.roles, p.policyname).toBe("{authenticated}");
      expect(p.text, p.policyname).not.toMatch(/coach_can|is_coach|is_admin|'coach'|IS NULL/);
    }
    // Every permissive policy asks for the owner, so ORing them cannot widen anything
    for (const p of policies.filter((x) => x.permissive === "PERMISSIVE")) expect(p.text, p.policyname).toMatch(/auth\.uid\(\)|created_by/);
    // The window and the date rules are in the replaced policies
    const text = (name: string) => policies.find((p) => p.policyname === name)!.text;
    expect(text("food_logs_insert")).toContain("in_check_in_window");
    expect(text("food_logs_update")).toContain("in_check_in_window");
    expect(text("water_logs_insert")).toContain("in_check_in_window");
    expect(text("nutrition_targets_insert")).toContain("profile_today");
    expect(text("nutrition_targets_update")).toContain("profile_today");
  });

  it("gives authenticated no table level INSERT or UPDATE on the reshaped tables, and anon nothing anywhere", async () => {
    const grants = await db.query<{ grantee: string; table_name: string; privilege_type: string }>(
      `SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants
       WHERE table_schema = 'public' AND table_name = ANY ($1) AND grantee IN ('authenticated', 'anon') AND privilege_type IN ('INSERT', 'UPDATE')`,
      [["foods", "food_logs", "nutrition_targets"]],
    );
    expect(grants.rows).toEqual([]);
    const anon = await db.query("SELECT 1 FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee = 'anon' AND table_name = ANY ($1)", [tables]);
    expect(anon.rows).toEqual([]);
    const columns = await db.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.column_privileges
       WHERE table_schema = 'public' AND grantee = 'authenticated' AND privilege_type = 'UPDATE' AND table_name = ANY ($1) ORDER BY 1, 2`,
      [tables],
    );
    const updatable = (table: string) => columns.rows.filter((r) => r.table_name === table).map((r) => r.column_name);
    expect(updatable("nutrition_targets")).toEqual(["carbs_g", "fat_g", "kcal", "protein_g", "water_ml"]);
    expect(updatable("nutrition_preferences")).toEqual(["hide_calories", "hide_macros", "hide_water", "nutrition_enabled", "updated_at"]);
    expect(updatable("foods")).toEqual(["brand", "carbs_g", "fat_g", "kcal_per_100g", "name", "protein_g"]);
    for (const forbidden of ["user_id", "logged_on", "created_at", "id"]) expect(updatable("food_logs"), forbidden).not.toContain(forbidden);
    for (const forbidden of ["user_id", "logged_on", "created_at", "id"]) expect(updatable("water_logs"), forbidden).not.toContain(forbidden);
    expect(updatable("food_portions")).toEqual(["grams", "label"]);
  });

  it("shows another person nothing of Alice, and refuses to write as her", async () => {
    await q(alice, "INSERT INTO public.nutrition_preferences (user_id, nutrition_enabled) VALUES ($1, true) ON CONFLICT (user_id) DO UPDATE SET nutrition_enabled = true", [alice]);
    const portion = (await q(alice, "INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, 'cup', 80) RETURNING id", [aliceFood])).rows[0] as { id: string };
    for (const table of tables) {
      expect((await q(alice, `SELECT * FROM public.${table}`)).rows.length, `alice ${table}`).toBeGreaterThan(0);
      expect(await count(`SELECT 1 FROM public.${table}`), `rows exist: ${table}`).toBeGreaterThan(0);
      const seen = await q(bob, `SELECT * FROM public.${table}`);
      expect(seen.rows.filter((r) => JSON.stringify(r).includes(alice) || JSON.stringify(r).includes(aliceFood)), `bob sees alice in ${table}`).toEqual([]);
    }
    await expect(q(bob, "INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'lunch', 'x')", [alice, today])).rejects.toThrow(rls);
    await expect(q(bob, "INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, $2, 1, 'ml', 1)", [alice, today])).rejects.toThrow(rls);
    await expect(q(bob, "INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ($1, $2, 2000)", [alice, await day(300)])).rejects.toThrow(rls);
    await expect(q(bob, "INSERT INTO public.nutrition_preferences (user_id) VALUES ($1)", [alice])).rejects.toThrow(rls);
    await expect(q(bob, "INSERT INTO public.foods (name, created_by) VALUES ('stolen', $1)", [alice])).rejects.toThrow(rls);
    await expect(q(bob, "INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, 'spoon', 10)", [aliceFood])).rejects.toThrow(rls);
    expect((await q(bob, "UPDATE public.food_portions SET grams = 1 WHERE id = $1 RETURNING id", [portion.id])).rows).toHaveLength(0);
    expect((await q(bob, "DELETE FROM public.foods WHERE id = $1 RETURNING id", [aliceFood])).rows).toHaveLength(0);
    expect((await q(bob, "UPDATE public.nutrition_preferences SET nutrition_enabled = false WHERE user_id = $1 RETURNING user_id", [alice])).rows).toHaveLength(0);
  });

  it("gives a coach with an accepted link and every other scope no read and no write, also when the link had the old nutrition scope", async () => {
    for (const table of tables) expect((await q(coach, `SELECT * FROM public.${table}`)).rows, `coach reads ${table}`).toEqual([]);
    await expect(q(coach, "INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'lunch', 'x')", [alice, today])).rejects.toThrow(rls);
    await expect(q(coach, "INSERT INTO public.nutrition_targets (user_id, valid_from, kcal, source) VALUES ($1, $2, 2000, 'manual')", [alice, await day(301)])).rejects.toThrow(rls);
    await expect(q(coach, "INSERT INTO public.nutrition_targets (user_id, valid_from, kcal, source) VALUES ($1, $2, 2000, 'coach')", [alice, await day(301)])).rejects.toThrow(/invalid input value for enum/);
    await expect(q(coach, "INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, $2, 1, 'ml', 1)", [alice, today])).rejects.toThrow(rls);
    await expect(q(coach, "INSERT INTO public.nutrition_preferences (user_id) VALUES ($1)", [alice])).rejects.toThrow(rls);
    expect((await q(coach, "UPDATE public.food_logs SET kcal = 1 WHERE user_id = $1 RETURNING id", [alice])).rows).toEqual([]);
    expect((await q(coach, "UPDATE public.nutrition_targets SET kcal = 1 WHERE user_id = $1 RETURNING id", [alice])).rows).toEqual([]);
    expect((await q(coach, "DELETE FROM public.food_logs WHERE user_id = $1 RETURNING id", [alice])).rows).toEqual([]);
    // The profile row the coach can read does not carry any nutrition flag
    const profile = await q<Record<string, unknown>>(coach, "SELECT * FROM public.profiles WHERE id = $1", [alice]);
    expect(profile.rows).toHaveLength(1);
    expect(Object.keys(profile.rows[0]!).filter((key) => /nutrition|calorie|macro/i.test(key))).toEqual([]);
  });

  it("cannot grant the nutrition scope again: the CHECK refuses it for the person and for the owner of the database", async () => {
    await expect(q(alice, "UPDATE public.coach_clients SET scopes = '{training,nutrition}' WHERE client_id = $1", [alice])).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(`UPDATE public.coach_clients SET scopes = '{nutrition}' WHERE client_id = '${alice}'`)).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${bob}', 'pending', '{nutrition}')`)).rejects.toMatchObject({ code: "23514" });
    // The other scopes still work
    expect((await q(alice, "UPDATE public.coach_clients SET scopes = '{training,body_metrics}' WHERE client_id = $1 RETURNING id", [alice])).rows).toHaveLength(1);
    await q(alice, "UPDATE public.coach_clients SET scopes = '{training,body_metrics,health_samples}' WHERE client_id = $1", [alice]);
  });

  it("gives an admin nothing of the nutrition tables, not even the rows without an owner", async () => {
    for (const table of tables) expect((await q(admin, `SELECT * FROM public.${table}`)).rows, `admin reads ${table}`).toEqual([]);
    await expect(q(admin, "INSERT INTO public.foods (name, created_by) VALUES ('shared', NULL)")).rejects.toThrow(/row-level security|violates check/i);
    await expect(q(admin, "INSERT INTO public.foods (name, created_by) VALUES ('for alice', $1)", [alice])).rejects.toThrow(rls);
    await expect(q(admin, "INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ($1, $2, 2000)", [alice, await day(302)])).rejects.toThrow(rls);
    expect((await q(admin, "DELETE FROM public.food_logs RETURNING id")).rows).toEqual([]);
  });

  it("gives anonymous nothing: every table is denied", async () => {
    for (const table of tables) await expect(q(null, `SELECT * FROM public.${table}`, [], "anon"), table).rejects.toThrow(noGrant);
    await expect(q(null, "INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, $2, 1, 'ml', 1)", [alice, today], "anon")).rejects.toThrow(noGrant);
  });

  it("refuses the food id of another person in every reference, on insert and on update", async () => {
    // food_logs: the restrictive policies food_logs_refs_insert and _update (app.food_visible)
    await expect(q(alice, "INSERT INTO public.food_logs (user_id, logged_on, meal, name, food_id) VALUES ($1, $2, 'lunch', 'x', $3)", [alice, today, bobFood])).rejects.toThrow(rls);
    const mine = (await q(alice, "INSERT INTO public.food_logs (user_id, logged_on, meal, name, food_id) VALUES ($1, $2, 'lunch', 'Oats', $3) RETURNING id", [alice, today, aliceFood])).rows[0] as { id: string };
    await expect(q(alice, "UPDATE public.food_logs SET food_id = $2 WHERE id = $1", [mine.id, bobFood])).rejects.toThrow(rls);
    // A food id that does not exist at all is refused by the same policy, so ids cannot be probed
    await expect(q(alice, "UPDATE public.food_logs SET food_id = $2 WHERE id = $1", [mine.id, id(97)])).rejects.toThrow(rls);
    // food_portions: refused as the owner of the food is somebody else, and by the reference policy
    await expect(q(alice, "INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, 'bowl', 100)", [bobFood])).rejects.toThrow(rls);
    // The old coach reading of foods: Alice never sees the food of Bob
    expect((await q(alice, "SELECT id FROM public.foods WHERE id = $1", [bobFood])).rows).toEqual([]);
    // The check also holds with the rows of the owner of the database seen as Alice: the food of Bob is not visible to the helper
    expect((await q<{ ok: boolean }>(alice, "SELECT app.food_visible($1) AS ok", [bobFood])).rows[0]!.ok).toBe(false);
    expect((await q<{ ok: boolean }>(alice, "SELECT app.food_visible($1) AS ok", [aliceFood])).rows[0]!.ok).toBe(true);
  });

});

describe("own foods: only the creator, only custom", () => {
  it("lets a person create, edit and delete an own food, with every value optional", async () => {
    const empty = await q(alice, "INSERT INTO public.foods (name, created_by) VALUES ('Mystery dish', $1) RETURNING id, kcal_per_100g, protein_g, carbs_g, fat_g, source", [alice]);
    expect(empty.rows[0]).toMatchObject({ kcal_per_100g: null, protein_g: null, carbs_g: null, fat_g: null, source: "custom" });
    const id1 = (empty.rows[0] as { id: string }).id;
    expect((await q(alice, "UPDATE public.foods SET kcal_per_100g = 150, name = 'Mystery dish 2' WHERE id = $1 RETURNING id", [id1])).rows).toHaveLength(1);
    expect((await q(alice, "DELETE FROM public.foods WHERE id = $1 RETURNING id", [id1])).rows).toHaveLength(1);
  });

  it("refuses created_by, source and external_id that are not the creator and custom", async () => {
    await expect(q(alice, "INSERT INTO public.foods (name, created_by) VALUES ('x', $1)", [bob])).rejects.toThrow(rls);
    await expect(q(alice, "INSERT INTO public.foods (name, created_by, source) VALUES ('x', $1, 'usda')", [alice])).rejects.toThrow(noGrant);
    await expect(q(alice, "INSERT INTO public.foods (name, created_by, external_id) VALUES ('x', $1, 'e1')", [alice])).rejects.toThrow(noGrant);
    for (const set of [`created_by = '${bob}'`, "source = 'usda'", "external_id = 'e1'"]) {
      await expect(q(alice, `UPDATE public.foods SET ${set} WHERE id = $1`, [aliceFood]), set).rejects.toThrow(noGrant);
    }
    await expect(db.exec("INSERT INTO public.foods (name, source, created_by) VALUES ('shared', 'custom', NULL)")).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(`INSERT INTO public.foods (name, source, created_by) VALUES ('off', 'open_food_facts', '${alice}')`)).rejects.toMatchObject({ code: "23514" });
  });
});

describe("preferences fail closed at the data level", () => {
  const person = id(30);

  beforeAll(async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'prefs@x.test')`);
    await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${person}', 'accepted', '{training}')`);
  });

  it("has no row for a new person: nothing says that nutrition is on", async () => {
    expect((await q(person, "SELECT * FROM public.nutrition_preferences")).rows).toEqual([]);
    expect(await count("SELECT 1 FROM public.nutrition_preferences WHERE user_id = $1", [person])).toBe(0);
  });

  it("creates the row with every flag false when only the owner is given", async () => {
    const row = await q(person, "INSERT INTO public.nutrition_preferences (user_id) VALUES ($1) RETURNING nutrition_enabled, hide_calories, hide_macros", [person]);
    expect(row.rows[0]).toEqual({ nutrition_enabled: false, hide_calories: false, hide_macros: false });
  });

  it("lets the owner change the three flags, and nothing else", async () => {
    const changed = await q(person, "UPDATE public.nutrition_preferences SET nutrition_enabled = true, hide_calories = true, hide_macros = true, updated_at = now() WHERE user_id = $1 RETURNING hide_macros", [person]);
    expect(changed.rows).toHaveLength(1);
    await expect(q(person, "UPDATE public.nutrition_preferences SET user_id = $2 WHERE user_id = $1", [person, bob])).rejects.toThrow(noGrant);
    await expect(q(person, "INSERT INTO public.nutrition_preferences (user_id, updated_at) VALUES ($1, now())", [bob])).rejects.toThrow(noGrant);
    await expect(q(person, "INSERT INTO public.nutrition_preferences (user_id) VALUES ($1)", [bob])).rejects.toThrow(rls);
  });

  it("shows the flags to nobody else: a coach with an accepted link, an admin, another person and anonymous read no row", async () => {
    expect((await q(person, "SELECT nutrition_enabled FROM public.nutrition_preferences")).rows).toEqual([{ nutrition_enabled: true }]);
    for (const other of [coach, admin, bob]) expect((await q(other, "SELECT * FROM public.nutrition_preferences WHERE user_id = $1", [person])).rows, other).toEqual([]);
    await expect(q(null, "SELECT * FROM public.nutrition_preferences", [], "anon")).rejects.toThrow(noGrant);
    // The coach does read the profile of the person, and it holds no nutrition fact
    const profile = await q<Record<string, unknown>>(coach, "SELECT * FROM public.profiles WHERE id = $1", [person]);
    expect(profile.rows).toHaveLength(1);
    expect(Object.keys(profile.rows[0]!).filter((key) => /nutrition|calorie|macro/i.test(key))).toEqual([]);
  });

  it("fails closed when the table cannot be read: a role without the grant gets an error, never a default row", async () => {
    await db.exec("CREATE ROLE no_grant_role NOLOGIN");
    await db.exec("GRANT USAGE ON SCHEMA auth TO no_grant_role");
    await db.exec("SET ROLE no_grant_role");
    try {
      await expect(db.query("SELECT * FROM public.nutrition_preferences")).rejects.toThrow(noGrant);
    } finally {
      await db.exec("RESET ROLE");
    }
  });

  it("deletes the row with a delete of the owner, which means off again", async () => {
    expect((await q(person, "DELETE FROM public.nutrition_preferences WHERE user_id = $1 RETURNING user_id", [person])).rows).toHaveLength(1);
    expect((await q(person, "SELECT * FROM public.nutrition_preferences")).rows).toEqual([]);
  });
});

describe("ranges and CHECKs (as the owner of the database, to test the constraint alone)", () => {
  const log = (columns: string, values: string) => db.exec(`INSERT INTO public.food_logs (user_id, logged_on, meal, ${columns}) VALUES ('${alice}', '${today}', 'lunch', ${values})`);
  const bad = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({ code: "23514" });

  it("accepts a row that is only a name, keeps unknown macros as NULL, and refuses a row with no name", async () => {
    await log("name", "'Just ate this'");
    const row = (await db.query<{ kcal: string | null; protein_g: string | null; grams: string | null }>("SELECT kcal, protein_g, grams FROM public.food_logs WHERE name = 'Just ate this'")).rows[0]!;
    expect(row).toEqual({ kcal: null, protein_g: null, grams: null });
    await bad(log("notes", "'no name'"));
    await bad(log("name", "''"));
    await bad(log("name", "'   '"));
    await bad(log("name", `'${"x".repeat(121)}'`));
    await log("name", `'${"x".repeat(120)}'`);
    await bad(log("name, notes", `'n', '${"x".repeat(501)}'`));
    await log("name, notes", `'n', '${"x".repeat(500)}'`);
  });

  it("requires portion_label if and only if the unit is portion", async () => {
    await bad(log("name, entered_value, entered_unit, grams", "'a', 1, 'portion', 80"));
    await bad(log("name, entered_value, entered_unit, grams, portion_label", "'a', 100, 'g', 100, 'cup'"));
    await bad(log("name, portion_label", "'a', 'cup'"));
    await bad(log("name, entered_value, entered_unit, grams, portion_label", "'a', 1, 'portion', 80, ''"));
    await bad(log("name, entered_value, entered_unit, grams, portion_label", `'a', 1, 'portion', 80, '${"x".repeat(61)}'`));
    await log("name, entered_value, entered_unit, grams, portion_label", "'Oatmeal', 1.5, 'portion', 120, 'cup'");
    const row = (await db.query<{ ml: string | null; grams: string }>("SELECT ml, grams FROM public.food_logs WHERE name = 'Oatmeal'")).rows[0]!;
    expect(row.ml).toBeNull();
    expect(row.grams).toBe("120.00");
  });

  it("keeps a value and a unit together, and a canonical value that matches what was typed", async () => {
    await bad(log("name, entered_value", "'a', 5"));
    await bad(log("name, entered_unit, grams", "'a', 'g', 5"));
    await bad(log("name, entered_value, entered_unit", "'a', 5, 'g'")); // no canonical value
    await bad(log("name, entered_value, entered_unit, grams", "'a', 100, 'g', 90"));
    await log("name, entered_value, entered_unit, grams", "'g ok', 100, 'g', 100");
    await log("name, entered_value, entered_unit, grams", "'oz ok', 8, 'oz', 226.80");
    await bad(log("name, entered_value, entered_unit, grams", "'a', 8, 'oz', 230"));
    await log("name, entered_value, entered_unit, ml", "'ml ok', 250, 'ml', 250");
    await log("name, entered_value, entered_unit, ml", "'fl ok', 8, 'fl_oz', 236.59");
    await bad(log("name, entered_value, entered_unit, ml", "'a', 8, 'fl_oz', 240"));
    await log("name, entered_value, entered_unit, ml", "'cup ok', 1.5, 'cup_liquid', 360");
    await bad(log("name, entered_value, entered_unit, ml", "'a', 1, 'cup_liquid', 250"));
  });

  it("never stores grams and ml together, nor grams for a volume unit", async () => {
    await bad(log("name, grams, ml", "'a', 100, 100"));
    await bad(log("name, entered_value, entered_unit, grams, ml", "'a', 100, 'g', 100, 100"));
    await bad(log("name, entered_value, entered_unit, grams", "'a', 250, 'ml', 250"));
    await bad(log("name, entered_value, entered_unit, ml", "'a', 100, 'g', 100"));
  });

  it("allows only g, oz or portion with a food, because there is no density", async () => {
    await expect(db.exec(`INSERT INTO public.food_logs (user_id, logged_on, meal, name, food_id, entered_value, entered_unit, ml) VALUES ('${alice}', '${today}', 'lunch', 'a', '${aliceFood}', 250, 'ml', 250)`)).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(`INSERT INTO public.food_logs (user_id, logged_on, meal, name, food_id, entered_value, entered_unit, ml) VALUES ('${alice}', '${today}', 'lunch', 'a', '${aliceFood}', 1, 'cup_liquid', 240)`)).rejects.toMatchObject({ code: "23514" });
    await db.exec(`INSERT INTO public.food_logs (user_id, logged_on, meal, name, food_id, entered_value, entered_unit, grams) VALUES ('${alice}', '${today}', 'lunch', 'with food', '${aliceFood}', 100, 'g', 100)`);
  });

  it("limits the numbers of an entry", async () => {
    await bad(log("name, entered_value, entered_unit, grams", "'a', 0, 'g', 0"));
    await bad(log("name, entered_value, entered_unit, grams", "'a', 5001, 'g', 5001"));
    await log("name, entered_value, entered_unit, grams", "'max', 5000, 'g', 5000");
    await bad(log("name, entered_value, entered_unit, ml", "'a', 100001, 'ml', 100001"));
    await bad(log("name, entered_value, entered_unit, ml", "'a', 5001, 'ml', 5001"));
    await bad(log("name, kcal", "'a', -1"));
    await bad(log("name, kcal", "'a', 8001"));
    await log("name, kcal", "'zero kcal', 0");
    await log("name, kcal", "'max kcal', 8000");
    for (const macro of ["protein_g", "carbs_g", "fat_g"]) {
      await bad(log(`name, ${macro}`, "'a', 1001"));
      await bad(log(`name, ${macro}`, "'a', -1"));
      await log(`name, ${macro}`, "'ok', 1000");
    }
  });

  it("limits own foods per 100 g and the sum of the macros", async () => {
    const food = (columns: string, values: string) => db.exec(`INSERT INTO public.foods (name, created_by, ${columns}) VALUES ('f-${Math.random()}', '${alice}', ${values})`);
    await food("kcal_per_100g", "1000");
    await bad(food("kcal_per_100g", "1001"));
    await bad(food("kcal_per_100g", "-1"));
    await food("protein_g", "100");
    await bad(food("protein_g", "101"));
    await bad(food("carbs_g", "101"));
    await bad(food("fat_g", "100.5"));
    await food("protein_g, carbs_g, fat_g", "30, 50, 25");
    await bad(food("protein_g, carbs_g, fat_g", "30, 50, 26"));
    await bad(db.exec(`INSERT INTO public.foods (name, created_by) VALUES ('   ', '${alice}')`));
    await bad(db.exec(`INSERT INTO public.foods (name, created_by) VALUES ('${"x".repeat(121)}', '${alice}')`));
  });

  it("keeps the name of a food unique per person on the lower case name, not across people", async () => {
    await db.exec(`INSERT INTO public.foods (name, created_by) VALUES ('Lentils', '${alice}')`);
    await expect(db.exec(`INSERT INTO public.foods (name, created_by) VALUES ('lentils', '${alice}')`)).rejects.toMatchObject({ code: "23505" });
    await expect(db.exec(`INSERT INTO public.foods (name, created_by) VALUES ('LENTILS', '${alice}')`)).rejects.toMatchObject({ code: "23505" });
    await db.exec(`INSERT INTO public.foods (name, created_by) VALUES ('lentils', '${bob}')`);
  });

  it("limits portions: grams above 0 up to 5000, a label up to 60 characters, unique per food on the lower case label", async () => {
    const portion = (label: string, grams: number, food = aliceFood) => db.exec(`INSERT INTO public.food_portions (food_id, label, grams) VALUES ('${food}', '${label}', ${grams})`);
    await portion("slice", 30);
    await expect(portion("SLICE", 31)).rejects.toMatchObject({ code: "23505" });
    await portion("slice", 30, bobFood);
    await bad(portion("zero", 0));
    await bad(portion("big", 5001));
    await portion("max", 5000);
    await bad(portion("", 10));
    await bad(portion("x".repeat(61), 10));
    await portion("x".repeat(60), 10);
  });

  it("limits targets: every value above 0 and under its maximum, at least one value, a weekday from 1 to 7", async () => {
    const t = (columns: string, values: string, from: number, weekday = "NULL") =>
      db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, weekday, ${columns}) VALUES ('${bob}', DATE '2040-01-01' + ${from}, ${weekday}, ${values})`);
    let n = 0;
    const next = () => ++n;
    await t("kcal", "10000", next());
    await bad(t("kcal", "10001", next()));
    await bad(t("kcal", "0", next()));
    await bad(t("protein_g", "501", next()));
    await t("protein_g", "500", next());
    await bad(t("carbs_g", "1501", next()));
    await t("carbs_g", "1500", next());
    await bad(t("fat_g", "501", next()));
    await bad(t("water_ml", "10001", next()));
    await bad(t("water_ml", "0", next()));
    await t("water_ml", "10000", next());
    await bad(t("kcal", "2000", next(), "0"));
    await bad(t("kcal", "2000", next(), "8"));
    await t("kcal", "2000", next(), "7");
    await bad(db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from) VALUES ('${bob}', DATE '2041-01-01')`));
    await bad(db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ('${bob}', DATE '2041-01-02', NULL)`));
    await t("protein_g", "150", next()); // a target with only one value is valid, kcal is optional
  });

  it("limits water: only ml, fl_oz and cup_liquid, one addition above 0 and up to 5000 ml", async () => {
    const water = (value: number, unit: string, ml: number) =>
      db.exec(`INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ('${alice}', '${today}', ${value}, '${unit}', ${ml})`);
    await water(500, "ml", 500);
    await water(8, "fl_oz", 236.59);
    await water(2, "cup_liquid", 480);
    await water(5000, "ml", 5000);
    await bad(water(5001, "ml", 5001));
    await bad(water(0, "ml", 0));
    await bad(water(100, "g", 100));
    await bad(water(8, "oz", 226.8));
    await bad(water(8, "portion", 8));
    await bad(water(8, "fl_oz", 250));
  });
});

describe("caps per person", () => {
  it("allows 500 own foods and refuses the 501st, also in one statement", async () => {
    const person = id(50);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'cap1@x.test')`);
    await db.exec(`INSERT INTO public.foods (name, created_by) SELECT 'food ' || n, '${person}' FROM generate_series(1, 500) n`);
    await expect(db.exec(`INSERT INTO public.foods (name, created_by) VALUES ('one more', '${person}')`)).rejects.toMatchObject({ code: "23514", message: expect.stringMatching(/^limit_reached:/) });
    await expect(q(person, "INSERT INTO public.foods (name, created_by) VALUES ('one more', $1)", [person])).rejects.toMatchObject({ code: "23514" });
    // Another person is not affected
    await db.exec(`INSERT INTO public.foods (name, created_by) VALUES ('mine', '${alice}')`);
    const other = id(51);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${other}', 'cap2@x.test')`);
    await expect(db.exec(`INSERT INTO public.foods (name, created_by) SELECT 'f' || n, '${other}' FROM generate_series(1, 501) n`)).rejects.toMatchObject({ code: "23514" });
    expect(await count("SELECT 1 FROM public.foods WHERE created_by = $1", [other])).toBe(0);
  });

  it("allows 20 portions per food and refuses the 21st", async () => {
    const food = (await db.query<{ id: string }>("INSERT INTO public.foods (name, created_by) VALUES ('Cap food', $1) RETURNING id", [alice])).rows[0]!.id;
    await db.exec(`INSERT INTO public.food_portions (food_id, label, grams) SELECT '${food}', 'p' || n, 10 FROM generate_series(1, 20) n`);
    await expect(db.exec(`INSERT INTO public.food_portions (food_id, label, grams) VALUES ('${food}', 'p21', 10)`)).rejects.toMatchObject({ code: "23514", message: expect.stringMatching(/^limit_reached:/) });
    await expect(q(alice, "INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, 'p21', 10)", [food])).rejects.toMatchObject({ code: "23514" });
    await db.exec(`INSERT INTO public.food_portions (food_id, label, grams) VALUES ('${bobFood}', 'p21', 10)`);
  });

  it("allows 500 target rows and refuses the 501st", async () => {
    const person = id(52);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'cap3@x.test')`);
    await db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) SELECT '${person}', DATE '2050-01-01' + n, 2000 FROM generate_series(1, 500) n`);
    await expect(db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ('${person}', DATE '2060-01-01', 2000)`)).rejects.toMatchObject({ code: "23514", message: expect.stringMatching(/^limit_reached:/) });
    // Deleting an old row makes room, as the ADR says
    await db.exec(`DELETE FROM public.nutrition_targets WHERE user_id = '${person}' AND valid_from = DATE '2050-01-02'`);
    await db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ('${person}', DATE '2060-01-01', 2000)`);
  });

  it("allows 100 food entries per person and day, and 50 water additions, and counts another day apart", async () => {
    const person = id(53);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'cap4@x.test')`);
    await db.exec(`INSERT INTO public.food_logs (user_id, logged_on, meal, name) SELECT '${person}', '${today}', 'snack', 'e' || n FROM generate_series(1, 100) n`);
    await expect(q(person, "INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'snack', 'e101')", [person, today])).rejects.toMatchObject({ code: "23514", message: expect.stringMatching(/^limit_reached:/) });
    await q(person, "INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'snack', 'other day')", [person, await day(-1)]);
    await db.exec(`INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) SELECT '${person}', '${today}', 100, 'ml', 100 FROM generate_series(1, 50) n`);
    await expect(q(person, "INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, $2, 100, 'ml', 100)", [person, today])).rejects.toMatchObject({ code: "23514", message: expect.stringMatching(/^limit_reached:/) });
    await q(person, "INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, $2, 100, 'ml', 100)", [person, await day(-1)]);
  });
});

describe("copied values and the history", () => {
  it("keeps the values of a log entry when the food is edited or deleted, and the foreign key goes to NULL", async () => {
    const food = (await q(alice, "INSERT INTO public.foods (name, kcal_per_100g, protein_g, created_by) VALUES ('Copy food', 200, 10, $1) RETURNING id", [alice])).rows[0] as { id: string };
    const entry = (
      await q(alice, "INSERT INTO public.food_logs (user_id, logged_on, meal, name, food_id, entered_value, entered_unit, grams, kcal, protein_g) VALUES ($1, $2, 'dinner', 'Copy food', $3, 150, 'g', 150, 300, 15) RETURNING id", [alice, today, food.id])
    ).rows[0] as { id: string };
    await q(alice, "UPDATE public.foods SET kcal_per_100g = 999, name = 'Renamed' WHERE id = $1", [food.id]);
    expect((await q(alice, "SELECT name, kcal::text, protein_g::text FROM public.food_logs WHERE id = $1", [entry.id])).rows[0]).toEqual({ name: "Copy food", kcal: "300.00", protein_g: "15.00" });
    expect((await q(alice, "DELETE FROM public.foods WHERE id = $1 RETURNING id", [food.id])).rows).toHaveLength(1);
    expect((await q(alice, "SELECT name, food_id, kcal::text FROM public.food_logs WHERE id = $1", [entry.id])).rows[0]).toEqual({ name: "Copy food", food_id: null, kcal: "300.00" });
  });

  it("keeps an old entry older than the window after its food is deleted (the foreign key action is not a user update)", async () => {
    const food = (await db.query<{ id: string }>("INSERT INTO public.foods (name, created_by) VALUES ('Old food', $1) RETURNING id", [alice])).rows[0]!.id;
    const old = (await db.query<{ id: string }>("INSERT INTO public.food_logs (user_id, logged_on, meal, name, food_id) VALUES ($1, $2, 'lunch', 'Old', $3) RETURNING id", [alice, await day(-40), food])).rows[0]!.id;
    await q(alice, "DELETE FROM public.foods WHERE id = $1", [food]);
    expect((await q(alice, "SELECT food_id FROM public.food_logs WHERE id = $1", [old])).rows).toEqual([{ food_id: null }]);
  });

  it("keeps plan_item_id as a plain copy with no foreign key", async () => {
    const fks = await db.query("SELECT 1 FROM pg_constraint WHERE conrelid = 'public.food_logs'::regclass AND contype = 'f' AND conkey @> ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.food_logs'::regclass AND attname = 'plan_item_id')]");
    expect(fks.rows).toHaveLength(0);
    await q(alice, "INSERT INTO public.food_logs (user_id, logged_on, meal, name, plan_item_id) VALUES ($1, $2, 'lunch', 'from menu', gen_random_uuid())", [alice, today]);
  });
});

describe("export and erasure include the new tables", () => {
  const person = id(60);
  const stranger = id(61);

  it("exports custom_foods and the new keys with the rows of the person only", async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'ex@x.test'), ('${stranger}', 'st@x.test')`);
    await seedPerson(db, stranger, "stranger");
    await seedPerson(db, person, "person");
    const doc = (await q<{ doc: Record<string, unknown[]> }>(person, "SELECT public.export_my_data() AS doc")).rows[0]!.doc;
    for (const key of ["custom_foods", "food_logs", "nutrition_targets", "food_portions", "water_logs", "nutrition_preferences"]) {
      expect(Array.isArray(doc[key]), key).toBe(true);
      expect(doc[key]!.length, key).toBe(1);
      expect(JSON.stringify(doc[key]), key).not.toContain(stranger);
      expect(JSON.stringify(doc[key]), key).not.toContain("stranger");
    }
    // The new columns come with the rows
    expect(doc.food_logs![0]).toMatchObject({ name: "Food person", entered_unit: "g", ml: null });
    expect(doc.nutrition_targets![0]).toMatchObject({ water_ml: 2000, weekday: null, source: "manual" });
    expect(doc.water_logs![0]).toMatchObject({ entered_unit: "ml" });
    expect(doc.nutrition_preferences![0]).toMatchObject({ nutrition_enabled: true, hide_calories: true, hide_macros: false });
    expect(doc.food_portions![0]).toMatchObject({ label: "cup" });
    // The export keeps the hidden values: it is the data of the person
    expect(doc.food_logs![0]).toHaveProperty("kcal");
  });

  it("erases every row of the new tables with the account and touches nobody else", async () => {
    const tables = ["foods", "food_logs", "nutrition_targets", "food_portions", "water_logs", "nutrition_preferences"];
    const owned: Record<string, string> = {
      foods: "SELECT 1 FROM public.foods WHERE created_by = $1",
      food_logs: "SELECT 1 FROM public.food_logs WHERE user_id = $1",
      nutrition_targets: "SELECT 1 FROM public.nutrition_targets WHERE user_id = $1",
      food_portions: "SELECT 1 FROM public.food_portions WHERE food_id IN (SELECT id FROM public.foods WHERE created_by = $1)",
      water_logs: "SELECT 1 FROM public.water_logs WHERE user_id = $1",
      nutrition_preferences: "SELECT 1 FROM public.nutrition_preferences WHERE user_id = $1",
    };
    const mine = async (user: string) => Object.fromEntries(await Promise.all(tables.map(async (table) => [table, await count(owned[table]!, [user])] as const)));
    const before = await mine(person);
    for (const table of tables) expect(before[table], table).toBeGreaterThan(0);
    const strangerBefore = await mine(stranger);
    await asSession(db, person, () => db.query("SELECT public.erase_my_account()"));
    expect(Object.values(await mine(person)).every((n) => n === 0)).toBe(true);
    expect(await mine(stranger)).toEqual(strangerBefore);
  });
});

describe("the cap triggers do not leak and do not lock for another person", () => {
  const victim = id(70);
  const attacker = id(71);

  beforeAll(async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${victim}', 'v@x.test'), ('${attacker}', 'at@x.test')`);
    await db.exec(`INSERT INTO public.food_logs (user_id, logged_on, meal, name) SELECT '${victim}', '${today}', 'snack', 'e' || n FROM generate_series(1, 100) n`);
    await db.exec(`INSERT INTO public.food_logs (user_id, logged_on, meal, name) SELECT '${victim}', '${await day(-3)}', 'snack', 'e' || n FROM generate_series(1, 5) n`);
    await db.exec(`INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) SELECT '${victim}', '${today}', 100, 'ml', 100 FROM generate_series(1, 50) n`);
    await db.exec(`INSERT INTO public.foods (name, created_by) SELECT 'food ' || n, '${victim}' FROM generate_series(1, 500) n`);
    await db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) SELECT '${victim}', DATE '2050-01-01' + n, 2000 FROM generate_series(1, 500) n`);
  });

  const message = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return (error as Error).message;
    }
    return "no error";
  };

  it("gives the same row level security error for a day or a person at the cap as for any other", async () => {
    const insertLog = (on: string) => q(attacker, "INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'lunch', 'x')", [victim, on]);
    const full = await message(insertLog(today));
    const quiet = await message(insertLog(await day(-1)));
    expect(full).toMatch(rls);
    expect(full).toBe(quiet);

    const insertWater = (on: string) => q(attacker, "INSERT INTO public.water_logs (user_id, logged_on, entered_value, entered_unit, ml) VALUES ($1, $2, 1, 'ml', 1)", [victim, on]);
    expect(await message(insertWater(today))).toBe(await message(insertWater(await day(-1))));

    const insertFood = (owner: string) => q(attacker, "INSERT INTO public.foods (name, created_by) VALUES ('probe', $1)", [owner]);
    const fullFoods = await message(insertFood(victim));
    expect(fullFoods).toMatch(rls);
    expect(fullFoods).toBe(await message(insertFood(id(72))));

    const insertTarget = (owner: string) => q(attacker, "INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ($1, $2, 2000)", [owner, today]);
    expect(await message(insertTarget(victim))).toMatch(rls);
    expect(await message(insertTarget(victim))).toBe(await message(insertTarget(id(72))));

    // A portion for the food of the victim (at 20 portions) is refused like a portion for a food that does not exist
    const victimFood = (await db.query<{ id: string }>("SELECT id FROM public.foods WHERE created_by = $1 LIMIT 1", [victim])).rows[0]!.id;
    await db.exec(`INSERT INTO public.food_portions (food_id, label, grams) SELECT '${victimFood}', 'p' || n, 10 FROM generate_series(1, 20) n`);
    const portion = (food: string) => q(attacker, "INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, 'probe', 10)", [food]);
    expect(await message(portion(victimFood))).toMatch(rls);
    expect(await message(portion(victimFood))).toBe(await message(portion(id(73))));
  });

  it("still refuses the owner at the cap when the owner is the one inserting", async () => {
    await expect(q(victim, "INSERT INTO public.food_logs (user_id, logged_on, meal, name) VALUES ($1, $2, 'lunch', 'x')", [victim, today])).rejects.toMatchObject({ code: "23514" });
    await expect(q(victim, "INSERT INTO public.foods (name, created_by) VALUES ('x', $1)", [victim])).rejects.toMatchObject({ code: "23514" });
  });

  it("returns before it takes the advisory lock when the row is for somebody else (the body shows the order)", async () => {
    for (const name of ["limit_foods", "limit_food_portions", "limit_nutrition_targets", "limit_food_logs", "limit_water_logs"]) {
      const body = (await db.query<{ src: string }>("SELECT prosrc AS src FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname = $1", [name])).rows[0]!.src;
      const early = body.indexOf("RETURN NEW");
      const lock = body.indexOf("pg_advisory_xact_lock");
      expect(early, name).toBeGreaterThan(-1);
      expect(early, `${name}: early return before the lock`).toBeLessThan(lock);
    }
  });
});

describe("targets: a date years away is refused, and the preferences keep their own time", () => {
  it("accepts valid_from up to today plus 366 days and refuses 367 and a date in the year 9999", async () => {
    const person = id(80);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'far@x.test')`);
    await targetOf(person, await day(366), "kcal", "2000");
    await expect(targetOf(person, await day(367), "kcal", "2000")).rejects.toThrow(rls);
    await expect(targetOf(person, "9999-12-31", "kcal", "2000")).rejects.toThrow(rls);
    const far = (await q(person, "SELECT id FROM public.nutrition_targets")).rows[0] as { id: string };
    expect((await q(person, "UPDATE public.nutrition_targets SET kcal = 2100 WHERE id = $1 RETURNING id", [far.id])).rows).toHaveLength(1);
  });

  it("sets updated_at in the database whatever the client sends", async () => {
    const person = id(81);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'upd@x.test')`);
    await q(person, "INSERT INTO public.nutrition_preferences (user_id) VALUES ($1)", [person]);
    await db.exec(`UPDATE public.nutrition_preferences SET updated_at = '2000-01-01' WHERE user_id = '${person}'`);
    expect((await db.query<{ old: boolean }>("SELECT updated_at < '2001-01-01' AS old FROM public.nutrition_preferences WHERE user_id = $1", [person])).rows[0]!.old).toBe(false);
    await q(person, "UPDATE public.nutrition_preferences SET hide_macros = true, updated_at = '2001-01-01' WHERE user_id = $1", [person]);
    const row = (await db.query<{ recent: boolean }>("SELECT updated_at > now() - interval '1 hour' AS recent FROM public.nutrition_preferences WHERE user_id = $1", [person])).rows[0]!;
    expect(row.recent).toBe(true);
  });
});
