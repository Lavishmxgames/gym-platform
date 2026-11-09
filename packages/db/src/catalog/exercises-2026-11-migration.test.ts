import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import type { CatalogExercise, ExerciseRef } from "@gym/shared";
import { matchExercises, normalizeName } from "@gym/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "../testing/pglite";
import { newExercises } from "./exercises-2026-11";

// Migration 0030 inserts the exercises of exercises-2026-11.ts into the public library (issue 143). Data only, like 0005.

const tag = "0030_public_exercise_catalog_2026_11";
const index = migrationFiles().findIndex((file) => file.endsWith(`${tag}.sql`));
const sql = readFileSync(join(import.meta.dirname, "..", "..", "drizzle", `${tag}.sql`), "utf8");

const alice = "00000000-0000-4000-e000-000000000001";
const ben = "00000000-0000-4000-e000-000000000002";
const root = "00000000-0000-4000-e000-000000000003";

let db: PGlite;
let oldPublic: { id: string; slug: string; category: string }[];
let programsBefore: unknown[];

const n = async (query: string, params: unknown[] = []): Promise<number> =>
  Number((await db.query<{ n: string }>(query, params)).rows[0]?.n ?? 0);

beforeAll(async () => {
  expect(index).toBeGreaterThan(0);
  // The database as it is just before 0030: the 44 public exercises, people with programs and private exercises
  db = await createTestDb({ migrations: index });
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${ben}', 'b@x.test'), ('${root}', 'r@x.test')`);
  await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${root}'`);
  await db.exec(`INSERT INTO public.programs (user_id, created_by, name, status) VALUES ('${alice}', '${alice}', 'one', 'active'), ('${ben}', '${ben}', 'two', 'draft')`);
  // Two people each own a private exercise with the slug of a new public one, and a third one has a private slug that stays unique
  await db.exec(`INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES
    ('goblet-squat', 'strength', false, '${alice}'), ('goblet-squat', 'strength', false, '${ben}'), ('my-own-drill', 'core', false, '${alice}')`);
  await db.exec(`INSERT INTO public.exercise_translations (exercise_id, locale, name)
    SELECT id, 'es', 'Goblet de Alicia' FROM public.exercises WHERE created_by = '${alice}' AND slug = 'goblet-squat'`);
  oldPublic = (await db.query<{ id: string; slug: string; category: string }>("SELECT id, slug, category FROM public.exercises WHERE is_public ORDER BY slug")).rows;
  programsBefore = (await db.query("SELECT id, status, name FROM public.programs ORDER BY id")).rows;
  await db.exec(sql);
});

afterAll(async () => {
  await db.close();
});

describe("migration 0030, public exercise catalog", () => {
  it("is entry 30 of the journal and the snapshot chain continues", () => {
    expect(index).toBe(30);
    const meta = join(import.meta.dirname, "..", "..", "drizzle", "meta");
    const previous = JSON.parse(readFileSync(join(meta, "0029_snapshot.json"), "utf8")) as { id: string };
    const current = JSON.parse(readFileSync(join(meta, "0030_snapshot.json"), "utf8")) as { id: string; prevId: string };
    expect(current.prevId).toBe(previous.id);
    expect(current.id).not.toBe(previous.id);
  });

  it("starts from the 44 public exercises of 0005", () => {
    expect(oldPublic).toHaveLength(44);
  });

  it("adds exactly the exercises of the module, public, with no owner", async () => {
    expect(await n("SELECT count(*) AS n FROM public.exercises WHERE is_public AND created_by IS NULL")).toBe(44 + newExercises.length);
    const slugs = (await db.query<{ slug: string }>("SELECT slug FROM public.exercises WHERE is_public ORDER BY slug")).rows.map((r) => r.slug);
    const expected = [...oldPublic.map((e) => e.slug), ...newExercises.map((e) => e.slug)].sort();
    expect(slugs).toEqual(expected);
  });

  it("matches the module row by row: category, muscles, equipment, bar and both translations", async () => {
    const rows = await db.query<{
      slug: string; category: string; primary_muscles: string[]; equipment: string; bar: string | null;
      en_name: string; en_desc: string; es_name: string; es_desc: string; animation_path: string | null;
    }>(`SELECT e.slug, e.category, e.primary_muscles, e.equipment, b.name AS bar, e.animation_path,
               en.name AS en_name, en.description AS en_desc, es.name AS es_name, es.description AS es_desc
          FROM public.exercises e
          LEFT JOIN public.bars b ON b.id = e.default_bar_id
          JOIN public.exercise_translations en ON en.exercise_id = e.id AND en.locale = 'en'
          JOIN public.exercise_translations es ON es.exercise_id = e.id AND es.locale = 'es'
         WHERE e.is_public`);
    const bySlug = new Map(rows.rows.map((r) => [r.slug, r]));
    for (const e of newExercises) {
      const row = bySlug.get(e.slug);
      expect(row, e.slug).toBeDefined();
      expect(row).toMatchObject({
        category: e.category, primary_muscles: [...e.muscles], equipment: e.equipment, bar: e.bar ?? null, animation_path: null,
        en_name: e.en[0], en_desc: e.en[1], es_name: e.es[0], es_desc: e.es[1],
      });
    }
  });

  it("gives each category the count of the module on top of the old ones", async () => {
    const result = await db.query<{ category: string; n: string }>("SELECT category, count(*) AS n FROM public.exercises WHERE is_public GROUP BY category");
    const got = Object.fromEntries(result.rows.map((r) => [r.category, Number(r.n)]));
    const want: Record<string, number> = {};
    for (const e of oldPublic) want[e.category] = (want[e.category] ?? 0) + 1;
    for (const e of newExercises) want[e.category] = (want[e.category] ?? 0) + 1;
    expect(got).toEqual(want);
  });

  it("leaves the 44 old exercises and their translations untouched", async () => {
    const after = (await db.query<{ id: string; slug: string; category: string }>("SELECT id, slug, category FROM public.exercises WHERE is_public AND id = ANY($1) ORDER BY slug", [oldPublic.map((e) => e.id)])).rows;
    expect(after).toEqual(oldPublic);
    expect(await n("SELECT count(*) AS n FROM public.exercise_translations WHERE exercise_id = ANY($1)", [oldPublic.map((e) => e.id)])).toBe(88);
  });

  it("does not touch programs or private exercises, and a private slug can share a new public slug", async () => {
    expect((await db.query("SELECT id, status, name FROM public.programs ORDER BY id")).rows).toEqual(programsBefore);
    const privateRows = (await db.query<{ slug: string; created_by: string }>("SELECT slug, created_by FROM public.exercises WHERE NOT is_public ORDER BY slug, created_by")).rows;
    expect(privateRows).toEqual([
      { slug: "goblet-squat", created_by: alice },
      { slug: "goblet-squat", created_by: ben },
      { slug: "my-own-drill", created_by: alice },
    ]);
    // The private translation was not overwritten and the public one exists next to it
    expect(await n("SELECT count(*) AS n FROM public.exercise_translations t JOIN public.exercises e ON e.id = t.exercise_id WHERE e.created_by = $1 AND t.name = 'Goblet de Alicia'", [alice])).toBe(1);
    expect(await n("SELECT count(*) AS n FROM public.exercises WHERE slug = 'goblet-squat'")).toBe(3);
    expect(await n("SELECT count(*) AS n FROM public.exercises WHERE slug = 'goblet-squat' AND is_public")).toBe(1);
  });

  it("is idempotent: running it again changes nothing", async () => {
    const snapshot = async () => (await db.query("SELECT e.slug, e.category, e.is_public, t.locale, t.name, t.description FROM public.exercises e LEFT JOIN public.exercise_translations t ON t.exercise_id = e.id ORDER BY e.is_public, e.slug, e.created_by NULLS FIRST, t.locale")).rows;
    const before = await snapshot();
    const ids = (await db.query("SELECT id FROM public.exercises ORDER BY id")).rows;
    await db.exec(sql);
    expect(await snapshot()).toEqual(before);
    expect((await db.query("SELECT id FROM public.exercises ORDER BY id")).rows).toEqual(ids);
  });

  it("completes a public exercise that lost a translation without overwriting the one that exists", async () => {
    await db.exec("UPDATE public.exercise_translations SET name = 'Edited by an admin' WHERE locale = 'en' AND exercise_id = (SELECT id FROM public.exercises WHERE slug = 'push-up' AND is_public)");
    await db.exec("DELETE FROM public.exercise_translations WHERE locale = 'es' AND exercise_id = (SELECT id FROM public.exercises WHERE slug = 'push-up' AND is_public)");
    await db.exec(sql);
    const rows = (await db.query<{ locale: string; name: string }>("SELECT locale, name FROM public.exercise_translations t JOIN public.exercises e ON e.id = t.exercise_id WHERE e.slug = 'push-up' AND e.is_public ORDER BY t.name")).rows;
    expect(rows).toEqual([{ locale: "en", name: "Edited by an admin" }, { locale: "es", name: "Flexión de brazos" }]);
    await db.exec("UPDATE public.exercise_translations SET name = 'Push-up' WHERE locale = 'en' AND exercise_id = (SELECT id FROM public.exercises WHERE slug = 'push-up' AND is_public)");
  });

  it("keeps RLS: every signed in person reads them, nobody but an admin writes them", async () => {
    for (const person of [alice, ben]) {
      const visible = await asUser(db, person, () => db.query("SELECT slug FROM public.exercises WHERE is_public"));
      expect(visible.rows).toHaveLength(44 + newExercises.length);
      const names = await asUser(db, person, () => db.query("SELECT 1 FROM public.exercise_translations t JOIN public.exercises e ON e.id = t.exercise_id WHERE e.is_public"));
      expect(names.rows).toHaveLength(2 * (44 + newExercises.length));
    }
    // A person sees a private exercise of their own, not the one of another person
    const aliceSees = await asUser(db, alice, () => db.query("SELECT created_by FROM public.exercises WHERE slug = 'goblet-squat' AND NOT is_public"));
    expect(aliceSees.rows).toEqual([{ created_by: alice }]);

    const anonymous = await asUser(db, null, () => db.query("SELECT slug FROM public.exercises").catch(() => ({ rows: [] })), "anon");
    expect(anonymous.rows).toHaveLength(0);

    const slug = newExercises[0]!.slug;
    const update = await asUser(db, alice, () => db.query("UPDATE public.exercises SET equipment = 'hacked' WHERE slug = $1 AND is_public RETURNING id", [slug]));
    expect(update.rows).toHaveLength(0);
    const del = await asUser(db, alice, () => db.query("DELETE FROM public.exercises WHERE slug = $1 AND is_public RETURNING id", [slug]));
    expect(del.rows).toHaveLength(0);
    const rename = await asUser(db, alice, () => db.query("UPDATE public.exercise_translations SET name = 'x' WHERE exercise_id = (SELECT id FROM public.exercises WHERE slug = $1 AND is_public) RETURNING exercise_id", [slug]));
    expect(rename.rows).toHaveLength(0);
    await expect(
      asUser(db, alice, () => db.query("INSERT INTO public.exercises (slug, category, is_public) VALUES ('sneaky-public', 'core', true)")),
    ).rejects.toThrow();
    expect(await n("SELECT count(*) AS n FROM public.exercises WHERE slug = $1 AND equipment = 'hacked'", [slug])).toBe(0);

    // The admin still can, as before
    const admin = await asUser(db, root, () => db.query("UPDATE public.exercises SET equipment = equipment WHERE slug = $1 AND is_public RETURNING id", [slug]));
    expect(admin.rows).toHaveLength(1);
  });

  it("does not shadow a name of the old library: no two public exercises answer to the same name or slug", async () => {
    const rows = await db.query<{ id: string; slug: string; names: string[] }>(
      `SELECT e.id, e.slug, array_agg(t.name) AS names FROM public.exercises e
         JOIN public.exercise_translations t ON t.exercise_id = e.id WHERE e.is_public GROUP BY e.id, e.slug`,
    );
    const owners = new Map<string, Set<string>>();
    for (const row of rows.rows) for (const key of [normalizeName(row.slug), ...row.names.map(normalizeName)]) owners.set(key, (owners.get(key) ?? new Set()).add(row.slug));
    expect([...owners].filter(([, slugs]) => slugs.size > 1).map(([key, slugs]) => `${key}: ${[...slugs].join(", ")}`)).toEqual([]);
  });

  it("keeps the importer matching names to the old public exercises", async () => {
    const catalogRows = await asUser(db, alice, () =>
      db.query<{ id: string; slug: string; own: boolean; names: string[] }>(
        `SELECT e.id, e.slug, (e.created_by IS NOT NULL) AS own, coalesce(array_agg(t.name) FILTER (WHERE t.name IS NOT NULL), '{}') AS names
           FROM public.exercises e LEFT JOIN public.exercise_translations t ON t.exercise_id = e.id GROUP BY e.id`,
      ),
    );
    const catalog: CatalogExercise[] = catalogRows.rows;
    const idOf = (slug: string) => catalog.find((c) => c.slug === slug && !c.own)!.id;
    const ref = (label: string): ExerciseRef => ({ key: `name:${normalizeName(label)}`, label, slug: null, category: "strength", lines: 1, usesPercent: false });
    const expectations: [string, string][] = [
      ["Face pull", "face-pull"],
      ["Plancha lateral", "side-plank"],
      ["Press militar", "overhead-press"],
      ["Remo con barra", "barbell-row"],
      ["Peso muerto rumano", "romanian-deadlift"],
      ["Dominada", "pull-up"],
      ["Sprint de 30 m", "sprint-30m"],
      ["Box jump", "box-jump"],
    ];
    const { matched, unknown } = matchExercises(expectations.map(([label]) => ref(label)), catalog);
    expect(unknown).toEqual([]);
    for (const [label, slug] of expectations) expect(matched.get(`name:${normalizeName(label)}`), label).toBe(idOf(slug));
    // And a name of a new exercise now matches the new public one instead of asking to create it
    const goblet = matchExercises([ref("Sentadilla goblet")], catalog);
    expect(goblet.matched.get("name:sentadilla goblet")).toBe(idOf("goblet-squat"));
  });
});
