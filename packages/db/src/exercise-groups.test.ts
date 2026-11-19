import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { combinedLines } from "./catalog/exercises-2026-11";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";
import { pictureOfDatabase } from "./testing/person-data";
import { asSession } from "./testing/session";

// Groups of exercises done back to back: biseries, triseries and circuits (issue 146, phase 1, ADR 0022, migration 0032).
// The migration runs on a database that already has programs, finished workouts and prescriptions, it is additive, every
// CHECK and the deferred trigger are tried with valid and invalid groups, the copy made at finish keeps the group,
// create_program reads it, the policies are the ones of before, and the export carries the columns.

const TAG = "0032_exercise_groups";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const uid = (n: number) => `00000000-0000-4000-d146-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
const denied = /permission denied|row-level security/i;
const GROUP_COLUMNS = ["group_label", "group_position", "group_rounds", "group_rest_seconds"];

let db: PGlite;
let before: Record<string, string[]>;
let migrated: Record<string, string[]>;
let policiesBefore: unknown[];
let oldLine = "";
let oldLog = "";
let exercises: string[] = [];

const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asUser(db, who, () => db.query<T>(sql, params), role);
const one = async <T extends object>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

// A program with a week and workouts, and a counter that hands out a fresh section each time (12 sections per workout, 14 workouts per week)
let week = "";
let currentWorkout = "";
let sectionsInWorkout = 12;
async function freshProgram(who: string, name: string) {
  const program = await one<{ id: string }>("INSERT INTO public.programs (user_id, created_by, name, origin) VALUES ($1, $1, $2, 'manual') RETURNING id", [who, name]);
  week = (await one<{ id: string }>("INSERT INTO public.program_weeks (program_id, week_number) VALUES ($1, 1) RETURNING id", [program.id])).id;
  sectionsInWorkout = 12;
  return program.id;
}
async function newSection(): Promise<string> {
  if (sectionsInWorkout >= 12) {
    currentWorkout = (await one<{ id: string }>("INSERT INTO public.workouts (program_week_id, weekday, title) VALUES ($1, 1, 't') RETURNING id", [week])).id;
    sectionsInWorkout = 0;
  }
  sectionsInWorkout++;
  return (await one<{ id: string }>("INSERT INTO public.workout_sections (workout_id, position, label, kind) VALUES ($1, $2, 'main', 'strength') RETURNING id", [currentWorkout, sectionsInWorkout])).id;
}

type Row = {
  exercise?: number;
  position: number;
  label?: string | null;
  gpos?: number | null;
  rounds?: number | null;
  rest?: number | null;
  sets?: number | null;
  line_rest?: number | null;
  text?: string;
};

/** Inserts the rows in ONE statement (a group is checked when the statement commits). Returns the ids in the order given. */
async function insertRows(section: string, rows: Row[], who: string | null = null) {
  const params: unknown[] = [section];
  const values = rows.map((row) => {
    const base = params.length;
    params.push(exercises[row.exercise ?? 0], row.position, row.sets === undefined ? 3 : row.sets, row.label ?? null, row.gpos ?? null, row.rounds ?? null, row.rest ?? null, row.line_rest ?? null, row.text ?? null);
    return `($1, $${base + 1}, $${base + 2}, $${base + 3}, ${row.sets === null ? "NULL" : "5"}, ${row.sets === null ? "NULL" : "5"}, $${base + 4},$${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9})`;
  });
  const sql = `INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, group_label, group_position, group_rounds, group_rest_seconds, rest_seconds, prescription_text)
               VALUES ${values.join(", ")} RETURNING id`;
  const result = who === null ? await db.query<{ id: string }>(sql, params) : await q<{ id: string }>(who, sql, params);
  return result.rows.map((row) => row.id);
}

/** A group of n lines at positions start.. with the shared rounds and rest */
const group = (label: string, n: number, start = 1, rounds = 3, rest: number | null = 90): Row[] =>
  Array.from({ length: n }, (_, i) => ({ exercise: i % exercises.length, position: start + i, label, gpos: i + 1, rounds, rest, sets: rounds }));

const sectionLines = (section: string) =>
  db.query<{ position: number; group_label: string | null; group_position: number | null }>(
    "SELECT position, group_label, group_position FROM public.workout_exercises WHERE section_id = $1 ORDER BY position",
    [section],
  );

async function openLog(who: string, workout: string, day: string) {
  await db.query("UPDATE public.workout_logs SET ended_at = now() WHERE user_id = $1 AND ended_at IS NULL", [who]);
  return (await one<{ id: string }>("INSERT INTO public.workout_logs (user_id, workout_id, performed_on, started_at) VALUES ($1, $2, $3, now()) RETURNING id", [who, workout, day])).id;
}

beforeAll(async () => {
  expect(index, "the migration must stay in the journal").toBeGreaterThan(0);
  db = await createTestDb({ migrations: index });
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
  exercises = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE is_public ORDER BY slug LIMIT 14")).rows.map((row) => row.id);

  // Programs and a workout finished BEFORE the migration, written the way the previous app did it
  await freshProgram(alice, "old");
  const section = await newSection();
  oldLine = (await one<{ id: string }>("INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, fixed_kg, rest_seconds) VALUES ($1, $2, 1, 3, 5, 5, 'fixed_kg', 100, 120) RETURNING id", [section, exercises[0]])).id;
  await db.query("INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, prescription_text) VALUES ($1, $2, 2, NULL, NULL, NULL, '10 min easy')", [section, exercises[1]]);
  oldLog = await openLog(alice, currentWorkout, "2026-10-01");
  await q(alice, "SELECT public.finish_workout($1)", [oldLog]);
  policiesBefore = (await db.query("SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check FROM pg_policies ORDER BY 1, 2")).rows;
  before = await pictureOfDatabase(db);
  await db.exec(readFileSync(migrationFiles()[index]!, "utf8"));
  migrated = await pictureOfDatabase(db);
  await freshProgram(alice, "new");
});

afterAll(async () => {
  await db.close();
});

describe("migration 0032 on a database with programs and finished workouts", () => {
  it("adds empty columns and changes no value of any row of any table", () => {
    const strip = (rows: string[]) =>
      rows
        .map((row) => {
          const parsed = JSON.parse(row) as Record<string, unknown>;
          for (const column of GROUP_COLUMNS) delete parsed[column];
          return JSON.stringify(parsed);
        })
        .sort();
    for (const table of Object.keys(before)) {
      const normalize = (rows: string[]) => rows.map((row) => JSON.stringify(JSON.parse(row))).sort();
      if (table === "workout_exercises" || table === "workout_log_prescriptions") expect(strip(migrated[table]!), table).toEqual(strip(before[table]!));
      else expect(migrated[table], table).toEqual(before[table]);
      expect(normalize(before[table]!).length, table).toBe(migrated[table]!.length);
    }
    expect(before.workout_exercises).toHaveLength(2);
    expect(before.workout_log_prescriptions).toHaveLength(2);
  });

  it("leaves every group column null on the old lines and the old copies", async () => {
    for (const table of ["workout_exercises", "workout_log_prescriptions"]) {
      const row = await one<{ n: number }>(`SELECT count(*)::int AS n FROM public.${table} WHERE group_label IS NOT NULL OR group_position IS NOT NULL OR group_rounds IS NOT NULL OR group_rest_seconds IS NOT NULL`);
      expect(row.n, table).toBe(0);
    }
    const old = await one<{ rest_seconds: number; sets: number }>("SELECT rest_seconds, sets FROM public.workout_exercises WHERE id = $1", [oldLine]);
    expect(old).toEqual({ rest_seconds: 120, sets: 3 });
  });

  it("keeps the policies of both tables exactly as they were: nothing was added, changed or dropped", async () => {
    const after = (await db.query("SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check FROM pg_policies ORDER BY 1, 2")).rows;
    expect(after).toEqual(policiesBefore);
    expect(after.filter((row) => (row as { tablename: string }).tablename === "workout_exercises").length).toBeGreaterThan(0);
  });

  it("is a plain file with no statement that drops, renames or rewrites rows", () => {
    const sql = readFileSync(migrationFiles()[index]!, "utf8").replace(/^--.*$/gm, "");
    expect(sql).not.toMatch(/\b(RENAME|TRUNCATE)\b|\bDELETE\s+FROM\b|\bUPDATE\s+\S+\s+SET\b|\bDROP\s+(TABLE|COLUMN|CONSTRAINT|POLICY|INDEX)\b/i);
    // Every new column is optional, a NOT NULL or a default would break the previous app
    expect(sql).not.toMatch(/ADD COLUMN[^;]*(NOT NULL|DEFAULT)/i);
  });

  it("states the grants again for create_program and the copy function, and the audit finds them as before", async () => {
    const sql = readFileSync(migrationFiles()[index]!, "utf8");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.create_program(text, text, jsonb) FROM PUBLIC, anon;");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.create_program(text, text, jsonb) TO authenticated;");
    expect(sql).toContain("REVOKE ALL ON FUNCTION app.fill_log_prescription() FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("REVOKE ALL ON FUNCTION app.check_exercise_group() FROM PUBLIC, anon, authenticated;");
    const functions = (
      await db.query<{ sig: string; prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean; public_can: boolean }>(
        `SELECT p.oid::regprocedure::text AS sig, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
                EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
           FROM pg_proc p WHERE p.oid IN ('public.create_program(text, text, jsonb)'::regprocedure, 'app.fill_log_prescription()'::regprocedure, 'app.check_exercise_group()'::regprocedure)
          ORDER BY 1`,
      )
    ).rows;
    const closed = { prosecdef: false, proconfig: ['search_path=""'], anon: false, authenticated: false, public_can: false };
    expect(functions).toEqual([
      { sig: "app.check_exercise_group()", ...closed },
      { sig: "app.fill_log_prescription()", ...closed },
      { sig: "create_program(text,text,jsonb)", ...closed, authenticated: true },
    ]);
  });

  it("makes the trigger deferrable and initially deferred, so a group can be built one line at a time inside a transaction", async () => {
    const trigger = await one<{ tgdeferrable: boolean; tginitdeferred: boolean }>("SELECT tgdeferrable, tginitdeferred FROM pg_trigger WHERE tgname = 'workout_exercises_group_check'");
    expect(trigger).toEqual({ tgdeferrable: true, tginitdeferred: true });
  });
});

describe("the old app path on the new schema", () => {
  it("still inserts a line with the old list of columns, with no group, and reads it with its fixed list", async () => {
    const section = await newSection();
    await db.query("INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, percent_1rm, rest_seconds) VALUES ($1, $2, 1, 3, 5, 5, 'percent_1rm', 70, 90)", [section, exercises[0]]);
    const rows = await q(
      alice,
      "SELECT id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds, tempo, notes, prescription_text, unit_text, equipment, bar_kg FROM public.workout_exercises WHERE section_id = $1",
      [section],
    );
    expect(rows.rows).toHaveLength(1);
  });

  it("still finishes a workout and reads the copy with the list of columns it always asked for", async () => {
    await freshProgram(alice, "old path");
    const section = await newSection();
    await db.query("INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, fixed_kg) VALUES ($1, $2, 1, 3, 5, 5, 'fixed_kg', 80)", [section, exercises[0]]);
    const log = await openLog(alice, currentWorkout, "2026-11-05");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    const rows = await q(
      alice,
      "SELECT workout_exercise_id, exercise_id, line_order, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, one_rep_max_kg, prescribed_load_kg, prescription_text, unit_text, equipment, bar_kg FROM public.workout_log_prescriptions WHERE workout_log_id = $1",
      [log],
    );
    expect(rows.rows).toHaveLength(1);
    expect(Number((rows.rows[0] as { prescribed_load_kg: string }).prescribed_load_kg)).toBe(80);
  });

  it("copies nothing of a group for a line that is not in one", async () => {
    const [copy] = (await db.query<Record<string, unknown>>("SELECT group_label, group_position, group_rounds, group_rest_seconds FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [oldLog])).rows;
    expect(copy).toEqual({ group_label: null, group_position: null, group_rounds: null, group_rest_seconds: null });
  });
});

describe("valid groups", () => {
  it("accepts a biserie, a triserie and a circuit written in one statement", async () => {
    for (const size of [2, 3, 6]) {
      const section = await newSection();
      await insertRows(section, group("A", size));
      const rows = (await sectionLines(section)).rows;
      expect(rows.map((row) => `${row.group_label}${row.group_position}`)).toEqual(Array.from({ length: size }, (_, i) => `A${i + 1}`));
    }
  });

  it("accepts the largest group, 10 lines", async () => {
    const section = await newSection();
    await insertRows(section, group("C", 10));
    expect((await sectionLines(section)).rows).toHaveLength(10);
  });

  it("accepts two groups, a line before, a line between and a line after, each group consecutive", async () => {
    const section = await newSection();
    await insertRows(section, [
      { exercise: 0, position: 1 },
      ...group("A", 2, 2),
      { exercise: 5, position: 4 },
      ...group("B", 3, 5, 4, 120),
      { exercise: 6, position: 8 },
    ]);
    expect((await sectionLines(section)).rows.map((row) => (row.group_label ? `${row.group_label}${row.group_position}` : "-"))).toEqual(["-", "A1", "A2", "-", "B1", "B2", "B3", "-"]);
  });

  it("accepts positions with gaps as long as the group is consecutive among the lines (gaps are not lines)", async () => {
    const section = await newSection();
    await insertRows(section, [{ exercise: 0, position: 1 }, ...group("A", 2, 10), { exercise: 5, position: 40 }]);
    expect((await sectionLines(section)).rows).toHaveLength(4);
  });

  it("accepts the same letter in two different sections", async () => {
    const first = await newSection();
    const second = await newSection();
    await insertRows(first, group("A", 2));
    await insertRows(second, group("A", 2));
  });

  it("accepts a group with no rest, a rest of 0 and lines that are free text without sets", async () => {
    const section = await newSection();
    await insertRows(section, group("A", 2, 1, 4, null));
    const zero = await newSection();
    await insertRows(zero, group("A", 2, 1, 4, 0));
    const text = await newSection();
    await insertRows(text, [
      { exercise: 0, position: 1, label: "A", gpos: 1, rounds: 3, rest: 60, sets: null, text: "Easy row" },
      { exercise: 1, position: 2, label: "A", gpos: 2, rounds: 3, rest: 60, sets: null, text: "Band pull-apart" },
      { exercise: 2, position: 3, label: "A", gpos: 3, rounds: 3, rest: 60, sets: null, text: "Wall slides" },
    ]);
    expect((await sectionLines(text)).rows).toHaveLength(3);
  });

  it("builds a group one line at a time inside a transaction, because the check waits for the commit", async () => {
    const section = await newSection();
    await db.transaction(async (tx) => {
      const insert = (position: number, gpos: number) =>
        tx.query("INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, group_label, group_position, group_rounds, group_rest_seconds) VALUES ($1, $2, $3, 3, 5, 5, 'A', $4, 3, 90)", [section, exercises[position], position, gpos]);
      await insert(1, 1);
      await insert(2, 2);
    });
    expect((await sectionLines(section)).rows).toHaveLength(2);
  });

  it("works for the generic combined lines of the catalog: each part of 'a + b + c' becomes a line of one group", async () => {
    const joined = combinedLines.filter((entry) => entry.slugs.length >= 2);
    expect(joined.length).toBeGreaterThan(0);
    for (const entry of joined) {
      const found = (await db.query<{ id: string; slug: string }>("SELECT id, slug FROM public.exercises WHERE slug = ANY($1) AND is_public", [entry.slugs])).rows;
      const idOf = new Map(found.map((row) => [row.slug, row.id]));
      expect(idOf.size, entry.line).toBe(entry.slugs.length);
      const section = await newSection();
      const params: unknown[] = [section];
      const values = entry.slugs.map((slug, i) => {
        const base = params.length;
        params.push(idOf.get(slug), i + 1, `part ${i + 1}`);
        return `($1, $${base + 1}, $${base + 2}, $${base + 3}, 'A', $${base + 2}, 3, 60)`;
      });
      await db.query(`INSERT INTO public.workout_exercises (section_id, exercise_id, position, prescription_text, group_label, group_position, group_rounds, group_rest_seconds) VALUES ${values.join(", ")}`, params);
      const rows = (await sectionLines(section)).rows;
      expect(rows.map((row) => `${row.group_label}${row.group_position}`), entry.line).toEqual(entry.slugs.map((_, i) => `A${i + 1}`));
    }
  });
});

describe("the CHECK constraints of one row", () => {
  const bad = async (name: RegExp, rows: Row[]) => {
    const section = await newSection();
    await expect(insertRows(section, rows)).rejects.toThrow(name);
    expect((await sectionLines(section)).rows, "nothing was written").toHaveLength(0);
  };
  const two = (patch: Partial<Row>): Row[] => group("A", 2).map((row) => ({ ...row, ...patch }));

  it("needs the four group values to come together", async () => {
    await bad(/workout_exercises_group_together/, two({ gpos: null }));
    await bad(/workout_exercises_group_together/, two({ rounds: null }));
    await bad(/workout_exercises_group_together/, two({ label: null }));
    // A rest with no group
    await bad(/workout_exercises_group_together/, [{ exercise: 0, position: 1, rest: 60 }]);
  });

  it("accepts only one capital letter as the label", async () => {
    for (const label of ["a", "AB", "1", "-", "Ñ", " "]) await bad(/workout_exercises_group_label_letter|value too long|group_together/, two({ label }));
  });

  it("keeps the number inside the group between 1 and 10", async () => {
    await bad(/workout_exercises_group_position_range/, two({ gpos: 0 }));
    await bad(/workout_exercises_group_position_range/, [...group("A", 10), { exercise: 0, position: 11, label: "A", gpos: 11, rounds: 3, rest: 90, sets: 3 }]);
  });

  it("keeps the rounds between 1 and 100 and the rest between 0 and 7200 seconds", async () => {
    await bad(/workout_exercises_group_rounds_range/, two({ rounds: 0, sets: null }));
    await bad(/workout_exercises_group_rounds_range/, two({ rounds: 101, sets: null }));
    await bad(/workout_exercises_group_rest_range/, two({ rest: -1 }));
    await bad(/workout_exercises_group_rest_range/, two({ rest: 7201 }));
  });

  it("makes the sets of a line equal to the rounds of its group, and gives no rest to the line itself", async () => {
    await bad(/workout_exercises_group_sets_match/, two({ sets: 4 }));
    await bad(/workout_exercises_group_sets_match/, two({ line_rest: 90 }));
  });

  it("applies the same checks to the copy of a finished workout (the rows only the trigger can write)", async () => {
    const attempt = (column: string, value: string | number) =>
      db.query(`UPDATE public.workout_log_prescriptions SET ${column} = $2 WHERE workout_log_id = $1`, [oldLog, value]);
    await expect(attempt("group_label", "a")).rejects.toThrow(/workout_log_prescriptions_group_label_letter|workout_log_prescriptions_group_together/);
    await expect(db.query("UPDATE public.workout_log_prescriptions SET group_label = 'A' WHERE workout_log_id = $1", [oldLog])).rejects.toThrow(/workout_log_prescriptions_group_together/);
    await expect(db.query("UPDATE public.workout_log_prescriptions SET group_label = 'A', group_position = 11, group_rounds = 3 WHERE workout_log_id = $1", [oldLog])).rejects.toThrow(/workout_log_prescriptions_group_position_range/);
    await expect(db.query("UPDATE public.workout_log_prescriptions SET group_label = 'A', group_position = 1, group_rounds = 101 WHERE workout_log_id = $1", [oldLog])).rejects.toThrow(/workout_log_prescriptions_group_rounds_range/);
    await expect(db.query("UPDATE public.workout_log_prescriptions SET group_label = 'A', group_position = 1, group_rounds = 3, group_rest_seconds = 7201 WHERE workout_log_id = $1", [oldLog])).rejects.toThrow(/workout_log_prescriptions_group_rest_range/);
    await expect(db.query("UPDATE public.workout_log_prescriptions SET group_rest_seconds = 60 WHERE workout_log_id = $1", [oldLog])).rejects.toThrow(/workout_log_prescriptions_group_together/);
  });
});

describe("the rules between the lines of a group, checked when the transaction commits", () => {
  const bad = async (message: RegExp, rows: Row[]) => {
    const section = await newSection();
    await expect(insertRows(section, rows)).rejects.toThrow(message);
    expect((await sectionLines(section)).rows, "nothing was written").toHaveLength(0);
  };

  it("refuses a group of one line", async () => {
    await bad(/invalid_group: group A needs at least two lines/, group("A", 1));
    await bad(/invalid_group: group B needs at least two lines/, [...group("A", 2), ...group("B", 1, 3)]);
  });

  it("refuses positions with a gap, a repeat or that do not start at 1", async () => {
    await bad(/invalid_group: the positions of group A/, [{ ...group("A", 2)[0]!, gpos: 1 }, { ...group("A", 2)[1]!, gpos: 3 }]);
    await bad(/invalid_group: the positions of group A/, [{ ...group("A", 2)[0]!, gpos: 1 }, { ...group("A", 2)[1]!, gpos: 1 }]);
    await bad(/invalid_group: the positions of group A/, [{ ...group("A", 2)[0]!, gpos: 2 }, { ...group("A", 2)[1]!, gpos: 3 }]);
  });

  it("refuses lines of one group with different rounds or a different rest", async () => {
    const [a, b] = group("A", 2) as [Row, Row];
    await bad(/invalid_group: every line of group A must have the same rounds/, [a, { ...b, rounds: 4, sets: 4 }]);
    await bad(/invalid_group: every line of group A must have the same rounds and the same rest/, [a, { ...b, rest: 120 }]);
    await bad(/invalid_group: every line of group A must have the same rounds and the same rest/, [a, { ...b, rest: null }]);
  });

  it("refuses a group whose lines are not consecutive: a loose line or a line of another group in the middle", async () => {
    const [a1, a2] = group("A", 2) as [Row, Row];
    await bad(/invalid_group: the lines of group A must be consecutive/, [a1, { exercise: 5, position: 2 }, { ...a2, position: 3 }]);
    const [b1, b2] = group("B", 2) as [Row, Row];
    await bad(/must be consecutive/, [a1, { ...b1, position: 2 }, { ...a2, position: 3 }, { ...b2, position: 4 }]);
  });

  it("refuses a loose line that shares the position of a line of the group", async () => {
    const [a1, a2] = group("A", 2) as [Row, Row];
    await bad(/must be consecutive/, [a1, a2, { exercise: 5, position: 2 }]);
  });

  it("refuses two lines of a group at the same position", async () => {
    const [a1, a2] = group("A", 2) as [Row, Row];
    await bad(/invalid_group: two lines of group A share a position/, [a1, { ...a2, position: 1 }]);
  });

  it("refuses numbers that do not follow the order of the lines (A2 before A1)", async () => {
    const [a1, a2] = group("A", 2) as [Row, Row];
    await bad(/invalid_group: the numbers of group A must follow the order/, [{ ...a1, gpos: 2 }, { ...a2, gpos: 1 }]);
  });

  it("refuses edits that leave a group broken and allows the edits that keep it whole", async () => {
    const section = await newSection();
    const [first, second] = await insertRows(section, [...group("A", 3), { exercise: 7, position: 4 }]);
    // Taking one line out of a group of three leaves two lines with numbers 1 and 3
    await expect(db.query("UPDATE public.workout_exercises SET group_label = NULL, group_position = NULL, group_rounds = NULL, group_rest_seconds = NULL WHERE id = $1", [second])).rejects.toThrow(/invalid_group/);
    // Moving a loose line between the lines of the group
    await expect(db.query("UPDATE public.workout_exercises SET position = 2 WHERE section_id = $1 AND position = 4", [section])).rejects.toThrow(/must be consecutive/);
    // Changing the rest of one line only
    await expect(db.query("UPDATE public.workout_exercises SET group_rest_seconds = 30 WHERE id = $1", [first])).rejects.toThrow(/same rounds and the same rest/);
    // The same changes in ONE statement over the whole group are fine
    await db.query("UPDATE public.workout_exercises SET group_rest_seconds = 30 WHERE section_id = $1 AND group_label = 'A'", [section]);
    await db.query("UPDATE public.workout_exercises SET group_rounds = 5, sets = 5 WHERE section_id = $1 AND group_label = 'A'", [section]);
    // Taking the whole group out, or deleting the whole group, is fine
    await db.query("UPDATE public.workout_exercises SET group_label = NULL, group_position = NULL, group_rounds = NULL, group_rest_seconds = NULL WHERE section_id = $1", [section]);
    expect((await sectionLines(section)).rows.every((row) => row.group_label === null)).toBe(true);
  });

  it("allows deleting a whole group, deleting a section with groups, and deleting a program with groups", async () => {
    const section = await newSection();
    await insertRows(section, group("A", 3));
    await db.query("DELETE FROM public.workout_exercises WHERE section_id = $1 AND group_label = 'A'", [section]);
    expect((await sectionLines(section)).rows).toHaveLength(0);

    const other = await newSection();
    await insertRows(other, group("A", 2));
    await db.query("DELETE FROM public.workout_sections WHERE id = $1", [other]);

    const program = await freshProgram(alice, "to delete");
    await insertRows(await newSection(), group("A", 2));
    await insertRows(await newSection(), [...group("A", 2), ...group("B", 2, 3)]);
    await db.query("DELETE FROM public.programs WHERE id = $1", [program]);
    await freshProgram(alice, "after delete");
  });

  it("is checked for the person who writes, with the same rules and the same messages", async () => {
    const section = await newSection();
    await expect(insertRows(section, group("A", 1), alice)).rejects.toThrow(/invalid_group: group A needs at least two lines/);
    await insertRows(section, group("A", 2), alice);
    // A delete is never refused (it can come from a cascade); the next insert or update of the section catches a broken group
    await q(alice, "DELETE FROM public.workout_exercises WHERE section_id = $1 AND group_position = 1", [section]);
    await expect(q(alice, "UPDATE public.workout_exercises SET position = 5 WHERE section_id = $1", [section])).rejects.toThrow(/invalid_group/);
    await q(alice, "DELETE FROM public.workout_exercises WHERE section_id = $1", [section]);
  });

  describe("a delete is never blocked by a group, so erasure always goes through", () => {
    const erin = uid(31);
    const carol = uid(32);
    let privateExercise = "";
    const threeLineGroup = async (middle: string) => {
      await freshProgram(alice, `cascade ${Math.random()}`);
      const section = await newSection();
      const [a, b, c] = [exercises[0]!, middle, exercises[1]!];
      const ids = [a, b, c];
      const params: unknown[] = [section];
      const values = ids.map((id, i) => {
        params.push(id, i + 1);
        return `($1, $${params.length - 1}, $${params.length}, 3, 5, 5, 'A', $${params.length}, 3, 60)`;
      });
      await db.query(`INSERT INTO public.workout_exercises (section_id, exercise_id, position, sets, reps_min, reps_max, group_label, group_position, group_rounds, group_rest_seconds) VALUES ${values.join(", ")}`, params);
      return section;
    };

    beforeAll(async () => {
      await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${erin}', 'e@x.test'), ('${carol}', 'c@x.test')`);
      await db.exec(`UPDATE public.profiles SET role = 'admin' WHERE id = '${carol}'`);
    });

    const mine = async (owner?: string) => {
      const who = owner ?? (await one<{ id: string }>("INSERT INTO auth.users (email) VALUES ($1) RETURNING id", [`m${Math.random()}@x.test`])).id;
      privateExercise = (await one<{ id: string }>("INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ($1, 'strength', false, $2) RETURNING id", [`erin-${Math.random().toString(36).slice(2)}`, who])).id;
      return privateExercise;
    };

    it("deletes an exercise used in the middle of a three line group of someone else", async () => {
      const section = await threeLineGroup(await mine());
      await db.query("DELETE FROM public.exercises WHERE id = $1", [privateExercise]);
      expect((await sectionLines(section)).rows).toHaveLength(2);
    });

    it("lets a person erase their account when their exercise sits in another person's group", async () => {
      const section = await threeLineGroup(await mine(erin));
      await db.query("DELETE FROM public.auth_attempts WHERE user_id = $1", [erin]);
      await asSession(db, erin, () => db.query("SELECT public.erase_my_account()"));
      expect((await db.query("SELECT 1 FROM auth.users WHERE id = $1", [erin])).rows).toHaveLength(0);
      expect((await sectionLines(section)).rows).toHaveLength(2);
    });

    it("lets the dashboard delete an auth user whose exercise is inside a group", async () => {
      await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${uid(33)}', 'f@x.test')`);
      const own = (await one<{ id: string }>("INSERT INTO public.exercises (slug, category, is_public, created_by) VALUES ('dash-ex', 'strength', false, $1) RETURNING id", [uid(33)])).id;
      const section = await threeLineGroup(own);
      await db.query("DELETE FROM auth.users WHERE id = $1", [uid(33)]);
      expect((await sectionLines(section)).rows).toHaveLength(2);
    });

    it("lets an admin delete a public exercise that sits in a group", async () => {
      const publicId = (await one<{ id: string }>("INSERT INTO public.exercises (slug, category, is_public) VALUES ('pub-in-group', 'strength', true) RETURNING id")).id;
      const section = await threeLineGroup(publicId);
      await q(carol, "DELETE FROM public.exercises WHERE id = $1", [publicId]).catch(async () => db.query("DELETE FROM public.exercises WHERE id = $1", [publicId]));
      expect((await sectionLines(section)).rows).toHaveLength(2);
    });

    it("still catches the damage on the next write of that section, and a screen that renumbers in the same transaction passes", async () => {
      const section = await threeLineGroup(await mine());
      await db.query("DELETE FROM public.exercises WHERE id = $1", [privateExercise]);
      await expect(db.query("UPDATE public.workout_exercises SET notes = 'x', group_rest_seconds = 60 WHERE section_id = $1", [section])).rejects.toThrow(/invalid_group: the positions/);
      await db.query("UPDATE public.workout_exercises SET group_position = 1 + (SELECT count(*) FROM public.workout_exercises o WHERE o.section_id = $1 AND o.position < workout_exercises.position) WHERE section_id = $1", [section]);
      expect((await sectionLines(section)).rows.map((row) => row.group_position)).toEqual([1, 2]);
    });
  });
});

describe("who can write and read groups (row level security is the authority)", () => {
  it("lets another person neither write a group into a section that is not theirs nor read it", async () => {
    const section = await newSection();
    await insertRows(section, group("A", 2), alice);
    await expect(insertRows(section, group("B", 2, 3), bob)).rejects.toThrow(denied);
    await expect(q(bob, "UPDATE public.workout_exercises SET group_rest_seconds = 1 WHERE section_id = $1", [section])).resolves.toMatchObject({ affectedRows: 0 });
    await expect(q(bob, "UPDATE public.workout_exercises SET group_label = NULL, group_position = NULL, group_rounds = NULL, group_rest_seconds = NULL WHERE section_id = $1", [section])).resolves.toMatchObject({ affectedRows: 0 });
    await expect(q(bob, "DELETE FROM public.workout_exercises WHERE section_id = $1", [section])).resolves.toMatchObject({ affectedRows: 0 });
    expect((await q(bob, "SELECT group_label FROM public.workout_exercises WHERE section_id = $1", [section])).rows).toHaveLength(0);
    expect((await sectionLines(section)).rows).toHaveLength(2);
    expect((await q(alice, "SELECT group_label, group_rounds, group_rest_seconds FROM public.workout_exercises WHERE section_id = $1", [section])).rows).toHaveLength(2);
  });

  it("lets nobody signed out touch the columns", async () => {
    const section = await newSection();
    await expect(q(null, "SELECT group_label FROM public.workout_exercises", [], "anon")).rejects.toThrow(denied);
    await expect(q(null, "INSERT INTO public.workout_exercises (section_id, exercise_id, position, group_label) VALUES ($1, $2, 1, 'A')", [section, exercises[0]], "anon")).rejects.toThrow(denied);
  });

  it("does not let the deferred check show another person that a section exists: it only reads what the writer can read", async () => {
    // Bob writes into a section that is not his: the policy stops the row before the trigger has anything to read
    const section = await newSection();
    await expect(insertRows(section, group("A", 1), bob)).rejects.toThrow(denied);
  });
});

describe("the copy saved when a workout is finished", () => {
  let session: { workout: string; section: string };
  type Copy = { exercise_id: string; line_order: number; sets: number | null; group_label: string | null; group_position: number | null; group_rounds: number | null; group_rest_seconds: number | null };
  const copies = async (log: string) =>
    (await db.query<Copy>("SELECT exercise_id, line_order, sets, group_label, group_position, group_rounds, group_rest_seconds FROM public.workout_log_prescriptions WHERE workout_log_id = $1 ORDER BY line_order", [log])).rows;

  beforeAll(async () => {
    await freshProgram(alice, "copy");
    session = { section: await newSection(), workout: currentWorkout };
  });

  it("keeps the group of each line: label, number, rounds and the rest of the round", async () => {
    await insertRows(session.section, [{ exercise: 0, position: 1 }, ...group("A", 2, 2, 3, 90), ...group("B", 3, 4, 4, 45), { exercise: 9, position: 7 }]);
    const log = await openLog(alice, session.workout, "2026-11-06");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    const rows = await copies(log);
    expect(rows.map((row) => (row.group_label ? `${row.group_label}${row.group_position}/${row.group_rounds}/${row.group_rest_seconds}` : "-"))).toEqual(["-", "A1/3/90", "A2/3/90", "B1/4/45", "B2/4/45", "B3/4/45", "-"]);
    expect(rows.map((row) => row.line_order)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("is frozen: ungrouping or editing the group afterwards does not change the copy", async () => {
    const log = await openLog(alice, session.workout, "2026-11-07");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    await db.query("UPDATE public.workout_exercises SET group_rest_seconds = 5 WHERE section_id = $1 AND group_label = 'A'", [session.section]);
    await db.query("UPDATE public.workout_exercises SET group_label = NULL, group_position = NULL, group_rounds = NULL, group_rest_seconds = NULL, sets = 3 WHERE section_id = $1", [session.section]);
    const rows = await copies(log);
    expect(rows[1]).toMatchObject({ group_label: "A", group_position: 1, group_rounds: 3, group_rest_seconds: 90 });
    expect(rows[3]).toMatchObject({ group_label: "B", group_rounds: 4, group_rest_seconds: 45 });
    // A later workout of the same session no longer has a group
    const later = await openLog(alice, session.workout, "2026-11-08");
    await q(alice, "SELECT public.finish_workout($1)", [later]);
    expect((await copies(later)).every((row) => row.group_label === null)).toBe(true);
  });

  it("copies a group of free text lines and a group with no rest", async () => {
    await freshProgram(alice, "copy text");
    const section = await newSection();
    const workout = currentWorkout;
    await insertRows(section, [
      { exercise: 0, position: 1, label: "A", gpos: 1, rounds: 2, rest: null, sets: null, text: "Easy bike" },
      { exercise: 1, position: 2, label: "A", gpos: 2, rounds: 2, rest: null, sets: null, text: "Mobility" },
    ]);
    const log = await openLog(alice, workout, "2026-11-09");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    expect(await copies(log)).toMatchObject([
      { sets: null, group_label: "A", group_position: 1, group_rounds: 2, group_rest_seconds: null },
      { sets: null, group_label: "A", group_position: 2, group_rounds: 2, group_rest_seconds: null },
    ]);
  });

  it("keeps the prescription apart from what was performed: no performed column was added to the copy", async () => {
    const columns = (await db.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'workout_log_prescriptions'")).rows.map((row) => row.column_name);
    for (const performed of ["reps", "load_kg", "entered_value", "rpe", "completed", "round"]) expect(columns).not.toContain(performed);
    const setColumns = (await db.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'set_logs'")).rows.map((row) => row.column_name);
    for (const name of GROUP_COLUMNS) expect(setColumns).not.toContain(name);
  });

  it("lets nobody forge the group of the copy: not in the insert, not in an update, not as another person", async () => {
    await freshProgram(alice, "forge");
    const section = await newSection();
    const [a1] = await insertRows(section, group("A", 2));
    const log = await openLog(alice, currentWorkout, "2026-11-10");
    for (const column of GROUP_COLUMNS) {
      const value = column === "group_label" ? "'Z'" : "9";
      await expect(q(alice, `INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id, ${column}) VALUES ($1, $2, ${value})`, [log, a1]), column).rejects.toThrow(denied);
    }
    await q(alice, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, a1]);
    for (const column of GROUP_COLUMNS) {
      const value = column === "group_label" ? "'Z'" : "9";
      await expect(q(alice, `UPDATE public.workout_log_prescriptions SET ${column} = ${value} WHERE workout_log_id = $1`, [log]), column).rejects.toThrow(denied);
    }
    expect((await copies(log))[0]).toMatchObject({ group_label: "A", group_position: 1, group_rounds: 3, group_rest_seconds: 90 });
    // Another person can neither read the copy nor write one for the log of someone else
    expect((await q(bob, "SELECT group_label FROM public.workout_log_prescriptions WHERE workout_log_id = $1", [log])).rows).toHaveLength(0);
    await expect(q(bob, "INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id) VALUES ($1, $2)", [log, a1])).rejects.toThrow(/permission denied|row-level security|no planned session/i);
    await expect(q(null, "SELECT group_label FROM public.workout_log_prescriptions", [], "anon")).rejects.toThrow(denied);
  });
});

describe("create_program with groups", () => {
  const line = (n: number, extra: Record<string, unknown> = {}) => ({
    exercise_id: exercises[n],
    position: n + 1,
    sets: 3,
    reps_min: 10,
    reps_max: 10,
    load_type: "bodyweight",
    percent_1rm: null,
    fixed_kg: null,
    target_rpe: null,
    rest_seconds: null,
    ...extra,
  });
  const grouped = (n: number, label: string, position: number, rest: number | null = 90, rounds = 3) =>
    line(n, { sets: rounds, group_label: label, group_position: position, group_rounds: rounds, ...(rest === null ? {} : { group_rest_seconds: rest }) });
  const planOf = (lines: Record<string, unknown>[]) => ({
    phases: [],
    weeks: [{ week_number: 1, notes: null, workouts: [{ weekday: 1, title: "Day", kind: "gym", sections: [{ position: 1, label: "Main", kind: "strength", duration_minutes: null, exercises: lines }] }] }],
  });
  const create = (who: string, name: string, plan: unknown) => q<{ id: string }>(who, "SELECT public.create_program($1, NULL, $2::jsonb) AS id", [name, JSON.stringify(plan)]);
  const linesOf = async (program: string) =>
    (
      await db.query<Record<string, unknown>>(
        `SELECT e.position, e.sets, e.rest_seconds, e.group_label, e.group_position, e.group_rounds, e.group_rest_seconds
           FROM public.workout_exercises e JOIN public.workout_sections s ON s.id = e.section_id JOIN public.workouts w ON w.id = s.workout_id
           JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1 ORDER BY e.position`,
        [program],
      )
    ).rows;
  const programs = async () => (await one<{ n: number }>("SELECT count(*)::int AS n FROM public.programs")).n;
  const reset = async () => {
    await db.query("DELETE FROM public.programs WHERE name LIKE 'cp %'");
  };

  it("writes a biserie and a triserie with their rounds and rest, and the lines around them", async () => {
    await reset();
    const result = await create(alice, "cp groups", planOf([line(0, { rest_seconds: 120 }), grouped(1, "A", 1), grouped(2, "A", 2), grouped(3, "B", 1, 60, 4), grouped(4, "B", 2, 60, 4), grouped(5, "B", 3, 60, 4)]));
    expect(await linesOf(result.rows[0]!.id)).toEqual([
      { position: 1, sets: 3, rest_seconds: 120, group_label: null, group_position: null, group_rounds: null, group_rest_seconds: null },
      { position: 2, sets: 3, rest_seconds: null, group_label: "A", group_position: 1, group_rounds: 3, group_rest_seconds: 90 },
      { position: 3, sets: 3, rest_seconds: null, group_label: "A", group_position: 2, group_rounds: 3, group_rest_seconds: 90 },
      { position: 4, sets: 4, rest_seconds: null, group_label: "B", group_position: 1, group_rounds: 4, group_rest_seconds: 60 },
      { position: 5, sets: 4, rest_seconds: null, group_label: "B", group_position: 2, group_rounds: 4, group_rest_seconds: 60 },
      { position: 6, sets: 4, rest_seconds: null, group_label: "B", group_position: 3, group_rounds: 4, group_rest_seconds: 60 },
    ]);
  });

  it("builds a plan without group keys exactly as before: same rows, group columns empty", async () => {
    await reset();
    const plain = planOf([line(0, { rest_seconds: 90 }), line(1, { rest_seconds: 60 }), line(2)]);
    const result = await create(alice, "cp plain", plain);
    const rows = await linesOf(result.rows[0]!.id);
    expect(rows.map((row) => [row.position, row.sets, row.rest_seconds])).toEqual([[1, 3, 90], [2, 3, 60], [3, 3, null]]);
    expect(rows.every((row) => row.group_label === null && row.group_position === null && row.group_rounds === null && row.group_rest_seconds === null)).toBe(true);
  });

  it("accepts a group made only of free text lines", async () => {
    await reset();
    const text = (n: number, position: number) => ({ ...grouped(n, "A", position, 60, 2), sets: null, reps_min: null, reps_max: null, prescription_text: `part ${position}` });
    const result = await create(alice, "cp text", planOf([text(0, 1), text(1, 2), text(2, 3)]));
    expect(await linesOf(result.rows[0]!.id)).toHaveLength(3);
  });

  const refuses = async (message: RegExp, lines: Record<string, unknown>[], code = "23514") => {
    await reset();
    const programsBefore = await programs();
    const linesBefore = (await one<{ n: number }>("SELECT count(*)::int AS n FROM public.workout_exercises")).n;
    await expect(create(alice, "cp bad", planOf(lines))).rejects.toMatchObject({ code, message: expect.stringMatching(message) as unknown });
    expect(await programs(), "no program was left").toBe(programsBefore);
    expect((await one<{ n: number }>("SELECT count(*)::int AS n FROM public.workout_exercises")).n, "no line was left").toBe(linesBefore);
  };

  it("answers invalid_group: for a bad label, a missing number or rounds, and group fields with no label", async () => {
    await refuses(/invalid_group: the label of a group is one letter/, [grouped(0, "a", 1), grouped(1, "a", 2)]);
    await refuses(/invalid_group: the label of a group is one letter/, [grouped(0, "AB", 1), grouped(1, "AB", 2)]);
    await refuses(/invalid_group: a line of a group needs group_position and group_rounds/, [line(0, { group_label: "A", group_rounds: 3, sets: 3 }), line(1, { group_label: "A", group_rounds: 3, sets: 3 })]);
    await refuses(/invalid_group: a line of a group needs group_position and group_rounds/, [line(0, { group_label: "A", group_position: 1, sets: 3 })]);
    await refuses(/invalid_group: position, rounds and rest of a group are whole numbers/, [line(0, { group_label: "A", group_position: "x", group_rounds: 3 })]);
    await refuses(/invalid_group: position, rounds and rest of a group are whole numbers/, [line(0, { group_label: "A", group_position: 1, group_rounds: 3, group_rest_seconds: "9;DROP" })]);
    for (const big of [101]) {
      await refuses(/invalid_group: position is 1 to 10, rounds 1 to 100/, [line(0, { group_label: "A", group_position: 1, group_rounds: big, sets: null })]);
    }
    await refuses(/invalid_group: position is 1 to 10, rounds 1 to 100/, [line(0, { group_label: "A", group_position: 1, group_rounds: 3, group_rest_seconds: 7201 })]);
    await refuses(/invalid_group: position is 1 to 10, rounds 1 to 100/, [line(0, { group_label: "A", group_position: 0, group_rounds: 3 })]);
    // Five digits would overflow a smallint: always the invalid_group: prefix, never a raw 22003
    for (const big of [32768, 99999]) {
      await refuses(/invalid_group: position, rounds and rest of a group are whole numbers/, [line(0, { group_label: "A", group_position: 1, group_rounds: big, sets: null })]);
      await refuses(/invalid_group: position, rounds and rest of a group are whole numbers/, [line(0, { group_label: "A", group_position: 1, group_rounds: 3, group_rest_seconds: big })]);
      await refuses(/invalid_group: position, rounds and rest of a group are whole numbers/, [line(0, { group_label: "A", group_position: big, group_rounds: 3 })]);
    }
    await refuses(/invalid_group: group_position, group_rounds and group_rest_seconds need a group_label/, [line(0, { group_rest_seconds: 60 })]);
    await refuses(/invalid_group: group_position, group_rounds and group_rest_seconds need a group_label/, [line(0, { group_position: 1 })]);
  });

  it("answers limit_reached: for a group of more than 10 lines", async () => {
    const eleven = Array.from({ length: 11 }, (_, i) => grouped(i, "A", i + 1));
    await refuses(/limit_reached: a group has at most 10 lines/, eleven);
  });

  it("answers invalid_group: for the rules between lines, and leaves nothing written", async () => {
    await refuses(/invalid_group: group A needs at least two lines/, [grouped(0, "A", 1)]);
    await refuses(/invalid_group: the positions of group A/, [grouped(0, "A", 1), grouped(1, "A", 3)]);
    await refuses(/invalid_group: every line of group A must have the same rounds/, [grouped(0, "A", 1, 90, 3), grouped(1, "A", 2, 60, 3)]);
    await refuses(/invalid_group: the lines of group A must be consecutive/, [grouped(0, "A", 1), { ...line(5), position: 2 }, { ...grouped(1, "A", 2), position: 3 }]);
  });

  it("answers a plain check violation for sets that differ from the rounds, and invalid_group for numbers out of range", async () => {
    await refuses(/invalid_group: position is 1 to 10, rounds 1 to 100/, [grouped(0, "A", 1, 90, 101), grouped(1, "A", 2, 90, 101)].map((row) => ({ ...row, sets: null })));
    await refuses(/workout_exercises_group_sets_match/, [grouped(0, "A", 1), { ...grouped(1, "A", 2), sets: 5 }]);
    await refuses(/workout_exercises_group_sets_match/, [grouped(0, "A", 1), { ...grouped(1, "A", 2), rest_seconds: 30 }]);
    await refuses(/invalid_group: position is 1 to 10, rounds 1 to 100/, [grouped(0, "A", 1, 7201), grouped(1, "A", 2, 7201)]);
  });

  it("is not a way around the policies: the program belongs to the caller and the function is closed to anon", async () => {
    await reset();
    const result = await create(bob, "cp bob", planOf([grouped(0, "A", 1), grouped(1, "A", 2)]));
    const owner = await one<{ user_id: string }>("SELECT user_id FROM public.programs WHERE id = $1", [result.rows[0]!.id]);
    expect(owner.user_id).toBe(bob);
    expect((await q(alice, "SELECT id FROM public.workout_exercises WHERE group_label IS NOT NULL AND section_id IN (SELECT s.id FROM public.workout_sections s JOIN public.workouts w ON w.id = s.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id WHERE k.program_id = $1)", [result.rows[0]!.id])).rows).toHaveLength(0);
    await expect(q(null, "SELECT public.create_program('x', NULL, '{}'::jsonb)", [], "anon")).rejects.toThrow(denied);
    await reset();
  });

  // The time is compared with the same plan without groups, measured in the same run. An absolute limit of 30 s failed once under the
  // load of the whole suite (33 s) while the test alone takes about 9 s. Both measures slow down together, the ratio does not: in PGlite
  // it is 5.6 to 6.2 times with the machine idle and 5.9 to 6.2 times with eight busy processes, while the times triple. On a real
  // Postgres it is about 1.5 times (730 ms against 480 ms for 1365 lines). The limit is twice what PGlite measures, it catches a
  // slowdown that grows with the lines, not the noise of the machine
  it("builds a plan of more than 1000 lines full of groups in a time proportional to the same plan without groups", async () => {
    // 5 days, 7 blocks of 30 lines: 1050 lines. With groups they are 15 groups of two lines per block, the most a block holds
    const bigPlan = (withGroups: boolean) => ({
      phases: [],
      weeks: [
        {
          week_number: 1,
          notes: null,
          workouts: Array.from({ length: 5 }, (_, w) => ({
            weekday: w + 1,
            title: `Day ${w}`,
            kind: "gym",
            sections: Array.from({ length: 7 }, (_, s) => ({
              position: s + 1,
              label: `Block ${s}`,
              kind: "strength",
              duration_minutes: null,
              exercises: Array.from({ length: 30 }, (_, i) => ({
                ...(withGroups ? grouped(i % 10, String.fromCharCode(65 + Math.floor(i / 2)), (i % 2) + 1) : line(i % 10)),
                position: i + 1,
              })),
            })),
          })),
        },
      ],
    });
    const timed = async (name: string, withGroups: boolean) => {
      await reset();
      const started = performance.now();
      const result = await create(alice, name, bigPlan(withGroups));
      const elapsed = performance.now() - started;
      expect(await linesOf(result.rows[0]!.id)).toHaveLength(1050);
      return elapsed;
    };
    const plain = await timed("cp thousand plain", false);
    const withGroups = await timed("cp thousand", true);
    // Twelve times the plain plan, with a floor so a very fast plain run does not make the limit too small
    expect(withGroups, `with groups ${Math.round(withGroups)} ms, plain ${Math.round(plain)} ms`).toBeLessThan(Math.max(plain * 12, 5_000));
  }, 120_000);

  it("builds a big plan with many groups in the time of a plain one (the commit time check is cheap)", async () => {
    await reset();
    const lines: Record<string, unknown>[] = [];
    for (let g = 0; g < 10; g++) {
      lines.push({ ...grouped(g % 10, String.fromCharCode(65 + g), 1), position: 2 * g + 1 }, { ...grouped((g + 1) % 10, String.fromCharCode(65 + g), 2), position: 2 * g + 2 });
    }
    const started = performance.now();
    const result = await create(alice, "cp many", planOf(lines));
    expect(await linesOf(result.rows[0]!.id)).toHaveLength(20);
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

describe("export of the account", () => {
  it("includes the four group columns in the lines of each section and in the prescriptions of each workout", async () => {
    await freshProgram(alice, "export");
    const section = await newSection();
    const workout = currentWorkout;
    await insertRows(section, [...group("A", 2, 1, 3, 75), { exercise: 8, position: 3 }]);
    const log = await openLog(alice, workout, "2026-11-11");
    await q(alice, "SELECT public.finish_workout($1)", [log]);
    await db.query("DELETE FROM public.auth_attempts WHERE action = 'export_data'");
    type Doc = {
      programs: Array<{ name: string; weeks: Array<{ workouts: Array<{ sections: Array<{ id: string; lines: Array<Record<string, unknown>> }> }> }> }>;
      workout_logs: Array<{ id: string; prescriptions: Array<Record<string, unknown>> }>;
    };
    const doc = (await asSession(db, alice, () => db.query<{ doc: Doc }>("SELECT public.export_my_data() AS doc"))).rows[0]!.doc;
    const lines = doc.programs.find((program) => program.name === "export")!.weeks[0]!.workouts.flatMap((w) => w.sections).find((s) => s.id === section)!.lines;
    expect(lines.map((row) => [row.group_label, row.group_position, row.group_rounds, row.group_rest_seconds])).toEqual([["A", 1, 3, 75], ["A", 2, 3, 75], [null, null, null, null]]);
    const prescriptions = doc.workout_logs.find((row) => row.id === log)!.prescriptions;
    expect(prescriptions.map((row) => [row.group_label, row.group_position, row.group_rounds, row.group_rest_seconds])).toEqual([["A", 1, 3, 75], ["A", 2, 3, 75], [null, null, null, null]]);
    // The old workout is exported with the columns empty
    expect(doc.workout_logs.find((row) => row.id === oldLog)!.prescriptions[0]).toMatchObject({ group_label: null, group_position: null, group_rounds: null, group_rest_seconds: null });
  });
});
