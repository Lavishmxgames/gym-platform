-- The id of a finished workout is fixed (issue 342, ADR 0024 addendum).
--
-- WHY. set_logs and workout_log_prescriptions point at workout_logs.id with ON UPDATE no action, so a log with sets or a copy of the
-- prescription already kept its id. A finished log with neither could get another id: workout_logs_update only asks that the log is the own
-- one, so a direct API call could do it.
--
-- WHAT. One trigger function, app.check_finished_workout_id(), and one trigger, workout_logs_id_fixed, BEFORE UPDATE OF id on
-- public.workout_logs. No table, column, policy, index, grant or row is added, changed or rewritten.
--
--   * On a log that has ended_at, a change of id raises 55000 "id_of_finished_workout". Writing the same value passes.
--   * Not checked: an open log, every other column and deleting (also the cascade of an account erasure).
--   * Who is bound: as in 0046, the callers that row level security binds on the table (row_security_active), a person through the API with
--     their own token. NOT bound: the owner of the database, a role that bypasses row level security (the service role) and code that runs
--     inside a SECURITY DEFINER function owned by such a role. No function writes the id of a log.
--   * WHO may write is still decided by the policies. SECURITY INVOKER, empty search_path. The function is closed to PUBLIC, anon and
--     authenticated.
--
-- KNOWN LIMITS, plainly.
--   * The id of an OPEN log with no sets and no copy of the prescription stays writable by its owner, also in the same update that sets
--     ended_at. The log is not a record until it is finished.
--   * The owner can still insert a log that is already finished, with an unused id. It cannot replace a stored log. Older than this file.
--   * Rows already stored are not checked or rewritten.
--
-- AGENTS DO NOT APPLY THIS FILE (docs/migrations.md). The owner rehearses it on gym-QAE and then applies it to gym-dev before the PR is merged.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no personal data):
--   -- A. Nothing of this migration exists yet (expected: 0, 0)
--   SELECT (SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.workout_logs'::regclass AND tgname = 'workout_logs_id_fixed') AS triggers,
--          (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname = 'check_finished_workout_id') AS functions;
--   -- B. Logs and sets, to compare with the same query after (nothing is rewritten)
--   SELECT (SELECT count(*)::int FROM public.workout_logs) AS workout_logs, (SELECT count(*)::int FROM public.workout_logs WHERE ended_at IS NOT NULL) AS finished,
--          (SELECT count(*)::int FROM public.set_logs) AS set_logs;
--
-- AUDIT AFTER APPLYING (compare with the numbers above):
--   -- 1. The trigger exists and is enabled (expected: O)
--   SELECT tgenabled FROM pg_trigger WHERE tgrelid = 'public.workout_logs'::regclass AND tgname = 'workout_logs_id_fixed';
--   -- 2. Invoker, empty search_path, closed to everybody (expected: false, {search_path=""}, false, false, false)
--   SELECT p.prosecdef AS definer, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.oid = 'app.check_finished_workout_id()'::regprocedure;
--   -- 3. Same counts as audit B
--
-- REHEARSAL on gym-QAE (owner flow, docs/migrations.md), with two disposable synthetic accounts, through the API: as account A, start a
--   workout and finish it with no sets. PATCH /rest/v1/workout_logs?id=eq.<id> with another id: 55000 "id_of_finished_workout" and the row
--   reads unchanged. Repeat on a finished log with a set: the same error. PATCH notes works. Delete the routine of a finished log (works).
--   As account B, PATCH the id of a log of A: no row changes. Last, erase account A, which has finished logs (works).
--
-- ROLLBACK (no data to restore, nothing was rewritten). In one transaction:
--   DROP TRIGGER workout_logs_id_fixed ON public.workout_logs;
--   DROP FUNCTION app.check_finished_workout_id();
--
-- DEPLOY ORDER: any. The app never writes the id of a log.

CREATE FUNCTION app.check_finished_workout_id() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  -- Only the writes that row level security judges: a person through the API
  IF pg_catalog.row_security_active(TG_RELID)
     AND OLD.ended_at IS NOT NULL
     AND NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'id_of_finished_workout: the id of a finished workout cannot be changed' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.check_finished_workout_id() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER workout_logs_id_fixed BEFORE UPDATE OF id ON public.workout_logs
FOR EACH ROW EXECUTE FUNCTION app.check_finished_workout_id();
