-- The times of a finished workout are fixed (issue 337, ADR 0024 addendum).
--
-- WHY. workout_logs_no_reopen (0016) stops ended_at going back to null and 0044 fixes the day of a finished workout. Nothing fixed started_at, or
-- ended_at moved to another time: workout_logs_update only asks that the log is the own one, so a direct API call could rewrite both.
--
-- WHAT. One trigger function, app.check_finished_workout_times(), and one trigger, workout_logs_times_fixed, BEFORE UPDATE OF started_at,
-- ended_at on public.workout_logs. No table, column, policy, index, grant or row is added, changed or rewritten.
--
--   * On a log that has ended_at, a change of started_at or ended_at raises 55000 "times_of_finished_workout". Writing the same value passes.
--   * Going back to open keeps its own error: workout_logs_no_reopen runs first (triggers run in name order).
--   * Not checked: an open log (also its finish, which writes ended_at on a log that has none), notes, perceived_effort, clearing the session
--     link (also the ON DELETE SET NULL of a deleted routine) and deleting.
--   * Who is bound: as in 0044, the callers that row level security binds on the table (row_security_active), a person through the API with
--     their own token. NOT bound: the owner of the database, a role that bypasses row level security (the service role) and code that runs
--     inside a SECURITY DEFINER function owned by such a role. No function writes the times of a finished log.
--   * WHO may write is still decided by the policies. SECURITY INVOKER, empty search_path. The function is closed to PUBLIC, anon and
--     authenticated.
--
-- KNOWN LIMITS, plainly.
--   * The times of an OPEN log stay writable by its owner, and a direct call can finish it with any ended_at not before started_at
--     (workout_logs_end_after_start). The times are what the person declares, and are fixed from the finish on.
--   * notes and perceived_effort of a finished log stay writable: they are the words of the person about the session.
--   * Rows already stored are not checked or rewritten.
--
-- AGENTS DO NOT APPLY THIS FILE (docs/migrations.md). The owner rehearses it on gym-QAE and then applies it to gym-dev before the PR is merged.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no personal data):
--   -- A. Nothing of this migration exists yet (expected: 0, 0)
--   SELECT (SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.workout_logs'::regclass AND tgname = 'workout_logs_times_fixed') AS triggers,
--          (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname = 'check_finished_workout_times') AS functions;
--   -- B. Logs and sets, to compare with the same query after (nothing is rewritten)
--   SELECT (SELECT count(*)::int FROM public.workout_logs) AS workout_logs, (SELECT count(*)::int FROM public.workout_logs WHERE ended_at IS NOT NULL) AS finished,
--          (SELECT count(*)::int FROM public.set_logs) AS set_logs;
--
-- AUDIT AFTER APPLYING (compare with the numbers above):
--   -- 1. The trigger exists and is enabled (expected: O)
--   SELECT tgenabled FROM pg_trigger WHERE tgrelid = 'public.workout_logs'::regclass AND tgname = 'workout_logs_times_fixed';
--   -- 2. Invoker, empty search_path, closed to everybody (expected: false, {search_path=""}, false, false, false)
--   SELECT p.prosecdef AS definer, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.oid = 'app.check_finished_workout_times()'::regprocedure;
--   -- 3. Same counts as audit B
--
-- REHEARSAL on gym-QAE (owner flow, docs/migrations.md), with two disposable synthetic accounts, through the API: as account A, start a
--   workout, add a set and finish it (works). PATCH /rest/v1/workout_logs?id=eq.<id> with another started_at, then another ended_at: 55000
--   "times_of_finished_workout" and the row reads unchanged. PATCH ended_at to null: 55000 "a finished workout cannot be reopened". PATCH notes
--   works. PATCH the times of an open log (works). Delete the routine of a finished log (works). As account B, PATCH the times of the log of A:
--   no row changes. Erase a synthetic account with finished logs (works).
--
-- ROLLBACK (no data to restore, nothing was rewritten). In one transaction:
--   DROP TRIGGER workout_logs_times_fixed ON public.workout_logs;
--   DROP FUNCTION app.check_finished_workout_times();
--
-- DEPLOY ORDER: any. The app writes ended_at only through finish_workout, on an open log, and never writes started_at after the insert.

CREATE FUNCTION app.check_finished_workout_times() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  -- Only the writes that row level security judges: a person through the API
  IF pg_catalog.row_security_active(TG_RELID)
     AND OLD.ended_at IS NOT NULL
     AND (NEW.started_at IS DISTINCT FROM OLD.started_at OR NEW.ended_at IS DISTINCT FROM OLD.ended_at) THEN
    RAISE EXCEPTION 'times_of_finished_workout: the times of a finished workout cannot be changed' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.check_finished_workout_times() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER workout_logs_times_fixed BEFORE UPDATE OF started_at, ended_at ON public.workout_logs
FOR EACH ROW EXECUTE FUNCTION app.check_finished_workout_times();
