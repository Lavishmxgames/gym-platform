import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "./testing/pglite";
import { asSession } from "./testing/session";

// Migration 0041 (issue 223, ADR 0030 addendum): public.update_food_with_portions(jsonb) edits a food and ALL its portions in one transaction.
// Real roles and real policies on PGlite. The function is SECURITY INVOKER, so every case also tries what a caller could abuse: another person,
// a coach, an admin, anonymous, hostile text. PGlite runs one query at a time, so real concurrency is rehearsed on QAE with two connections
// (header of the migration). All data is fictitious.

const id = (n: number) => `00000000-0000-4000-e100-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coach = id(3);
const admin = id(4);
const noGrant = /permission denied/i;
const TAG = "0041_update_food_with_portions";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const drizzleDir = join(import.meta.dirname, "..", "drizzle");
const MISSING = "00000000-0000-4000-e100-ffffffffffff";

let db: PGlite;
let counter = 0;
const unique = (prefix: string) => `${prefix} ${++counter}`;

type Portion = { id?: string | null; label: string; grams: number };
type Payload = Record<string, unknown>;
type Made = { id: string; ids: Record<string, string> };

/** An own food with portions, made with the owner of the database (the same rows an ordinary insert makes) */
async function food(user: string, portions: [string, number][] = [], values: { kcal?: number | null; p?: number | null; c?: number | null; f?: number | null } = {}, name = unique("Food")): Promise<Made> {
  const { rows } = await db.query<{ id: string }>("INSERT INTO public.foods (name, kcal_per_100g, protein_g, carbs_g, fat_g, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id", [
    name, values.kcal ?? null, values.p ?? null, values.c ?? null, values.f ?? null, user,
  ]);
  const ids: Record<string, string> = {};
  for (const [label, grams] of portions) ids[label] = (await db.query<{ id: string }>("INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, $2, $3) RETURNING id", [rows[0]!.id, label, grams])).rows[0]!.id;
  return { id: rows[0]!.id, ids };
}
const state = async (foodId: string) => ({
  food: (await db.query("SELECT id, name, brand, kcal_per_100g::text, protein_g::text, carbs_g::text, fat_g::text, created_by, source FROM public.foods WHERE id = $1", [foodId])).rows[0],
  portions: (await db.query("SELECT id, label, grams::text FROM public.food_portions WHERE food_id = $1 ORDER BY id", [foodId])).rows,
});
const portionsOf = async (foodId: string) =>
  Object.fromEntries((await db.query<{ label: string; grams: string; id: string }>("SELECT label, grams::text, id FROM public.food_portions WHERE food_id = $1", [foodId])).rows.map((r) => [r.label, { id: r.id, grams: Number(r.grams) }]));
const body = (made: Made, portions: Portion[], extra: Payload = {}): Payload => ({ food_id: made.id, name: unique("Renamed"), portions, ...extra });

type Role = "authenticated" | "anon";
const call = (user: string | null, payload: unknown, role: Role = "authenticated") =>
  asSession(db, user, async () => (await db.query<{ id: string }>("SELECT public.update_food_with_portions($1::jsonb) AS id", [JSON.stringify(payload)])).rows[0]!.id, { role });
const as = <T extends object = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) => asSession(db, user, () => db.query<T>(sql, params));
const count = async (sql: string, params: unknown[] = []) => Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM (${sql}) t`, params)).rows[0]!.n);
/** The error of a call with everything a client could read */
const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    const e = error as { message?: string; code?: string; detail?: string; hint?: string };
    return { message: e.message ?? "", code: e.code, all: JSON.stringify({ m: e.message, d: e.detail, h: e.hint }) };
  }
  throw new Error("expected the call to fail");
};

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test'), ('${admin}', 'ad@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training,body_metrics,health_samples}');
  `);
});

afterAll(async () => {
  await db.close();
});

describe("the migration in the journal", () => {
  it("is number 41, after 0040, with a later `when`, and a snapshot that follows the one of 0040", () => {
    expect(index).toBe(41);
    const journal = JSON.parse(readFileSync(join(drizzleDir, "meta", "_journal.json"), "utf8")) as { entries: { idx: number; when: number; tag: string }[] };
    const entry = journal.entries[index]!;
    const previous = journal.entries[index - 1]!;
    expect(entry.idx).toBe(41);
    expect(previous.tag.startsWith("0040_")).toBe(true);
    expect(entry.when).toBeGreaterThan(previous.when);
    expect(journal.entries.map((e) => e.idx)).toEqual(journal.entries.map((_, i) => i));
    const snapshot = JSON.parse(readFileSync(join(drizzleDir, "meta", "0041_snapshot.json"), "utf8")) as { id: string; prevId: string };
    const before = JSON.parse(readFileSync(join(drizzleDir, "meta", "0040_snapshot.json"), "utf8")) as { id: string };
    expect(snapshot.prevId).toBe(before.id);
    expect(snapshot.id).not.toBe(before.id);
  });

  it("has the header the team asked for, no ALTER TYPE ... ADD VALUE, and the hardening written in the body", () => {
    const file = readFileSync(migrationFiles()[index]!, "utf8");
    const header = file.slice(0, file.indexOf("CREATE FUNCTION"));
    for (const part of ["WHY", "AUDIT BEFORE APPLYING", "AUDIT AFTER APPLYING", "REHEARSAL", "CONCURRENCY, two real connections", "ROLLBACK", "COMPATIBILITY", "APPLY THE MIGRATION FIRST, THEN DEPLOY THE APP", "HISTORY IS NOT REWRITTEN"]) {
      expect(header, part).toContain(part);
    }
    expect(header).not.toContain("statement-breakpoint");
    const code = file.split("\n").filter((line) => !line.startsWith("--") || line.startsWith("--> statement-breakpoint")).join("\n");
    expect(code).not.toMatch(/ADD\s+VALUE/i);
    expect(code).toMatch(/SECURITY INVOKER SET search_path = ''/);
    expect(code).not.toMatch(/SECURITY DEFINER/);
    expect(code).not.toMatch(/\bEXECUTE\s+format|\bEXECUTE\s+'/i);
    // Every table is schema qualified, no owner argument, and the lock is by the person of the session
    expect(code).not.toMatch(/\b(FROM|UPDATE|INTO|JOIN)\s+(foods|food_portions)\b/);
    expect(code).toContain("pg_advisory_xact_lock(pg_catalog.hashtextextended('foods:' || v_user::text, 0))");
    expect(code).toMatch(/REVOKE ALL ON FUNCTION public\.update_food_with_portions\(jsonb\) FROM PUBLIC, anon/);
    expect(code).toMatch(/GRANT EXECUTE ON FUNCTION public\.update_food_with_portions\(jsonb\) TO authenticated/);
  });
});

describe("the function, its grants and its arguments", () => {
  it("is SECURITY INVOKER, with an empty search path, one jsonb argument and no owner, open to authenticated only", async () => {
    const info = await db.query(
      `SELECT p.proname, p.prosecdef, p.proconfig, pg_get_function_identity_arguments(p.oid) AS args, p.prorettype::regtype::text AS returns,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
              EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'update_food_with_portions'`,
    );
    expect(info.rows).toEqual([{ proname: "update_food_with_portions", prosecdef: false, proconfig: ['search_path=""'], args: "p_food jsonb", returns: "uuid", anon: false, authenticated: true, pub: false }]);
  });

  it("refuses anonymous with permission denied and a signed in role with no person with 42501", async () => {
    const mine = await food(alice, [["cup", 80]]);
    await expect(call(null, body(mine, []), "anon")).rejects.toThrow(noGrant);
    expect(await failure(call(null, body(mine, [])))).toMatchObject({ code: "42501", message: "not signed in" });
    expect((await state(mine.id)).portions).toHaveLength(1);
  });

  it("cannot be fooled by a table or a function placed first in the search path of the caller", async () => {
    const person = id(40);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p40@x.test')`);
    const mine = await food(person, [["cup", 80], ["jar", 150]]);
    await asSession(db, person, async () => {
      await db.exec("SET search_path = pg_temp, public");
      try {
        await db.exec("CREATE TEMP TABLE foods (id uuid, name text, created_by uuid, source text)");
        await db.exec("CREATE TEMP TABLE food_portions (id uuid, food_id uuid, label text, grams numeric)");
      } catch {
        // creating a temp table may be refused: the point is that the function ignores it
      }
      await db.query("SELECT public.update_food_with_portions($1::jsonb)", [JSON.stringify(body(mine, [{ id: mine.ids.cup!, label: "jar", grams: 80 }, { id: mine.ids.jar!, label: "cup", grams: 150 }], { name: "Hardened" }))]);
      await db.exec("DROP TABLE IF EXISTS pg_temp.foods, pg_temp.food_portions");
      await db.exec("RESET search_path");
    });
    expect((await state(mine.id)).food).toMatchObject({ name: "Hardened" });
    expect(await portionsOf(mine.id)).toEqual({ jar: { id: mine.ids.cup, grams: 80 }, cup: { id: mine.ids.jar, grams: 150 } });
  });
});

describe("the food", () => {
  it("returns the id of the food and changes the name and the values that were sent", async () => {
    const mine = await food(alice, [], { kcal: 100, p: 10, c: 20, f: 5 });
    const result = await call(alice, { food_id: mine.id, name: "Oats", kcal_per_100g: 389, protein_g: 17, carbs_g: 66, fat_g: 7, portions: [] });
    expect(result).toBe(mine.id);
    expect((await state(mine.id)).food).toMatchObject({ name: "Oats", kcal_per_100g: "389.00", protein_g: "17.00", carbs_g: "66.00", fat_g: "7.00", created_by: alice, source: "custom" });
  });

  it("leaves a value whose key is absent as it was (a value hidden by preference), and clears one sent as null", async () => {
    const mine = await food(alice, [], { kcal: 250, p: 12, c: 30, f: 8 });
    await call(alice, { food_id: mine.id, name: "Only the name", portions: [] });
    expect((await state(mine.id)).food).toMatchObject({ name: "Only the name", kcal_per_100g: "250.00", protein_g: "12.00", carbs_g: "30.00", fat_g: "8.00" });
    await call(alice, { food_id: mine.id, name: "Only the name", kcal_per_100g: null, protein_g: 13, portions: [] });
    expect((await state(mine.id)).food).toMatchObject({ kcal_per_100g: null, protein_g: "13.00", carbs_g: "30.00", fat_g: "8.00" });
  });

  it("applies the sum of macros on the values that were not sent too (a hidden value still counts)", async () => {
    const mine = await food(alice, [], { p: 50, c: 50, f: 0 });
    const before = await state(mine.id);
    const error = await failure(call(alice, { food_id: mine.id, name: "Over", fat_g: 20, portions: [] }));
    expect(error).toMatchObject({ code: "23514" });
    expect(error.message).toBe("invalid_food: a value is out of range or not allowed (foods_macro_sum)");
    expect(await state(mine.id)).toEqual(before);
    await call(alice, { food_id: mine.id, name: "Exactly 105", fat_g: 5, portions: [] });
  });

  it("never changes the owner, the source, the brand or the id, and has no way to ask for it", async () => {
    const mine = await food(alice, [["cup", 80]]);
    await db.query("UPDATE public.foods SET brand = 'Brand X' WHERE id = $1", [mine.id]);
    await call(alice, body(mine, [{ id: mine.ids.cup!, label: "cup", grams: 80 }]));
    expect((await state(mine.id)).food).toMatchObject({ created_by: alice, source: "custom", brand: "Brand X" });
    for (const key of ["created_by", "user_id", "source", "brand", "id", "external_id"]) {
      expect(await failure(call(alice, { ...body(mine, []), [key]: bob })), key).toMatchObject({ code: "23514", message: "invalid_food: the food has a key that is not part of the format" });
    }
    expect((await state(mine.id)).food).toMatchObject({ created_by: alice, brand: "Brand X" });
  });

  it("refuses a name that another food of the person already has, ignoring case, and leaves the portions as they were", async () => {
    const other = await food(alice, [], {}, unique("Taken"));
    const mine = await food(alice, [["cup", 80], ["jar", 150]]);
    const before = await state(mine.id);
    const taken = (await state(other.id)).food as { name: string };
    const error = await failure(call(alice, body(mine, [{ id: mine.ids.cup!, label: "pot", grams: 1 }], { name: taken.name.toUpperCase() })));
    expect(error).toMatchObject({ code: "23514", message: "duplicate_food_name: another food already has that name" });
    expect(await state(mine.id)).toEqual(before);
    // The same name for the same food (its own) is fine, and so is the name of another person's food
    await call(alice, body(mine, [{ id: mine.ids.cup!, label: "cup", grams: 80 }, { id: mine.ids.jar!, label: "jar", grams: 150 }], { name: (before.food as { name: string }).name.toUpperCase() }));
    const bobs = await food(bob, [], {}, unique("Bobs"));
    await call(alice, body(mine, [], { name: ((await state(bobs.id)).food as { name: string }).name }));
  });
});

describe("the portions: ids stay, labels move without a false duplicate", () => {
  it("keeps the id of a portion that is renamed or changes its grams, and writes nothing for a portion that did not change", async () => {
    const mine = await food(alice, [["cup", 80], ["spoon", 10], ["jar", 150]]);
    await call(alice, body(mine, [{ id: mine.ids.cup!, label: "big cup", grams: 95.5 }, { id: mine.ids.spoon!, label: "spoon", grams: 12 }, { id: mine.ids.jar!, label: "jar", grams: 150 }]));
    expect(await portionsOf(mine.id)).toEqual({ "big cup": { id: mine.ids.cup, grams: 95.5 }, spoon: { id: mine.ids.spoon, grams: 12 }, jar: { id: mine.ids.jar, grams: 150 } });
  });

  it("swaps two labels in one call and keeps both ids", async () => {
    const mine = await food(alice, [["cup", 80], ["spoon", 10]]);
    await call(alice, body(mine, [{ id: mine.ids.cup!, label: "spoon", grams: 80 }, { id: mine.ids.spoon!, label: "cup", grams: 10 }]));
    expect(await portionsOf(mine.id)).toEqual({ spoon: { id: mine.ids.cup, grams: 80 }, cup: { id: mine.ids.spoon, grams: 10 } });
  });

  it("rotates three labels (a to b, b to c, c to a) and renames in a chain (a to b while b becomes c)", async () => {
    const mine = await food(alice, [["a", 1], ["b", 2], ["c", 3]]);
    await call(alice, body(mine, [{ id: mine.ids.a!, label: "b", grams: 1 }, { id: mine.ids.b!, label: "c", grams: 2 }, { id: mine.ids.c!, label: "a", grams: 3 }]));
    expect(await portionsOf(mine.id)).toEqual({ b: { id: mine.ids.a, grams: 1 }, c: { id: mine.ids.b, grams: 2 }, a: { id: mine.ids.c, grams: 3 } });
    const chain = await food(alice, [["a", 1], ["b", 2]]);
    await call(alice, body(chain, [{ id: chain.ids.a!, label: "b", grams: 1 }, { id: chain.ids.b!, label: "c", grams: 2 }]));
    expect(await portionsOf(chain.id)).toEqual({ b: { id: chain.ids.a, grams: 1 }, c: { id: chain.ids.b, grams: 2 } });
  });

  it("swaps while the order of the list is the opposite of the order of the rows, and swaps case insensitively", async () => {
    const mine = await food(alice, [["Cup", 80], ["spoon", 10]]);
    await call(alice, body(mine, [{ id: mine.ids.spoon!, label: "CUP", grams: 10 }, { id: mine.ids.Cup!, label: "Spoon", grams: 80 }]));
    expect(await portionsOf(mine.id)).toEqual({ CUP: { id: mine.ids.spoon, grams: 10 }, Spoon: { id: mine.ids.Cup, grams: 80 } });
  });

  it("changes only the case of a label (cup to Cup) and only the grams, without a temporary step", async () => {
    const mine = await food(alice, [["cup", 80]]);
    await call(alice, body(mine, [{ id: mine.ids.cup!, label: "Cup", grams: 80 }]));
    expect(await portionsOf(mine.id)).toEqual({ Cup: { id: mine.ids.cup, grams: 80 } });
    await call(alice, body(mine, [{ id: mine.ids.cup!, label: "Cup", grams: 81.25 }]));
    expect(await portionsOf(mine.id)).toEqual({ Cup: { id: mine.ids.cup, grams: 81.25 } });
  });

  it("lets a new portion take the label of a portion that is renamed or removed in the same call", async () => {
    const mine = await food(alice, [["cup", 80], ["spoon", 10], ["jar", 150]]);
    await call(alice, body(mine, [{ id: mine.ids.cup!, label: "big cup", grams: 95 }, { label: "cup", grams: 70 }, { id: mine.ids.jar!, label: "jar", grams: 150 }]));
    const after = await portionsOf(mine.id);
    expect(Object.keys(after).sort()).toEqual(["big cup", "cup", "jar"]);
    expect(after["big cup"]).toEqual({ id: mine.ids.cup, grams: 95 });
    expect(after.cup!.id).not.toBe(mine.ids.cup);
    // spoon was removed, and its label can come back as a NEW portion in the same call
    await call(alice, body(mine, [{ id: mine.ids.jar!, label: "jar", grams: 150 }, { label: "SPOON", grams: 12 }]));
    expect(Object.keys(await portionsOf(mine.id)).sort()).toEqual(["SPOON", "jar"]);
  });

  it("removes the portions that are not in the list, all of them with an empty list, and adds new ones", async () => {
    const mine = await food(alice, [["cup", 80], ["spoon", 10]]);
    await call(alice, body(mine, [{ id: mine.ids.spoon!, label: "spoon", grams: 10 }, { label: "piece", grams: 50 }]));
    expect(Object.keys(await portionsOf(mine.id)).sort()).toEqual(["piece", "spoon"]);
    await call(alice, body(mine, []));
    expect(await count("SELECT 1 FROM public.food_portions WHERE food_id = $1", [mine.id])).toBe(0);
    await call(alice, body(mine, [{ label: "again", grams: 1 }]));
    expect(Object.keys(await portionsOf(mine.id))).toEqual(["again"]);
  });

  it("is repeatable: the same call twice leaves the same rows and the same ids", async () => {
    const mine = await food(alice, [["cup", 80], ["spoon", 10]]);
    const payload = body(mine, [{ id: mine.ids.cup!, label: "spoon", grams: 80 }, { id: mine.ids.spoon!, label: "cup", grams: 10 }]);
    await call(alice, payload);
    const once = await state(mine.id);
    await call(alice, payload);
    expect(await state(mine.id)).toEqual({ ...once, portions: (await state(mine.id)).portions });
    expect(await portionsOf(mine.id)).toEqual({ cup: { id: mine.ids.spoon, grams: 10 }, spoon: { id: mine.ids.cup, grams: 80 } });
  });

  it("refuses a label equal to the temporary label of another portion of the same call, so it can never collide with it", async () => {
    const mine = await food(alice, [["cup", 80], ["spoon", 10]]);
    const before = await state(mine.id);
    const trap = `~tmp-${mine.ids.spoon}`;
    const error = await failure(call(alice, body(mine, [{ id: mine.ids.cup!, label: trap, grams: 80 }, { id: mine.ids.spoon!, label: "cup", grams: 10 }])));
    expect(error).toMatchObject({ code: "23514", message: expect.stringMatching(/^invalid_food:/) });
    expect(error.all).not.toContain(mine.ids.spoon);
    expect(await state(mine.id)).toEqual(before);
  });

  it("takes the lock of the portions of the food before the food row, with the key of the cap trigger of 0038, and the person lock first", () => {
    const code = readFileSync(migrationFiles()[index]!, "utf8");
    const person = code.indexOf("hashtextextended('foods:' || v_user::text, 0)");
    const portions = code.indexOf("hashtextextended('food_portions:' || v_food::text, 0)");
    const row = code.indexOf("f.source = 'custom' FOR UPDATE");
    expect(person).toBeGreaterThan(0);
    expect(portions).toBeGreaterThan(person);
    expect(row).toBeGreaterThan(portions);
    const cap = readFileSync(migrationFiles()[38]!, "utf8");
    expect(cap).toContain("hashtextextended('food_portions:' || NEW.food_id::text, 0)");
  });

  it("leaves no temporary label behind, whatever the call", async () => {
    expect(await count("SELECT 1 FROM public.food_portions WHERE label LIKE '~tmp-%'")).toBe(0);
  });

  it("accepts a null or a missing id for a new portion, and the id in any letter case", async () => {
    const mine = await food(alice, [["cup", 80]]);
    await call(alice, body(mine, [{ id: mine.ids.cup!.toUpperCase(), label: "cup", grams: 81 }, { id: null, label: "a", grams: 1 }, { label: "b", grams: 2 }]));
    expect(Object.keys(await portionsOf(mine.id)).sort()).toEqual(["a", "b", "cup"]);
    expect((await portionsOf(mine.id)).cup).toEqual({ id: mine.ids.cup, grams: 81 });
  });

  it("two calls started together on one food end with the result of the last one and no temporary label (one after the other in PGlite)", async () => {
    const mine = await food(alice, [["cup", 80], ["spoon", 10]]);
    const swap = body(mine, [{ id: mine.ids.cup!, label: "spoon", grams: 80 }, { id: mine.ids.spoon!, label: "cup", grams: 10 }]);
    const rename = body(mine, [{ id: mine.ids.cup!, label: "mug", grams: 80 }, { id: mine.ids.spoon!, label: "cup", grams: 10 }]);
    const results = await Promise.allSettled([call(alice, swap), call(alice, rename)]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(await portionsOf(mine.id)).toEqual({ mug: { id: mine.ids.cup, grams: 80 }, cup: { id: mine.ids.spoon, grams: 10 } });
    expect(await count("SELECT 1 FROM public.food_portions WHERE label LIKE '~tmp-%'")).toBe(0);
  });
});

describe("duplicates are checked on the FINAL labels", () => {
  it("refuses two final labels that only differ by case, changes nothing, and does not echo the label", async () => {
    const mine = await food(alice, [["cup", 80], ["spoon", 10]]);
    const before = await state(mine.id);
    const error = await failure(call(alice, body(mine, [{ id: mine.ids.cup!, label: "SECRETLABEL", grams: 1 }, { id: mine.ids.spoon!, label: "secretlabel", grams: 2 }], { name: "SECRETNAME" })));
    expect(error).toMatchObject({ code: "23514", message: "duplicate_portion_label: two portions have the same label" });
    expect(error.all).not.toMatch(/secret/i);
    expect(await state(mine.id)).toEqual(before);
  });

  it("refuses a new portion that repeats a label that stays, and two new portions with the same label", async () => {
    const mine = await food(alice, [["cup", 80]]);
    const before = await state(mine.id);
    expect(await failure(call(alice, body(mine, [{ id: mine.ids.cup!, label: "cup", grams: 80 }, { label: "Cup", grams: 1 }])))).toMatchObject({ code: "23514", message: expect.stringMatching(/^duplicate_portion_label:/) });
    expect(await failure(call(alice, body(mine, [{ label: "x", grams: 1 }, { label: "X", grams: 2 }])))).toMatchObject({ code: "23514", message: expect.stringMatching(/^duplicate_portion_label:/) });
    expect(await state(mine.id)).toEqual(before);
  });

  it("is not a duplicate when the same label goes to a different food of the person", async () => {
    const one = await food(alice, [["cup", 80]]);
    const two = await food(alice, [["spoon", 10]]);
    await call(alice, body(two, [{ id: two.ids.spoon!, label: "cup", grams: 10 }]));
    expect(Object.keys(await portionsOf(one.id))).toEqual(["cup"]);
    expect(Object.keys(await portionsOf(two.id))).toEqual(["cup"]);
  });
});

describe("limits and text of ADR 0030, with fixed messages", () => {
  const bad = (name: string, payload: (m: Made) => unknown, prefix: string) => ({ name, payload, prefix });
  const long = (n: number) => "x".repeat(n);
  const cases = [
    bad("a payload that is a list", () => [1], "invalid_food:"),
    bad("a payload that is text", () => "text", "invalid_food:"),
    bad("a payload that is null", () => null, "invalid_food:"),
    bad("a payload that is a number", () => 5, "invalid_food:"),
    bad("an unknown key", (m) => body(m, [], { owner: alice }), "invalid_food:"),
    bad("no food id", () => ({ name: "n", portions: [] }), "invalid_food:"),
    bad("a food id that is a number", () => ({ food_id: 7, name: "n", portions: [] }), "invalid_food:"),
    bad("a food id that is not an id", () => ({ food_id: "not-an-id", name: "n", portions: [] }), "invalid_food:"),
    bad("no name", (m) => ({ food_id: m.id, portions: [] }), "invalid_food:"),
    bad("a name that is a number", (m) => ({ food_id: m.id, name: 5, portions: [] }), "invalid_food:"),
    bad("an empty name", (m) => body(m, [], { name: "" }), "invalid_food:"),
    bad("a name of spaces", (m) => body(m, [], { name: "    " }), "invalid_food:"),
    bad("a name of 121 characters", (m) => body(m, [], { name: long(121) }), "invalid_food:"),
    bad("a name with a control character", (m) => body(m, [], { name: "a\u0007b" }), "invalid_food:"),
    bad("a name with a line break", (m) => body(m, [], { name: "a\nb" }), "invalid_food:"),
    bad("a name with a tab", (m) => body(m, [], { name: "a\tb" }), "invalid_food:"),
    bad("a name with U+2028", (m) => body(m, [], { name: "a b" }), "invalid_food:"),
    bad("a name with U+2029", (m) => body(m, [], { name: "a b" }), "invalid_food:"),
    bad("a name with a right to left override", (m) => body(m, [], { name: "evil‮food" }), "invalid_food:"),
    bad("a name with a bidi isolate", (m) => body(m, [], { name: "evil⁦food" }), "invalid_food:"),
    bad("a name with a DEL or C1 control", (m) => body(m, [], { name: "a\u007Fb" }), "invalid_food:"),
    bad("a name of only invisible characters", (m) => body(m, [], { name: "​ ­﻿" }), "invalid_food:"),
    bad("a name of only a hangul filler", (m) => body(m, [], { name: "ㅤᅟ" }), "invalid_food:"),
    bad("a name of only a braille blank", (m) => body(m, [], { name: "⠀" }), "invalid_food:"),
    bad("a value as text", (m) => body(m, [], { kcal_per_100g: "100" }), "invalid_food:"),
    bad("a value as a boolean", (m) => body(m, [], { protein_g: true }), "invalid_food:"),
    bad("kcal 1001", (m) => body(m, [], { kcal_per_100g: 1001 }), "invalid_food:"),
    bad("a negative kcal", (m) => body(m, [], { kcal_per_100g: -1 }), "invalid_food:"),
    bad("protein 101", (m) => body(m, [], { protein_g: 101 }), "invalid_food:"),
    bad("carbs 101", (m) => body(m, [], { carbs_g: 101 }), "invalid_food:"),
    bad("fat -0.01", (m) => body(m, [], { fat_g: -0.01 }), "invalid_food:"),
    bad("a huge number", (m) => ({ food_id: m.id, name: "n", kcal_per_100g: 1e300, portions: [] }), "invalid_food:"),
    bad("no portions key", (m) => ({ food_id: m.id, name: "n" }), "invalid_food:"),
    bad("portions null", (m) => ({ food_id: m.id, name: "n", portions: null }), "invalid_food:"),
    bad("portions as an object", (m) => ({ food_id: m.id, name: "n", portions: {} }), "invalid_food:"),
    bad("a portion that is text", (m) => body(m, ["cup"] as never), "invalid_food:"),
    bad("a portion with an unknown key", (m) => body(m, [{ label: "x", grams: 1, food_id: m.id } as never]), "invalid_food:"),
    bad("a portion with no label", (m) => body(m, [{ grams: 1 } as never]), "invalid_food:"),
    bad("a portion label that is a number", (m) => body(m, [{ label: 5, grams: 1 } as never]), "invalid_food:"),
    bad("an empty portion label", (m) => body(m, [{ label: " ", grams: 1 }]), "invalid_food:"),
    bad("a portion label of 61 characters", (m) => body(m, [{ label: long(61), grams: 1 }]), "invalid_food:"),
    bad("a portion label with a bidi control", (m) => body(m, [{ label: "a‮b", grams: 1 }]), "invalid_food:"),
    bad("a portion label with a line break", (m) => body(m, [{ label: "a\nb", grams: 1 }]), "invalid_food:"),
    bad("a portion label of invisible characters", (m) => body(m, [{ label: "​​", grams: 1 }]), "invalid_food:"),
    bad("portion grams as text", (m) => body(m, [{ label: "a", grams: "5" } as never]), "invalid_food:"),
    bad("portion grams 0", (m) => body(m, [{ label: "a", grams: 0 }]), "invalid_food:"),
    bad("portion grams negative", (m) => body(m, [{ label: "a", grams: -1 }]), "invalid_food:"),
    bad("portion grams 5000.01", (m) => body(m, [{ label: "a", grams: 5000.01 }]), "invalid_food:"),
    bad("portion grams that round to 0.00", (m) => body(m, [{ label: "a", grams: 0.004 }]), "invalid_food:"),
    bad("a portion label that starts with ~tmp-", (m) => body(m, [{ label: "~tmp-mine", grams: 1 }]), "invalid_food:"),
    bad("a portion id that is not an id", (m) => body(m, [{ id: "nope", label: "a", grams: 1 }]), "invalid_food:"),
    bad("a portion id that is a number", (m) => body(m, [{ id: 5, label: "a", grams: 1 } as never]), "invalid_food:"),
    bad("a portion id repeated", (m) => body(m, [{ id: m.ids.cup!, label: "a", grams: 1 }, { id: m.ids.cup!, label: "b", grams: 1 }]), "invalid_food:"),
    bad("21 portions", (m) => body(m, Array.from({ length: 21 }, (_, i) => ({ label: `p${i}`, grams: 1 }))), "limit_reached:"),
    bad("a payload that is too large", (m) => body(m, [], { name: long(60000) }), "limit_reached:"),
  ];

  it.each(cases)("refuses $name with a fixed message, changes nothing and does not echo the input", async ({ payload, prefix }) => {
    const mine = await food(alice, [["cup", 80], ["spoon", 10]], { kcal: 100 });
    const before = await state(mine.id);
    const error = await failure(call(alice, payload(mine)));
    expect(error.code).toBe("23514");
    expect(error.message.startsWith(prefix), error.message).toBe(true);
    expect(error.message.length).toBeLessThan(200);
    expect(error.all).not.toContain(long(61));
    expect(error.all).not.toMatch(/evil|\\u|relation|Failing row/);
    expect(await state(mine.id)).toEqual(before);
  });

  it("gives the same answer to a bad request for another person's food, a missing food and an own food (validation never reads a row)", async () => {
    const alices = await food(alice, [["cup", 80]]);
    const bobs = await food(bob, [["cup", 80]]);
    const make = (foodId: string) => ({ food_id: foodId, name: "bad‮name", portions: [] });
    const own = await failure(call(alice, make(alices.id)));
    const foreign = await failure(call(alice, make(bobs.id)));
    const missing = await failure(call(alice, make(MISSING)));
    expect(foreign).toEqual(own);
    expect(missing).toEqual(own);
  });

  it("accepts the edges: a name of 120, a label of 60, grams 5000 and 0.01, kcal 1000, macros 100 and 5, 20 portions", async () => {
    const mine = await food(alice, [["old", 1]]);
    const portions: Portion[] = Array.from({ length: 20 }, (_, i) => ({ label: i === 0 ? "x".repeat(60) : `p${i}`, grams: i === 1 ? 5000 : i === 2 ? 0.01 : 1 }));
    await call(alice, { food_id: mine.id, name: "n".repeat(120), kcal_per_100g: 1000, protein_g: 100, carbs_g: 5, fat_g: 0, portions });
    expect(await count("SELECT 1 FROM public.food_portions WHERE food_id = $1", [mine.id])).toBe(20);
    expect((await state(mine.id)).food).toMatchObject({ kcal_per_100g: "1000.00", protein_g: "100.00", carbs_g: "5.00" });
  });

  it("refuses a NUL in a text before the function is even called (jsonb cannot hold it)", async () => {
    const mine = await food(alice, []);
    await expect(asSession(db, alice, () => db.query("SELECT public.update_food_with_portions($1::jsonb)", [`{"food_id":"${mine.id}","name":"a\\u0000b","portions":[]}`]))).rejects.toThrow();
  });

  it("keeps the cap of 20 for a food that already has 20: a swap works, a replacement works, one more is refused", async () => {
    const twenty: [string, number][] = Array.from({ length: 20 }, (_, i) => [`p${i}`, i + 1]);
    const mine = await food(alice, twenty);
    const same: Portion[] = twenty.map(([label, grams]) => ({ id: mine.ids[label]!, label, grams }));
    // Swap the first two
    const swapped = same.map((p, i) => (i === 0 ? { ...p, label: "p1" } : i === 1 ? { ...p, label: "p0" } : p));
    await call(alice, body(mine, swapped));
    expect((await portionsOf(mine.id)).p1!.id).toBe(mine.ids.p0);
    // Replace one portion by a new one in the same call: 20 rows before and after
    await call(alice, body(mine, [...swapped.slice(1), { label: "fresh", grams: 9 }]));
    expect(await count("SELECT 1 FROM public.food_portions WHERE food_id = $1", [mine.id])).toBe(20);
    // 21 in the list is the cap, and nothing moved
    const before = await state(mine.id);
    const rows = await db.query<{ id: string; label: string; grams: string }>("SELECT id, label, grams FROM public.food_portions WHERE food_id = $1", [mine.id]);
    const list: Portion[] = rows.rows.map((r) => ({ id: r.id, label: r.label, grams: Number(r.grams) }));
    expect(await failure(call(alice, body(mine, [...list, { label: "one more", grams: 1 }])))).toMatchObject({ code: "23514", message: expect.stringMatching(/^limit_reached:/) });
    expect(await state(mine.id)).toEqual(before);
  });

  it("respects the cap trigger of portions when rows were added by other means in between (a direct insert makes 20, the call adds one)", async () => {
    const mine = await food(alice, [["a", 1]]);
    for (let i = 0; i < 19; i++) await db.query("INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, $2, 1)", [mine.id, `d${i}`]);
    const before = await state(mine.id);
    // The list names only 2 of the 20 rows: the other 18 are removed first, then the new ones are inserted, the cap is not hit
    await call(alice, body(mine, [{ id: mine.ids.a!, label: "a", grams: 1 }, { label: "new", grams: 1 }]));
    expect(await count("SELECT 1 FROM public.food_portions WHERE food_id = $1", [mine.id])).toBe(2);
    expect(before.portions).toHaveLength(20);
  });
});

describe("a failure leaves nothing half done", () => {
  it("rolls back the food, the deletes and the renames when a late step fails (a portion that rounds to 0.00 hits the CHECK)", async () => {
    const mine = await food(alice, [["cup", 80], ["spoon", 10], ["jar", 150]], { kcal: 100 });
    const before = await state(mine.id);
    // Pre-checks pass (grams above 0), then: food updated, spoon removed, cup moved and renamed... and the new row fails its CHECK
    const error = await failure(call(alice, body(mine, [{ id: mine.ids.cup!, label: "jar", grams: 81 }, { id: mine.ids.jar!, label: "cup", grams: 151 }, { label: "tiny", grams: 0.004 }], { name: "Half done", kcal_per_100g: 5 })));
    expect(error).toMatchObject({ code: "23514", message: "invalid_food: a value is out of range or not allowed (food_portions_grams_range)" });
    expect(await state(mine.id)).toEqual(before);
    expect(await count("SELECT 1 FROM public.food_portions WHERE label LIKE '~tmp-%'")).toBe(0);
  });

  it("rolls back when the portion id belongs to another food of the same person (portion_unknown) and when the food name is taken", async () => {
    const one = await food(alice, [["cup", 80]]);
    const two = await food(alice, [["jar", 150]]);
    const before = [await state(one.id), await state(two.id)];
    expect(await failure(call(alice, body(one, [{ id: two.ids.jar!, label: "jar", grams: 1 }])))).toMatchObject({ code: "23514", message: "portion_unknown: a portion does not belong to this food" });
    expect(await failure(call(alice, body(one, [{ id: MISSING, label: "jar", grams: 1 }])))).toMatchObject({ code: "23514", message: "portion_unknown: a portion does not belong to this food" });
    expect([await state(one.id), await state(two.id)]).toEqual(before);
  });
});

describe("no existence oracle, and nobody but the owner", () => {
  it("answers food_not_found, with the same text, for the food of another person, a missing id and a coach, an admin", async () => {
    const alices = await food(alice, [["cup", 80]], { kcal: 100 });
    const before = await state(alices.id);
    const payload = body(alices, [{ id: alices.ids.cup!, label: "stolen", grams: 1 }], { name: "Stolen" });
    const foreign = await failure(call(bob, payload));
    const missing = await failure(call(bob, { ...payload, food_id: MISSING }));
    expect(foreign).toMatchObject({ message: "food_not_found", code: "P0002" });
    expect({ ...missing }).toEqual({ ...foreign });
    for (const user of [coach, admin]) expect(await failure(call(user, payload)), user).toMatchObject({ message: "food_not_found", code: "P0002" });
    expect(foreign.all).not.toMatch(/Alice|cup|Stolen/);
    expect(await state(alices.id)).toEqual(before);
  });

  it("calls a portion id of another person's food unknown, the same as a made up id, and never changes that portion", async () => {
    const alices = await food(alice, [["cup", 80]]);
    const bobs = await food(bob, [["jar", 150]]);
    const before = await state(alices.id);
    const stolen = await failure(call(bob, body(bobs, [{ id: alices.ids.cup!, label: "cup", grams: 1 }])));
    const made = await failure(call(bob, body(bobs, [{ id: MISSING, label: "cup", grams: 1 }])));
    expect(stolen).toEqual(made);
    expect(stolen.message).toMatch(/^portion_unknown:/);
    expect(await state(alices.id)).toEqual(before);
  });

  it("does not trust the claims: a token whose sub is another person acts as the person of the session claim, never as the food owner", async () => {
    const alices = await food(alice, [["cup", 80]]);
    const before = await state(alices.id);
    const forged = asSession(db, bob, async () => (await db.query("SELECT public.update_food_with_portions($1::jsonb)", [JSON.stringify(body(alices, []))])).rows, { subClaim: bob });
    expect(await failure(forged)).toMatchObject({ code: "P0002" });
    expect(await state(alices.id)).toEqual(before);
  });

  it("cannot edit a food that is not custom or has no owner: none can exist (foods_custom_only), and the function filters on both anyway", async () => {
    await expect(db.query("INSERT INTO public.foods (name, kcal_per_100g, source) VALUES ('Catalog', 1, 'usda')")).rejects.toThrow(/foods_custom_only|check constraint/i);
    const file = readFileSync(migrationFiles()[index]!, "utf8");
    expect(file).toContain("f.created_by = v_user AND f.source = 'custom'");
  });
});

describe("history is not rewritten", () => {
  it("leaves food_logs and meal_plan_items exactly as they were when a portion is renamed, swapped or deleted", async () => {
    const mine = await food(alice, [["cup", 80], ["spoon", 10], ["jar", 150]], { kcal: 389, p: 17, c: 66, f: 7 });
    const day = (await db.query<{ d: string }>("SELECT current_date::text AS d")).rows[0]!.d;
    await db.query(
      `INSERT INTO public.food_logs (user_id, logged_on, meal, name, food_id, entered_value, entered_unit, portion_label, grams, kcal)
       VALUES ($1, $2, 'breakfast', 'Oats', $3, 1.5, 'portion', 'cup', 120, 466.8), ($1, $2, 'lunch', 'Jar of oats', $3, 1, 'portion', 'jar', 150, 583.5)`,
      [alice, day, mine.id],
    );
    const plan = (await db.query<{ id: string }>("INSERT INTO public.meal_plans (user_id, name) VALUES ($1, 'Menu') RETURNING id", [alice])).rows[0]!.id;
    await db.query("INSERT INTO public.meal_plan_items (meal_plan_id, meal, name, food_id, entered_value, entered_unit, portion_label, grams) VALUES ($1, 'dinner', 'Spoon', $2, 2, 'portion', 'spoon', 20)", [plan, mine.id]);
    const picture = async () => ({
      logs: (await db.query("SELECT * FROM public.food_logs WHERE user_id = $1 ORDER BY id", [alice])).rows.filter((r) => (r as { food_id: string }).food_id === mine.id),
      items: (await db.query("SELECT * FROM public.meal_plan_items WHERE meal_plan_id = $1 ORDER BY id", [plan])).rows,
      plans: (await db.query("SELECT * FROM public.meal_plans WHERE id = $1", [plan])).rows,
    });
    const before = await picture();
    // cup and jar swap, spoon is deleted, a new portion arrives, the food changes its values
    await call(alice, body(mine, [{ id: mine.ids.cup!, label: "jar", grams: 150 }, { id: mine.ids.jar!, label: "cup", grams: 80 }, { label: "bowl", grams: 200 }], { name: "Changed oats", kcal_per_100g: 1, protein_g: 1, carbs_g: 1, fat_g: 1 }));
    expect(await picture()).toEqual(before);
    expect(before.logs).toHaveLength(2);
    expect(before.items).toHaveLength(1);
  });
});

describe("what a person can still do with plain statements (the grants of 0038 are unchanged)", () => {
  it("keeps the column grants exactly as 0040 left them, and the owner can still edit with direct statements while others cannot", async () => {
    const mine = await food(alice, [["cup", 80]]);
    const grants = (database: PGlite) =>
      database.query("SELECT table_name, privilege_type, string_agg(column_name, ',' ORDER BY column_name) AS cols FROM information_schema.column_privileges WHERE table_schema = 'public' AND table_name IN ('foods', 'food_portions') AND grantee IN ('authenticated', 'anon') AND privilege_type IN ('INSERT', 'UPDATE') GROUP BY 1, 2 ORDER BY 1, 2");
    const old = await createTestDb({ migrations: index });
    try {
      expect((await grants(db)).rows).toEqual((await grants(old)).rows);
    } finally {
      await old.close();
    }
    await as(alice, "UPDATE public.food_portions SET grams = 81 WHERE id = $1", [mine.ids.cup]);
    await as(alice, "UPDATE public.foods SET name = $2 WHERE id = $1", [mine.id, unique("Direct")]);
    expect((await as(bob, "UPDATE public.food_portions SET grams = 1 WHERE id = $1 RETURNING id", [mine.ids.cup])).rows).toEqual([]);
    expect((await as(bob, "UPDATE public.foods SET name = 'x' WHERE id = $1 RETURNING id", [mine.id])).rows).toEqual([]);
    await expect(as(alice, "UPDATE public.foods SET created_by = $2 WHERE id = $1", [mine.id, bob])).rejects.toThrow(noGrant);
    await expect(asSession(db, null, () => db.query("UPDATE public.food_portions SET grams = 1"), { role: "anon" })).rejects.toThrow(noGrant);
    expect(await portionsOf(mine.id)).toEqual({ cup: { id: mine.ids.cup, grams: 81 } });
  });
});

describe("applying 0041 to a database that already has foods (the upgrade of gym-dev and QAE)", () => {
  it("keeps every food, portion, log line and menu line as it was, keeps the old way working, and then the function works", async () => {
    const upgrade = await createTestDb({ migrations: index });
    try {
      await upgrade.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
      const seed = async (user: string, name: string, portions: [string, number][]) => {
        const foodId = (await upgrade.query<{ id: string }>("INSERT INTO public.foods (name, kcal_per_100g, created_by) VALUES ($1, 100, $2) RETURNING id", [name, user])).rows[0]!.id;
        const ids: Record<string, string> = {};
        for (const [label, grams] of portions) ids[label] = (await upgrade.query<{ id: string }>("INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, $2, $3) RETURNING id", [foodId, label, grams])).rows[0]!.id;
        await upgrade.query("INSERT INTO public.food_logs (user_id, logged_on, meal, name, food_id, entered_value, entered_unit, portion_label, grams) VALUES ($1, current_date, 'lunch', $2, $3, 1, 'portion', $4, $5)", [user, name, foodId, portions[0]![0], portions[0]![1]]);
        return { foodId, ids };
      };
      const a = await seed(alice, "Oats", [["cup", 80], ["spoon", 10]]);
      await seed(bob, "Rice", [["bowl", 150]]);
      const picture = async () => ({
        foods: (await upgrade.query("SELECT * FROM public.foods ORDER BY id")).rows,
        portions: (await upgrade.query("SELECT * FROM public.food_portions ORDER BY id")).rows,
        logs: (await upgrade.query("SELECT * FROM public.food_logs ORDER BY id")).rows,
      });
      const before = await picture();
      expect((await upgrade.query("SELECT 1 FROM pg_proc WHERE proname = 'update_food_with_portions'")).rows).toHaveLength(0);
      // Under 0040 the old way (the app of main) still works: a direct update of a label
      await asSession(upgrade, alice, () => upgrade.query("UPDATE public.food_portions SET grams = 80 WHERE id = $1", [a.ids.cup]));
      for (const file of migrationFiles().slice(index)) for (const chunk of readFileSync(file, "utf8").split("--> statement-breakpoint")) if (chunk.trim() !== "") await upgrade.exec(chunk);
      expect(await picture()).toEqual(before);
      // The old way still works on the new schema (the old app keeps working until it is deployed again)
      await asSession(upgrade, alice, () => upgrade.query("UPDATE public.food_portions SET label = 'mug' WHERE id = $1", [a.ids.cup]));
      await asSession(upgrade, alice, () => upgrade.query("UPDATE public.food_portions SET label = 'cup' WHERE id = $1", [a.ids.cup]));
      // The new way works on rows that were there before: a swap
      await asSession(upgrade, alice, () =>
        upgrade.query("SELECT public.update_food_with_portions($1::jsonb)", [JSON.stringify({ food_id: a.foodId, name: "Oats", portions: [{ id: a.ids.cup, label: "spoon", grams: 80 }, { id: a.ids.spoon, label: "cup", grams: 10 }] })]),
      );
      const after = await upgrade.query<{ id: string; label: string }>("SELECT id, label FROM public.food_portions WHERE food_id = $1 ORDER BY label", [a.foodId]);
      expect(after.rows).toEqual([{ id: a.ids.spoon, label: "cup" }, { id: a.ids.cup, label: "spoon" }].sort((x, y) => x.label.localeCompare(y.label)));
      expect((await upgrade.query("SELECT portion_label, grams FROM public.food_logs WHERE food_id = $1", [a.foodId])).rows).toEqual([{ portion_label: "cup", grams: "80.00" }]);
      // Bob cannot reach the food of Alice, before or after
      await expect(asSession(upgrade, bob, () => upgrade.query("SELECT public.update_food_with_portions($1::jsonb)", [JSON.stringify({ food_id: a.foodId, name: "x", portions: [] })]))).rejects.toThrow(/food_not_found/);
    } finally {
      await upgrade.close();
    }
  });
});

describe("every migration on a fresh database, in ONE transaction like drizzle migrate()", () => {
  it("applies all the files inside a single BEGIN and COMMIT, and the function works", async () => {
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
    await fresh.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
    const foodId = (await fresh.query<{ id: string }>("INSERT INTO public.foods (name, created_by) VALUES ('Fresh', $1) RETURNING id", [alice])).rows[0]!.id;
    const cup = (await fresh.query<{ id: string }>("INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, 'cup', 80) RETURNING id", [foodId])).rows[0]!.id;
    await asSession(fresh, alice, () => fresh.query("SELECT public.update_food_with_portions($1::jsonb)", [JSON.stringify({ food_id: foodId, name: "Fresh 2", portions: [{ id: cup, label: "mug", grams: 90 }, { label: "cup", grams: 80 }] })]));
    expect((await fresh.query("SELECT label FROM public.food_portions WHERE food_id = $1 ORDER BY label", [foodId])).rows).toEqual([{ label: "cup" }, { label: "mug" }]);
    await fresh.close();
  }, 120_000);
});
