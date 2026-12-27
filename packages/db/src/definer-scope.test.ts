import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scanDefiner } from "./testing/definer-scan";
import { createTestDb } from "./testing/pglite";

// Inventory of the SECURITY DEFINER functions for issue 52. A definer function runs with the rights of its owner and skips
// row level security, so each one must be tied to the caller, or be a trigger, or be a listed exception with a reason.
// The test reads the catalog and FAILS on a definer function that is not classified here, so a new one cannot be missed.
// The fixed search_path and the execute grants are checked in rls-audit.test.ts and function-grants.test.ts.
// The check of the caller is a HEURISTIC on the text of the body (testing/definer-scan.ts), an inventory aid. Tests that
// call each function as different people, and the deeper hardening, are issue 63.

type Kind =
  | "caller" // the body uses auth.uid() or a helper that does, before it changes anything
  | "trigger" // fires on a table or DDL event, works on the row (NEW or OLD), no API role can run it
  | "exception"; // listed on purpose, needs a reason

// An exception states what its reason claims, and the test checks it: the return type, whether an API role can run it and,
// when `noWrite` is set, that the body has no verb that writes
type Expectation = { returns: string[]; apiCanRun: boolean; noWrite?: boolean };

const CLASSIFIED: Record<string, { kind: Kind; reason?: string; expect?: Expectation }> = {
  "app.audit_role_change()": { kind: "trigger" },
  "app.can_read_program(pid uuid)": { kind: "caller" },
  "app.can_write_program(pid uuid)": { kind: "caller" },
  "app.coach_can(client uuid, needed coach_scope)": { kind: "caller" },
  "app.enforce_rls()": { kind: "trigger" },
  "app.erase_user_data()": { kind: "trigger" },
  "app.handle_new_user()": { kind: "trigger" },
  "app.is_admin()": { kind: "caller" },
  "app.is_coach()": { kind: "caller" },
  "app.limit_pending_coach_requests()": { kind: "trigger" },
  "app.limit_program_rows()": { kind: "trigger" },
  "app.limit_write_rate()": { kind: "trigger" },
  "app.line_fits_log(line uuid, lid uuid, eid uuid, m prescription_measure)": { kind: "caller" },
  "app.log_links_ok(lid uuid, wid uuid)": {
    kind: "exception",
    reason: "boolean check on ids the caller already holds, used in a WITH CHECK, returns no row and no column",
    expect: { returns: ["boolean"], apiCanRun: true, noWrite: true },
  },
  "app.own_exercise_use(p_exercise uuid)": { kind: "caller" },
  "app.phase_in_program(phase uuid, prog uuid)": {
    kind: "exception",
    reason: "boolean check on ids the caller already holds, used in a WITH CHECK, returns no row and no column",
    expect: { returns: ["boolean"], apiCanRun: true, noWrite: true },
  },
  "app.program_of_section(sid uuid)": { kind: "caller" },
  "app.program_of_week(wid uuid)": { kind: "caller" },
  "app.program_of_workout(wid uuid)": { kind: "caller" },
  "app.program_of_workout_exercise(eid uuid)": { kind: "caller" },
  "app.program_user(pid uuid)": { kind: "caller" },
  "app.repoint_log_prescriptions(p_own uuid, p_public uuid)": { kind: "caller" },
  "app.set_role(target uuid, new_role role)": { kind: "caller" },
  "app.user_of_workout_log(lid uuid)": { kind: "caller" },
  "public.activate_meal_plan(p_plan uuid, p_starts_on date)": { kind: "caller" },
  "public.activate_program(p_program uuid, p_starts_on date)": { kind: "caller" },
  "public.admin_support_profiles(p_limit integer, p_offset integer)": { kind: "caller" },
  "public.begin_export_attempt()": { kind: "caller" },
  "public.register_device(p_family text)": { kind: "caller" },
  "public.begin_password_attempt(p_action text)": { kind: "caller" },
  "public.check_auth_throttle(p_action text, p_account_key text, p_client_key text)": {
    kind: "exception",
    reason: "runs before sign in so there is no caller, takes only hashed keys, validates the action and the key shape, returns a flag and a delay",
    expect: { returns: ["record"], apiCanRun: true },
  },
  "public.record_auth_failure(p_action text, p_account_key text, p_client_key text)": {
    kind: "exception",
    reason: "runs before sign in so there is no caller, takes only hashed keys, validates the action and the key shape, returns nothing",
    expect: { returns: ["void"], apiCanRun: true },
  },
  "public.erase_my_account()": { kind: "caller" },
  "public.finish_meal_plan(p_plan uuid)": { kind: "caller" },
  "public.finish_program(p_program uuid)": { kind: "caller" },
  "public.pending_coach_requests()": { kind: "caller" },
  "public.purge_erasure_tombstones(p_older_than_days integer)": { kind: "caller" },
  "public.record_privacy_consent(p_version text)": { kind: "caller" },
  "public.rls_auto_enable()": {
    kind: "exception",
    reason: "created by Supabase outside our migrations, runs on DDL events, migration 0002 revokes execute from API roles",
    expect: { returns: ["void"], apiCanRun: false },
  },
};

type Fn = { fn: string; src: string; returns: string; apiCanRun: boolean };

let db: PGlite;
let functions: Fn[];

beforeAll(async () => {
  db = await createTestDb();
  // Every schema that is not a system one. A body written as BEGIN ATOMIC has no text in prosrc, so it is read from its definition
  const result = await db.query<{ fn: string; src: string; returns: string; api: boolean }>(
    `SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS fn,
            CASE WHEN p.prosqlbody IS NOT NULL OR p.prosrc = '' THEN pg_get_functiondef(p.oid) ELSE p.prosrc END AS src,
            p.prorettype::regtype::text AS returns,
            (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE')) AS api
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname <> 'information_schema' AND n.nspname NOT LIKE 'pg\\_%' AND p.prosecdef
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
     ORDER BY 1`,
  );
  functions = result.rows.map((r) => ({ fn: r.fn, src: r.src, returns: r.returns, apiCanRun: r.api }));
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe("security definer functions are tied to the caller", () => {
  it("classifies every security definer function outside the system schemas", () => {
    // A new definer function fails here on purpose: classify it above, with a reason when it is an exception
    expect(functions.map((f) => f.fn).filter((fn) => !(fn in CLASSIFIED))).toEqual([]);
  });

  it("lists no function that does not exist", () => {
    const present = new Set(functions.map((f) => f.fn));
    expect(
      Object.keys(CLASSIFIED).filter((fn) => !present.has(fn)),
      "these functions are classified here but are not security definer functions of the database any more, remove or rename the entry",
    ).toEqual([]);
  });

  it("gives every exception a reason and the state the reason claims", () => {
    for (const [fn, c] of Object.entries(CLASSIFIED)) {
      if (c.kind !== "exception") continue;
      expect(c.reason && c.reason.length > 20 && !c.reason.includes("\n"), `${fn} needs a one line reason`).toBe(true);
      expect(c.expect, `${fn} needs the state its reason claims`).toBeDefined();
    }
    const wrong: string[] = [];
    for (const f of functions) {
      const c = CLASSIFIED[f.fn];
      if (c?.kind !== "exception" || !c.expect) continue;
      if (!c.expect.returns.includes(f.returns)) wrong.push(`${f.fn} returns ${f.returns}`);
      if (f.apiCanRun !== c.expect.apiCanRun) wrong.push(`${f.fn} API execution is ${f.apiCanRun}`);
      if (c.expect.noWrite && scanDefiner(f.src).writes) wrong.push(`${f.fn} has a verb that writes`);
    }
    expect(wrong).toEqual([]);
  });

  it("uses the identity of the caller in every function classified as caller", () => {
    const wrong = functions.filter((f) => CLASSIFIED[f.fn]?.kind === "caller" && !scanDefiner(f.src).hasCaller).map((f) => f.fn);
    expect(wrong).toEqual([]);
  });

  it("checks the caller before the first change in every function classified as caller", () => {
    const late = functions.filter((f) => CLASSIFIED[f.fn]?.kind === "caller" && scanDefiner(f.src).writesBeforeCaller).map((f) => f.fn);
    expect(late).toEqual([]);
  });

  it("keeps the trigger functions to triggers that no API role can run", () => {
    const wrong = functions
      .filter((f) => CLASSIFIED[f.fn]?.kind === "trigger")
      .filter((f) => !["trigger", "event_trigger"].includes(f.returns) || f.apiCanRun)
      .map((f) => f.fn);
    expect(wrong).toEqual([]);
  });
});

describe("the scan of a body catches the known ways around it", () => {
  const bad: Record<string, string> = {
    "the caller only in a line comment": "DELETE FROM t; -- auth.uid()\nSELECT 1",
    "the caller only in a block comment": "/* auth.uid() */ DELETE FROM t",
    "the caller only in a string": "DELETE FROM t WHERE note = 'auth.uid()'",
    "the caller only in a dollar quoted string": "DELETE FROM t WHERE note = $q$ auth.uid() $q$",
    "a dash dash inside a string hiding the rest": "SELECT '--'; DELETE FROM t; SELECT auth.uid()",
    "a lower case write before the check": "delete from t; select auth.uid()",
    "a DROP before the check": "DROP TABLE t; SELECT auth.uid()",
    "an ALTER before the check": "ALTER TABLE t DISABLE ROW LEVEL SECURITY; SELECT auth.uid()",
    "a CREATE before the check": "CREATE TABLE x (a int); SELECT auth.uid()",
    "a GRANT before the check": "GRANT ALL ON t TO anon; SELECT auth.uid()",
    "a REVOKE before the check": "REVOKE ALL ON t FROM anon; SELECT auth.uid()",
    "a COPY before the check": "COPY t TO PROGRAM 'x'; SELECT auth.uid()",
    "a MERGE before the check": "MERGE INTO t USING s ON true WHEN MATCHED THEN DELETE; SELECT auth.uid()",
    "a CALL before the check": "CALL p(); SELECT auth.uid()",
    "an EXECUTE of built text before the check": "EXECUTE 'DELETE FROM t'; SELECT auth.uid()",
    "set_config before the check": "SELECT set_config('request.jwt.claim.sub', 'x', true); SELECT auth.uid()",
    "a TRUNCATE before the check": "TRUNCATE t; SELECT auth.uid()",
  };
  it.each(Object.entries(bad))("flags %s", (_name, body) => {
    const scan = scanDefiner(body);
    expect(scan.writesBeforeCaller || !scan.hasCaller).toBe(true);
  });

  const good: Record<string, string> = {
    "a check first": "IF NOT app.is_admin() THEN RAISE EXCEPTION 'no'; END IF; DELETE FROM t",
    "the caller in the same statement as the write": "UPDATE t SET a = 1 WHERE user_id = auth.uid()",
    "a lock of rows is not a write": "SELECT 1 FROM t WHERE id = 1 FOR UPDATE; IF auth.uid() IS NULL THEN RAISE EXCEPTION 'no'; END IF",
    "a share lock is not a write": "SELECT 1 FROM t FOR NO KEY UPDATE; SELECT auth.uid()",
    "a write word in a string or a comment": "SELECT 'DELETE'; /* DROP */ SELECT auth.uid()",
    "a helper that uses the caller": "SELECT 1 WHERE app.coach_can(c, 'training')",
  };
  it.each(Object.entries(good))("accepts %s", (_name, body) => {
    const scan = scanDefiner(body);
    expect(scan.hasCaller && !scan.writesBeforeCaller).toBe(true);
  });

  it("reads a function written as BEGIN ATOMIC from its definition", async () => {
    const throwaway = await createTestDb();
    try {
      await throwaway.exec(
        "CREATE FUNCTION public.atomic_probe() RETURNS uuid LANGUAGE sql BEGIN ATOMIC SELECT auth.uid(); END; ALTER FUNCTION public.atomic_probe() SECURITY DEFINER",
      );
      const result = await throwaway.query<{ src: string }>(
        "SELECT CASE WHEN p.prosqlbody IS NOT NULL OR p.prosrc = '' THEN pg_get_functiondef(p.oid) ELSE p.prosrc END AS src FROM pg_proc p WHERE p.proname = 'atomic_probe'",
      );
      expect(scanDefiner(result.rows[0]!.src).hasCaller).toBe(true);
    } finally {
      await throwaway.close();
    }
  });
});
