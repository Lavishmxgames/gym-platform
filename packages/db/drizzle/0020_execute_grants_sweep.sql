-- Sweep of the EXECUTE grants of the functions in the schemas app and public (issue 97).
--
-- PostgreSQL gives EXECUTE to PUBLIC on every new function, so anon can run anything that was not revoked on purpose.
-- The project stance is that anon has no privilege on anything. The audit of migrations 0000 to 0019 found two open
-- functions, both SECURITY DEFINER from migration 0014: app.line_fits_log and app.log_links_ok. They were granted to
-- authenticated but kept the default PUBLIC grant. It was not exploitable (anon has no USAGE on the schema app, the
-- schema is not exposed through the Data API and both functions read auth.uid(), which is empty for anon), but it breaks
-- the stance and the next function that forgets the REVOKE would be open for real, in public.
--
-- What this file does, only ACLs, no table, row, column, policy, trigger or function body changes:
--   1. For every function in app and public that is not owned by an extension: REVOKE EXECUTE FROM PUBLIC and anon
--   2. BEFORE revoking, it reads has_function_privilege('authenticated', oid, 'EXECUTE'). If the person could run the
--      function (through its own grant or only through PUBLIC), it GRANTs EXECUTE to authenticated explicitly afterwards.
--      This matters: the row level security policies and some triggers call the app.* helpers as the CALLER, so a
--      signed in person that only had EXECUTE through PUBLIC would lose every policy that calls the helper
--   3. Nothing is revoked from authenticated or service_role, and nothing new is granted to anyone else. Trigger and
--      event trigger functions have no EXECUTE for authenticated and do not need it, PostgreSQL does not check it when
--      the trigger fires, so they stay as they were
-- Only plain functions (prokind 'f') owned by the role that runs the migration, or by a role it belongs to, are changed.
-- A procedure would make REVOKE ... ON FUNCTION abort the whole file, and another owner would make the REVOKE fail too.
-- Each function skipped because of its owner is reported with a NOTICE, and the audit query below shows what stayed open.
-- Default privileges do not protect new functions: ALTER DEFAULT PRIVILEGES in migration 0001 does not revoke the
-- implicit EXECUTE of PUBLIC and does not apply to the schema app, so every new function starts open.
-- The loop makes the migration valid on any database that has other functions (for example the ones Supabase adds to
-- public), and running it twice changes nothing.
--
-- AUDIT BEFORE AND AFTER APPLYING. One row per function, anon_can and public_can must be false on every row after
-- the migration, authenticated_can must stay as it was before (true for helpers, RPC functions, false for triggers):
--
--   SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS fn,
--          pg_get_userbyid(p.proowner) AS owner, p.prokind,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (
--            SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
--            WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
--          ) AS public_can
--   FROM pg_proc p
--   JOIN pg_namespace n ON n.oid = p.pronamespace
--   WHERE n.nspname IN ('app', 'public')
--     AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
--   ORDER BY 1;
--
-- Expected on a database with 0000 to 0019: before, AT LEAST app.line_fits_log and app.log_links_ok have anon_can and
-- public_can true (the real database may show more rows, for example functions that Supabase added). After, no row owned
-- by the migrating role has anon_can or public_can true. A row left open with another owner was reported in a NOTICE.
--
-- Rollback (no data is involved, safe at any time). The only functions that were open are the two of 0014:
--   GRANT EXECUTE ON FUNCTION app.line_fits_log(uuid, uuid, uuid, public.prescription_measure), app.log_links_ok(uuid, uuid) TO PUBLIC;
-- Nothing else needs to be undone: the explicit grants to authenticated are harmless, they only repeat what it had.
--
-- Compatibility: this migration is applied to gym-dev by the owner right BEFORE the PR that carries it is merged and
-- deployed. The previous app keeps working on the new schema: it only reaches these functions as the role
-- authenticated (policies, triggers and the RPC functions create_program, finish_workout, save_check_in,
-- pending_coach_requests and begin_password_attempt), and authenticated keeps EXECUTE on every one of them. The service
-- role is not touched, it bypasses row level security and never calls the app helpers. The app does not use anon for
-- anything that calls a function.
--
-- Rule for new functions, also in packages/db/README.md: every CREATE FUNCTION in app or public is followed by
--   REVOKE EXECUTE ON FUNCTION ... FROM PUBLIC, anon;
--   GRANT EXECUTE ON FUNCTION ... TO authenticated;   -- only when a signed in person, a policy or an RPC needs it
-- src/function-grants.test.ts fails the build when a function is left open.

DO $$
DECLARE
  fn record;
  v_authenticated boolean;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig, p.oid AS oid, p.proowner AS owner, n.nspname || '.' || p.proname AS label
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('app', 'public')
      AND p.prokind = 'f'
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
      )
    ORDER BY n.nspname, p.proname, p.oid
  LOOP
    -- Another owner would make the REVOKE fail and abort the whole file: leave it and say so
    IF NOT pg_has_role(fn.owner, 'USAGE') THEN
      RAISE NOTICE 'execute grants sweep: skipped %, owned by %, it stays as it was', fn.label, pg_get_userbyid(fn.owner);
      CONTINUE;
    END IF;
    -- Read it first: revoking PUBLIC may take away the only path authenticated had
    v_authenticated := has_function_privilege('authenticated', fn.oid, 'EXECUTE');
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', fn.sig);
    IF v_authenticated THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn.sig);
    END IF;
  END LOOP;
END
$$;
