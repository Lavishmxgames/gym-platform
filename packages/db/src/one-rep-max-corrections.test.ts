import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

// Migration 0017: a correction is a new row that replaces a wrong one. The wrong row stays in the history, only rows
// that nobody corrects are current, and a person can only correct their own rows of the same exercise.

const alice = "00000000-0000-4000-8400-000000000001";
const bob = "00000000-0000-4000-8400-000000000002";
const coach = "00000000-0000-4000-8400-000000000003";
const coachNoScope = "00000000-0000-4000-8400-000000000004";
const denied = /permission denied|row-level security/i;
const check = /check constraint/i;
const foreignKey = /foreign key/i;
const duplicate = /duplicate key|unique/i;

let db: PGlite;
let squat = "";
let bench = "";
let seq = 0;

const nextId = () => `00000000-0000-4000-8400-${String(1000 + ++seq).padStart(12, "0")}`;

type Row = {
  id?: string;
  exercise?: string;
  valueKg?: number;
  day?: string;
  corrects?: string | null;
  enteredValue?: number | null;
  enteredUnit?: "kg" | "lb" | null;
  createdAt?: string;
};

/** Inserts as the given person, with the owner they claim. Returns the id. */
async function insertAs(userId: string | null, owner: string, row: Row = {}): Promise<string> {
  const id = row.id ?? nextId();
  await asUser(db, userId, () =>
    db.query(
      `INSERT INTO public.one_rep_maxes (id, user_id, exercise_id, value_kg, entered_value, entered_unit, measured_on, source, corrects_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'test', $8, coalesce($9::timestamptz, now()))`,
      [
        id,
        owner,
        row.exercise ?? squat,
        row.valueKg ?? 100,
        row.enteredValue === undefined ? row.valueKg ?? 100 : row.enteredValue,
        row.enteredUnit === undefined ? "kg" : row.enteredUnit,
        row.day ?? "2026-11-04",
        row.corrects ?? null,
        row.createdAt ?? null,
      ],
    ),
  );
  return id;
}

/** Same rule as the app and as app.fill_log_prescription: latest day, then created_at, then id, replaced rows skipped. */
async function currentFor(userId: string, exercise: string): Promise<number | null> {
  const rows = await db.query<{ value_kg: number }>(
    `SELECT m.value_kg::float AS value_kg FROM public.one_rep_maxes m
     WHERE m.user_id = $1 AND m.exercise_id = $2 AND NOT EXISTS (SELECT 1 FROM public.one_rep_maxes c WHERE c.corrects_id = m.id)
     ORDER BY m.measured_on DESC, m.created_at DESC, m.id DESC LIMIT 1`,
    [userId, exercise],
  );
  return rows.rows[0]?.value_kg ?? null;
}

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test'), ('${coachNoScope}', 'd@x.test')`);
  await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id IN ('${coach}', '${coachNoScope}')`);
  await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES ('${coach}', '${alice}', 'accepted', '{training}'), ('${coachNoScope}', '${alice}', 'accepted', '{health_samples}')`);
  squat = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]?.id ?? "";
  bench = (await db.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'bench-press'")).rows[0]?.id ?? "";
});

afterAll(async () => {
  await db.close();
});

describe("a correction keeps the history", () => {
  it("stores the correction next to the wrong row and makes only the correction current", async () => {
    const wrong = await insertAs(alice, alice, { valueKg: 200, createdAt: "2026-11-04T08:00:00Z" });
    const fixed = await insertAs(alice, alice, { valueKg: 120, corrects: wrong, createdAt: "2026-11-04T09:00:00Z" });
    const rows = await db.query<{ id: string; corrects_id: string | null }>(
      `SELECT id, corrects_id FROM public.one_rep_maxes WHERE user_id = '${alice}' AND exercise_id = '${squat}' ORDER BY created_at`,
    );
    expect(rows.rows).toEqual([
      { id: wrong, corrects_id: null },
      { id: fixed, corrects_id: wrong },
    ]);
    expect(await currentFor(alice, squat)).toBe(120);
  });

  it("lets the correction be dated before the wrong row and still be the current max", async () => {
    const wrong = await insertAs(alice, alice, { exercise: bench, valueKg: 90, day: "2026-11-05" });
    await insertAs(alice, alice, { exercise: bench, valueKg: 95, day: "2026-11-01", corrects: wrong });
    expect(await currentFor(alice, bench)).toBe(95);
  });

  it("goes back to the replaced row when the correction is removed", async () => {
    const wrong = await insertAs(alice, alice, { valueKg: 210, day: "2026-12-01" });
    const fixed = await insertAs(alice, alice, { valueKg: 130, day: "2026-12-01", corrects: wrong });
    expect(await currentFor(alice, squat)).toBe(130);
    await asUser(db, alice, () => db.query("DELETE FROM public.one_rep_maxes WHERE id = $1", [fixed]));
    expect(await currentFor(alice, squat)).toBe(210);
  });

  it("keeps the correction when the replaced row is removed, and only forgets the link", async () => {
    const wrong = await insertAs(alice, alice, { valueKg: 220, day: "2026-12-02" });
    const fixed = await insertAs(alice, alice, { valueKg: 135, day: "2026-12-02", corrects: wrong });
    await asUser(db, alice, () => db.query("DELETE FROM public.one_rep_maxes WHERE id = $1", [wrong]));
    const row = (await db.query<{ corrects_id: string | null; user_id: string; exercise_id: string }>("SELECT corrects_id, user_id, exercise_id FROM public.one_rep_maxes WHERE id = $1", [fixed])).rows[0];
    expect(row).toEqual({ corrects_id: null, user_id: alice, exercise_id: squat });
  });

  it("allows a chain: the correction of a correction replaces only the correction", async () => {
    const first = await insertAs(alice, alice, { valueKg: 50, day: "2027-01-01" });
    const second = await insertAs(alice, alice, { valueKg: 60, day: "2027-01-01", corrects: first });
    await insertAs(alice, alice, { valueKg: 70, day: "2027-01-01", corrects: second });
    expect(await currentFor(alice, squat)).toBe(70);
  });
});

describe("a correction cannot be forged", () => {
  it("refuses a corrects_id that points to the max of another person", async () => {
    const theirs = await insertAs(bob, bob, { valueKg: 180 });
    await expect(insertAs(alice, alice, { corrects: theirs })).rejects.toThrow(foreignKey);
    // The failure is the same as for an id that does not exist, nothing tells Alice that the row exists
    await expect(insertAs(alice, alice, { corrects: nextId() })).rejects.toThrow(foreignKey);
  });

  it("refuses a correction of another exercise", async () => {
    const mine = await insertAs(alice, alice, { exercise: squat, valueKg: 100 });
    await expect(insertAs(alice, alice, { exercise: bench, corrects: mine })).rejects.toThrow(foreignKey);
  });

  it("refuses to correct a row of another person even when the owner is forged to match theirs", async () => {
    const theirs = await insertAs(bob, bob, { valueKg: 185 });
    await expect(insertAs(alice, bob, { corrects: theirs })).rejects.toThrow(denied);
  });

  it("refuses a row that corrects itself", async () => {
    const id = nextId();
    await expect(insertAs(alice, alice, { id, corrects: id })).rejects.toThrow(check);
  });

  it("refuses to correct the same row twice, so there is one current max", async () => {
    const wrong = await insertAs(alice, alice, { valueKg: 140, day: "2027-02-01" });
    await insertAs(alice, alice, { valueKg: 100, day: "2027-02-01", corrects: wrong });
    await expect(insertAs(alice, alice, { valueKg: 105, day: "2027-02-01", corrects: wrong })).rejects.toThrow(duplicate);
  });

  it("refuses to correct a row that is already replaced", async () => {
    const first = await insertAs(alice, alice, { valueKg: 140, day: "2027-02-02" });
    await insertAs(alice, alice, { valueKg: 100, day: "2027-02-02", corrects: first });
    await expect(insertAs(alice, alice, { valueKg: 99, day: "2027-02-02", corrects: first })).rejects.toThrow(duplicate);
  });

  it("does not let an update point a row at another, so no cycle can be built", async () => {
    const a = await insertAs(alice, alice, { valueKg: 61, day: "2027-02-03" });
    const b = await insertAs(alice, alice, { valueKg: 62, day: "2027-02-03", corrects: a });
    await expect(asUser(db, alice, () => db.query("UPDATE public.one_rep_maxes SET corrects_id = $1 WHERE id = $2", [b, a]))).rejects.toThrow(/cannot be changed/);
    const c = await insertAs(alice, alice, { valueKg: 63, day: "2027-02-03" });
    await expect(asUser(db, alice, () => db.query("UPDATE public.one_rep_maxes SET corrects_id = $1 WHERE id = $2", [a, c]))).rejects.toThrow(/cannot be changed/);
    await expect(asUser(db, alice, () => db.query("UPDATE public.one_rep_maxes SET corrects_id = $1 WHERE id = $1", [c]))).rejects.toThrow();
  });
});

describe("who can correct", () => {
  it("does not let anon write a max or a correction", async () => {
    const mine = await insertAs(alice, alice, { valueKg: 100, day: "2027-03-01" });
    await expect(insertAs(null, alice, { corrects: mine })).rejects.toThrow(denied);
  });

  it("does not let a coach write a correction for a client, with consent or not", async () => {
    const mine = await insertAs(alice, alice, { valueKg: 100, day: "2027-03-02" });
    await expect(insertAs(coach, alice, { corrects: mine })).rejects.toThrow(denied);
    await expect(insertAs(coach, coach, { corrects: mine })).rejects.toThrow(foreignKey);
  });

  it("does not let another person change or remove the rows, the wrong or the correction", async () => {
    const wrong = await insertAs(alice, alice, { valueKg: 150, day: "2027-03-03" });
    const fixed = await insertAs(alice, alice, { valueKg: 110, day: "2027-03-03", corrects: wrong });
    for (const person of [bob, coach]) {
      const removed = await asUser(db, person, () => db.query("DELETE FROM public.one_rep_maxes WHERE id = ANY($1::uuid[]) RETURNING id", [[wrong, fixed]]));
      expect(removed.rows).toEqual([]);
    }
    expect(await currentFor(alice, squat)).toBe(110);
  });

  it("shows the replaced links to the owner and to a coach with the training scope, not to a coach without it nor to another person", async () => {
    const wrong = await insertAs(alice, alice, { valueKg: 151, day: "2027-03-04" });
    await insertAs(alice, alice, { valueKg: 111, day: "2027-03-04", corrects: wrong });
    const seen = (person: string) => asUser(db, person, () => db.query("SELECT id FROM public.one_rep_maxes WHERE corrects_id = $1", [wrong]));
    expect((await seen(alice)).rows).toHaveLength(1);
    expect((await seen(coach)).rows).toHaveLength(1);
    expect((await seen(coachNoScope)).rows).toHaveLength(0);
    expect((await seen(bob)).rows).toHaveLength(0);
  });
});

describe("what the grants still allow, and what it does to the current max", () => {
  it("lets the owner clear corrects_id: both rows become current and the tie rule picks the newest", async () => {
    const wrong = await insertAs(alice, alice, { valueKg: 170, day: "2027-06-01", createdAt: "2027-06-01T08:00:00Z" });
    const fixed = await insertAs(alice, alice, { valueKg: 125, day: "2027-06-01", createdAt: "2027-06-01T09:00:00Z", corrects: wrong });
    expect(await currentFor(alice, squat)).toBe(125);
    await asUser(db, alice, () => db.query("UPDATE public.one_rep_maxes SET corrects_id = NULL WHERE id = $1", [fixed]));
    // Nothing is replaced now, so the wrong row is a candidate again, the later created_at still wins
    expect(await currentFor(alice, squat)).toBe(125);
    await asUser(db, alice, () => db.query("UPDATE public.one_rep_maxes SET created_at = '2027-06-01T07:00:00Z' WHERE id = $1", [fixed]));
    expect(await currentFor(alice, squat)).toBe(170);
  });

  it("deletes a whole chain of corrections with the account, with no foreign key error", async () => {
    const dave = "00000000-0000-4000-8400-0000000000d1";
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${dave}', 'dave@x.test')`);
    const first = await insertAs(dave, dave, { valueKg: 100, day: "2027-07-01" });
    const second = await insertAs(dave, dave, { valueKg: 110, day: "2027-07-01", corrects: first });
    await insertAs(dave, dave, { valueKg: 120, day: "2027-07-01", corrects: second });
    await db.exec(`DELETE FROM auth.users WHERE id = '${dave}'`);
    const left = await db.query("SELECT id FROM public.one_rep_maxes WHERE user_id = $1", [dave]);
    expect(left.rows).toEqual([]);
  });
});

describe("limits of ADR 0009 still apply to a correction", () => {
  it("refuses a value outside the range and a typed value without its unit", async () => {
    const wrong = await insertAs(alice, alice, { valueKg: 100, day: "2027-04-01" });
    await expect(insertAs(alice, alice, { valueKg: 0, corrects: wrong, enteredValue: null, enteredUnit: null })).rejects.toThrow(check);
    await expect(insertAs(alice, alice, { valueKg: 2001, corrects: wrong })).rejects.toThrow(check);
    await expect(insertAs(alice, alice, { valueKg: 100, corrects: wrong, enteredValue: 100, enteredUnit: null })).rejects.toThrow(check);
    await expect(insertAs(alice, alice, { valueKg: 100, corrects: wrong, enteredValue: -5, enteredUnit: "kg" })).rejects.toThrow(check);
  });
});

describe("two maxes of the same exercise and the same day (issue 76)", () => {
  it("stores both saves of one day, 80 kg then 80 lb, with what was typed", async () => {
    const day = "2027-05-01";
    await insertAs(alice, alice, { exercise: bench, valueKg: 80, enteredValue: 80, enteredUnit: "kg", day, createdAt: "2027-05-01T09:00:00Z" });
    await insertAs(alice, alice, { exercise: bench, valueKg: 36.287, enteredValue: 80, enteredUnit: "lb", day, createdAt: "2027-05-01T09:05:00Z" });
    const rows = await db.query<{ value_kg: number; entered_unit: string }>(
      `SELECT value_kg::float AS value_kg, entered_unit FROM public.one_rep_maxes WHERE user_id = '${alice}' AND exercise_id = '${bench}' AND measured_on = '${day}' ORDER BY measured_on DESC, created_at DESC, id DESC`,
    );
    // Both are there, the one saved last comes first and is the current one
    expect(rows.rows).toEqual([
      { value_kg: 36.287, entered_unit: "lb" },
      { value_kg: 80, entered_unit: "kg" },
    ]);
    expect(await currentFor(alice, bench)).toBe(36.287);
  });

  it("breaks a tie of the same instant with the larger id, the same as the 1RM of a workout", async () => {
    const day = "2027-05-02";
    const stamp = "2027-05-02T09:00:00Z";
    await insertAs(alice, alice, { exercise: bench, valueKg: 81, day, createdAt: stamp, id: "00000000-0000-4000-8400-0000000000aa" });
    await insertAs(alice, alice, { exercise: bench, valueKg: 82, day, createdAt: stamp, id: "00000000-0000-4000-8400-0000000000bb" });
    expect(await currentFor(alice, bench)).toBe(82);
  });
});

describe("the rollback of the header", () => {
  it("runs on PostgreSQL after the migration and leaves the table as it was", async () => {
    const files = migrationFiles();
    const at = files.findIndex((file) => file.endsWith("0017_one_rep_max_corrections.sql"));
    const text = readFileSync(files[at]!, "utf8");
    const block = text.slice(text.indexOf("-- Rollback"), text.indexOf("-- Order matters"));
    const statements = block
      .split("\n")
      .filter((line) => /^-- {3}(DROP|ALTER)/.test(line))
      .map((line) => line.replace(/^-- {3}/, ""));
    expect(statements).toHaveLength(7);
    const copy = await createTestDb({ migrations: at + 1 });
    try {
      for (const statement of statements) await copy.exec(statement);
      const columns = await copy.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'one_rep_maxes' AND column_name = 'corrects_id'");
      expect(columns.rows).toEqual([]);
      const leftovers = await copy.query("SELECT conname FROM pg_constraint WHERE conname IN ('one_rep_maxes_corrects_fk', 'one_rep_maxes_corrected_once', 'one_rep_maxes_not_self', 'one_rep_maxes_owner_exercise_key')");
      expect(leftovers.rows).toEqual([]);
    } finally {
      await copy.close();
    }
  });
});

describe("migration 0017 on a database that already has maxes", () => {
  it("keeps every row, adds an empty corrects_id and runs the audit queries of its header", async () => {
    const files = migrationFiles();
    const at = files.findIndex((file) => file.endsWith("0017_one_rep_max_corrections.sql"));
    expect(at).toBeGreaterThan(0);
    const old = await createTestDb({ migrations: at });
    try {
      await old.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
      const ex = (await old.query<{ id: string }>("SELECT id FROM public.exercises WHERE slug = 'back-squat'")).rows[0]!.id;
      await old.query("INSERT INTO public.one_rep_maxes (user_id, exercise_id, value_kg, measured_on) VALUES ($1, $2, 100, '2026-11-04'), ($1, $2, 90, '2026-11-04')", [alice, ex]);
      const text = readFileSync(files[at]!, "utf8");
      await old.exec(text);
      const rows = await old.query<{ corrects_id: string | null }>("SELECT corrects_id FROM public.one_rep_maxes");
      expect(rows.rows).toEqual([{ corrects_id: null }, { corrects_id: null }]);
      const audits = [...text.matchAll(/^-- {3}(SELECT[\s\S]*?;)\s*$/gm)];
      expect(audits.length).toBe(2);
      for (const match of audits) {
        const sql = match[1]!
          .split("\n")
          .map((lineText) => lineText.replace(/^--\s{0,3}/, ""))
          .join("\n");
        await expect(old.query(sql), sql).resolves.toBeTruthy();
      }
    } finally {
      await old.close();
    }
  });
});
