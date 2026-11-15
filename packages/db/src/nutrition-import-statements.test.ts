import type { PGlite } from "@electric-sql/pglite";
import {
  buildImportedTargetRows,
  nutritionImportFailure,
  parseNutritionText,
  resolveMealPlan,
  type FoodDecisions,
  type MealPlanItemPayload,
  type MealPlanPayload,
  type NutritionImport,
  type OwnFood,
} from "@gym/shared";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";
import { asSession } from "./testing/session";

// Issue 211: the exact payloads and statements that the nutrition import sends, run under the real roles, grants and policies of migrations 0038 and
// 0039. The payload comes from resolveMealPlan, the SAME function the server action calls, and the targets rows from buildImportedTargetRows, so a
// change that the database refuses fails here and not in production. The web tests mock Supabase and cannot see this. All data is fictitious
// (docs/examples). The parser and the function agree on text hygiene: every document the parser accepts must pass the function, and the function is the
// backstop for what the parser refuses.

const id = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const carol = id(3);
const coach = id(4);
const root = join(import.meta.dirname, "..", "..", "..");
const exampleJson = readFileSync(join(root, "docs", "examples", "nutrition-import.example.json"), "utf8");
const exampleMd = readFileSync(join(root, "docs", "examples", "nutrition-import.example.md"), "utf8");
const NONE: FoodDecisions = new Map();

let db: PGlite;
let today = "";

type Role = "authenticated" | "anon";
const q = <T extends object = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = [], role: Role = "authenticated") => asSession(db, user, () => db.query<T>(sql, params), { role });
const owner = async <T extends object>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const count = async (sql: string, params: unknown[] = []) => Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM (${sql}) t`, params)).rows[0]!.n);
const day = async (offset: number) => (await db.query<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [today, offset])).rows[0]!.d;

/** The call the server action makes: supabase-js sends the object, PostgREST passes it as jsonb */
const create = (user: string | null, payload: unknown, role: Role = "authenticated") => q<{ id: string }>(user, "SELECT public.create_meal_plan($1::jsonb) AS id", [JSON.stringify(payload)], role);
/** The same call with the text of the payload as it arrives, to try what a cast does before the function runs */
const createText = (user: string, text: string) => q<{ id: string }>(user, "SELECT public.create_meal_plan($1::jsonb) AS id", [text]);

let nextPerson = 100;
/** A new person with nothing, for a test that needs a clean set of foods (a food name is unique per person) */
const fresh = async (): Promise<string> => {
  nextPerson += 1;
  const person = id(nextPerson);
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${person}', 'p${nextPerson}@x.test')`);
  return person;
};

const parse = (source: string): NutritionImport => {
  const result = parseNutritionText(source);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.doc;
};
const plan = (source: string, own: OwnFood[] = [], decisions: FoodDecisions = NONE): MealPlanPayload => {
  const result = resolveMealPlan(parse(source), own, decisions);
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.payload;
};
const small = (patch: Record<string, unknown>) => JSON.stringify({ version: 1, name: "Small menu", ...patch });

/** The error of a call with everything a client could read: message, code, detail, hint and where */
const failure = async (call: Promise<unknown>) => {
  try {
    await call;
  } catch (error) {
    const e = error as { message?: string; code?: string; detail?: string; hint?: string; where?: string };
    return { message: e.message ?? "", code: e.code, all: JSON.stringify({ m: e.message, d: e.detail, h: e.hint, w: e.where }) };
  }
  throw new Error("expected the call to fail");
};

/** What was stored for a plan, without ids and owners, so two plans from two formats can be compared */
async function picture(plan_id: string, user: string) {
  const header = (await owner<{ name: string; notes: string | null; status: string; source: string }>("SELECT name, notes, status::text, source::text FROM public.meal_plans WHERE id = $1", [plan_id]))[0];
  const items = await owner<Record<string, unknown>>(
    `SELECT i.weekday, i.meal::text, i.position, f.name AS food, i.name, i.entered_value::float, i.entered_unit::text, i.portion_label, i.grams::float, i.ml::float, i.kcal::float, i.protein_g::float, i.carbs_g::float, i.fat_g::float, i.notes
       FROM public.meal_plan_items i LEFT JOIN public.foods f ON f.id = i.food_id WHERE i.meal_plan_id = $1 ORDER BY i.weekday NULLS FIRST, i.meal, i.position`,
    [plan_id],
  );
  const foods = await owner<Record<string, unknown>>(
    `SELECT f.name, f.kcal_per_100g::float, f.protein_g::float, f.carbs_g::float, f.fat_g::float, f.source::text, (SELECT json_agg(json_build_array(p.label, p.grams::float) ORDER BY p.label) FROM public.food_portions p WHERE p.food_id = f.id) AS portions
       FROM public.foods f WHERE f.created_by = $1 ORDER BY f.name`,
    [user],
  );
  return { header, items, foods };
}

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${carol}', 'c@x.test'), ('${coach}', 'k@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training,body_metrics,health_samples}');
  `);
  today = (await db.query<{ d: string }>("SELECT (timezone('UTC', now()))::date::text AS d")).rows[0]!.d;
});

afterAll(async () => {
  await db.close();
});

describe("the menu of the fictitious example, as the action sends it", () => {
  it("is accepted from the JSON and from the markdown, and both store exactly the same thing", async () => {
    const fromJson = await create(alice, plan(exampleJson));
    const fromMd = await create(bob, plan(exampleMd));
    expect(fromJson.rows).toHaveLength(1);
    expect(fromMd.rows).toHaveLength(1);
    const a = await picture(fromJson.rows[0]!.id, alice);
    const b = await picture(fromMd.rows[0]!.id, bob);
    expect(b).toEqual(a);
    expect(a.items).toHaveLength(13);
    expect(a.foods).toHaveLength(5);
  });

  it("is always a draft, from the import, owned by the caller, with the foods created as own custom foods", async () => {
    const created = (await create(carol, plan(exampleJson))).rows[0]!.id;
    const header = (await owner<{ user_id: string; status: string; source: string; starts_on: string | null; ends_on: string | null }>("SELECT user_id, status::text, source::text, starts_on::text, ends_on::text FROM public.meal_plans WHERE id = $1", [created]))[0]!;
    expect(header).toEqual({ user_id: carol, status: "draft", source: "import", starts_on: null, ends_on: null });
    const foods = await owner<{ source: string; created_by: string }>("SELECT source::text, created_by FROM public.foods WHERE created_by = $1", [carol]);
    expect(foods).toHaveLength(5);
    expect(foods.every((food) => food.source === "custom" && food.created_by === carol)).toBe(true);
  });

  it("stores the canonical grams and ml, the portion label with the grams of the portion, the weekday and the position", async () => {
    const created = (await create(await fresh(), plan(exampleJson))).rows[0]!.id;
    const rows = await owner<Record<string, unknown>>(
      "SELECT weekday, meal::text, position, name, entered_value::float, entered_unit::text, portion_label, grams::float, ml::float, kcal::float, notes FROM public.meal_plan_items WHERE meal_plan_id = $1 ORDER BY weekday NULLS FIRST, meal, position",
      [created],
    );
    expect(rows.find((row) => row.name === "Coffee or tea")).toMatchObject({ weekday: null, meal: "breakfast", position: 2, entered_value: 1, entered_unit: "cup_liquid", portion_label: null, grams: null, ml: 240, notes: "As you like it" });
    expect(rows.find((row) => row.name === "Example oatmeal")).toMatchObject({ entered_value: 1.5, entered_unit: "portion", portion_label: "cup", grams: 135, ml: null });
    expect(rows.find((row) => row.name === "Example banana" && row.weekday === 6)).toMatchObject({ entered_unit: "g", grams: 120, kcal: 108, position: 2 });
    expect(rows.find((row) => row.name === "Something sweet")).toMatchObject({ weekday: 6, entered_value: null, entered_unit: null, grams: null, ml: null, position: 3 });
  });

  it("creates nothing in nutrition_targets and nothing in the log: the targets are a separate step", async () => {
    expect(await count("SELECT 1 FROM public.nutrition_targets")).toBe(0);
    expect(await count("SELECT 1 FROM public.food_logs")).toBe(0);
  });

  it("is invisible to everybody else: another person, a coach with an accepted link and anonymous read nothing, and anonymous cannot call it", async () => {
    const mine = (await create(alice, plan(small({ menu: [{ meals: [{ meal: "lunch", items: [{ text: "Private lunch" }] }] }] })))).rows[0]!.id;
    expect((await q(bob, "SELECT 1 FROM public.meal_plans WHERE id = $1", [mine])).rows).toHaveLength(0);
    expect((await q(coach, "SELECT 1 FROM public.meal_plans WHERE id = $1", [mine])).rows).toHaveLength(0);
    expect((await q(coach, "SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1", [mine])).rows).toHaveLength(0);
    expect((await q(bob, "SELECT 1 FROM public.foods WHERE created_by = $1", [alice])).rows).toHaveLength(0);
    await expect(create(null, plan(exampleJson), "anon")).rejects.toThrow(/permission denied/i);
  });
});

describe("an own food of the person, and the food of somebody else", () => {
  const file = small({ menu: [{ meals: [{ meal: "lunch", items: [{ food: "Pantry rice", amount: 2, unit: "portion", portion: "Bowl" }, { food: "Pantry rice", amount: 3, unit: "oz" }] }] }] });
  let food = "";

  beforeAll(async () => {
    food = (await owner<{ id: string }>("INSERT INTO public.foods (name, kcal_per_100g, created_by) VALUES ('Pantry rice', 130, $1) RETURNING id", [carol]))[0]!.id;
    await owner("INSERT INTO public.food_portions (food_id, label, grams) VALUES ($1, 'bowl', 150.25)", [food]);
  });

  it("links the own food by id with the label and grams of ITS portion, and creates no food", async () => {
    const before = await count("SELECT 1 FROM public.foods WHERE created_by = $1", [carol]);
    const mine: OwnFood[] = [{ id: food, name: "Pantry rice", portions: [{ label: "bowl", grams: 150.25 }] }];
    const payload = plan(file, mine);
    expect(payload.foods).toEqual([]);
    const created = (await create(carol, payload)).rows[0]!.id;
    const rows = await owner<Record<string, unknown>>("SELECT food_id, portion_label, grams::float, entered_unit::text FROM public.meal_plan_items WHERE meal_plan_id = $1 ORDER BY position", [created]);
    expect(rows).toEqual([
      { food_id: food, portion_label: "bowl", grams: 300.5, entered_unit: "portion" },
      { food_id: food, portion_label: null, grams: 85.05, entered_unit: "oz" },
    ]);
    expect(await count("SELECT 1 FROM public.foods WHERE created_by = $1", [carol])).toBe(before);
  });

  it("refuses the food id of ANOTHER person, with the same answer as an unknown food", async () => {
    const mine: OwnFood[] = [{ id: food, name: "Pantry rice", portions: [{ label: "bowl", grams: 150.25 }] }];
    const payload = plan(file, mine);
    const stolen = { ...payload, items: payload.items.map((item) => ({ ...item, food_id: food })) };
    const thief = await fresh();
    const result = await failure(create(thief, stolen));
    expect(result).toMatchObject({ code: "23514", message: "invalid_plan: unknown food" });
    expect(nutritionImportFailure(result)).toBe("rejected");
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [thief])).toBe(0);
  });

  it("refuses a portion that the own food does not have, and grams that are not the amount times the portion", async () => {
    const mine: OwnFood[] = [{ id: food, name: "Pantry rice", portions: [{ label: "bowl", grams: 150.25 }] }];
    const payload = plan(file, mine);
    const wrongLabel = { ...payload, items: payload.items.map((item) => (item.portion_label ? { ...item, portion_label: "plate" } : item)) };
    expect((await failure(create(carol, wrongLabel))).message).toBe("invalid_plan: the portion label is not a portion of that food");
    const wrongGrams = { ...payload, items: payload.items.map((item) => (item.portion_label ? { ...item, grams: 300 } : item)) };
    expect((await failure(create(carol, wrongGrams))).message).toBe("invalid_plan: portion grams must be the amount times the grams of the portion");
  });

  it("keeps a line as free text when the person chose so: no food, the amount in the note, accepted", async () => {
    const decisions = new Map([["pantry rice", { action: "text" as const }]]);
    const payload = plan(file, [], decisions);
    expect(payload.items[0]).toEqual({ meal: "lunch", position: 0, name: "Pantry rice", notes: "2 Bowl" });
    const created = (await create(carol, payload)).rows[0]!.id;
    expect(await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1 AND food_id IS NULL", [created])).toBe(2);
  });
});

describe("all or nothing, and the fixed error texts", () => {
  it("rolls back the plan and every food when a later food repeats a name the person already has", async () => {
    await owner("INSERT INTO public.foods (name, created_by) VALUES ('Already mine', $1)", [bob]);
    const foodsBefore = await count("SELECT 1 FROM public.foods WHERE created_by = $1", [bob]);
    const plansBefore = await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [bob]);
    const payload = plan(small({ foods: [{ name: "Fresh one" }, { name: "Already mine" }], menu: [{ meals: [{ meal: "lunch", items: [{ food: "Fresh one" }] }] }] }));
    const result = await failure(create(bob, payload));
    expect(result).toMatchObject({ code: "23514", message: "invalid_plan: a food name or a portion label is repeated" });
    expect(nutritionImportFailure(result)).toBe("rejected");
    expect(await count("SELECT 1 FROM public.foods WHERE created_by = $1", [bob])).toBe(foodsBefore);
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [bob])).toBe(plansBefore);
  });

  it("rolls back everything when the last item is refused", async () => {
    const person = await fresh();
    const before = await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [person]);
    const payload = plan(exampleJson);
    const broken = { ...payload, items: [...payload.items, { meal: "lunch", position: 50, name: "Over the range", entered_value: 10, entered_unit: "g", grams: 10, kcal: 8001 }] };
    const result = await failure(create(person, broken));
    expect(result.code).toBe("23514");
    expect(result.message).toMatch(/^invalid_plan: a value is out of range or not allowed \(meal_plan_items_kcal_range\)$/);
    expect(await count("SELECT 1 FROM public.meal_plans WHERE user_id = $1", [person])).toBe(before);
    expect(await count("SELECT 1 FROM public.foods WHERE created_by = $1", [person])).toBe(0);
  });

  it("never echoes what the person sent: the message, detail, hint and where of every refusal are fixed texts", async () => {
    const SECRET = "ZZ-SECRET-FRAGMENT";
    const base = { name: "Fine", source: "import", foods: [], items: [] };
    const attempts: unknown[] = [
      { ...base, name: SECRET.repeat(10) },
      { ...base, name: `${SECRET}\u2028` },
      { ...base, name: `${SECRET}\u0001` },
      { ...base, extra: SECRET },
      { ...base, items: [{ meal: SECRET, name: "x" }] },
      { ...base, items: [{ meal: "lunch", name: "x", entered_value: SECRET, entered_unit: "g" }] },
      { ...base, items: [{ meal: "lunch", name: "x", food_id: SECRET }] },
      { ...base, items: [{ meal: "lunch", name: "x", entered_value: 1, entered_unit: SECRET }] },
      { ...base, items: [{ meal: "lunch", name: "x", food_key: SECRET }] },
      { ...base, items: [{ meal: "lunch", name: SECRET, entered_value: 1, entered_unit: "g", grams: 99 }] },
      { ...base, foods: [{ key: SECRET, name: SECRET, portions: [{ label: SECRET, grams: SECRET }] }] },
      { ...base, foods: [{ key: "a", name: SECRET }, { key: "b", name: SECRET.toLowerCase() }] },
    ];
    for (const payload of attempts) {
      const result = await failure(create(alice, payload));
      expect(result.all.toLowerCase(), JSON.stringify(payload).slice(0, 60)).not.toContain(SECRET.toLowerCase());
      expect(["invalid_plan:", "limit_reached:"].some((prefix) => result.message.startsWith(prefix)), result.message).toBe(true);
      expect(nutritionImportFailure(result)).toBe("rejected");
    }
  });
});

describe("JSON that fails at the cast to jsonb, before the function runs", () => {
  // A NUL character and a bad escape fail in `$1::jsonb`, and real PostgreSQL attaches a CONTEXT with a piece of the payload to the error. The app
  // never returns, stores or logs the message, the detail or the where of those errors: it maps the code to one fixed value
  const SECRET = "ZZ-SECRET-FRAGMENT";
  const texts: [string, string][] = [
    ["a NUL escape", `{"name":"${SECRET}\\u0000x","items":[]}`],
    ["a bad escape", `{"name":"${SECRET}\\qx","items":[]}`],
    ["a lone surrogate escape", `{"name":"${SECRET}\\ud800x","items":[]}`],
    ["a broken document", `{"name":"${SECRET}",`],
    ["text that is not JSON", SECRET],
  ];

  it.each(texts)("%s is mapped to the fixed code `rejected` and the mapper never reads the message", async (_label, text) => {
    const result = await failure(createText(alice, text));
    expect(result.code?.startsWith("22")).toBe(true);
    expect(nutritionImportFailure({ code: result.code, message: result.message })).toBe("rejected");
    expect(nutritionImportFailure({ code: result.code })).toBe("rejected");
    // What the mapper returns is one of four constants, whatever the driver wrote
    for (const text2 of [result.message, result.all]) expect(["limit_reached", "rejected", "save_failed", "unavailable"]).not.toContain(text2);
  });

  it("the parser stops these texts first: the same characters never reach the cast from the app", () => {
    for (const bad of ["\\u0000", "\\ud800", "\\u202e"]) {
      expect(parseNutritionText(`{"version":1,"name":"A${bad}B"}`).ok).toBe(false);
    }
    expect(parseNutritionText('{"version":1,"name":"A\\qB"}').ok).toBe(false);
  });
});

describe("what the parser accepts, the function accepts (the edges)", () => {
  it("accepts 200 foods, 10 portions, 600 items in 8 days, names of 120 characters and notes at their limits", async () => {
    const longName = "n".repeat(120);
    const foods = Array.from({ length: 200 }, (_, index) => ({ name: `Food ${index}`, kcalPer100g: 1000, proteinPer100g: 100, carbsPer100g: 5, fatPer100g: 0, portions: index === 0 ? Array.from({ length: 10 }, (_p, p) => ({ label: `portion ${p}`, grams: 5000 })) : undefined }));
    let left = 600;
    const days = Array.from({ length: 8 }, (_, d) => ({
      weekday: d === 7 ? undefined : d + 1,
      meals: Array.from({ length: 8 }, (_m, m) => {
        const count = Math.min(left, m < 2 ? 30 : 10);
        left -= count;
        return { meal: ["breakfast", "lunch", "dinner", "snack"][m % 4], items: Array.from({ length: count }, (_i, i) => (i % 3 === 0 ? { food: "Food 0", amount: 1, unit: "portion", portion: "portion 3" } : i % 3 === 1 ? { text: longName, amount: 5000, unit: "ml", kcal: 8000, proteinG: 1000, carbsG: 1000, fatG: 1000, notes: "y\tz\n" } : { text: "x", notes: "x".repeat(i === 2 ? 200 : 1) })) };
      }),
    }));
    const source = JSON.stringify({ version: 1, name: longName, notes: "z".repeat(500), foods, menu: days });
    expect(new TextEncoder().encode(source).length).toBeLessThan(100_000);
    const payload = plan(source);
    expect(payload.items).toHaveLength(600);
    expect(payload.foods).toHaveLength(200);
    const created = (await create(await fresh(), payload)).rows[0]!.id;
    expect(await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1", [created])).toBe(600);
  });

  it("accepts the largest exact amounts of each unit and the smallest, so the conversion never trips a CHECK", async () => {
    const items = [
      { text: "a", amount: 5000, unit: "g" },
      { text: "b", amount: 0.01, unit: "g" },
      { text: "c", amount: 176, unit: "oz" },
      { text: "d", amount: 169, unit: "fl_oz" },
      { text: "e", amount: 20, unit: "cup_liquid" },
      { text: "f", amount: 5000, unit: "ml" },
      { text: "g", amount: 0.01, unit: "oz" },
      { text: "h", amount: 33.333, unit: "fl_oz" },
      { text: "i", amount: 1.005, unit: "oz" },
      { text: "j", amount: 2.675, unit: "cup_liquid" },
    ];
    const payload = plan(small({ menu: [{ meals: [{ meal: "snack", items }] }] }));
    const created = (await create(await fresh(), payload)).rows[0]!.id;
    expect(await count("SELECT 1 FROM public.meal_plan_items WHERE meal_plan_id = $1", [created])).toBe(items.length);
  });

  it("accepts a sweep of amounts in every unit and with portions, the numbers a person is likely to type", async () => {
    const amounts = [0.01, 0.1, 0.25, 0.333, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3.14159, 4.5, 7.777, 12.345, 33.333, 99.999, 250, 333.333, 1000];
    const foods = [{ name: "Sweep food", portions: [{ label: "scoop", grams: 33.33 }, { label: "bowl", grams: 187.5 }, { label: "pinch", grams: 0.01 }] }];
    const items: Record<string, unknown>[] = [];
    for (const amount of amounts.map((value) => Math.round(value * 1000) / 1000)) {
      for (const unit of ["g", "oz", "ml", "fl_oz", "cup_liquid"]) items.push({ text: `T ${unit}`, amount, unit });
      for (const portion of ["scoop", "bowl", "pinch"]) items.push({ food: "Sweep food", amount, unit: "portion", portion });
      items.push({ food: "Sweep food", amount, unit: "oz" });
    }
    // The parser decides which amounts are fine (1000 oz is 28 kg, above the 5000 g of the CHECK). Every one it lets through must pass the database
    const fine = items.filter((item) => parseNutritionText(small({ foods, menu: [{ meals: [{ meal: "snack", items: [item] }] }] })).ok);
    expect(fine.length).toBeGreaterThan(120);
    expect(fine.length).toBeLessThan(items.length);
    let accepted = 0;
    for (let start = 0; start < fine.length; start += 30) {
      const result = parseNutritionText(small({ foods, menu: [{ meals: [{ meal: "snack", items: fine.slice(start, start + 30) }] }] }));
      if (!result.ok) throw new Error(JSON.stringify(result.errors));
      const resolved = resolveMealPlan(result.doc, [], NONE);
      if (!resolved.ok) throw new Error(JSON.stringify(resolved));
      await create(await fresh(), resolved.payload);
      accepted += resolved.payload.items.length;
    }
    expect(accepted).toBe(fine.length);
  });
});

describe("what the function refuses is what the parser refuses (backstop)", () => {
  const base = { name: "Fine", source: "import", foods: [] as unknown[], items: [] as unknown[] };
  const refusedCodes = [0x01, 0x08, 0x0b, 0x1f, 0x7f, 0x85, 0x9f, 0x2028, 0x2029, 0x202a, 0x202e, 0x2066, 0x2069];

  it.each(refusedCodes)("U+%s in a name is refused by both", async (code) => {
    const text = `a${String.fromCharCode(code)}b`;
    expect(parseNutritionText(JSON.stringify({ version: 1, name: text })).ok).toBe(false);
    const result = await failure(create(alice, { ...base, name: text }));
    expect(result.message).toBe("invalid_plan: text has characters that are not allowed or a name is empty");
  });

  it("refuses the same blank names", async () => {
    for (const blank of ["\u00a0", "\u00ad", "\u2800", "\u3164", "\u115f", "\u3000", "   ", "\u200b"]) {
      expect(parseNutritionText(JSON.stringify({ version: 1, name: blank })).ok, JSON.stringify(blank)).toBe(false);
      if (blank !== "\u200b") expect((await failure(create(alice, { ...base, name: blank }))).code, JSON.stringify(blank)).toBe("23514");
    }
  });

  it("a tab and a line break are refused in a name by both and allowed in a note by both", async () => {
    expect(parseNutritionText(JSON.stringify({ version: 1, name: "a\tb" })).ok).toBe(false);
    expect((await failure(create(alice, { ...base, name: "a\tb" }))).code).toBe("23514");
    expect(parseNutritionText(JSON.stringify({ version: 1, name: "ab", notes: "a\tb\nc" })).ok).toBe(true);
    expect((await create(alice, { ...base, notes: "a\tb\nc" })).rows).toHaveLength(1);
  });

  it("refuses an unknown key at every level, a food and a portion that do not match, and too many of everything", async () => {
    for (const payload of [{ ...base, extra: 1 }, { ...base, items: [{ meal: "lunch", name: "x", extra: 1 }] }, { ...base, foods: [{ key: "a", name: "x", extra: 1 }] }]) {
      expect((await failure(create(alice, payload))).message).toMatch(/not part of the format/);
    }
    const tooManyFoods = Array.from({ length: 201 }, (_, index) => ({ key: `k${index}`, name: `Food ${index}` }));
    expect((await failure(create(alice, { ...base, foods: tooManyFoods }))).message).toBe("limit_reached: too many foods");
    const tooManyItems = Array.from({ length: 601 }, () => ({ meal: "lunch", name: "x" }));
    expect((await failure(create(alice, { ...base, items: tooManyItems }))).message).toBe("limit_reached: too many items");
    expect(nutritionImportFailure({ code: "23514", message: "limit_reached: too many items" })).toBe("limit_reached");
  });
});

describe("the caps of the database, mapped to a fixed code", () => {
  it("refuses the 21st menu of a person with limit_reached", async () => {
    const eve = id(20);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${eve}', 'e@x.test')`);
    for (let index = 0; index < 20; index += 1) await create(eve, { name: `Menu ${index}`, source: "import", foods: [], items: [] });
    const result = await failure(create(eve, plan(exampleJson)));
    expect(result).toMatchObject({ code: "23514" });
    expect(result.message.startsWith("limit_reached:")).toBe(true);
    expect(nutritionImportFailure(result)).toBe("limit_menus");
    // And nothing of the refused menu stays, not even its foods
    expect(await count("SELECT 1 FROM public.foods WHERE created_by = $1", [eve])).toBe(0);
  });

  it("refuses foods beyond the 500 an own person may keep", async () => {
    const dan = id(21);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${dan}', 'd@x.test')`);
    await db.exec(`INSERT INTO public.foods (name, created_by) SELECT 'Bulk ' || g, '${dan}' FROM generate_series(1, 499) g`);
    await create(dan, { name: "One more", source: "import", foods: [{ key: "a", name: "Number 500" }], items: [] });
    const result = await failure(create(dan, { name: "Over", source: "import", foods: [{ key: "a", name: "Number 501" }], items: [] }));
    expect(nutritionImportFailure(result)).toBe("limit_foods");
  });
});

describe("the targets step: one atomic group through the policies", () => {
  const rowsOf = (user: string, validFrom: string, source: string = "") => {
    const rows = buildImportedTargetRows(user, validFrom, parse(source || exampleJson).targets ?? []);
    if (!rows) throw new Error("rows");
    return rows;
  };
  /** The statement supabase-js sends for `.insert(rows)`: one INSERT with all the rows */
  const insertRows = (user: string, rows: Record<string, unknown>[]) => {
    const keys = Object.keys(rows[0]!);
    const params: unknown[] = [];
    const tuples = rows.map((row) => `(${keys.map((key) => { params.push(row[key]); return `$${params.length}`; }).join(", ")})`);
    return q<{ id: string }>(user, `INSERT INTO public.nutrition_targets (${keys.join(", ")}) VALUES ${tuples.join(", ")} RETURNING id`, params);
  };
  const groups = (user: string) => owner<Record<string, unknown>>("SELECT valid_from::text, weekday, kcal::float, protein_g::float, carbs_g::float, fat_g::float, water_ml::float, source::text FROM public.nutrition_targets WHERE user_id = $1 ORDER BY valid_from, weekday NULLS FIRST", [user]);

  it("inserts the two rows of the example in one statement, as `import`, with the values of the file", async () => {
    const from = await day(0);
    expect((await insertRows(alice, rowsOf(alice, from))).rows).toHaveLength(2);
    expect(await groups(alice)).toEqual([
      { valid_from: from, weekday: null, kcal: 2000, protein_g: 80, carbs_g: 370, fat_g: 30, water_ml: 2000, source: "import" },
      { valid_from: from, weekday: 6, kcal: 2000, protein_g: 70, carbs_g: 370, fat_g: 30, water_ml: 2000, source: "import" },
    ]);
  });

  it("is the same from the markdown", async () => {
    const from = await day(3);
    await insertRows(bob, rowsOf(bob, from, exampleMd));
    const b = await groups(bob);
    expect(b.map((row) => ({ ...row, valid_from: "x" }))).toEqual((await groups(alice)).map((row) => ({ ...row, valid_from: "x" })));
  });

  it("accepts today and today plus 366 days, and refuses yesterday and day 367 with a policy refusal", async () => {
    const ann = id(30);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${ann}', 'ann@x.test')`);
    const one = [{ kcal: 1800 }];
    const rows = (from: string) => buildImportedTargetRows(ann, from, one)!;
    expect((await insertRows(ann, rows(await day(366)))).rows).toHaveLength(1);
    expect((await insertRows(ann, rows(await day(0)))).rows).toHaveLength(1);
    for (const offset of [-1, 367]) {
      const refused = await failure(insertRows(ann, rows(await day(offset))));
      expect(refused.code, String(offset)).toBe("42501");
    }
  });

  it("refuses a second group on a day that already has one (the unique index), and the app tells it apart", async () => {
    const from = await day(0);
    const refused = await failure(insertRows(alice, rowsOf(alice, from)));
    expect(refused.code).toBe("23505");
  });

  it("is atomic: a group with a row the CHECK refuses stores none of its rows", async () => {
    const zed = id(31);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${zed}', 'z@x.test')`);
    const from = await day(10);
    const rows = [{ user_id: zed, valid_from: from, weekday: null, source: "import", kcal: 2000, protein_g: null, carbs_g: null, fat_g: null, water_ml: null }, { user_id: zed, valid_from: from, weekday: 2, source: "import", kcal: 0, protein_g: null, carbs_g: null, fat_g: null, water_ml: null }];
    const refused = await failure(insertRows(zed, rows));
    expect(refused.code).toBe("23514");
    expect(await groups(zed)).toEqual([]);
  });

  it("refuses anonymous: no grant on the table", async () => {
    await expect(q(null, "INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ($1, $2, 1000)", [alice, await day(1)], "anon")).rejects.toThrow(/permission denied/i);
  });

  it("refuses a row for another person, a coach writing for a client and the source `coach`", async () => {
    const from = await day(20);
    await expect(insertRows(bob, rowsOf(alice, from))).rejects.toThrow(/row-level security/i);
    await expect(insertRows(coach, rowsOf(alice, from))).rejects.toThrow(/row-level security/i);
    await expect(insertRows(alice, rowsOf(alice, from).map((row) => ({ ...row, source: "coach" })))).rejects.toThrow();
    await expect(insertRows(alice, rowsOf(alice, from).map((row) => ({ ...row, source: "ai" })))).rejects.toThrow();
  });

  it("does not let the import edit or replace a past group: an update of a past row changes nothing", async () => {
    const past = (await owner<{ id: string }>("INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) VALUES ($1, $2, 1500) RETURNING id", [alice, await day(-40)]))[0]!.id;
    expect((await q(alice, "UPDATE public.nutrition_targets SET kcal = 9000 WHERE id = $1 RETURNING id", [past])).rows).toHaveLength(0);
    expect((await owner<{ kcal: string }>("SELECT kcal::text FROM public.nutrition_targets WHERE id = $1", [past]))[0]!.kcal).toBe("1500.00");
  });

  it("refuses a person at the cap of 500 rows with limit_reached", async () => {
    const fay = id(32);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${fay}', 'f@x.test')`);
    await db.exec(`INSERT INTO public.nutrition_targets (user_id, valid_from, kcal) SELECT '${fay}', ('${today}'::date - g)::date, 1000 FROM generate_series(1, 500) g`);
    const refused = await failure(insertRows(fay, buildImportedTargetRows(fay, await day(5), [{ kcal: 1900 }])!));
    expect(nutritionImportFailure(refused)).toBe("limit_targets");
  });
});

describe("hidden values are stored as written (ADR 0029: a display preference only)", () => {
  it("stores kcal and macros of the file even for a person who hides them, because the database knows no preference", async () => {
    const hal = id(40);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${hal}', 'h@x.test')`);
    await db.exec(`INSERT INTO public.nutrition_preferences (user_id, nutrition_enabled, hide_calories, hide_macros) VALUES ('${hal}', true, true, true)`);
    const payload = plan(exampleJson);
    const created = (await create(hal, payload)).rows[0]!.id;
    const stored = await owner<{ kcal: number | null }>("SELECT kcal::float FROM public.meal_plan_items WHERE meal_plan_id = $1 AND kcal IS NOT NULL", [created]);
    expect(stored).toHaveLength(1);
    const foods = await owner<{ kcal_per_100g: number }>("SELECT kcal_per_100g::float FROM public.foods WHERE created_by = $1 ORDER BY name", [hal]);
    expect(foods.map((food) => food.kcal_per_100g).sort((x, y) => x - y)).toEqual([60, 90, 90, 130, 380]);
    // The preferences row can only be read by its owner
    expect((await q(coach, "SELECT 1 FROM public.nutrition_preferences WHERE user_id = $1", [hal])).rows).toHaveLength(0);
  });
});

describe("the payload keys are the ones of the function", () => {
  it("never sends a key that migration 0039 does not know", () => {
    const sql = readFileSync(join(root, "packages", "db", "drizzle", "0039_meal_plans_and_create_meal_plan.sql"), "utf8");
    const keys = (name: string) => [...sql.slice(sql.indexOf(`${name} constant text[] := ARRAY[`) + `${name} constant text[] := ARRAY[`.length).split("]")[0]!.matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1]!);
    const planKeys = keys("c_plan_keys");
    const foodKeys = keys("c_food_keys");
    const itemKeys = keys("c_item_keys");
    const payload = plan(exampleJson);
    for (const key of Object.keys(payload)) expect(planKeys, key).toContain(key);
    for (const food of payload.foods) for (const key of Object.keys(food)) expect(foodKeys, key).toContain(key);
    for (const item of payload.items as MealPlanItemPayload[]) for (const key of Object.keys(item)) expect(itemKeys, key).toContain(key);
  });
});
