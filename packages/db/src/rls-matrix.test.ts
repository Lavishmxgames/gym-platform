import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedPerson } from "./testing/person-data";
import { asUser, createTestDb } from "./testing/pglite";

// Access matrix for issue 52. The catalog drives it: the test reads the tables of the public schema and FAILS when one is
// neither in MATRIX below nor listed there as "not health data" with a reason, so a new table cannot be missed.
//
// How it works: two fictional people are seeded with data in every table (testing/person-data.ts). The rows each one
// added are found by comparing the database before and after, so no table needs its own ownership query. Then each actor
// reads every table as a signed in person, and the number of rows of each set that the actor can see is compared with the
// rule of the table. Reading is what is checked here. Writes are covered by policies.test.ts and the contract tests.
//
// To add a table: add one entry to MATRIX. `health: false` needs a one line reason.

// The scopes a link can hold. The enum also has `nutrition`, which a check constraint keeps out of every link
type Scope = "training" | "body_metrics" | "health_samples";
const SCOPES: Scope[] = ["training", "body_metrics", "health_samples"];

type Rule =
  | { rule: "owner" } // only the owner reads the rows
  | { rule: "coach"; scope: Scope } // the owner, and a coach with an accepted link that has this scope
  | { rule: "profile" } // the owner, and a coach with an accepted link that has any scope
  | { rule: "closed" } // no API role has any privilege on the table
  | { rule: "links" } // the two people of a link and an admin
  | { rule: "admin" }; // admins only

type Entry = Rule & ({ health: true } | { health: false; why: string });

const MATRIX: Record<string, Entry> = {
  // Health data
  body_metrics: { rule: "coach", scope: "body_metrics", health: true },
  check_in_discomforts: { rule: "owner", health: true },
  daily_check_ins: { rule: "owner", health: true },
  food_logs: { rule: "owner", health: true },
  food_portions: { rule: "owner", health: true },
  foods: { rule: "owner", health: true },
  goals: { rule: "coach", scope: "training", health: true },
  health_samples: { rule: "coach", scope: "health_samples", health: true },
  meal_plan_items: { rule: "owner", health: true },
  meal_plans: { rule: "owner", health: true },
  nutrition_preferences: { rule: "owner", health: true },
  nutrition_targets: { rule: "owner", health: true },
  one_rep_maxes: { rule: "coach", scope: "training", health: true },
  plan_revisions: { rule: "coach", scope: "training", health: true },
  profiles: { rule: "profile", health: true },
  program_phases: { rule: "coach", scope: "training", health: true },
  program_weeks: { rule: "coach", scope: "training", health: true },
  programs: { rule: "coach", scope: "training", health: true },
  run_logs: { rule: "coach", scope: "training", health: true },
  run_plans: { rule: "coach", scope: "training", health: true },
  set_logs: { rule: "coach", scope: "training", health: true },
  test_results: { rule: "coach", scope: "training", health: true },
  water_logs: { rule: "owner", health: true },
  workout_exercises: { rule: "coach", scope: "training", health: true },
  workout_log_prescriptions: { rule: "owner", health: true },
  workout_logs: { rule: "coach", scope: "training", health: true },
  workout_sections: { rule: "coach", scope: "training", health: true },
  workouts: { rule: "coach", scope: "training", health: true },
  // Not health data, still personal: they follow the same matrix
  auth_attempts: { rule: "closed", health: false, why: "counters of failed password checks, reached only through definer functions" },
  bars: { rule: "owner", health: false, why: "names and weights of the bars of a person, no body or health value" },
  coach_clients: { rule: "links", health: false, why: "who coaches whom and the scopes granted, no health value" },
  exercise_translations: { rule: "owner", health: false, why: "names of the exercises a person created, no health value" },
  exercises: { rule: "owner", health: false, why: "exercises a person created, no health value" },
  role_audit: { rule: "admin", health: false, why: "log of role changes, no health value" },
};

type Actor = "alice" | "bob" | "dan" | "carol" | "erin" | "root";
type RowSet = "alice" | "bob" | "misc";
type Seen = "denied" | Record<RowSet, number>;

const id = (n: number) => `00000000-0000-4000-d000-${String(n).padStart(12, "0")}`;
const ids: Record<Actor, string> = { alice: id(1), bob: id(2), dan: id(3), carol: id(4), erin: id(5), root: id(6) };
// alice: user with data. bob: other user with data. dan: coach with no link. carol: coach, accepted link to alice.
// erin: coach, pending link to alice. root: admin.

const tablesOfDatabase = async (db: PGlite): Promise<string[]> =>
  (
    await db.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1`,
    )
  ).rows.map((row) => row.relname);

/** Every row of every table as text, to find the rows a step added */
async function picture(db: PGlite, tables: string[]): Promise<Record<string, Set<string>>> {
  const result: Record<string, Set<string>> = {};
  for (const table of tables) {
    const rows = await db.query<{ r: string }>(`SELECT to_jsonb(t)::text AS r FROM public."${table}" t`);
    result[table] = new Set(rows.rows.map((row) => row.r));
  }
  return result;
}

const added = (after: Record<string, Set<string>>, before: Record<string, Set<string>>, table: string): string[] =>
  [...(after[table] ?? [])].filter((row) => !before[table]?.has(row));

let db: PGlite;
let tables: string[];
const rows: Record<RowSet, Record<string, string[]>> = { alice: {}, bob: {}, misc: {} };
const seen = {} as Record<Actor, Record<string, Seen>>;
// Pass two: what the linked coach sees for each set of scopes of the link
const byScopes = new Map<string, Record<string, Seen>>();

async function read(actor: Actor, wanted: RowSet[], table: string): Promise<Seen> {
  try {
    const result = await asUser(db, ids[actor], () => db.query<{ r: string }>(`SELECT to_jsonb(t)::text AS r FROM public."${table}" t`));
    const visible = new Set(result.rows.map((row) => row.r));
    const counts: Record<RowSet, number> = { alice: 0, bob: 0, misc: 0 };
    for (const set of wanted) counts[set] = rows[set][table]!.filter((row) => visible.has(row)).length;
    return counts;
  } catch (error) {
    if (/permission denied/i.test(String(error))) return "denied";
    throw error;
  }
}

beforeAll(async () => {
  db = await createTestDb();
  tables = await tablesOfDatabase(db);
  for (const [actor, uid] of Object.entries(ids)) {
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [uid, `${actor}@example.test`]);
  }
  const before = await picture(db, tables);
  await seedPerson(db, ids.alice, "alice");
  const afterAlice = await picture(db, tables);
  await seedPerson(db, ids.bob, "bob");
  const afterBob = await picture(db, tables);
  await db.exec(`
    UPDATE public.profiles SET role = 'coach' WHERE id IN ('${ids.dan}', '${ids.carol}', '${ids.erin}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${ids.root}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES
      ('${ids.carol}', '${ids.alice}', 'accepted', '{${SCOPES.join(",")}}'),
      ('${ids.erin}', '${ids.alice}', 'pending', '{${SCOPES.join(",")}}');
  `);
  const afterLinks = await picture(db, tables);
  for (const table of tables) {
    rows.alice[table] = added(afterAlice, before, table);
    rows.bob[table] = added(afterBob, afterAlice, table);
    // Rows of the coaches and the admin (profiles, role audit) and the links
    rows.misc[table] = added(afterLinks, afterBob, table);
  }

  for (const actor of Object.keys(ids) as Actor[]) {
    seen[actor] = {};
    for (const table of tables) seen[actor][table] = await read(actor, ["alice", "bob", "misc"], table);
  }

  // The same link with other scopes, read by the same coach. Only the rows of the two people are compared
  const variants: Scope[][] = [[], ...SCOPES.map((scope) => SCOPES.filter((s) => s !== scope))];
  for (const scopes of variants) {
    await db.query("UPDATE public.coach_clients SET scopes = $1::coach_scope[] WHERE coach_id = $2", [`{${scopes.join(",")}}`, ids.carol]);
    const result: Record<string, Seen> = {};
    for (const table of tables) result[table] = await read("carol", ["alice", "bob"], table);
    byScopes.set(scopes.join(","), result);
  }
}, 120_000);

afterAll(async () => {
  await db.close();
});

const owns = (actor: Actor, set: RowSet) => actor === set;
const linkedCoach = (actor: Actor) => actor === "carol";

/** Whether the actor must see every row of the set (true) or none of them (false). `null` means this set is not compared */
function expectedVisible(entry: Rule, actor: Actor, set: RowSet, scopes: readonly Scope[] = SCOPES): boolean | null {
  switch (entry.rule) {
    case "owner":
      return set === "misc" ? null : owns(actor, set);
    case "coach":
      return set === "misc" ? null : owns(actor, set) || (linkedCoach(actor) && set === "alice" && scopes.includes(entry.scope));
    case "profile":
      return set === "misc" ? null : owns(actor, set) || (linkedCoach(actor) && set === "alice" && scopes.length > 0);
    default:
      return null;
  }
}

const compare = (cell: Seen | undefined, set: RowSet, total: number, expected: boolean): string => {
  if (cell === undefined || cell === "denied") return `${cell ?? "missing"}`;
  return cell[set] === (expected ? total : 0) ? "ok" : `${cell[set]} of ${total}`;
};

describe("catalog", () => {
  it("lists every table of the public schema in the matrix", () => {
    const missing = tables.filter((table) => !(table in MATRIX));
    // A new table fails here on purpose: add it to MATRIX with its rule, or with health: false and a one line reason
    expect(missing).toEqual([]);
  });

  it("has no entry for a table that does not exist", () => {
    expect(Object.keys(MATRIX).filter((table) => !tables.includes(table))).toEqual([]);
  });

  it("gives a one line reason to every table that is not health data", () => {
    for (const [table, entry] of Object.entries(MATRIX)) {
      if (!entry.health) expect(entry.why.trim().length > 10 && !entry.why.includes("\n") && entry.why.length <= 120, table).toBe(true);
    }
  });

  it("has rows to compare in every table, so no check passes with nothing in it", () => {
    const empty: string[] = [];
    for (const [table, entry] of Object.entries(MATRIX)) {
      const sets: RowSet[] = ["owner", "coach", "profile", "closed"].includes(entry.rule) ? ["alice", "bob"] : ["misc"];
      for (const set of sets) if ((rows[set][table] ?? []).length === 0) empty.push(`${table}:${set}`);
    }
    expect(empty).toEqual([]);
  });
});

describe("who reads each table", () => {
  const actors = Object.keys(ids) as Actor[];

  it.each(Object.keys(MATRIX))("%s", (table) => {
    const entry = MATRIX[table]!;
    const problems: string[] = [];
    for (const actor of actors) {
      const cell = seen[actor][table];
      if (entry.rule === "closed") {
        if (cell !== "denied") problems.push(`${actor} can read a closed table`);
        continue;
      }
      if (cell === undefined || cell === "denied") {
        problems.push(`${actor} was denied or missing`);
        continue;
      }
      for (const set of ["alice", "bob", "misc"] as RowSet[]) {
        const expected = expectedVisible(entry, actor, set);
        if (expected === null) continue;
        const outcome = compare(cell, set, rows[set][table]!.length, expected);
        if (outcome !== "ok") problems.push(`${actor} sees ${outcome} of the ${set} rows, expected ${expected ? "all" : "none"}`);
      }
      // Rules that are not about the rows of a person
      if (entry.rule === "links") {
        const total = rows.misc[table]!.length;
        const expectedCount: Record<Actor, number> = { alice: total, bob: 0, dan: 0, carol: 1, erin: 1, root: total };
        if (cell.misc !== expectedCount[actor]) problems.push(`${actor} sees ${cell.misc} links, expected ${expectedCount[actor]}`);
      }
      if (entry.rule === "admin") {
        const total = rows.misc[table]!.length;
        const expectedCount = actor === "root" ? total : 0;
        if (cell.misc !== expectedCount) problems.push(`${actor} sees ${cell.misc} rows, expected ${expectedCount}`);
      }
    }
    expect(problems, table).toEqual([]);
  });

  it.each(Object.keys(MATRIX))("%s, for a coach with an accepted link, with and without each scope", (table) => {
    const entry = MATRIX[table]!;
    const problems: string[] = [];
    for (const [key, result] of byScopes) {
      const scopes = key === "" ? [] : (key.split(",") as Scope[]);
      const cell = result[table];
      if (entry.rule === "closed") {
        if (cell !== "denied") problems.push(`scopes [${key}]: readable`);
        continue;
      }
      if (cell === undefined || cell === "denied") {
        problems.push(`scopes [${key}]: denied or missing`);
        continue;
      }
      for (const set of ["alice", "bob"] as RowSet[]) {
        const expected = expectedVisible(entry, "carol", set, scopes);
        if (expected === null) continue;
        const outcome = compare(cell, set, rows[set][table]!.length, expected);
        if (outcome !== "ok") problems.push(`scopes [${key}]: sees ${outcome} of the ${set} rows, expected ${expected ? "all" : "none"}`);
      }
    }
    expect(problems, table).toEqual([]);
  });
});
