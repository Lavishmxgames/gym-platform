import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import type { CatalogExercise, Decisions } from "@gym/shared";
import { exerciseRefs, matchExercises, parseRoutineText, prepareImport } from "@gym/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { combinedLines } from "./catalog/exercises-2026-11";
import { asUser, createTestDb } from "./testing/pglite";

// Import a routine with supersets from a file, all the way to the database (issue 146, ADR 0022): the JSON and the markdown of
// the fictional fixture write the same groups, the generic combined lines of the catalog become groups of catalog exercises,
// and a file with a broken group never reaches the database.

const docs = join(import.meta.dirname, "..", "..", "..", "docs", "examples");
const fixtureJson = readFileSync(join(docs, "routine-import.example.json"), "utf8");
const fixtureMd = readFileSync(join(docs, "routine-import.example.md"), "utf8");
const ana = "00000000-0000-4000-d146-0000000000a1";
const ben = "00000000-0000-4000-d146-0000000000b2";

let db: PGlite;

async function catalogOf(userId: string): Promise<CatalogExercise[]> {
  const rows = await asUser(db, userId, () =>
    db.query<{ id: string; slug: string; own: boolean; names: string[] }>(
      `SELECT e.id, e.slug, (e.created_by IS NOT NULL) AS own,
              coalesce(array_agg(t.name) FILTER (WHERE t.name IS NOT NULL), '{}') AS names
         FROM public.exercises e LEFT JOIN public.exercise_translations t ON t.exercise_id = e.id
        GROUP BY e.id`,
    ),
  );
  return rows.rows;
}

/** Parses, creates every unknown exercise as the person's own, and calls create_program like the server action does */
async function importAs(userId: string, text: string) {
  const catalog = await catalogOf(userId);
  const parsed = parseRoutineText(text, "en");
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  const { unknown } = matchExercises(exerciseRefs(parsed.doc), catalog);
  const decisions: Decisions = Object.fromEntries(unknown.map((entry) => [entry.key, { action: "create" as const }]));
  const prepared = prepareImport(text, "en", catalog, decisions);
  if (!prepared.ok) throw new Error(JSON.stringify(prepared));
  const created = await asUser(db, userId, () => db.query<{ id: string }>("SELECT public.create_program($1, NULL, $2::jsonb) AS id", [prepared.name, JSON.stringify(prepared.payload)]));
  return created.rows[0]!.id;
}

type Row = { week_number: number; label: string; position: number; group_label: string | null; group_position: number | null; group_rounds: number | null; group_rest_seconds: number | null; sets: number | null; rest_seconds: number | null };
const finisherOf = async (program: string) =>
  (
    await db.query<Row>(
      `SELECT k.week_number, s.label, e.position, e.group_label, e.group_position, e.group_rounds, e.group_rest_seconds, e.sets, e.rest_seconds
         FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id JOIN public.workouts w ON w.id = s.workout_id
         JOIN public.program_weeks k ON k.id = w.program_week_id
        WHERE k.program_id = $1 AND s.label = 'Finisher, 12 min' ORDER BY k.week_number, e.position`,
      [program],
    )
  ).rows;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${ana}', 'a@x.test'), ('${ben}', 'b@x.test')`);
});

afterAll(async () => {
  await db.close();
});

describe("the fictional fixture with supersets, imported from JSON and from markdown", () => {
  let fromJson = "";
  let fromMd = "";

  beforeAll(async () => {
    fromJson = await importAs(ana, fixtureJson);
    fromMd = await importAs(ana, fixtureMd);
  }, 120_000);

  it("writes the same groups from both formats: A1 A2 with 3 rounds and a rest of 60, B1 B2 B3 with 2 rounds and no rest", async () => {
    const json = await finisherOf(fromJson);
    const md = await finisherOf(fromMd);
    expect(json.length).toBeGreaterThan(0);
    expect(json).toEqual(md);
    const week1 = json.filter((row) => row.week_number === 1);
    expect(week1.map((row) => [row.group_label, row.group_position, row.group_rounds, row.group_rest_seconds, row.sets, row.rest_seconds])).toEqual([
      ["A", 1, 3, 60, 3, null],
      ["A", 2, 3, 60, 3, null],
      ["B", 1, 2, null, null, null],
      ["B", 2, 2, null, null, null],
      ["B", 3, 2, null, null, null],
    ]);
    // Friday is done in 10 of the 13 weeks, the same weeks in both
    expect(new Set(json.map((row) => row.week_number)).size).toBeGreaterThan(1);
  });

  it("leaves the lines of the rest of the program without a group, with their own rest as before", async () => {
    const rows = await db.query<{ n: number; with_group: number; with_rest: number }>(
      `SELECT count(*)::int AS n, count(e.group_label)::int AS with_group, count(e.rest_seconds)::int AS with_rest
         FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id JOIN public.workouts w ON w.id = s.workout_id
         JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1`,
      [fromMd],
    );
    const weeksOfFriday = (await finisherOf(fromMd)).filter((row) => row.group_label === "A" && row.group_position === 1).length;
    expect(rows.rows[0]!.with_group).toBe(weeksOfFriday * 5);
    expect(rows.rows[0]!.with_rest).toBeGreaterThan(0);
  });

  it("keeps every group consecutive in the section of every week (the database would have refused it otherwise)", async () => {
    const broken = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.workout_exercises g
        WHERE g.group_label IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.workout_exercises o WHERE o.section_id = g.section_id AND o.group_label IS DISTINCT FROM g.group_label
            AND o.position > (SELECT min(x.position) FROM public.workout_exercises x WHERE x.section_id = g.section_id AND x.group_label = g.group_label)
            AND o.position < (SELECT max(x.position) FROM public.workout_exercises x WHERE x.section_id = g.section_id AND x.group_label = g.group_label))`,
    );
    expect(broken.rows[0]!.n).toBe(0);
  });
});

describe("the generic combined lines of the catalog, written as groups", () => {
  it("imports each line that joins catalog exercises as one group, matched to the catalog by slug", async () => {
    const joined = combinedLines.filter((entry) => entry.slugs.length >= 2);
    expect(joined.length).toBeGreaterThan(0);
    for (const entry of joined) {
      const text = `# ${entry.joinedBy} group\n\nweeks: 1\n\n## Monday: Test\n\n### Block\n\nkind: strength\n\n* group: A | rounds: 2 | rest: 45 s\n${entry.slugs.map((slug) => `* \`${slug}\` | text: 1 min | group: A`).join("\n")}\n`;
      const program = await importAs(ben, text);
      const rows = await db.query<{ slug: string; group_label: string; group_position: number; group_rounds: number; group_rest_seconds: number }>(
        `SELECT x.slug, e.group_label, e.group_position, e.group_rounds, e.group_rest_seconds
           FROM public.workout_exercises e JOIN public.exercises x ON x.id = e.exercise_id JOIN public.workout_sections s ON s.id = e.section_id
           JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id
          WHERE k.program_id = $1 ORDER BY e.position`,
        [program],
      );
      expect(rows.rows.map((row) => row.slug), entry.line).toEqual(entry.slugs);
      expect(rows.rows.map((row) => [row.group_label, row.group_position, row.group_rounds, row.group_rest_seconds]), entry.line).toEqual(entry.slugs.map((_, i) => ["A", i + 1, 2, 45]));
      await db.query("DELETE FROM public.programs WHERE id = $1", [program]);
    }
  });
});

describe("a file with a broken group", () => {
  it("is refused by the reader before anything is sent, with the line, and writes nothing", async () => {
    const before = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.programs")).rows[0]!.n;
    const text = "# Broken\n\nweeks: 1\n\n## Monday: Test\n\n### Block\n\nkind: strength\n\n* group: A | rounds: 3\n* Row | 3 x 8 | group: A\n";
    const outcome = parseRoutineText(text, "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]).toMatchObject({ line: 11, message: expect.stringContaining("needs at least two exercises") as unknown });
    expect((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.programs")).rows[0]!.n).toBe(before);
  });
});
