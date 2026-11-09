import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

const alice = "00000000-0000-4000-d000-000000000001";
const root = "00000000-0000-4000-d000-000000000002";

let db: PGlite;

const count = async (table: string, where = "true"): Promise<number> =>
  (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.${table} WHERE ${where}`)).rows[0]?.n ?? 0;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${root}', 'r@x.test')`);
  await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${root}'`);
});

afterAll(async () => {
  await db.close();
});

describe("exercise library", () => {
  it("has a useful number of public exercises with no owner", async () => {
    expect(await count("exercises", "is_public AND created_by IS NULL")).toBeGreaterThanOrEqual(40);
    expect(await count("exercises", "NOT is_public")).toBe(0);
  });

  it("names every exercise in Spanish and English, with a description", async () => {
    const missing = await db.query(`
      SELECT e.slug FROM public.exercises e
      WHERE (SELECT count(*) FROM public.exercise_translations t
             WHERE t.exercise_id = e.id AND t.locale IN ('es', 'en') AND length(trim(t.name)) > 0 AND length(trim(coalesce(t.description, ''))) > 0) <> 2
    `);
    expect(missing.rows).toEqual([]);
  });

  it("uses a clean slug for every exercise", async () => {
    const bad = await db.query(`SELECT slug FROM public.exercises WHERE slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'`);
    expect(bad.rows).toEqual([]);
  });

  it("covers every exercise of the reference training block", async () => {
    const needed = [
      "back-squat",
      "bulgarian-split-squat",
      "leg-press",
      "leg-curl",
      "trap-bar-deadlift",
      "incline-bench-press",
      "pull-up",
      "barbell-row",
      "lat-pulldown",
      "face-pull",
      "farmer-walk",
      "suitcase-carry",
      "box-jump",
      "pogo-jump",
      "sled-push",
      "pallof-press",
      "side-plank",
      "dead-bug",
      "medicine-ball-rotational-throw",
      "isometric-neck-hold",
      "easy-run-zone-2",
      "walk",
    ];
    const found = await db.query<{ slug: string }>(`SELECT slug FROM public.exercises WHERE slug = ANY($1)`, [needed]);
    expect(found.rows.map((row) => row.slug).sort()).toEqual([...needed].sort());
  });

  it("gives barbell exercises a default bar, and the trap bar deadlift the trap bar", async () => {
    const withoutBar = await db.query(
      `SELECT slug FROM public.exercises WHERE equipment IN ('barbell', 'trap_bar') AND default_bar_id IS NULL`,
    );
    expect(withoutBar.rows).toEqual([]);

    const trap = await db.query<{ name: string; weight_kg: number }>(
      `SELECT b.name, b.weight_kg::float AS weight_kg FROM public.exercises e JOIN public.bars b ON b.id = e.default_bar_id WHERE e.slug = 'trap-bar-deadlift'`,
    );
    expect(trap.rows).toEqual([{ name: "Trap bar", weight_kg: 25 }]);
  });

  it("does not give a bar to exercises that do not use one", async () => {
    const wrong = await db.query(`SELECT slug FROM public.exercises WHERE equipment NOT IN ('barbell', 'trap_bar', 'ez_bar') AND default_bar_id IS NOT NULL`);
    expect(wrong.rows).toEqual([]);
  });
});

describe("system bars", () => {
  it("includes the olympic bar of 20 kg and a trap bar", async () => {
    const bars = await db.query<{ name: string; weight_kg: number }>(
      `SELECT name, weight_kg::float AS weight_kg FROM public.bars WHERE user_id IS NULL ORDER BY name`,
    );
    const byName = Object.fromEntries(bars.rows.map((row) => [row.name, row.weight_kg]));
    expect(byName["Olympic bar"]).toBe(20);
    expect(byName["Women olympic bar"]).toBe(15);
    expect(byName["Trap bar"]).toBe(25);
  });

  it("keeps the names free of units, so they read the same in kg and lb", async () => {
    const withUnits = await db.query(`SELECT name FROM public.bars WHERE user_id IS NULL AND name ~* '(kg|lb|[0-9])'`);
    expect(withUnits.rows).toEqual([]);
  });
});

describe("who can see and change it", () => {
  it("is readable by a signed in person, in both languages", async () => {
    const exercises = await asUser(db, alice, () => db.query("SELECT id FROM public.exercises"));
    expect(exercises.rows.length).toBeGreaterThanOrEqual(40);
    const names = await asUser(db, alice, () => db.query("SELECT name FROM public.exercise_translations WHERE locale = 'es'"));
    expect(names.rows.length).toBe(exercises.rows.length);
    const bars = await asUser(db, alice, () => db.query("SELECT id FROM public.bars"));
    expect(bars.rows.length).toBeGreaterThanOrEqual(5);
  });

  it("is closed to anonymous visitors", async () => {
    await expect(asUser(db, null, () => db.query("SELECT * FROM public.exercises"), "anon")).rejects.toThrow(/permission denied/i);
  });

  it("cannot be changed or deleted by a regular person", async () => {
    const renamed = await asUser(db, alice, () =>
      db.query(`UPDATE public.exercise_translations SET name = 'Hacked' WHERE locale = 'en' RETURNING exercise_id`),
    );
    expect(renamed.rows).toHaveLength(0);
    const removed = await asUser(db, alice, () => db.query(`DELETE FROM public.exercises RETURNING id`));
    expect(removed.rows).toHaveLength(0);
    const bar = await asUser(db, alice, () => db.query(`UPDATE public.bars SET weight_kg = 1 WHERE user_id IS NULL RETURNING id`));
    expect(bar.rows).toHaveLength(0);
  });

  it("can be changed by an admin", async () => {
    const updated = await asUser(db, root, () =>
      db.query(`UPDATE public.exercise_translations SET description = description WHERE locale = 'en' RETURNING exercise_id`),
    );
    expect(updated.rows.length).toBeGreaterThanOrEqual(40);
  });
});

describe("running the seed again", () => {
  it("does not create duplicates", async () => {
    const before = {
      exercises: await count("exercises"),
      translations: await count("exercise_translations"),
      bars: await count("bars"),
    };
    const seed = migrationFiles().find((file) => file.endsWith("seed_exercise_library.sql"));
    expect(seed).toBeDefined();
    await db.exec(readFileSync(seed ?? join("missing"), "utf8"));
    expect({
      exercises: await count("exercises"),
      translations: await count("exercise_translations"),
      bars: await count("bars"),
    }).toEqual(before);
  });

  it("fills in a missing translation without touching the rest", async () => {
    await db.exec(`DELETE FROM public.exercise_translations WHERE locale = 'es' AND exercise_id = (SELECT id FROM public.exercises WHERE slug = 'plank')`);
    const seed = migrationFiles().find((file) => file.endsWith("seed_exercise_library.sql")) ?? "";
    await db.exec(readFileSync(seed, "utf8"));
    const restored = await db.query(`SELECT name FROM public.exercise_translations t JOIN public.exercises e ON e.id = t.exercise_id WHERE e.slug = 'plank' AND t.locale = 'es'`);
    expect(restored.rows).toEqual([{ name: "Plancha" }]);
  });
});
