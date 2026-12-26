import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";

// Tests for packages/db/scripts/audit-catalog.sql (issue 151, docs/catalog-audit.md). The owner runs that file on the real databases.
// Here it runs on the PGlite shim, which does not reproduce the default privileges of Supabase, so a pass here says the file works,
// not that the real catalog is right. A deliberate mutation per check shows that each check can fail.

const sqlPath = join(import.meta.dirname, "..", "scripts", "audit-catalog.sql");
const sqlText = readFileSync(sqlPath, "utf8");

const PASS_FAIL = [
  "a0_scope_floor",
  "a_default_privileges",
  "b_anon_relations",
  "b2_anon_sequences",
  "b3_anon_schema_rights",
  "c_anon_columns",
  "d_rls_enabled",
  "e_rls_not_forced",
  "f_policy_present",
  "g_no_open_policy",
  "h_views_invoker",
  "i1_definer_search_path",
  "i2_definer_anon_execute",
  "i3_definer_public_execute",
  "j1_owner_not_api_role",
  "j2_single_owner",
  "k_api_roles_no_bypass",
];
const INFO = [
  "a_info_other_role_defaults",
  "b_info_managed_schemas",
  "i_info_definer_inventory",
  "i_info_rls_auto_enable",
  "k_info_privileged_roles",
  "l_info_exposed_schemas_dashboard",
  "l_info_exposed_schemas_setting",
  "z_info_scope",
];

type Row = { check_id: string; status: string; detail: string };

/** Runs the whole file, BEGIN to ROLLBACK, and returns the rows of its one SELECT */
async function runAudit(db: PGlite): Promise<Row[]> {
  const results = await db.exec(sqlText);
  const select = results.find((r) => r.fields.some((f) => f.name === "check_id"));
  expect(select, "the file returns one result set with check_id").toBeDefined();
  return select?.rows as Row[];
}

function statusOf(rows: Row[]): Record<string, string> {
  return Object.fromEntries(rows.map((r) => [r.check_id, r.status]));
}

// The scanner is one pass: it removes comments (line and block) and string literals, then checks the rest against allow lists.
// It is a second guard. The real one is BEGIN READ ONLY at the top of the file, plus the exact statement list below: a first statement
// such as SET TRANSACTION READ WRITE would succeed inside the transaction, so the list is what keeps it out
const WRITE_WORDS =
  /\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|GRANT|REVOKE|TRUNCATE|COPY|INTO|MERGE|VACUUM|ANALYZE|REINDEX|CLUSTER|LOCK|DO|CALL|EXECUTE|PREPARE|LISTEN|NOTIFY|COMMIT|ABORT|SAVEPOINT|RELEASE)\b/i;
// Named on purpose although the allow list already refuses them, so the reason shows in the problem text
const WRITE_FUNCTIONS =
  /\b(nextval|setval|lastval|set_config|lo_[a-z_]+|lowrite|loread|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|pg_notify|pg_switch_wal|pg_advisory[a-z_]*|pg_try_advisory[a-z_]*|pg_logical_emit_message|pg_stat_reset[a-z_]*|pg_export_snapshot|dblink[a-z_]*|pg_file_[a-z_]+|pg_read_[a-z_]+|pg_write_[a-z_]+|pg_replication_[a-z_]+|txid_[a-z_]+|pg_create_[a-z_]+|pg_drop_[a-z_]+)\b/i;
// Functions the file may call: read only catalog functions and plain value functions
const ALLOWED_FUNCTIONS = new Set([
  "has_table_privilege", "has_column_privilege", "has_any_column_privilege", "has_function_privilege", "has_sequence_privilege", "has_schema_privilege",
  "quote_ident", "regexp_replace", "coalesce", "lower", "replace", "left", "length", "md5", "oidvectortypes", "pg_get_userbyid", "aclexplode",
  "unnest", "array_agg", "array_to_string", "string_agg", "count",
]);
// Words that can stand before a parenthesis without being a call, and the names the file gives to a CTE or a table alias with columns
const BEFORE_PAREN = new Set([
  "in", "as", "any", "all", "exists", "and", "or", "not", "on", "when", "then", "else", "select", "from", "join", "values", "where", "union",
  "filter", "case", "using", "having", "by", "distinct", "lateral", "over", "with", "intersect", "except", "limit",
]);
const ALIASES_WITH_COLUMNS = new Set(["ids", "bad", "p", "v", "s"]);
const EXPECTED_STATEMENTS = ["BEGIN READ ONLY", "SET LOCAL default_transaction_read_only = on", "SET LOCAL statement_timeout = ''"];

/** Removes comments and string literals. A quoted name is unquoted, so pg_catalog."set_config"( reads as a call to set_config */
function strip(text: string): { code: string; problems: string[] } {
  const problems: string[] = [];
  let code = "";
  let i = 0;
  while (i < text.length) {
    const two = text.slice(i, i + 2);
    const ch = text[i] ?? "";
    if (two === "--") {
      while (i < text.length && text[i] !== "\n") i++;
      code += " ";
    } else if (two === "/*") {
      let depth = 1;
      i += 2;
      while (i < text.length && depth > 0) {
        if (text.slice(i, i + 2) === "/*") {
          depth++;
          i += 2;
        } else if (text.slice(i, i + 2) === "*/") {
          depth--;
          i += 2;
        } else i++;
      }
      if (depth > 0) problems.push("unterminated block comment");
      code += " ";
    } else if (ch === "'") {
      i++;
      let closed = false;
      while (i < text.length) {
        if (text[i] === "'" && text[i + 1] === "'") i += 2;
        else if (text[i] === "'") {
          closed = true;
          i++;
          break;
        } else i++;
      }
      if (!closed) problems.push("unterminated string literal");
      code += "''";
    } else if (ch === '"') {
      i++;
      let name = "";
      while (i < text.length && text[i] !== '"') name += text[i++];
      i++;
      code += name.toLowerCase().replace(/[^a-z0-9_]/g, "_");
    } else {
      if (ch === "$") problems.push("dollar sign outside a string");
      code += ch;
      i++;
    }
  }
  if (/\b[eEuU]&?''/.test(code)) problems.push("escape or unicode string literal");
  return { code, problems };
}

/** The first token of every item after FROM, taking commas and JOIN as separators, at the depth of that FROM */
function fromSources(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/\bfrom\b/gi)) {
    let depth = 0;
    let segment = "";
    const parts: string[] = [];
    for (let i = m.index + 4; i < code.length; i++) {
      const ch = code[i] ?? "";
      const atWordStart = !/\w/.test(code[i - 1] ?? " ");
      if (depth === 0 && atWordStart && /^(where|group|order|having|union|limit|except|intersect|window)\b/i.test(code.slice(i))) break;
      if (depth === 0 && ch === ";") break;
      if (ch === ")" && depth === 0) break;
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (depth === 0 && ch === ",") {
        parts.push(segment);
        segment = "";
      } else if (depth === 0 && atWordStart && /^join\b/i.test(code.slice(i))) {
        parts.push(segment);
        segment = "";
        i += 3;
      } else segment += ch;
    }
    parts.push(segment);
    for (const part of parts) {
      const item = part.trim().replace(/^lateral\s+/i, "");
      if (item === "") continue;
      out.push(item.startsWith("(") ? "(" : (/^[\w.]+/.exec(item)?.[0] ?? item).toLowerCase());
    }
  }
  return out;
}

/** Everything the file must not do. An empty list means it is a read only catalog query inside the one allowed shape */
function scanReadOnlySql(text: string): string[] {
  const { code, problems } = strip(text);
  const found = [...problems];
  const verb = WRITE_WORDS.exec(code);
  if (verb) found.push(`write verb ${verb[0]}`);
  const writer = WRITE_FUNCTIONS.exec(code);
  if (writer) found.push(`write function ${writer[0]}`);
  const statements = code.split(";").map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);
  const head = statements.slice(0, 3);
  if (JSON.stringify(head) !== JSON.stringify(EXPECTED_STATEMENTS)) found.push(`the first statements are ${JSON.stringify(head)}`);
  if (statements.length !== 5 || !(statements[3] ?? "").startsWith("WITH ids(check_id) AS (") || statements[4] !== "ROLLBACK") {
    found.push("the statements are not BEGIN READ ONLY, two SET LOCAL, one SELECT and ROLLBACK");
  }
  if (/\b(public|app|auth|storage)\./i.test(code)) found.push("a relation of an application schema");
  const lower = code.toLowerCase();
  const cteNames = [...lower.matchAll(/(?:\bwith|,)\s*(\w+)\s*(?:\([^)]*\))?\s*as\s*\(/g)].map((m) => m[1] ?? "");
  for (const source of fromSources(lower)) {
    if (!(source === "(" || source.startsWith("pg_catalog.") || cteNames.includes(source))) found.push(`source ${source} is not a catalog relation`);
  }
  for (const m of lower.matchAll(/([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*)\s*\(/g)) {
    const name = (m[1] ?? "").replace(/^pg_catalog\./, "");
    if (BEFORE_PAREN.has(name) || ALIASES_WITH_COLUMNS.has(name) || cteNames.includes(name)) continue;
    if (!ALLOWED_FUNCTIONS.has(name)) found.push(`function ${name} is not in the allow list`);
  }
  return found;
}

let db: PGlite;
let baseline: Row[];
beforeAll(async () => {
  db = await createTestDb();
  baseline = await runAudit(db);
}, 60_000);
afterAll(async () => {
  await db.close();
});

describe("audit-catalog.sql text", () => {
  const code = strip(sqlText).code;

  it("has nothing the scanner refuses", () => {
    expect(scanReadOnlySql(sqlText)).toEqual([]);
  });

  it("starts with BEGIN READ ONLY and ends with ROLLBACK", () => {
    expect(code.trim().startsWith("BEGIN READ ONLY;")).toBe(true);
    expect(code.trim().endsWith("ROLLBACK;")).toBe(true);
    expect(code.match(/\bBEGIN\b/g)).toHaveLength(1);
    expect(code.match(/\bROLLBACK\b/g)).toHaveLength(1);
  });

  it("reads many catalog relations and calls several functions, so the scanner is not looking at nothing", () => {
    expect(fromSources(code.toLowerCase()).length).toBeGreaterThan(30);
    expect(code.match(/has_[a-z_]+_privilege\s*\(/gi)?.length).toBeGreaterThan(8);
  });

  it("keeps its allow lists equal to the ones of rls-audit.test.ts and definer-scope.test.ts", () => {
    const audit = readFileSync(join(import.meta.dirname, "rls-audit.test.ts"), "utf8");
    const scope = readFileSync(join(import.meta.dirname, "definer-scope.test.ts"), "utf8");
    const listOf = (name: string, source: string): string[] => {
      const match = new RegExp(`${name}\\s*=\\s*new Set\\(\\[([^\\]]*)\\]\\)`).exec(source);
      expect(match, `${name} not found`).not.toBeNull();
      return [...(match?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "").sort();
    };
    const noPolicy = listOf("tablesWithoutPolicies", audit).map((t) => `public.${t}`);
    const anonRuns = listOf("openBeforeSignIn", audit).map((f) => `public.${f}`);
    const supabase = listOf("supabaseFunctions", audit);
    const fromSql = (marker: RegExp): string[] => {
      const match = marker.exec(sqlText);
      expect(match, `${marker} not found in the SQL`).not.toBeNull();
      return [...(match?.[1] ?? "").matchAll(/'([^']+)'/g)].map((m) => m[1] ?? "").sort();
    };
    expect(fromSql(/NOT IN \(('public\.auth_attempts'[^)]*)\)/)).toEqual(noPolicy);
    expect(fromSql(/f\.sig NOT IN \(([^\n]*check_auth_throttle[^\n]*)\)\n/)).toEqual(anonRuns);
    expect(fromSql(/f\.sig <> ('public\.rls_auto_enable\(\)')/)).toEqual(supabase);
    // definer-scope.test.ts classifies the same functions as exceptions, with the state the reason claims
    for (const sig of anonRuns) {
      const name = sig.replace(/\(.*$/, "").replace("public.", "");
      expect(scope, `${name} is not an exception with API execution in definer-scope.test.ts`).toMatch(
        new RegExp(`"public\\.${name}\\([^"]*\\)": \\{\\s*kind: "exception"[\\s\\S]*?apiCanRun: true`),
      );
    }
    expect(scope).toMatch(/"public\.rls_auto_enable\(\)": \{\s*kind: "exception"[\s\S]*?apiCanRun: false/);
    // The open policies list of rls-audit.test.ts has to stay empty, this file has no allow list for it
    expect(audit).toMatch(/openPolicies = new Map<string, string>\(\);/);
  });
});

describe("the scanner refuses what a read only file must not hold", () => {
  const wrap = (body: string): string => `BEGIN READ ONLY;\nSET LOCAL default_transaction_read_only = on;\nSET LOCAL statement_timeout = '30s';\n${body};\nROLLBACK;`;
  const good = "WITH ids(check_id) AS (VALUES ('a')) SELECT * FROM ids";
  const cases: [string, string, RegExp][] = [
    ["a quoted call to set_config", `${good} UNION ALL SELECT pg_catalog."set_config"('a', 'b', false)`, /set_config/],
    ["a plain call to set_config", `${good} UNION ALL SELECT set_config('a', 'b', false)`, /set_config/],
    ["an advisory lock", `${good} UNION ALL SELECT pg_try_advisory_lock(1)::text`, /pg_try_advisory_lock/],
    ["lastval", `${good} UNION ALL SELECT lastval()::text`, /lastval/],
    ["a large object write", `${good} UNION ALL SELECT lowrite(1, 'x')::text`, /lowrite/],
    ["a logical message", `${good} UNION ALL SELECT pg_logical_emit_message(true, 'a', 'b')::text`, /pg_logical_emit_message/],
    ["a statistics reset", `${good} UNION ALL SELECT pg_stat_reset()::text`, /pg_stat_reset/],
    ["a snapshot export", `${good} UNION ALL SELECT pg_export_snapshot()`, /pg_export_snapshot/],
    ["a function that is not in the allow list", `${good} UNION ALL SELECT pg_sleep(1)::text`, /pg_sleep/],
    ["a table of the application after a comma", `WITH ids(check_id) AS (VALUES ('a')) SELECT * FROM ids, public.profiles`, /public\.profiles|application schema/],
    ["a table of the application after a comma in a catalog join", `WITH ids(check_id) AS (VALUES ('a')) SELECT 1 FROM pg_catalog.pg_class c, app.t`, /app\.t|application schema/],
    ["a table of the application after a JOIN", `WITH ids(check_id) AS (VALUES ('a')) SELECT 1 FROM pg_catalog.pg_class c CROSS JOIN other.t`, /other\.t/],
    ["a table of the application inside a subquery", `WITH ids(check_id) AS (VALUES ('a')) SELECT 1 FROM ids WHERE EXISTS (SELECT 1 FROM health_logs)`, /health_logs/],
    ["a DELETE after a dash dash inside a string", `${good}; SELECT '--'; DELETE FROM pg_catalog.pg_class; SELECT '--'`, /DELETE/],
    ["a DROP after a block comment", `${good}; /* hidden */ DROP TABLE x`, /DROP/],
    ["an unterminated string", `${good} UNION ALL SELECT 'abc`, /unterminated/],
    ["a dollar quoted body", `${good}; SELECT $$ x $$`, /dollar/],
  ];
  for (const [name, body, expected] of cases) {
    it(`refuses ${name}`, () => {
      expect(scanReadOnlySql(wrap(body)).join("\n")).toMatch(expected);
    });
  }

  it("refuses SET TRANSACTION READ WRITE as a first statement, through the statement list", () => {
    const text = `BEGIN READ ONLY;\nSET TRANSACTION READ WRITE;\nSET LOCAL statement_timeout = '30s';\n${good};\nROLLBACK;`;
    expect(scanReadOnlySql(text).join("\n")).toMatch(/first statements/);
  });

  it("refuses a file with a COMMIT, an extra statement or no ROLLBACK", () => {
    expect(scanReadOnlySql(wrap(good).replace("ROLLBACK;", "COMMIT;")).length).toBeGreaterThan(0);
    expect(scanReadOnlySql(wrap(`${good}; SELECT 1`)).length).toBeGreaterThan(0);
    expect(scanReadOnlySql(wrap(good).replace("ROLLBACK;", "")).length).toBeGreaterThan(0);
  });

  it("accepts a dash dash inside a string, a comment with a write verb, and a catalog read", () => {
    expect(scanReadOnlySql(wrap(`${good} UNION ALL SELECT '-- not a comment' -- DROP TABLE in a comment\n`))).toEqual([]);
    expect(scanReadOnlySql(wrap(`${good} /* DELETE */ UNION ALL SELECT relname::text FROM pg_catalog.pg_class`))).toEqual([]);
  });
});

describe("audit-catalog.sql on the migrated shim", () => {
  it("returns exactly one row per check, with an allowed status", () => {
    const ids = baseline.map((r) => r.check_id);
    expect([...ids].sort()).toEqual([...PASS_FAIL, ...INFO].sort());
    expect(new Set(ids).size).toBe(ids.length);
    for (const row of baseline) {
      const allowed = INFO.includes(row.check_id) ? ["info"] : ["pass", "fail"];
      expect(allowed, `${row.check_id} has status ${row.status}`).toContain(row.status);
      expect(typeof row.detail).toBe("string");
    }
  });

  it("passes every pass or fail check", () => {
    // The shim has the default state of our migrations: no default privilege, no grant to anon besides two functions that run before sign in.
    // It does not have what Supabase adds on a real project (default privileges of its admin role, the real helper, service_role),
    // so a pass here does not replace the run on the real databases
    const failing = baseline.filter((r) => PASS_FAIL.includes(r.check_id) && r.status !== "pass");
    expect(failing).toEqual([]);
  });

  it("looks at the schemas of the app and says how much it saw", () => {
    const scope = baseline.find((r) => r.check_id === "z_info_scope")?.detail ?? "";
    // A floor against an empty read, not the expected count. Do not raise it with each table
    expect(Number(/ours_tables=(\d+)/.exec(scope)?.[1])).toBeGreaterThan(30);
    expect(Number(/checked_definer_functions=(\d+)/.exec(scope)?.[1])).toBeGreaterThan(20);
  });

  it("reports the stub of the shim for rls_auto_enable, which is not the real event trigger helper", () => {
    // KNOWN DIFFERENCE: the shim defines public.rls_auto_enable as a plain SQL function that returns void (testing/pglite.ts).
    // On Supabase it is an event trigger function. The row tells the owner what the real one is, so the shim cannot be trusted for it
    const detail = baseline.find((r) => r.check_id === "i_info_rls_auto_enable")?.detail ?? "";
    expect(detail).toContain("expected_shape=false");
    expect(detail).toContain("definer=true");
    expect(detail).toMatch(/body_length=\d+ body_md5=[0-9a-f]{32} body_start=/);
  });

  it("shows no more than 10 names per check and no value of a row", () => {
    for (const row of baseline) expect(row.detail.length, row.check_id).toBeLessThan(1500);
    expect(baseline.find((r) => r.check_id === "k_info_privileged_roles")?.detail).toContain("service_role: absent");
    expect(baseline.find((r) => r.check_id === "l_info_exposed_schemas_setting")?.detail).toContain("not found");
  });

  it("leaves the database as it was", async () => {
    const again = await runAudit(db);
    expect(again).toEqual(baseline);
    const open = await db.query<{ transaction_read_only: string }>("SHOW transaction_read_only");
    expect(open.rows[0]?.transaction_read_only).toBe("off");
  });
});

// A mutation changes the shim, runs the file, expects the named check to fail, and puts the shim back
type Mutation = { name: string; fails: string; stillPasses?: string[]; up: string; down: string; detail?: RegExp };

const scratchTable = `
  CREATE TABLE public.zz_scratch (id int, owner uuid);
  ALTER TABLE public.zz_scratch ENABLE ROW LEVEL SECURITY;
  CREATE POLICY zz_own ON public.zz_scratch FOR SELECT TO authenticated USING (owner = auth.uid());
`;
const dropScratch = "DROP TABLE IF EXISTS public.zz_scratch CASCADE;";

const mutations: Mutation[] = [
  {
    name: "a default privilege that gives a new table to anon",
    fails: "a_default_privileges",
    up: "ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT ON TABLES TO anon;",
    down: "ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE SELECT ON TABLES FROM anon;",
    detail: /in app kind r to anon/,
  },
  {
    name: "a global default privilege that gives a new function to anon",
    fails: "a_default_privileges",
    up: "ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO anon;",
    down: "ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM anon;",
    detail: /all schemas kind f to anon/,
  },
  {
    name: "a table privilege for anon, TRUNCATE alone",
    fails: "b_anon_relations",
    up: `${scratchTable} GRANT TRUNCATE ON public.zz_scratch TO anon;`,
    down: dropScratch,
    detail: /public\.zz_scratch/,
  },
  {
    name: "a table privilege for anon through PUBLIC",
    fails: "b_anon_relations",
    up: `${scratchTable} GRANT REFERENCES ON public.zz_scratch TO PUBLIC;`,
    down: dropScratch,
  },
  {
    name: "a table privilege for anon through a role anon belongs to",
    fails: "b_anon_relations",
    up: `${scratchTable} CREATE ROLE zz_group NOLOGIN; GRANT zz_group TO anon; GRANT SELECT ON public.zz_scratch TO zz_group;`,
    down: `${dropScratch} REVOKE zz_group FROM anon; DROP ROLE zz_group;`,
  },
  {
    name: "a column privilege for anon, with no table privilege",
    fails: "c_anon_columns",
    stillPasses: ["b_anon_relations"],
    up: `${scratchTable} GRANT SELECT (id) ON public.zz_scratch TO anon;`,
    down: dropScratch,
    detail: /public\.zz_scratch\.id:SELECT/,
  },
  {
    name: "a table without row level security",
    fails: "d_rls_enabled",
    // The event trigger enforce_rls turns it on at creation, so it is turned off after
    up: "CREATE TABLE public.zz_scratch (id int); CREATE POLICY zz_p ON public.zz_scratch FOR SELECT TO authenticated USING (id = 1); ALTER TABLE public.zz_scratch DISABLE ROW LEVEL SECURITY;",
    down: dropScratch,
    detail: /public\.zz_scratch/,
  },
  {
    name: "FORCE ROW LEVEL SECURITY on a table",
    fails: "e_rls_not_forced",
    stillPasses: ["d_rls_enabled", "f_policy_present"],
    up: `${scratchTable} ALTER TABLE public.zz_scratch FORCE ROW LEVEL SECURITY;`,
    down: dropScratch,
  },
  {
    name: "a table with row level security and no policy",
    fails: "f_policy_present",
    stillPasses: ["d_rls_enabled"],
    up: "CREATE TABLE public.zz_scratch (id int); ALTER TABLE public.zz_scratch ENABLE ROW LEVEL SECURITY;",
    down: dropScratch,
  },
  {
    name: "a permissive policy USING (true) for authenticated",
    fails: "g_no_open_policy",
    up: `${scratchTable} CREATE POLICY zz_open ON public.zz_scratch FOR SELECT TO authenticated USING (true);`,
    down: dropScratch,
    detail: /public\.zz_scratch\.zz_open/,
  },
  {
    name: "a permissive policy WITH CHECK (true) for PUBLIC",
    fails: "g_no_open_policy",
    up: `${scratchTable} CREATE POLICY zz_open ON public.zz_scratch FOR INSERT TO public WITH CHECK (true);`,
    down: dropScratch,
  },
  {
    name: "a permissive policy USING (1 = 1) for anon",
    fails: "g_no_open_policy",
    up: `${scratchTable} CREATE POLICY zz_open ON public.zz_scratch FOR SELECT TO anon USING (1 = 1);`,
    down: dropScratch,
  },
  {
    name: "a view that is not security_invoker and that anon can read",
    fails: "h_views_invoker",
    up: "CREATE VIEW public.zz_view AS SELECT 1 AS a; GRANT SELECT ON public.zz_view TO anon;",
    down: "DROP VIEW public.zz_view;",
    detail: /public\.zz_view \(v\)/,
  },
  {
    name: "a view that is not security_invoker and that authenticated can read",
    fails: "h_views_invoker",
    up: "CREATE VIEW public.zz_view AS SELECT 1 AS a; GRANT SELECT ON public.zz_view TO authenticated;",
    down: "DROP VIEW public.zz_view;",
  },
  {
    name: "a materialized view that authenticated can read",
    fails: "h_views_invoker",
    up: "CREATE MATERIALIZED VIEW public.zz_matview AS SELECT 1 AS a; GRANT SELECT ON public.zz_matview TO authenticated;",
    down: "DROP MATERIALIZED VIEW public.zz_matview;",
    detail: /public\.zz_matview \(m\)/,
  },
  {
    name: "a definer function without a fixed search_path",
    fails: "i1_definer_search_path",
    stillPasses: ["i2_definer_anon_execute", "i3_definer_public_execute"],
    // A new function keeps the PostgreSQL default, execute for PUBLIC, until a migration revokes it (function-grants.test.ts), so the case revokes it
    up: "CREATE FUNCTION public.zz_fn() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$; REVOKE EXECUTE ON FUNCTION public.zz_fn() FROM PUBLIC;",
    down: "DROP FUNCTION public.zz_fn();",
    detail: /public\.zz_fn\(\)/,
  },
  {
    name: "a definer function in app with the default PUBLIC execute",
    fails: "i3_definer_public_execute",
    // No default privilege exists for the app schema, so the function keeps the PUBLIC execute right, and anon gets it through PUBLIC
    up: "CREATE FUNCTION app.zz_fn() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT 1 $$;",
    down: "DROP FUNCTION app.zz_fn();",
    detail: /app\.zz_fn\(\)/,
  },
  {
    name: "a definer function that anon can run",
    fails: "i2_definer_anon_execute",
    stillPasses: ["i3_definer_public_execute"],
    up: `CREATE FUNCTION public.zz_fn() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT 1 $$;
         REVOKE EXECUTE ON FUNCTION public.zz_fn() FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.zz_fn() TO anon;`,
    down: "DROP FUNCTION public.zz_fn();",
  },
  {
    name: "a table owned by an API role",
    fails: "j1_owner_not_api_role",
    up: `${scratchTable} ALTER TABLE public.zz_scratch OWNER TO authenticated;`,
    down: dropScratch,
    detail: /public\.zz_scratch owner authenticated/,
  },
  {
    name: "a definer function owned by an API role",
    fails: "j1_owner_not_api_role",
    up: `CREATE FUNCTION public.zz_fn() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT 1 $$;
         ALTER FUNCTION public.zz_fn() OWNER TO anon;`,
    down: "DROP FUNCTION public.zz_fn();",
  },
  {
    name: "a second owner that is not an API role",
    fails: "j2_single_owner",
    stillPasses: ["j1_owner_not_api_role"],
    up: `CREATE ROLE zz_owner NOLOGIN; ${scratchTable} ALTER TABLE public.zz_scratch OWNER TO zz_owner;`,
    down: `${dropScratch} DROP ROLE zz_owner;`,
    detail: /owner zz_owner/,
  },
  {
    name: "anon with BYPASSRLS",
    fails: "k_api_roles_no_bypass",
    up: "ALTER ROLE anon BYPASSRLS;",
    down: "ALTER ROLE anon NOBYPASSRLS;",
    detail: /anon superuser=false bypassrls=true/,
  },
  {
    name: "a default privilege that gives a new table to anon in a third schema",
    fails: "a_default_privileges",
    up: "CREATE SCHEMA zz_third; ALTER DEFAULT PRIVILEGES IN SCHEMA zz_third GRANT SELECT ON TABLES TO anon;",
    down: "DROP SCHEMA zz_third CASCADE;",
    detail: /in zz_third kind r to anon/,
  },
  {
    name: "a sequence that anon can use",
    fails: "b2_anon_sequences",
    up: "CREATE SEQUENCE public.zz_seq; GRANT USAGE ON SEQUENCE public.zz_seq TO anon;",
    down: "DROP SEQUENCE public.zz_seq;",
    detail: /public\.zz_seq/,
  },
  {
    name: "CREATE on the public schema for anon",
    fails: "b3_anon_schema_rights",
    up: "GRANT CREATE ON SCHEMA public TO anon;",
    down: "REVOKE CREATE ON SCHEMA public FROM anon;",
    detail: /public CREATE/,
  },
  {
    name: "USAGE on the app schema for anon",
    fails: "b3_anon_schema_rights",
    up: "GRANT USAGE ON SCHEMA app TO anon;",
    down: "REVOKE USAGE ON SCHEMA app FROM anon;",
    detail: /app USAGE/,
  },
  {
    name: "a view with a column privilege for anon and no table privilege",
    fails: "h_views_invoker",
    up: "CREATE VIEW public.zz_view AS SELECT 1 AS a; GRANT SELECT (a) ON public.zz_view TO anon;",
    down: "DROP VIEW public.zz_view;",
  },
  {
    name: "a view with a column privilege for authenticated and no table privilege",
    fails: "h_views_invoker",
    up: "CREATE VIEW public.zz_view AS SELECT 1 AS a; GRANT UPDATE (a) ON public.zz_view TO authenticated;",
    down: "DROP VIEW public.zz_view;",
  },
  {
    name: "a view with security_invoker set to false",
    fails: "h_views_invoker",
    up: "CREATE VIEW public.zz_view WITH (security_invoker = false) AS SELECT 1 AS a; GRANT SELECT ON public.zz_view TO anon;",
    down: "DROP VIEW public.zz_view;",
  },
  {
    name: "a view with the short spelling t, which PostgreSQL reads as true but the check fails on the safe side",
    fails: "h_views_invoker",
    up: "CREATE VIEW public.zz_view WITH (security_invoker = t) AS SELECT 1 AS a; GRANT SELECT ON public.zz_view TO anon;",
    down: "DROP VIEW public.zz_view;",
  },
  {
    name: "authenticator with BYPASSRLS",
    fails: "k_api_roles_no_bypass",
    up: "CREATE ROLE authenticator NOLOGIN BYPASSRLS;",
    down: "DROP ROLE authenticator;",
    detail: /authenticator superuser=false bypassrls=true/,
  },
  {
    name: "authenticated with SUPERUSER",
    fails: "k_api_roles_no_bypass",
    up: "ALTER ROLE authenticated SUPERUSER;",
    down: "ALTER ROLE authenticated NOSUPERUSER;",
  },
];

describe("audit-catalog.sql catches a deliberate mutation", () => {
  it("covers every pass or fail check with at least one mutation", () => {
    // a0_scope_floor cannot be lowered on the shared database, it has its own case on an empty database below
    expect([...new Set(mutations.map((m) => m.fails)), "a0_scope_floor"].sort()).toEqual([...PASS_FAIL].sort());
  });

  for (const m of mutations) {
    it(`fails ${m.fails} on ${m.name}`, async () => {
      await db.exec(m.up);
      let mutated: Row[];
      try {
        mutated = await runAudit(db);
      } finally {
        await db.exec(m.down);
      }
      const row = mutated.find((r) => r.check_id === m.fails);
      expect(row?.status, `${m.fails} did not fail`).toBe("fail");
      if (m.detail) expect(row?.detail).toMatch(m.detail);
      for (const id of m.stillPasses ?? []) expect(statusOf(mutated)[id], `${id} should still pass`).toBe("pass");
      // The information rows never turn into pass or fail, and the rest of the file keeps one row per check
      expect(mutated.map((r) => r.check_id).sort()).toEqual([...PASS_FAIL, ...INFO].sort());
      // The mutation is undone: the next run is the baseline again
      expect(await runAudit(db)).toEqual(baseline);
    });
  }

  it("lets a security_invoker view with a grant pass, and a view nobody can read", async () => {
    await db.exec(`
      CREATE VIEW public.zz_safe WITH (security_invoker = true) AS SELECT 1 AS a;
      GRANT SELECT ON public.zz_safe TO authenticated, anon;
      CREATE VIEW public.zz_closed AS SELECT 1 AS a;
    `);
    try {
      const rows = await runAudit(db);
      expect(statusOf(rows).h_views_invoker).toBe("pass");
    } finally {
      await db.exec("DROP VIEW public.zz_safe; DROP VIEW public.zz_closed;");
    }
  });

  it("lets the two functions that run before sign in pass, and no other for anon", async () => {
    // They are the allow list. Taking the grant away from one is not a failure, giving the same grant to PUBLIC is
    const names = baseline.find((r) => r.check_id === "i2_definer_anon_execute");
    expect(names?.status).toBe("pass");
    await db.exec("GRANT EXECUTE ON FUNCTION public.check_auth_throttle(text, text, text) TO PUBLIC;");
    try {
      const rows = await runAudit(db);
      expect(statusOf(rows).i2_definer_anon_execute).toBe("pass");
      expect(statusOf(rows).i3_definer_public_execute).toBe("fail");
    } finally {
      await db.exec("REVOKE EXECUTE ON FUNCTION public.check_auth_throttle(text, text, text) FROM PUBLIC;");
    }
  });

  it("recognizes an event trigger helper shaped like the Supabase one", async () => {
    await db.exec(`
      DROP FUNCTION public.rls_auto_enable();
      CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
      DECLARE cmd record;
      BEGIN
        FOR cmd IN SELECT * FROM pg_event_trigger_ddl_commands() LOOP
          EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', cmd.object_identity);
        END LOOP;
      END $$;
      REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC;
    `);
    try {
      const rows = await runAudit(db);
      const detail = rows.find((r) => r.check_id === "i_info_rls_auto_enable")?.detail ?? "";
      expect(detail).toContain("expected_shape=true");
      expect(detail).toContain("returns=event_trigger");
      expect(detail).toContain("config=search_path=pg_catalog");
      // The Supabase helper is not judged by i1 whatever its search_path, the row above is where the owner reads it
      expect(statusOf(rows).i1_definer_search_path).toBe("pass");
    } finally {
      await db.exec(`
        DROP FUNCTION public.rls_auto_enable();
        CREATE FUNCTION public.rls_auto_enable() RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;
        REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
      `);
    }
  });

  it("reports the pgrst.db_schemas setting of a role when the catalog has it, names only", async () => {
    await db.exec(`CREATE ROLE zz_authenticator NOLOGIN; ALTER ROLE zz_authenticator SET pgrst.db_schemas = 'public'; ALTER ROLE zz_authenticator SET zz_other.secret = 'not shown';`);
    try {
      const rows = await runAudit(db);
      const detail = rows.find((r) => r.check_id === "l_info_exposed_schemas_setting")?.detail ?? "";
      expect(detail).toBe("zz_authenticator: pgrst.db_schemas=public");
      expect(detail).not.toContain("not shown");
    } finally {
      await db.exec("DROP ROLE zz_authenticator;");
    }
  });
});

describe("audit-catalog.sql reads the database it was pointed at", () => {
  it("fails the scope floor on an empty database, so an unmigrated one is not a false green", async () => {
    // Only the Supabase shim, no migration: every other check passes because there is nothing to judge
    const empty = await createTestDb({ migrate: false });
    try {
      const rows = await runAudit(empty);
      const floor = rows.find((r) => r.check_id === "a0_scope_floor");
      expect(floor?.status).toBe("fail");
      expect(floor?.detail).toContain("tables of ours: 0 (floor 30)");
      expect(floor?.detail).toContain("definer functions of ours: 1 (floor 20)");
      expect(rows.find((r) => r.check_id === "z_info_scope")?.detail).toContain("ours_tables=0");
    } finally {
      await empty.close();
    }
  });

  it("passes the scope floor on the migrated shim", () => {
    expect(statusOf(baseline).a0_scope_floor).toBe("pass");
  });

  it("says plainly when rls_auto_enable is gone, and does not fail on it", async () => {
    await db.exec("DROP FUNCTION public.rls_auto_enable();");
    try {
      const rows = await runAudit(db);
      expect(rows.find((r) => r.check_id === "i_info_rls_auto_enable")?.detail).toMatch(/^NOT FOUND: /);
    } finally {
      await db.exec(`
        CREATE FUNCTION public.rls_auto_enable() RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;
        REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
      `);
    }
    expect(await runAudit(db)).toEqual(baseline);
  });
});

describe("audit-catalog.sql output stays on one line", () => {
  const fields = (rows: Row[]) => rows.map((r) => [r.check_id, r.status, r.detail].join("|").split("|").length);

  it("keeps three fields for a name with a pipe, a quote and a new line", async () => {
    await db.exec(`CREATE TABLE public."zz|a'b
c" (id int); GRANT SELECT ON public."zz|a'b
c" TO anon;`);
    try {
      const rows = await runAudit(db);
      const row = rows.find((r) => r.check_id === "b_anon_relations");
      expect(row?.status).toBe("fail");
      expect(row?.detail).not.toMatch(/[\n\r|]/);
      expect(row?.detail).toContain("zz?a'b?c");
      expect(new Set(fields(rows))).toEqual(new Set([3]));
      for (const r of rows) expect(r.detail, r.check_id).not.toMatch(/[\n\r\t|]/);
    } finally {
      await db.exec(`DROP TABLE public."zz|a'b
c";`);
    }
  });

  it("shows the count and 10 names when more objects fail", async () => {
    const names = Array.from({ length: 12 }, (_, i) => `zz_many_${String(i).padStart(2, "0")}`);
    await db.exec(names.map((n) => `CREATE TABLE public.${n} (id int); GRANT SELECT ON public.${n} TO anon;`).join("\n"));
    try {
      const rows = await runAudit(db);
      const detail = rows.find((r) => r.check_id === "b_anon_relations")?.detail ?? "";
      expect(detail).toMatch(/^count=12 first=/);
      expect(detail.replace(/^count=12 first=/, "").split(", ")).toHaveLength(10);
    } finally {
      await db.exec(names.map((n) => `DROP TABLE public.${n};`).join("\n"));
    }
  });
});

describe("audit-catalog.sql known limits are pinned", () => {
  // check g sees only the literal true and 1 = 1. These shapes open a table and the check passes. What each policy lets an actor read
  // is compared per table in rls-matrix.test.ts, which covers the health data tables. If the check learns one of them, change this case
  it("does not see 2 > 1, auth.uid() IS NOT NULL, true OR x or a function that returns true", async () => {
    await db.exec(`
      ${scratchTable}
      CREATE FUNCTION public.zz_true() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE POLICY zz_gt ON public.zz_scratch FOR SELECT TO authenticated USING (2 > 1);
      CREATE POLICY zz_signed_in ON public.zz_scratch FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL);
      CREATE POLICY zz_true_or ON public.zz_scratch FOR DELETE TO authenticated USING (true OR owner = auth.uid());
      CREATE POLICY zz_fn ON public.zz_scratch FOR INSERT TO authenticated WITH CHECK (public.zz_true());
    `);
    try {
      const rows = await runAudit(db);
      expect(statusOf(rows).g_no_open_policy).toBe("pass");
    } finally {
      await db.exec(`${dropScratch} DROP FUNCTION public.zz_true();`);
    }
  });

  it("does not judge what authenticated may do, because it has grants by design", async () => {
    await db.exec(`
      ${scratchTable}
      GRANT SELECT, INSERT, UPDATE, DELETE ON public.zz_scratch TO authenticated;
      CREATE SEQUENCE public.zz_seq; GRANT USAGE ON SEQUENCE public.zz_seq TO authenticated;
    `);
    try {
      const rows = await runAudit(db);
      expect(rows.filter((r) => PASS_FAIL.includes(r.check_id) && r.status !== "pass")).toEqual([]);
    } finally {
      await db.exec(`${dropScratch} DROP SEQUENCE public.zz_seq;`);
    }
  });

  it("looks at the default privileges of the roles that own our objects only", async () => {
    await db.exec("CREATE ROLE zz_other NOLOGIN; ALTER DEFAULT PRIVILEGES FOR ROLE zz_other IN SCHEMA public GRANT SELECT ON TABLES TO anon;");
    try {
      const rows = await runAudit(db);
      expect(statusOf(rows).a_default_privileges).toBe("pass");
      expect(rows.find((r) => r.check_id === "a_info_other_role_defaults")?.detail).toContain("zz_other");
    } finally {
      await db.exec("ALTER DEFAULT PRIVILEGES FOR ROLE zz_other IN SCHEMA public REVOKE SELECT ON TABLES FROM anon; DROP ROLE zz_other;");
    }
  });

  it("lets a security_invoker view with the yes and on spellings pass", async () => {
    await db.exec(`
      CREATE VIEW public.zz_yes WITH (security_invoker = yes) AS SELECT 1 AS a;
      CREATE VIEW public.zz_on WITH (security_invoker = on) AS SELECT 1 AS a;
      GRANT SELECT ON public.zz_yes, public.zz_on TO anon, authenticated;
    `);
    try {
      expect(statusOf(await runAudit(db)).h_views_invoker).toBe("pass");
    } finally {
      await db.exec("DROP VIEW public.zz_yes, public.zz_on;");
    }
  });
});
