import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";

// Inventory of the SECURITY DEFINER functions for issue 52. A definer function runs with the rights of its owner and skips
// row level security, so each one must be tied to the caller, or be a trigger, or be a listed exception with a reason.
// The test reads the catalog and FAILS on a definer function that is not classified here, so a new one cannot be missed.
// The fixed search_path and the execute grants are checked in rls-audit.test.ts and function-grants.test.ts.

type Kind =
  | "caller" // the body uses auth.uid() or a helper that does, before it changes anything
  | "trigger" // fires on a table or DDL event, works on the row (NEW or OLD), no API role can run it
  | "exception"; // listed on purpose, needs a reason

const CLASSIFIED: Record<string, { kind: Kind; reason?: string }> = {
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
  "app.line_fits_log(line uuid, lid uuid, eid uuid, m prescription_measure)": { kind: "caller" },
  "app.log_links_ok(lid uuid, wid uuid)": {
    kind: "exception",
    reason: "boolean check on ids the caller already holds, used in a WITH CHECK, returns no row and no column",
  },
  "app.own_exercise_use(p_exercise uuid)": { kind: "caller" },
  "app.phase_in_program(phase uuid, prog uuid)": {
    kind: "exception",
    reason: "boolean check on ids the caller already holds, used in a WITH CHECK, returns no row and no column",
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
  "public.begin_password_attempt(p_action text)": { kind: "caller" },
  "public.erase_my_account()": { kind: "caller" },
  "public.finish_meal_plan(p_plan uuid)": { kind: "caller" },
  "public.finish_program(p_program uuid)": { kind: "caller" },
  "public.pending_coach_requests()": { kind: "caller" },
  "public.record_privacy_consent(p_version text)": { kind: "caller" },
  "public.rls_auto_enable()": {
    kind: "exception",
    reason: "created by Supabase outside our migrations, runs on DDL events, migration 0002 revokes execute from API roles",
  },
};

// What ties a body to the caller: the session identity, the role helpers, or a helper that already uses them
const CALLER = /auth\.uid\(\)|app\.is_(admin|coach)\(\)|app\.(coach_can|can_read_program|can_write_program|user_of_workout_log)\(/;
const WRITES = /\b(INSERT|UPDATE|DELETE|TRUNCATE|PERFORM)\b/;

type Fn = { fn: string; src: string; returns: string; apiCanRun: boolean };

let db: PGlite;
let functions: Fn[];

beforeAll(async () => {
  db = await createTestDb();
  const result = await db.query<{ fn: string; src: string; returns: string; api: boolean }>(
    `SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS fn,
            p.prosrc AS src, p.prorettype::regtype::text AS returns,
            (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE')) AS api
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname IN ('public', 'app') AND p.prosecdef ORDER BY 1`,
  );
  functions = result.rows.map((r) => ({ fn: r.fn, src: r.src.replace(/--[^\n]*/g, ""), returns: r.returns, apiCanRun: r.api }));
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe("security definer functions are tied to the caller", () => {
  it("classifies every security definer function of public and app", () => {
    // A new definer function fails here on purpose: classify it above, with a reason when it is an exception
    expect(functions.map((f) => f.fn).filter((fn) => !(fn in CLASSIFIED))).toEqual([]);
  });

  it("lists no function that does not exist", () => {
    const present = new Set(functions.map((f) => f.fn));
    expect(Object.keys(CLASSIFIED).filter((fn) => !present.has(fn))).toEqual([]);
  });

  it("gives every exception a reason", () => {
    for (const [fn, c] of Object.entries(CLASSIFIED)) {
      if (c.kind === "exception") expect(c.reason && c.reason.length > 20 && !c.reason.includes("\n"), fn).toBe(true);
    }
  });

  it("uses the identity of the caller in every function classified as caller", () => {
    const wrong = functions.filter((f) => CLASSIFIED[f.fn]?.kind === "caller" && !CALLER.test(f.src)).map((f) => f.fn);
    expect(wrong).toEqual([]);
  });

  it("checks the caller before the first change in every function classified as caller", () => {
    const late = functions
      .filter((f) => CLASSIFIED[f.fn]?.kind === "caller")
      .filter((f) => {
        const write = f.src.search(WRITES);
        const check = f.src.search(CALLER);
        return write !== -1 && check > write;
      })
      .map((f) => f.fn);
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
