-- The day of a workout log: from the start of the routine to today, and fixed once the workout is finished (issue 325, ADR 0035).
--
-- WHY. A person can now log a past session with its real date. The app offers the days from the start of the routine to today. Until now
-- nothing in the database limited public.workout_logs.performed_on: a direct API call could write any day, the future included, and could
-- change the day of a finished workout (workout_logs_update only asks that the log is the own one).
--
-- WHAT. One trigger function, app.check_workout_log_day(), and one trigger, workout_logs_day_window, BEFORE INSERT OR UPDATE OF
-- performed_on, workout_id on public.workout_logs. No table, column, policy, index, grant or row is added, changed or rewritten.
--
--   * Today is app.profile_today(user_id): the date in the time zone of the profile, UTC without a valid one (0035). Never the date of the
--     database server.
--   * A day is accepted when it is not after today and not before the floor.
--   * The floor is the start date of the routine of the session, when that routine is not a draft and starts before yesterday. Otherwise
--     (a free workout, a draft, a routine without a start or one that starts yesterday or later) the floor is yesterday. Yesterday is
--     always accepted: the app reads today a moment before the database does, and the day can change in between.
--   * It is checked on INSERT, and on an UPDATE that changes performed_on or links the log to another session. Anything else is not checked:
--     finishing a workout, notes, an update that writes the same day, and clearing the link (also the ON DELETE SET NULL of a deleted routine).
--   * A finished log keeps its day: such a change on a log that has ended_at raises 55000 "date_of_finished_workout". Clearing the link stays.
--   * A day outside the limits raises 23514 "performed_on_out_of_window". The app maps the prefix and never shows the text.
--   * Who is bound: the callers that row level security binds on the table (row_security_active), which is a person through the API with
--     their own token. NOT bound, like with the policies: the owner of the database, the foreign key actions, a role that bypasses row level
--     security (the Supabase service role) and any code that runs inside a SECURITY DEFINER function owned by such a role. Today no function
--     writes performed_on or workout_id (finish_workout is an invoker and writes ended_at only); a test of packages/db reads pg_proc so a
--     new one is noticed.
--   * WHO may write is still decided by the policies. SECURITY INVOKER, empty search_path, the reads use the rights of the caller, and the
--     routine only counts when it belongs to the owner of the log. The function is closed to PUBLIC, anon and authenticated.
--
-- KNOWN LIMITS, plainly.
--   * Rows already stored are not checked or rewritten, also the ones that would not pass today (audit B and C count them).
--   * A start date that moves later does not touch the logs already written. A log can then be older than the start of its routine.
--   * The floor trusts programs.starts_on and status, which the owner of a program may write through the API (ADR 0034). A person can move
--     their own start back and then log older days. The limit ahead does not depend on it.
--   * "Never in the future" is relative to the time zone of the profile, which the person may change. Zones span 26 hours, so a day can be up
--     to one day (two at the extremes) ahead of the date somewhere else, UTC included.
--   * Sets have no day of their own: they follow the day of their log. set_logs.created_at stays the moment of saving.
--   * public.run_logs and public.one_rep_maxes are not changed.
--
-- AGENTS DO NOT APPLY THIS FILE (docs/migrations.md). The owner rehearses it on gym-QAE and then applies it to gym-dev before the PR is merged.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no personal data):
--   -- A. Nothing of this migration exists yet (expected: 0, 0)
--   SELECT (SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.workout_logs'::regclass AND tgname = 'workout_logs_day_window') AS triggers,
--          (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname = 'check_workout_log_day') AS functions;
--   -- B. Logs dated after today in the zone of their owner (informational, expected 0: they stay as they are)
--   SELECT count(*)::int AS after_today FROM public.workout_logs l WHERE l.performed_on > app.profile_today(l.user_id);
--   -- C. Logs dated before the start of their routine (informational: they stay as they are, and an open one can still be finished)
--   SELECT count(*) FILTER (WHERE l.ended_at IS NULL)::int AS open_before_start, count(*) FILTER (WHERE l.ended_at IS NOT NULL)::int AS finished_before_start
--   FROM public.workout_logs l
--   JOIN public.workouts w ON w.id = l.workout_id
--   JOIN public.program_weeks pw ON pw.id = w.program_week_id
--   JOIN public.programs p ON p.id = pw.program_id
--   WHERE p.status <> 'draft' AND l.performed_on < p.starts_on;
--   -- D. Logs and sets, to compare with the same query after (nothing is rewritten)
--   SELECT (SELECT count(*)::int FROM public.workout_logs) AS workout_logs, (SELECT count(*)::int FROM public.set_logs) AS set_logs;
--
-- AUDIT AFTER APPLYING (compare with the numbers above):
--   -- 1. The trigger exists and is enabled (expected: O)
--   SELECT tgenabled FROM pg_trigger WHERE tgrelid = 'public.workout_logs'::regclass AND tgname = 'workout_logs_day_window';
--   -- 2. Invoker, empty search_path, closed to everybody (expected: false, {search_path=""}, false, false, false)
--   SELECT p.prosecdef AS definer, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.oid = 'app.check_workout_log_day()'::regprocedure;
--   -- 3. Same count as audit B
--   SELECT count(*)::int AS after_today FROM public.workout_logs l WHERE l.performed_on > app.profile_today(l.user_id);
--   -- 4. Same counts as audit C
--   SELECT count(*) FILTER (WHERE l.ended_at IS NULL)::int AS open_before_start, count(*) FILTER (WHERE l.ended_at IS NOT NULL)::int AS finished_before_start
--   FROM public.workout_logs l
--   JOIN public.workouts w ON w.id = l.workout_id
--   JOIN public.program_weeks pw ON pw.id = w.program_week_id
--   JOIN public.programs p ON p.id = pw.program_id
--   WHERE p.status <> 'draft' AND l.performed_on < p.starts_on;
--   -- 5. Same counts as audit D
--   SELECT (SELECT count(*)::int FROM public.workout_logs) AS workout_logs, (SELECT count(*)::int FROM public.set_logs) AS set_logs;
--
-- REHEARSAL on gym-QAE (owner flow, docs/migrations.md): from packages/db run pnpm db:migrate:qae, with the audit before and after, using two
--   disposable synthetic accounts only. As account A, through the API, with an active routine that started 10 days ago: POST
--   /rest/v1/workout_logs for a session with performed_on 10 days back works (discard it after), 11 days back and tomorrow fail with 23514
--   "performed_on_out_of_window". A free workout today works, 2 days back fails. With the app of the previous version, start today and finish
--   (works). Finish a log dated 5 days back, then PATCH its performed_on (55000 "date_of_finished_workout") and read it back unchanged.
--   PATCH an open log to tomorrow (fails). Delete the routine of a finished log (works, the log keeps its day). As account B, POST a log with
--   the user_id of A (row level security error). Repeat today and tomorrow with a profile in Pacific/Kiritimati and one in Etc/GMT+12.
--   With the new app, log a past session with an earlier day and check the progress pages and the weight the form starts from. Erase a
--   synthetic account that has past logs (works).
--
-- ROLLBACK (no data to restore, nothing was rewritten; logs written meanwhile stay). Roll the app back first, then run in one transaction:
--   DROP TRIGGER workout_logs_day_window ON public.workout_logs;
--   DROP FUNCTION app.check_workout_log_day();
--
-- DEPLOY ORDER: apply the migration first, then merge so the app deploys. The previous app keeps working on the new schema: it only writes
--   today. The new app also runs without the migration, but then only the app enforces the limits.

CREATE FUNCTION app.check_workout_log_day() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_today date;
  v_start date;
BEGIN
  -- Only the writes that row level security judges: a person through the API. Not the owner of the database nor a foreign key action
  IF NOT pg_catalog.row_security_active(TG_RELID) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    -- Nothing about the day changes: the same day, and the same session or none. Rows already stored are never judged again
    IF NEW.performed_on IS NOT DISTINCT FROM OLD.performed_on
       AND (NEW.workout_id IS NULL OR NEW.workout_id IS NOT DISTINCT FROM OLD.workout_id) THEN
      RETURN NEW;
    END IF;
    IF OLD.ended_at IS NOT NULL THEN
      RAISE EXCEPTION 'date_of_finished_workout: the day of a finished workout cannot be changed' USING ERRCODE = '55000';
    END IF;
  END IF;

  v_today := app.profile_today(NEW.user_id);
  -- The start of the routine of the session, only a routine of the owner of the log that is not a draft. NULL otherwise
  SELECT p.starts_on INTO v_start
  FROM public.workouts w
  JOIN public.program_weeks pw ON pw.id = w.program_week_id
  JOIN public.programs p ON p.id = pw.program_id
  WHERE w.id = NEW.workout_id AND p.user_id = NEW.user_id AND p.status <> 'draft';

  -- The floor: without a start it is yesterday, and a start later than yesterday gives yesterday too
  IF NEW.performed_on > v_today OR NEW.performed_on < least(coalesce(v_start, v_today), v_today - 1) THEN
    RAISE EXCEPTION 'performed_on_out_of_window: the day must be from the start of the routine to today' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.check_workout_log_day() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER workout_logs_day_window BEFORE INSERT OR UPDATE OF performed_on, workout_id ON public.workout_logs
FOR EACH ROW EXECUTE FUNCTION app.check_workout_log_day();
