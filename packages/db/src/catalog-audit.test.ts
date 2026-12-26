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
  "a_default_privileges",
  "b_anon_relations",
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

/** The text without comments and without the content of quoted strings, for the scans below */
function stripped(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n")
    .replace(/'(?:[^']|'')*'/g, "''");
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
  const code = stripped(sqlText);

  it("runs inside a read only transaction that ends with ROLLBACK", () => {
    expect(code.trim().startsWith("BEGIN READ ONLY;")).toBe(true);
    expect(code.trim().endsWith("ROLLBACK;")).toBe(true);
    expect(code).toMatch(/SET LOCAL default_transaction_read_only = on;/);
    expect(code.match(/\bBEGIN\b/g)).toHaveLength(1);
    expect(code.match(/\bROLLBACK\b/g)).toHaveLength(1);
    expect(code).not.toMatch(/\b(COMMIT|SAVEPOINT|RELEASE)\b/i);
  });

  it("has no verb that writes and no call to a function that writes", () => {
    const verbs = /\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|GRANT|REVOKE|TRUNCATE|COPY|INTO|MERGE|VACUUM|ANALYZE|REINDEX|CLUSTER|LOCK|DO|CALL|EXECUTE|PREPARE|LISTEN|NOTIFY)\b/i;
    expect(code.match(verbs)).toBeNull();
    const writers =
      /\b(nextval|setval|set_config|lo_[a-z_]+|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|pg_notify|pg_switch_wal|pg_advisory[a-z_]*|dblink[a-z_]*|pg_file_[a-z_]+|pg_read_[a-z_]+|pg_write_[a-z_]+|pg_replication_[a-z_]+|txid_[a-z_]+|pg_create_[a-z_]+|pg_drop_[a-z_]+)\s*\(/i;
    expect(code.match(writers)).toBeNull();
    // The only statements are BEGIN, SET LOCAL, one SELECT and ROLLBACK
    const statements = code.split(";").map((s) => s.trim()).filter(Boolean);
    expect(statements.map((s) => s.split(/\s+/).slice(0, 2).join(" "))).toEqual(["BEGIN READ", "SET LOCAL", "SET LOCAL", "WITH ids(check_id)", "ROLLBACK"]);
  });

  it("reads only pg_catalog, never a table of the application", () => {
    expect(code).not.toMatch(/\b(public|app|auth|storage)\./i);
    const cteNames = [...code.matchAll(/(?:\bWITH|,)\s*(\w+)\s*(?:\([^)]*\))?\s*AS\s*\(/gi)].map((m) => (m[1] ?? "").toLowerCase());
    expect(cteNames).toEqual(["ids", "api", "sch", "rel", "fn", "dacl", "makers", "owners", "bad"]);
    const sources = [...code.matchAll(/\b(?:FROM|JOIN)\s+(LATERAL\s+)?([\w.]+|\()/gi)].map((m) => (m[2] ?? "").toLowerCase());
    expect(sources.length).toBeGreaterThan(30);
    for (const source of sources) {
      const ok = source === "(" || source.startsWith("pg_catalog.") || cteNames.includes(source);
      expect(ok, `${source} is not a catalog relation or a CTE`).toBe(true);
    }
  });

  it("keeps its allow lists equal to the ones of rls-audit.test.ts", () => {
    const audit = readFileSync(join(import.meta.dirname, "rls-audit.test.ts"), "utf8");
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
    // The open policies list of rls-audit.test.ts has to stay empty, this file has no allow list for it
    expect(audit).toMatch(/openPolicies = new Map<string, string>\(\);/);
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
    name: "authenticated with SUPERUSER",
    fails: "k_api_roles_no_bypass",
    up: "ALTER ROLE authenticated SUPERUSER;",
    down: "ALTER ROLE authenticated NOSUPERUSER;",
  },
];

describe("audit-catalog.sql catches a deliberate mutation", () => {
  it("covers every pass or fail check with at least one mutation", () => {
    expect([...new Set(mutations.map((m) => m.fails))].sort()).toEqual([...PASS_FAIL].sort());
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
