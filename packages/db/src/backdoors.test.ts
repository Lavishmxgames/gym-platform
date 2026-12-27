import type { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "./testing/pglite";

// Backdoor audit of the database, issue 39, docs/backdoors.md. It reads the catalog of a database built from the real migrations, so a new
// function, role, trigger or view is covered without editing this file. A new high privilege function fails here until it is listed with a
// kind and a reason. Adding an entry is a security review: say in the pull request who can call it and where the access is enforced.
// Related, not repeated here: rls-audit.test.ts (search_path and API roles on SECURITY DEFINER), function-grants.test.ts (anon and PUBLIC on
// every function), role-audit.test.ts (role changes and the admin list at work), policies.test.ts and supply-chain-controls.test.ts.

type Kind =
  /** Helper of the policies that reads the session (auth.uid()). Returns a boolean or an id, never a row of health data */
  | "policy-helper-session"
  /** Maps an id to a program id or owner id and ends in app.can_read_program(), so it returns NULL unless the caller may read the program */
  | "policy-helper-gated"
  /** Boolean about two ids, no session and no gate. Callable with ids the caller already holds, it reveals only whether they are linked */
  | "policy-helper-id"
  /** A function the web app calls as the person: it must act on auth.uid() */
  | "own-data-rpc"
  /**
   * The only kind that anon may execute, on purpose (ADR 0044). Runs before there is a session, so it cannot read auth.uid(). It takes keyed hashes
   * (64 hex characters, checked in the body), touches only the private table auth_throttle and returns nothing about any account
   */
  | "pre-session-throttle"
  /** A function that changes or lists accounts: it must check app.is_admin() itself */
  | "admin"
  /** A trigger function: it must not be executable by any API role */
  | "trigger"
  | "event-trigger"
  /** Created by the Supabase dashboard, not by us. Closed by migration 0002 */
  | "supabase";

type Entry = { kind: Kind; migration: string; reason: string };

/** Every SECURITY DEFINER function of the schemas app and public. The owner of all of them is the database owner (postgres), checked below. */
const SECURITY_DEFINER: Record<string, Entry> = {
  "app.is_admin": { kind: "policy-helper-session", migration: "0001", reason: "Says whether the session user is an admin. Every admin gate and policy uses it, it reads only the own profile" },
  "app.is_coach": { kind: "policy-helper-session", migration: "0001", reason: "Says whether the session user is a coach. Used by policies" },
  "app.coach_can": { kind: "policy-helper-session", migration: "0001", reason: "Says whether the session user is an accepted coach of a client with a scope. Used by policies" },
  "app.can_read_program": { kind: "policy-helper-session", migration: "0001", reason: "Own or coach read access to a program. Used by policies" },
  "app.can_write_program": { kind: "policy-helper-session", migration: "0001", reason: "Own or coach write access to a program. Used by policies" },
  "app.line_fits_log": { kind: "policy-helper-session", migration: "0014", reason: "Checks that a planned line fits the log of the session user. Used by a check of set_logs" },
  "app.user_of_workout_log": { kind: "policy-helper-session", migration: "0001", reason: "Owner of a workout log, only when the session may see it. Used by policies" },
  "app.log_links_ok": { kind: "policy-helper-id", migration: "0014", reason: "Boolean about two ids. Runs as owner so the policy of the log table is not applied twice. Open ids are random uuids" },
  "app.phase_in_program": { kind: "policy-helper-id", migration: "0001", reason: "Boolean about two ids. Used by policies" },
  "app.program_of_section": { kind: "policy-helper-gated", migration: "0001", reason: "Maps a section id to its program id, NULL unless the caller can read the program. Used by policies" },
  "app.program_of_week": { kind: "policy-helper-gated", migration: "0001", reason: "Maps a week id to its program id, NULL unless the caller can read the program. Used by policies" },
  "app.program_of_workout": { kind: "policy-helper-gated", migration: "0001", reason: "Maps a workout id to its program id, NULL unless the caller can read the program. Used by policies" },
  "app.program_of_workout_exercise": { kind: "policy-helper-gated", migration: "0001", reason: "Maps a workout exercise id to its program id, NULL unless the caller can read the program. Used by policies" },
  "app.program_user": { kind: "policy-helper-gated", migration: "0001", reason: "Maps a program id to its owner id. Used by policies. Returns NULL unless the caller can read the program" },
  "app.own_exercise_use": { kind: "own-data-rpc", migration: "0033", reason: "Counts where an own exercise is used, for the delete and merge screen" },
  "app.repoint_log_prescriptions": { kind: "own-data-rpc", migration: "0033", reason: "Moves the log prescriptions of an own exercise to a public one in the atomic merge" },
  "public.activate_meal_plan": { kind: "own-data-rpc", migration: "0040", reason: "Atomic activation of an own menu, one active menu" },
  "public.finish_meal_plan": { kind: "own-data-rpc", migration: "0040", reason: "Atomic finish of an own menu" },
  "public.activate_program": { kind: "own-data-rpc", migration: "0026", reason: "Atomic activation of an own program, one active program" },
  "public.finish_program": { kind: "own-data-rpc", migration: "0026", reason: "Atomic finish of an own program" },
  "public.begin_export_attempt": { kind: "own-data-rpc", migration: "0022", reason: "Counts the exports of the session user, 3 per hour. Writes the private auth_attempts table" },
  "public.begin_password_attempt": { kind: "own-data-rpc", migration: "0019", reason: "Counts the password attempts of the session user. Writes the private auth_attempts table" },
  "public.register_device": { kind: "own-data-rpc", migration: "0053", reason: "Records a salted hash of the browser family of the session person and says whether a new device notice may go out (ADR 0040). Takes no user id, writes only the private tables known_devices and device_secrets, closed to anon" },
  "public.pending_coach_requests": { kind: "own-data-rpc", migration: "0009", reason: "Lists the requests addressed to the session user as a coach, with no email" },
  "public.record_privacy_consent": { kind: "own-data-rpc", migration: "0031", reason: "Stores the consent date with the database clock on the own profile. The column has no grant for the API" },
  "public.erase_my_account": { kind: "own-data-rpc", migration: "0022", reason: "Erases the own account. Password proof and fresh sign in, the last admin is kept (ADR 0011). Since 0048 it also writes the id and date to the erasure log (ADR 0042)" },
  "public.purge_erasure_tombstones": { kind: "admin", migration: "0048", reason: "Deletes rows of the erasure log older than 180 days, admin only, takes no id. The API roles have no DELETE on the table (ADR 0042)" },
  "public.check_auth_throttle": { kind: "pre-session-throttle", migration: "0049", reason: "Says whether a sign in or recovery attempt may go on, from keyed hashes of the account and the address. Reads only auth_throttle, open to anon on purpose (ADR 0044)" },
  "public.record_auth_failure": { kind: "pre-session-throttle", migration: "0049", reason: "Counts one failed sign in or one recovery request for two keyed hashes. Writes only auth_throttle, bounded rows, open to anon on purpose (ADR 0044)" },
  "app.set_role": { kind: "admin", migration: "0001", reason: "The only writer of profiles.role. Admin only, never the own role, advisory lock, leaves at least one admin, audited (ADR 0006, ADR 0011)" },
  "public.admin_support_profiles": { kind: "admin", migration: "0022", reason: "Support list for admins with five basic columns, at most 100 rows. An admin cannot read profiles directly" },
  "app.handle_new_user": { kind: "trigger", migration: "0001", reason: "Creates the profile of a new account with role user, never from user metadata" },
  "app.erase_user_data": { kind: "trigger", migration: "0001", reason: "Removes the workout logs before an account is deleted so the delete always works" },
  "app.audit_role_change": { kind: "trigger", migration: "0022", reason: "Writes the append only role_audit row for every role change, from any path" },
  "app.limit_pending_coach_requests": { kind: "trigger", migration: "0009", reason: "Cap on pending coach requests, counts rows the caller cannot read" },
  "app.limit_write_rate": { kind: "trigger", migration: "0050", reason: "Counts one write per transaction for the session person and bucket, and refuses it over the limit (ADR 0046). Writes only the private table write_throttle, does nothing without a session, closed to every API role" },
  "app.limit_program_rows": { kind: "trigger", migration: "0011", reason: "Row caps of the program tables, counts rows across the owner" },
  "app.enforce_rls": { kind: "event-trigger", migration: "0001", reason: "Turns row level security on for every new table in public, so a table cannot be left open by mistake" },
  "public.rls_auto_enable": { kind: "supabase", migration: "0002", reason: "Created by the Supabase option Enable automatic RLS. Execute removed from every API role. No search_path of its own, it only enables RLS" },
};

const MIGRATION_FILES = migrationFiles();
const migrationText = (prefix: string) => {
  const file = MIGRATION_FILES.find((path) => path.replaceAll("\\", "/").split("/").pop()!.startsWith(`${prefix}_`));
  expect(file, `migration ${prefix}`).toBeDefined();
  return readFileSync(file!, "utf8");
};
/** The SQL of every migration without line comments, so a word in a comment is not a statement */
const code = MIGRATION_FILES.map((path) => ({ path: path.replaceAll("\\", "/").split("/").pop()!, text: readFileSync(path, "utf8").replace(/--[^\n]*/g, "") }));

type FnRow = {
  fn: string;
  kind: string;
  owner: string;
  definer: boolean;
  returns: string;
  authenticated: boolean;
  anon: boolean;
  uid: boolean;
  admin: boolean;
  gated: boolean;
};

let db: PGlite;
let functions: FnRow[];
beforeAll(async () => {
  db = await createTestDb();
  functions = (
    await db.query<FnRow>(`
      SELECT n.nspname || '.' || p.proname AS fn, p.prokind AS kind, pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS definer,
             p.prorettype::regtype::text AS returns,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
             has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
             p.prosrc ~ 'auth\\.uid\\(\\)' AS uid,
             p.prosrc ~ 'app\\.is_admin\\(\\)' AS admin,
             p.prosrc ~ 'app\\.can_read_program\\(' AS gated
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname IN ('app', 'public')
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
      ORDER BY 1`)
  ).rows;
});
afterAll(async () => {
  await db.close();
});

describe("functions with high privilege have an owner and a reason", () => {
  it("lists exactly the SECURITY DEFINER functions of the database, no more and no less", () => {
    const real = functions.filter((f) => f.definer).map((f) => f.fn);
    expect(real.length).toBeGreaterThan(25);
    expect(new Set(real).size, "an overload would share one entry, list it by hand").toBe(real.length);
    expect(real.sort()).toEqual(Object.keys(SECURITY_DEFINER).sort());
  });

  it("needs a kind, a migration that holds the function and a written reason for each entry", () => {
    for (const [name, entry] of Object.entries(SECURITY_DEFINER)) {
      expect(entry.reason.length, name).toBeGreaterThan(20);
      const bare = name.split(".")[1]!;
      expect(migrationText(entry.migration), `${name} in ${entry.migration}`).toContain(bare);
    }
  });

  it("has the database owner as the owner of every function, never another role", () => {
    expect(functions.filter((f) => f.owner !== "postgres").map((f) => f.fn)).toEqual([]);
  });

  it("has no function in a schema other than app, public and the Supabase auth schema", async () => {
    const result = await db.query<{ fn: string }>(`
      SELECT n.nspname || '.' || p.proname AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'app', 'public', 'auth') AND n.nspname NOT LIKE 'pg_%'
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')`);
    expect(result.rows).toEqual([]);
  });

  it("gives anon no execute on any function we own except the two throttle functions of ADR 0044, which run before a session exists", () => {
    expect(functions.filter((f) => f.anon).map((f) => f.fn).sort()).toEqual(["public.check_auth_throttle", "public.record_auth_failure"]);
    for (const [name, entry] of Object.entries(SECURITY_DEFINER)) expect(functions.find((f) => f.fn === name)?.anon ?? false, name).toBe(entry.kind === "pre-session-throttle");
  });

  it("holds each kind to its rule", () => {
    for (const row of functions.filter((f) => f.definer)) {
      const entry = SECURITY_DEFINER[row.fn]!;
      switch (entry.kind) {
        case "policy-helper-session":
        case "own-data-rpc":
          expect(row.uid, `${row.fn} must read auth.uid()`).toBe(true);
          expect(row.authenticated, row.fn).toBe(true);
          break;
        case "policy-helper-gated":
          expect(row.authenticated, row.fn).toBe(true);
          expect(row.returns, row.fn).toBe("uuid");
          expect(row.gated, `${row.fn} must end in app.can_read_program()`).toBe(true);
          break;
        case "policy-helper-id":
          expect(row.authenticated, row.fn).toBe(true);
          expect(row.returns, `${row.fn} returns a boolean only`).toBe("boolean");
          break;
        case "pre-session-throttle":
          expect(row.uid, `${row.fn} has no session, it must not read auth.uid()`).toBe(false);
          expect(row.anon, row.fn).toBe(true);
          expect(row.authenticated, row.fn).toBe(true);
          break;
        case "admin":
          expect(row.admin, `${row.fn} must check app.is_admin() itself`).toBe(true);
          expect(row.authenticated, row.fn).toBe(true);
          break;
        case "trigger":
          expect(row.returns, row.fn).toBe("trigger");
          expect(row.authenticated, `${row.fn} is a trigger, no API role may call it`).toBe(false);
          break;
        case "event-trigger":
          expect(row.returns, row.fn).toBe("event_trigger");
          expect(row.authenticated, row.fn).toBe(false);
          break;
        case "supabase":
          expect(row.authenticated, row.fn).toBe(false);
          break;
      }
    }
  });

  it("keeps the admin gate a short list: only three functions are kind admin", () => {
    expect(Object.entries(SECURITY_DEFINER).filter(([, e]) => e.kind === "admin").map(([name]) => name).sort()).toEqual(["app.set_role", "public.admin_support_profiles", "public.purge_erasure_tombstones"]);
  });
});

describe("only one function writes the role of a profile", () => {
  it("has app.set_role as the only function that updates profiles.role", async () => {
    const result = await db.query<{ fn: string }>(`
      SELECT n.nspname || '.' || p.proname AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname IN ('app', 'public') AND p.prokind = 'f' AND p.prosrc ~* '(update\\s+public\\.profiles(\\s+(as\\s+)?\\w+)?\\s+set[^;]*\\mrole\\M|do\\s+update\\s+set[^;]*\\mrole\\M|execute\\s[^;]*profiles)' ORDER BY 1`);
    expect(result.rows.map((r) => r.fn)).toEqual(["app.set_role"]);
  });

  it("has no migration statement outside set_role that sets a role to admin", () => {
    const hits = code.flatMap(({ path, text }) => [...text.matchAll(/\b(?:update|insert\s+into)\b[^;]*'admin'/gi)].map(() => path));
    expect(hits).toEqual([]);
  });

  it("gives the API no way to write a role directly", async () => {
    const result = await db.query<Record<string, boolean>>(`
      SELECT has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE') AS role_update,
             has_column_privilege('authenticated', 'public.profiles', 'role', 'INSERT') AS role_insert,
             has_table_privilege('authenticated', 'public.profiles', 'INSERT') AS profile_insert,
             has_table_privilege('authenticated', 'public.profiles', 'DELETE') AS profile_delete,
             has_table_privilege('authenticated', 'public.role_audit', 'INSERT') AS audit_insert,
             has_table_privilege('authenticated', 'public.role_audit', 'UPDATE') AS audit_update,
             has_table_privilege('authenticated', 'public.role_audit', 'DELETE') AS audit_delete,
             has_table_privilege('anon', 'public.profiles', 'SELECT') AS anon_profiles`);
    expect(Object.entries(result.rows[0]!).filter(([, open]) => open)).toEqual([]);
  });

  it("starts every new profile as a plain user", async () => {
    const result = await db.query<{ def: string }>(`SELECT pg_get_expr(d.adbin, d.adrelid) AS def FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
      WHERE d.adrelid = 'public.profiles'::regclass AND a.attname = 'role'`);
    expect(result.rows[0]!.def).toContain("'user'");
  });
});

describe("no account, role or password ships in a migration", () => {
  it("leaves an empty database after every migration: no user, no profile, no role audit row", async () => {
    const result = await db.query<{ users: number; profiles: number; audit: number }>(
      "SELECT (SELECT count(*)::int FROM auth.users) AS users, (SELECT count(*)::int FROM public.profiles) AS profiles, (SELECT count(*)::int FROM public.role_audit) AS audit",
    );
    expect(result.rows[0]).toEqual({ users: 0, profiles: 0, audit: 0 });
  });

  it("has no role created or changed, and no statement that skips row level security", () => {
    const banned = [
      /\bCREATE\s+(?:ROLE|USER|GROUP)\b/i,
      /\bALTER\s+(?:ROLE|USER|GROUP)\b/i,
      /\bSET\s+(?:SESSION\s+|LOCAL\s+)?ROLE\s+[A-Za-z'"]/i,
      /\bSESSION\s+AUTHORIZATION\b/i,
      /\bBYPASSRLS\b/i,
      /\bSUPERUSER\b/i,
      /\bNO\s+FORCE\s+ROW\s+LEVEL\s+SECURITY\b/i,
      /\bDISABLE\s+ROW\s+LEVEL\s+SECURITY\b/i,
      /\bSET\s+row_security\s*(?:=|TO)\s*off\b/i,
      /\bservice_role\b/i,
      /\bsupabase_admin\b/i,
    ];
    const hits = code.flatMap(({ path, text }) => banned.filter((rule) => rule.test(text)).map((rule) => `${path}: ${rule}`));
    expect(hits).toEqual([]);
  });

  it("has no insert into the auth tables, no password hash and no crypt call in a migration", () => {
    const hits = code.filter(({ text }) => /\binsert\s+into\s+auth\./i.test(text) || /\bcrypt\s*\(/i.test(text) || /encrypted_password/i.test(text)).map(({ path }) => path);
    expect(hits).toEqual([]);
  });

  it("grants only to authenticated, every grantee of every statement, never PUBLIC or anon", () => {
    // Limit: line comments are stripped first, a block comment or a grant built inside a string is not understood. The catalog tests above see the result
    const grantees = code.flatMap(({ path, text }) =>
      [...text.matchAll(/\bGRANT\b[^;]*?\bTO\s+([^;]+);/gi)].flatMap((m) =>
        m[1]!.split(",").map((grantee) => `${path}: ${grantee.trim().replace(/\s+WITH\s+GRANT\s+OPTION$/i, "")}`),
      ),
    );
    expect(grantees.length).toBeGreaterThan(20);
    // A grant inside a DO block is built with format(), its target is the text 'authenticated' followed by arguments
    // The one exception is migration 0049, which also opens its two throttle functions to anon (ADR 0044, the kind pre-session-throttle above)
    const open = (g: string) => /0049_auth_throttle[^:]*: (?:anon|authenticated)$/i.test(g);
    expect(grantees.filter((g) => !open(g) && !/: authenticated(?:'|$)/i.test(g) && !/: (?:r\.tbl|fn\.sig)\)?$/.test(g))).toEqual([]);
  });

  it("has no function of ours in the auth schema and no write to the auth tables except the deletes of erase_my_account", async () => {
    const result = await db.query<{ fn: string }>(`
      SELECT n.nspname || '.' || p.proname AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'auth'`);
    // auth.uid and auth.jwt are the stand ins of the test database for the two Supabase functions (the claim aal of ADR 0041 is read with auth.jwt)
    expect(result.rows.map((r) => r.fn).sort()).toEqual(["auth.jwt", "auth.uid"]);
    const hits = code.flatMap(({ path, text }) => [
      ...[...text.matchAll(/\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+auth\./gi)].map(() => `${path}: function in auth`),
      ...[...text.matchAll(/\b(?:UPDATE\s+auth\.|INSERT\s+INTO\s+auth\.|ALTER\s+TABLE\s+auth\.|CREATE\s+TRIGGER[^;]*\bON\s+auth\.(?!users))/gi)].map(() => `${path}: write to auth`),
    ]);
    expect(hits).toEqual([]);
  });

  it("has only the three roles of the test database, none of them added by a migration", async () => {
    const result = await db.query<{ rolname: string }>("SELECT rolname FROM pg_roles WHERE rolname NOT LIKE 'pg\\_%' ORDER BY 1");
    expect(result.rows.map((r) => r.rolname)).toEqual(["anon", "authenticated", "postgres"]);
  });
});

describe("what an API role holds on tables, schemas, triggers and views", () => {
  it("gives anon nothing in app and public: no usage on app, no table or sequence privilege", async () => {
    const result = await db.query<{ what: string }>(`
      SELECT 'usage app' AS what WHERE has_schema_privilege('anon', 'app', 'USAGE')
      UNION ALL SELECT 'table ' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('app', 'public') AND c.relkind IN ('r', 'p', 'v', 'm')
          AND c.relkind <> 'S' AND has_any_column_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
      UNION ALL SELECT 'sequence ' || sequencename FROM pg_sequences
        WHERE schemaname IN ('app', 'public') AND has_sequence_privilege('anon', (quote_ident(schemaname) || '.' || quote_ident(sequencename))::regclass, 'USAGE, SELECT, UPDATE')`);
    expect(result.rows).toEqual([]);
  });

  it("gives authenticated only select, insert, update and delete, never truncate, references or trigger", async () => {
    const result = await db.query<{ relname: string }>(`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('app', 'public') AND c.relkind IN ('r', 'p') AND has_table_privilege('authenticated', c.oid, 'TRUNCATE, REFERENCES, TRIGGER')`);
    expect(result.rows).toEqual([]);
  });

  it("has no table in the app schema and none that authenticated can read there", async () => {
    const result = await db.query<{ relname: string }>(`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'app' AND c.relkind IN ('r', 'p', 'v', 'm')`);
    expect(result.rows).toEqual([]);
  });

  it("has no view that runs as its owner, because a view like that skips row level security", async () => {
    const result = await db.query<{ relname: string; reloptions: string[] | null }>(`
      SELECT c.relname, c.reloptions FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')`);
    const open = result.rows.filter((r) => !(r.reloptions ?? []).includes("security_invoker=true") && !(r.reloptions ?? []).includes("security_invoker=on"));
    expect(open).toEqual([]);
  });

  it("has only the two sign up and delete triggers on auth.users", async () => {
    const result = await db.query<{ tgname: string; fn: string }>(`
      SELECT t.tgname, t.tgfoid::regproc::text AS fn FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = 'auth.users'::regclass ORDER BY 1`);
    expect(result.rows).toEqual([
      { tgname: "on_auth_user_created", fn: "app.handle_new_user" },
      { tgname: "on_auth_user_deleted", fn: "app.erase_user_data" },
    ]);
  });

  it("has only one event trigger, the one that turns row level security on", async () => {
    const result = await db.query<{ evtname: string }>("SELECT evtname FROM pg_event_trigger ORDER BY 1");
    expect(result.rows.map((r) => r.evtname)).toEqual(["enforce_rls"]);
  });

  it("has no policy open to every row for a write, such as WITH CHECK (true)", async () => {
    const result = await db.query<{ polname: string; tablename: string }>(`
      SELECT p.polname, p.polrelid::regclass::text AS tablename FROM pg_policy p
      WHERE p.polcmd <> 'r' AND (pg_get_expr(p.polqual, p.polrelid) IN ('true', '(true)') OR pg_get_expr(p.polwithcheck, p.polrelid) IN ('true', '(true)'))`);
    expect(result.rows).toEqual([]);
  });
});

describe("the owner of the code that decides access", () => {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..");
  const codeowners = readFileSync(join(root, ".github", "CODEOWNERS"), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.startsWith("#"))
    .map((line) => line.trim().split(/\s+/));

  it("names an owner on its own line for the migrations, the db scripts, the proxy, the config and the e2e guard", () => {
    for (const path of ["/packages/db/drizzle/", "/packages/db/scripts/", "/apps/web/src/proxy.ts", "/apps/web/next.config.mjs", "/apps/web/e2e/guard.ts", "/.github/", "/.githooks/", "/.claude/", "/scripts/"]) {
      const line = codeowners.find(([pattern]) => pattern === path);
      expect(line, path).toBeDefined();
      expect(line!.slice(1).every((owner) => /^@[A-Za-z0-9-]+$/.test(owner)) && line!.length > 1, path).toBe(true);
    }
  });

  it("lists paths that exist, so a rename cannot leave a rule behind", () => {
    for (const [pattern] of codeowners) {
      if (pattern === "*" || pattern!.includes("*")) continue;
      expect(existsSync(join(root, pattern!.replace(/^\//, ""))), pattern).toBe(true);
    }
  });
});
