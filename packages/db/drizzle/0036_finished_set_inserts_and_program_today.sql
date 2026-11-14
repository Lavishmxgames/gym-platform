-- No new sets in a finished workout, and program activation uses app.profile_today (issues 194 and 199, ADR 0024 and ADR 0025).
--
-- WHY.
--   * 194: migration 0034 stops deleting or moving a set of a finished workout, but the database still let the owner INSERT a NEW set into a
--     finished log (set_logs_write only asks that the log is the own one). Only the app refused it (workout_finished). Adding does not lose
--     history, but it changes what was performed in a closed workout with a direct API call.
--   * 199: activate_program and finish_program (0026) kept their own copy of the old "today" expression: pg_timezone_names compared with
--     n.name = p.timezone, which is case sensitive. Migration 0035 made app.profile_today(uuid) the single definition of today in the zone
--     of the person (case insensitive, canonical name, UTC when the zone is not valid). Two definitions of the same rule can drift apart.
--
-- WHAT. One trigger function, one trigger, two functions replaced. No table, column, policy or row is changed or read by the migration.
--   1. app.refuse_finished_set_insert() trigger function and set_logs_no_insert_finished BEFORE INSERT FOR EACH ROW on public.set_logs.
--      A sibling of app.refuse_finished_set_delete (0034), not a change of it: that function serves DELETE and UPDATE and stays as it is.
--      It reads the log of the new set and refuses with 55000 and the SAME fixed prefix "set_of_finished_workout" when the log has ended_at.
--      The read takes FOR SHARE on the log row, like 0034: finish_workout updates the log and waits for it, so an insert that read the log as
--      open cannot commit side by side with the finish (the finish waits for the insert, and the set is then part of the finished workout, the
--      same order as a set saved a moment before the finish). If the finish committed first, FOR SHARE reads the latest version and refuses.
--      Reads workout_logs with the rights of the caller, SECURITY INVOKER, search_path = '', closed to PUBLIC, anon and authenticated.
--      WHO may insert is still decided by the policy set_logs_write (the owner of the log): a BEFORE trigger runs before the WITH CHECK of the
--      policy, and for a log the caller cannot see or lock the read finds no row, the trigger lets the row go and the policy or the foreign
--      key gives their usual error. So the answer for somebody else's log does not change (and a finished log of somebody else is not revealed).
--      WHAT STAYS WORKING: adding sets to an OPEN workout, finishing, discarding an open workout (the sets go by ON DELETE CASCADE, no insert),
--      and erasing an account. No migration, import or function inserts into set_logs of a finished log (searched in the SQL and in the app).
--   2. public.activate_program(uuid, date) and public.finish_program(uuid) are REPLACED (CREATE OR REPLACE). The body is the one of 0026
--      (the latest that defines them: 0035 only mentions them in a comment) with ONE change each: v_today := app.profile_today(v_user).
--      Every check, the advisory lock, the FOR UPDATE, the error codes and prefixes (not signed in 42501, invalid_input, start_out_of_window,
--      program_not_found P0002, program_finished), the dates of the program that is finished, SECURITY INVOKER, the empty search_path and
--      the grants (REVOKE from PUBLIC and anon, EXECUTE for authenticated only) are the same. The grants are stated again, they do not change.
--
-- BEHAVIOUR, plainly. The old expression and app.profile_today give the SAME date for:
--   * a zone stored with its canonical capitalization (everything written since 0035, and the data fix of 0035), and
--   * a profile with no valid zone: both read it as UTC.
--   They differ only for a stored zone that matches a name except for the capitalization (europe/madrid): the old one read UTC, the new one
--   reads Europe/Madrid, which is what timezone() and the app (Intl) mean. Migration 0035 rewrote those, and the trigger of 0035 stops new
--   ones, so audit D below should show 0. They also differ for a posix/ or right/ prefixed name, which the old one accepted and
--   app.canonical_time_zone refuses; the same trigger stops those being written, and they are UTC in the check-in window since 0035.
--
-- COMPATIBILITY and ORDER. The previous app keeps working on the new schema: it never inserts into a finished log (it checks ended_at first),
--   and a refused insert shows the same safe message as the check of the app. The new app maps the prefix of the new refusal to that message,
--   and works without the migration (the check of ended_at is still there). The two functions keep their signature and their answers.
--   Order: migration first or app first, both are safe; the migration first closes the gap earlier. Rollback: no app change is needed.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no personal data). Rehearse on QAE:
--   -- A. The trigger does not exist yet (expected 0 rows) and the function neither
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.set_logs'::regclass AND tgname = 'set_logs_no_insert_finished';
--   SELECT 1 FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname = 'refuse_finished_set_insert';
--   -- B. Informational: sets that live in finished workouts. The new trigger does not touch them (it only looks at new rows)
--   SELECT count(*) AS sets_in_finished_workouts FROM public.set_logs s JOIN public.workout_logs l ON l.id = s.workout_log_id WHERE l.ended_at IS NOT NULL;
--   -- C. Sets created after their workout was finished (history of the gap, informational; expected 0)
--   SELECT count(*) AS sets_created_after_finish FROM public.set_logs s JOIN public.workout_logs l ON l.id = s.workout_log_id WHERE l.ended_at IS NOT NULL AND s.created_at > l.ended_at;
--   -- D. People whose zone the two expressions read differently: the old one (exact name) against app.canonical_time_zone. Expected 0
--   SELECT count(*) AS zones_read_differently FROM public.profiles p
--   WHERE coalesce((SELECT n.name FROM pg_catalog.pg_timezone_names n WHERE n.name = p.timezone), 'UTC') IS DISTINCT FROM coalesce(app.canonical_time_zone(p.timezone), 'UTC');
--   -- E. Same people grouped by the zone value, no ids (only if D is not 0)
--   SELECT p.timezone, count(*) FROM public.profiles p
--   WHERE coalesce((SELECT n.name FROM pg_catalog.pg_timezone_names n WHERE n.name = p.timezone), 'UTC') IS DISTINCT FROM coalesce(app.canonical_time_zone(p.timezone), 'UTC') GROUP BY 1;
--   -- F. Programs by status, to compare with the same query after (nothing is rewritten by the migration)
--   SELECT status, count(*) FROM public.programs GROUP BY 1 ORDER BY 1;
--
-- AUDIT AFTER APPLYING (flags only):
--   -- 1. The trigger exists and is enabled (expected: O)
--   SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'public.set_logs'::regclass AND tgname = 'set_logs_no_insert_finished';
--   -- 2. The new trigger function: invoker, empty search_path, closed to everybody (expected: false, {search_path=""}, false, false, false)
--   SELECT p.oid::regprocedure AS fn, p.prosecdef AS definer, p.proconfig,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.oid = 'app.refuse_finished_set_insert()'::regprocedure;
--   -- 3. The two program functions: invoker, empty search_path, anon no, authenticated yes, PUBLIC no
--   --    (expected for both: false, {search_path=""}, false, true, false)
--   SELECT p.oid::regprocedure AS fn, p.prosecdef AS definer, p.proconfig,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.oid IN ('public.activate_program(uuid, date)'::regprocedure, 'public.finish_program(uuid)'::regprocedure);
--   -- 4. The two functions use app.profile_today and no longer read pg_timezone_names (expected: true, false for both)
--   SELECT p.proname, pg_get_functiondef(p.oid) LIKE '%app.profile_today(v_user)%' AS uses_profile_today,
--          pg_get_functiondef(p.oid) LIKE '%pg_timezone_names%' AS reads_zone_view
--   FROM pg_proc p WHERE p.oid IN ('public.activate_program(uuid, date)'::regprocedure, 'public.finish_program(uuid)'::regprocedure) ORDER BY 1;
--   -- 5. Same program counts as audit F before (nothing is rewritten)
--   SELECT status, count(*) FROM public.programs GROUP BY 1 ORDER BY 1;
--
-- REHEARSAL ON QAE (beyond the audit), with two synthetic accounts, through the API as the owner: add a set to an open workout (works), finish
-- it, add another set (POST /rest/v1/set_logs fails with 55000 "set_of_finished_workout" and no set is created), discard an open workout that
-- has sets (works), erase a synthetic account with a finished workout (works). As the other account, POST a set into the finished log of the
-- first: it fails with the usual row level security error, not with the prefix. Programs: activate a draft with a start date today (works),
-- activate a second one (the first one is finished), finish the active one, call activate_program with a start 15 days back (fails with
-- "start_out_of_window"), and repeat with a synthetic profile whose time zone is Pacific/Kiritimati and Etc/GMT+12.
--
-- ROLLBACK (no data is restored, nothing was rewritten; the app needs no change):
--   DROP TRIGGER set_logs_no_insert_finished ON public.set_logs;
--   DROP FUNCTION app.refuse_finished_set_insert();
--   Put back public.activate_program(uuid, date) and public.finish_program(uuid) with the bodies of 0026 (CREATE OR REPLACE; the grants stay).
--> statement-breakpoint

-- 1. A new set cannot be added to a finished workout. FOR SHARE on the log row: a concurrent finish_workout waits for this statement
CREATE FUNCTION app.refuse_finished_set_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_ended timestamptz;
BEGIN
  SELECT l.ended_at INTO v_ended FROM public.workout_logs l WHERE l.id = NEW.workout_log_id FOR SHARE;
  IF FOUND AND v_ended IS NOT NULL THEN
    RAISE EXCEPTION 'set_of_finished_workout: a set cannot be added to a finished workout' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.refuse_finished_set_insert() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER set_logs_no_insert_finished BEFORE INSERT ON public.set_logs
FOR EACH ROW EXECUTE FUNCTION app.refuse_finished_set_insert();
--> statement-breakpoint

-- 2. The body of 0026 with ONE change: v_today comes from app.profile_today
CREATE OR REPLACE FUNCTION public.activate_program(p_program uuid, p_starts_on date) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_today date;
  v_status public.program_status;
  v_previous uuid;
  v_end date;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_program IS NULL OR p_starts_on IS NULL THEN
    RAISE EXCEPTION 'invalid_input: a program and a start date are required' USING ERRCODE = '23514';
  END IF;

  -- Today in the time zone of the person, the one definition (app.profile_today, 0035), also used by the check-in window
  v_today := app.profile_today(v_user);
  IF p_starts_on < v_today - 14 OR p_starts_on > v_today + 90 THEN
    RAISE EXCEPTION 'start_out_of_window: the start date must be from 14 days back to 90 days ahead' USING ERRCODE = '23514';
  END IF;

  -- One activation or finish at a time per person, released when the transaction ends
  PERFORM pg_advisory_xact_lock(pg_catalog.hashtextextended('programs:active:' || v_user::text, 0));

  SELECT p.status INTO v_status FROM public.programs p WHERE p.id = p_program AND p.user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'program_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'finished' THEN
    RAISE EXCEPTION 'program_finished: a finished program cannot be activated' USING ERRCODE = '23514';
  END IF;

  -- Finish the other active program first: the unique index is checked at the end of each statement. Its end is the day
  -- before the new start (or today when that is later), kept if it already had an earlier one, and never before its start
  v_end := least(p_starts_on - 1, v_today);
  UPDATE public.programs p
  SET status = 'finished',
      ends_on = greatest(coalesce(p.starts_on, v_end), least(coalesce(p.ends_on, v_end), v_end))
  WHERE p.user_id = v_user AND p.status = 'active' AND p.id <> p_program
  RETURNING p.id INTO v_previous;

  UPDATE public.programs p SET status = 'active', starts_on = p_starts_on, ends_on = NULL WHERE p.id = p_program AND p.user_id = v_user;

  RETURN v_previous;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.activate_program(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_program(uuid, date) TO authenticated;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.finish_program(p_program uuid) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_today date;
  v_status public.program_status;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_program IS NULL THEN
    RAISE EXCEPTION 'invalid_input: a program is required' USING ERRCODE = '23514';
  END IF;
  v_today := app.profile_today(v_user);

  PERFORM pg_advisory_xact_lock(pg_catalog.hashtextextended('programs:active:' || v_user::text, 0));

  SELECT p.status INTO v_status FROM public.programs p WHERE p.id = p_program AND p.user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'program_not_found' USING ERRCODE = 'P0002';
  END IF;
  -- Finishing twice (a second click) changes nothing
  IF v_status = 'finished' THEN
    RETURN;
  END IF;

  -- ends_on is only filled when empty, and never before the start of the program
  UPDATE public.programs p
  SET status = 'finished', ends_on = coalesce(p.ends_on, greatest(v_today, coalesce(p.starts_on, v_today)))
  WHERE p.id = p_program AND p.user_id = v_user;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.finish_program(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finish_program(uuid) TO authenticated;
