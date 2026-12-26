import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedPerson } from "./testing/person-data";
import { asUser, createTestDb } from "./testing/pglite";

// Access matrix for issue 52. The catalog drives it: the test reads every table, view, materialized view and foreign table
// outside the system schemas and FAILS when one is not classified, so a new relation cannot be missed. A table of the public
// schema is classified in MATRIX below, as health data or as "not health data" with a one line reason. A relation of another
// schema is classified in CLOSED_SCHEMAS.
//
// How it works: three fictional people (a user, another user and a coach) get data in every table (testing/person-data.ts).
// The rows each one added are found by comparing the database before and after, so no table needs its own ownership query.
// Then each actor reads every table as a signed in person, and the number of rows of each set that the actor can see is
// compared with the rule of the table. Reading is what is checked here. Writes are covered by policies.test.ts and the
// contract tests, not by this matrix.
//
// This is a classification and an inventory. Policies that allow everything, the anon privileges and the FORCE decision are
// in rls-audit.test.ts and ADR 0045. The audit of the real catalog is issue 151.
//
// To add a table: add one entry to MATRIX. `health: false` needs a one line reason, and the columns are checked against it.

type Scope = "training" | "body_metrics" | "health_samples";
// The scopes a link can hold. The enum also has `nutrition`, which a check constraint keeps out of every link
const SCOPES: Scope[] = ["training", "body_metrics", "health_samples"];

type Rule =
  | { rule: "owner" } // only the owner reads the rows
  | { rule: "coach"; scope: Scope } // the owner, and a coach with an accepted link that has this scope
  | { rule: "profile" } // the owner, and a coach with an accepted link that has any scope
  | { rule: "closed" } // no API role has any privilege on the table
  | { rule: "links" } // the two people of a link and an admin
  | { rule: "admin" }; // admins only

type Entry = Rule & ({ health: true } | { health: false; why: string; allowColumns?: string[] });

// Rows that everybody may read (the public exercise library) are not compared: the sets hold only the rows the people added
const MATRIX: Record<string, Entry> = {
  // Health data
  body_metrics: { rule: "coach", scope: "body_metrics", health: true },
  check_in_discomforts: { rule: "owner", health: true },
  daily_check_ins: { rule: "owner", health: true },
  food_logs: { rule: "owner", health: true },
  food_portions: { rule: "owner", health: true },
  foods: { rule: "owner", health: true }, // a person reads only the foods they created
  goals: { rule: "coach", scope: "training", health: true },
  health_samples: { rule: "coach", scope: "health_samples", health: true },
  meal_plan_items: { rule: "owner", health: true },
  meal_plans: { rule: "owner", health: true },
  nutrition_preferences: { rule: "owner", health: true },
  nutrition_targets: { rule: "owner", health: true },
  one_rep_maxes: { rule: "coach", scope: "training", health: true },
  plan_revisions: { rule: "coach", scope: "training", health: true },
  profiles: { rule: "profile", health: true }, // the own profile; the profile of another person only for a coach with an accepted link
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
  write_throttle: { rule: "closed", health: false, why: "per person write counters (migration 0050), reached only by the trigger function app.limit_write_rate" },
  auth_throttle: { rule: "closed", health: false, why: "hashed keys and failure counters of sign in, reached only through definer functions" },
  bars: { rule: "owner", health: false, why: "names and weights of the bars of a person, equipment and no body value", allowColumns: ["weight_kg"] },
  coach_clients: { rule: "links", health: false, why: "who coaches whom and the scopes granted, no health value" },
  erasure_tombstones: { rule: "admin", health: false, why: "opaque id and date of an erased account, no name, email or health value" },
  exercise_translations: { rule: "owner", health: false, why: "names of the exercises a person created, public ones are not compared" },
  exercises: {
    rule: "owner",
    health: false,
    why: "exercises a person created, public ones are not compared",
    allowColumns: ["default_load_rule"], // how a lift is loaded, a setting of the exercise and not a value of a person
  },
  role_audit: { rule: "admin", health: false, why: "log of role changes, no health value" },
};

// Relations of schemas other than public. They belong to the platform that hosts the database and no API role may touch them
const CLOSED_SCHEMAS: Record<string, string> = {
  "auth.users": "accounts, kept by Supabase, closed to the API roles",
  "auth.audit_log_entries": "sign in log, kept by Supabase, closed to the API roles",
  "auth.flow_state": "sign in flow, kept by Supabase, closed to the API roles",
};

// Names of columns that mean health or body data. A table marked as not health data must not have them, unless its entry allows the column
const HEALTH_MARKERS =
  /weight|height|kcal|calorie|heart|sleep|body|fat|pain|injur|discomfort|intensity|reps|load|birth|sex|glucose|blood|health|diagnos|medic|allerg|symptom|effort|hydrat|water|macro|protein|carb/i;

const healthMarkersIn = (columns: string[], allowed: string[] = []): string[] =>
  columns.filter((column) => HEALTH_MARKERS.test(column) && !allowed.includes(column));

type Rel = { schema: string; name: string; kind: string; invoker: boolean; api: boolean };

const API_PRIVILEGES = "SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER";

/** Tables, partitions, views, materialized views and foreign tables outside the system schemas and the extensions */
async function readRelations(db: PGlite): Promise<Rel[]> {
  const result = await db.query<{ schema: string; name: string; kind: string; invoker: boolean; api: boolean }>(
    `SELECT n.nspname AS schema, c.relname AS name, c.relkind AS kind,
            EXISTS (SELECT 1 FROM unnest(coalesce(c.reloptions, '{}')) o WHERE o IN ('security_invoker=true', 'security_invoker=on', 'security_invoker=1')) AS invoker,
            (has_table_privilege('anon', c.oid, '${API_PRIVILEGES}') OR has_table_privilege('authenticated', c.oid, '${API_PRIVILEGES}')) AS api
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND n.nspname <> 'information_schema' AND n.nspname NOT LIKE 'pg\\_%'
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
     ORDER BY 1, 2`,
  );
  return result.rows;
}

/** What is wrong with the classification of the relations. Empty when every relation is classified and no view is open */
function relationProblems(relations: Rel[], matrix: string[], closedSchemas: Record<string, string>): string[] {
  const problems: string[] = [];
  const present = new Set<string>();
  for (const rel of relations) {
    const key = rel.schema === "public" ? rel.name : `${rel.schema}.${rel.name}`;
    present.add(key);
    if (rel.schema === "public" && !matrix.includes(rel.name)) problems.push(`${key} is not in the matrix`);
    if (rel.schema !== "public") {
      if (!(key in closedSchemas)) problems.push(`${key} is not classified`);
      else if (rel.api) problems.push(`${key} is classified as closed but an API role has a privilege on it`);
    }
    if (rel.kind === "v" && !rel.invoker && rel.api) problems.push(`view ${key} is not security_invoker and an API role has a privilege on it`);
    if ((rel.kind === "m" || rel.kind === "f") && rel.api) problems.push(`${key} is a ${rel.kind === "m" ? "materialized view" : "foreign table"} and an API role has a privilege on it`);
  }
  for (const name of [...matrix, ...Object.keys(closedSchemas)]) {
    if (!present.has(name)) problems.push(`${name} is classified here but no longer exists in the database, remove or rename the entry`);
  }
  return problems;
}

type Actor = "alice" | "bob" | "dan" | "carol" | "erin" | "rex" | "gus" | "root" | "anon";
type Person = Exclude<Actor, "anon">;
type RowSet = "alice" | "bob" | "carol" | "misc";
type Seen = "denied" | Record<RowSet, number>;

const id = (n: number) => `00000000-0000-4000-d000-${String(n).padStart(12, "0")}`;
const ids: Record<Person, string> = { alice: id(1), bob: id(2), dan: id(3), carol: id(4), erin: id(5), rex: id(6), gus: id(7), root: id(8) };
// alice: user with data. bob: other user with data. carol: coach with data, accepted link to alice. dan: coach with no link.
// erin: coach, pending link to alice. rex: coach, revoked link to alice. gus: accepted link to alice, then demoted to user.
// root: admin. anon: not signed in.
const ACTORS = [...Object.keys(ids), "anon"] as Actor[];
// People whose profile is in the misc rows: the profile of gus is back to the role of a new account, so it is not a new row
const STAFF: Person[] = ["dan", "erin", "rex", "root"];

const tablesOfDatabase = (relations: Rel[]): string[] => relations.filter((rel) => rel.schema === "public").map((rel) => rel.name);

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
let relations: Rel[];
let tables: string[];
const rows: Record<RowSet, Record<string, string[]>> = { alice: {}, bob: {}, carol: {}, misc: {} };
const seen = {} as Record<Actor, Record<string, Seen>>;
// Pass two: what the linked coach sees for each set of scopes of the link
const byScopes = new Map<string, Record<string, Seen>>();
const columnsOf: Record<string, string[]> = {};

async function read(actor: Actor, wanted: RowSet[], table: string): Promise<Seen> {
  try {
    const run = () => db.query<{ r: string }>(`SELECT to_jsonb(t)::text AS r FROM public."${table}" t`);
    const result = actor === "anon" ? await asUser(db, null, run, "anon") : await asUser(db, ids[actor], run);
    const visible = new Set(result.rows.map((row) => row.r));
    const counts: Record<RowSet, number> = { alice: 0, bob: 0, carol: 0, misc: 0 };
    for (const set of wanted) counts[set] = rows[set][table]!.filter((row) => visible.has(row)).length;
    return counts;
  } catch (error) {
    if (/permission denied/i.test(String(error))) return "denied";
    throw error;
  }
}

beforeAll(async () => {
  db = await createTestDb();
  relations = await readRelations(db);
  tables = tablesOfDatabase(relations);
  for (const [actor, uid] of Object.entries(ids)) {
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [uid, `${actor}@example.test`]);
  }
  const columns = await db.query<{ table_name: string; column_name: string }>(
    "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, ordinal_position",
  );
  for (const row of columns.rows) (columnsOf[row.table_name] ??= []).push(row.column_name);

  const before = await picture(db, tables);
  const all = `{${SCOPES.join(",")}}`;
  await db.exec(`
    UPDATE public.profiles SET role = 'coach' WHERE id IN ('${ids.dan}', '${ids.carol}', '${ids.erin}', '${ids.rex}', '${ids.gus}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${ids.root}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes) VALUES
      ('${ids.carol}', '${ids.alice}', 'accepted', '${all}'),
      ('${ids.erin}', '${ids.alice}', 'pending', '${all}'),
      ('${ids.rex}', '${ids.alice}', 'revoked', '${all}'),
      ('${ids.gus}', '${ids.alice}', 'accepted', '${all}');
    UPDATE public.profiles SET role = 'user' WHERE id = '${ids.gus}';
    INSERT INTO public.erasure_tombstones (user_id) VALUES ('${id(99)}');
  `);
  // A row of the sign in throttle for each person, so the closed table has something to protect (a hash of a fictional key)
  const throttleRow = (tag: string) =>
    db.query("INSERT INTO public.auth_throttle (scope, action, key_hash, failures) VALUES ('account', 'sign_in', $1, 1)", [
      Buffer.from(tag).toString("hex").padEnd(64, "0"),
    ]);
  const afterStaff = await picture(db, tables);
  await seedPerson(db, ids.alice, "alice");
  await throttleRow("alice");
  const afterAlice = await picture(db, tables);
  await seedPerson(db, ids.bob, "bob");
  await throttleRow("bob");
  const afterBob = await picture(db, tables);
  await seedPerson(db, ids.carol, "carol");
  await throttleRow("carol");
  const afterCarol = await picture(db, tables);
  for (const table of tables) {
    rows.alice[table] = added(afterAlice, afterStaff, table);
    rows.bob[table] = added(afterBob, afterAlice, table);
    rows.carol[table] = added(afterCarol, afterBob, table);
    // Everything else the people added: the profiles of the staff, the links and the role audit
    const known = new Set([...rows.alice[table]!, ...rows.bob[table]!, ...rows.carol[table]!]);
    rows.misc[table] = added(afterCarol, before, table).filter((row) => !known.has(row));
  }

  for (const actor of ACTORS) {
    seen[actor] = {};
    for (const table of tables) seen[actor][table] = await read(actor, ["alice", "bob", "carol", "misc"], table);
  }

  // The same link with other scopes, read by the same coach: none, all but one, and each one alone
  const variants: Scope[][] = [[], ...SCOPES.map((scope) => SCOPES.filter((s) => s !== scope)), ...SCOPES.map((scope) => [scope])];
  for (const scopes of variants) {
    await db.query("UPDATE public.coach_clients SET scopes = $1::coach_scope[] WHERE coach_id = $2", [`{${scopes.join(",")}}`, ids.carol]);
    const result: Record<string, Seen> = {};
    for (const table of tables) result[table] = await read("carol", ["alice", "bob", "carol"], table);
    byScopes.set(scopes.join(","), result);
  }
}, 120_000);

afterAll(async () => {
  await db.close();
});

const linkedCoach = (actor: Actor) => actor === "carol";

/** Whether the actor must see every row of the set (true) or none of them (false). `null` means this set is not compared */
function expectedVisible(entry: Rule, actor: Actor, set: RowSet, scopes: readonly Scope[] = SCOPES): boolean | null {
  if (set === "misc") return null;
  const owns = actor === set;
  switch (entry.rule) {
    case "owner":
      return owns;
    case "coach":
      return owns || (linkedCoach(actor) && set === "alice" && scopes.includes(entry.scope));
    case "profile":
      return owns || (linkedCoach(actor) && set === "alice" && scopes.length > 0);
    default:
      return null;
  }
}

/** How many of the misc rows the actor must see, `null` when the table has no rule for them */
function expectedMisc(entry: Rule, actor: Actor, total: number): number | null {
  switch (entry.rule) {
    case "profile":
      // Each member of the staff reads their own profile and no other
      return STAFF.includes(actor as Person) ? 1 : 0;
    case "links": {
      // The two people of a link read it, an admin reads all of them
      const own: Record<Actor, number> = { alice: total, bob: 0, dan: 0, carol: 1, erin: 1, rex: 1, gus: 1, root: total, anon: 0 };
      return own[actor];
    }
    case "admin":
      return actor === "root" ? total : 0;
    default:
      return null;
  }
}

const compare = (cell: Seen | undefined, set: RowSet, total: number, expected: boolean): string => {
  if (cell === undefined || cell === "denied") return `${cell ?? "missing"}`;
  return cell[set] === (expected ? total : 0) ? "ok" : `${cell[set]} of ${total}`;
};

describe("catalog", () => {
  it("classifies every table, view, materialized view and foreign table outside the system schemas", () => {
    // A new relation fails here on purpose: add it to MATRIX (public) or CLOSED_SCHEMAS, with a one line reason when it is not health data
    expect(relationProblems(relations, Object.keys(MATRIX), CLOSED_SCHEMAS)).toEqual([]);
  });

  it("gives a one line reason to every table that is not health data", () => {
    for (const [table, entry] of Object.entries(MATRIX)) {
      if (!entry.health) expect(entry.why.trim().length > 10 && !entry.why.includes("\n") && entry.why.length <= 120, table).toBe(true);
    }
  });

  it("finds no column of health data in a table marked as not health data", () => {
    const found: string[] = [];
    for (const [table, entry] of Object.entries(MATRIX)) {
      if (entry.health) continue;
      const names = healthMarkersIn([table, ...(columnsOf[table] ?? [])], entry.allowColumns);
      if (names.length > 0) found.push(`${table}: ${names.join(", ")}`);
    }
    // A table with such a column is health data: change its entry, or allow the column with a reason in `why`
    expect(found).toEqual([]);
  });

  it("recognizes the columns of health data", () => {
    expect(healthMarkersIn(["id", "kcal", "sleep_hours"])).toEqual(["kcal", "sleep_hours"]);
    expect(healthMarkersIn(["weight_kg"], ["weight_kg"])).toEqual([]);
  });

  it("has rows to compare in every table, so no check passes with nothing in it", () => {
    const empty: string[] = [];
    for (const [table, entry] of Object.entries(MATRIX)) {
      const sets: RowSet[] = ["links", "admin"].includes(entry.rule) ? ["misc"] : ["alice", "bob", "carol"];
      if (entry.rule === "profile") sets.push("misc");
      for (const set of sets) if ((rows[set][table] ?? []).length === 0) empty.push(`${table}:${set}`);
    }
    expect(empty).toEqual([]);
  });
});

describe("the classification of relations catches what is new", () => {
  const rel = (patch: Partial<Rel>): Rel => ({ schema: "public", name: "x", kind: "r", invoker: false, api: false, ...patch });
  const base = [rel({ name: "t" })];

  it("fails on a table nobody classified, in public or in another schema", () => {
    expect(relationProblems([...base, rel({ name: "new_table" })], ["t"], {})).toEqual(["new_table is not in the matrix"]);
    expect(relationProblems([...base, rel({ schema: "extra", name: "y" })], ["t"], {})).toEqual(["extra.y is not classified"]);
  });

  it("fails on a view that is not security_invoker and has an API privilege", () => {
    const open = relationProblems([rel({ name: "t", kind: "v", api: true })], ["t"], {});
    expect(open).toEqual(["view t is not security_invoker and an API role has a privilege on it"]);
    expect(relationProblems([rel({ name: "t", kind: "v", api: true, invoker: true })], ["t"], {})).toEqual([]);
    expect(relationProblems([rel({ name: "t", kind: "v" })], ["t"], {})).toEqual([]);
  });

  it("fails on a materialized view or a foreign table with an API privilege", () => {
    expect(relationProblems([rel({ name: "t", kind: "m", api: true })], ["t"], {})).toHaveLength(1);
    expect(relationProblems([rel({ name: "t", kind: "f", api: true })], ["t"], {})).toHaveLength(1);
  });

  it("fails on a relation of another schema that an API role can reach", () => {
    expect(relationProblems([rel({ schema: "auth", name: "u", api: true })], [], { "auth.u": "reason" })).toHaveLength(1);
  });

  it("says clearly when a classified table no longer exists", () => {
    expect(relationProblems(base, ["t", "gone"], {})).toEqual(["gone is classified here but no longer exists in the database, remove or rename the entry"]);
  });

  it("reads the options of a real view in the database", async () => {
    const throwaway = await createTestDb();
    try {
      await throwaway.exec(`
        CREATE VIEW public.open_view AS SELECT 1 AS a;
        CREATE VIEW public.safe_view WITH (security_invoker = true) AS SELECT 1 AS a;
        GRANT SELECT ON public.open_view, public.safe_view TO authenticated;
        CREATE SCHEMA extra;
        CREATE TABLE extra.t (a int);
      `);
      const problems = relationProblems(await readRelations(throwaway), tablesOfDatabase(await readRelations(throwaway)).filter((n) => !n.endsWith("_view")), CLOSED_SCHEMAS);
      expect(problems).toContain("view open_view is not security_invoker and an API role has a privilege on it");
      expect(problems).not.toContain("view safe_view is not security_invoker and an API role has a privilege on it");
      expect(problems).toContain("extra.t is not classified");
    } finally {
      await throwaway.close();
    }
  });
});

describe("who reads each table", () => {
  it.each(Object.keys(MATRIX))("%s", (table) => {
    const entry = MATRIX[table]!;
    const problems: string[] = [];
    for (const actor of ACTORS) {
      const cell = seen[actor][table];
      // Nobody that is not signed in reads anything, and nobody reads a closed table
      if (actor === "anon" || entry.rule === "closed") {
        if (cell !== "denied") problems.push(`${actor} can read the table`);
        continue;
      }
      if (cell === undefined || cell === "denied") {
        problems.push(`${actor} was denied or missing`);
        continue;
      }
      for (const set of ["alice", "bob", "carol"] as RowSet[]) {
        const expected = expectedVisible(entry, actor, set);
        if (expected === null) continue;
        const outcome = compare(cell, set, rows[set][table]!.length, expected);
        if (outcome !== "ok") problems.push(`${actor} sees ${outcome} of the ${set} rows, expected ${expected ? "all" : "none"}`);
      }
      const total = rows.misc[table]!.length;
      const expectedCount = expectedMisc(entry, actor, total);
      if (expectedCount !== null && cell.misc !== expectedCount) problems.push(`${actor} sees ${cell.misc} of the ${total} other rows, expected ${expectedCount}`);
    }
    expect(problems, table).toEqual([]);
  });

  it.each(Object.keys(MATRIX))("%s, for a coach with an accepted link, with each combination of scopes", (table) => {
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
      for (const set of ["alice", "bob", "carol"] as RowSet[]) {
        const expected = expectedVisible(entry, "carol", set, scopes);
        if (expected === null) continue;
        const outcome = compare(cell, set, rows[set][table]!.length, expected);
        if (outcome !== "ok") problems.push(`scopes [${key}]: sees ${outcome} of the ${set} rows, expected ${expected ? "all" : "none"}`);
      }
    }
    expect(problems, table).toEqual([]);
  });
});
