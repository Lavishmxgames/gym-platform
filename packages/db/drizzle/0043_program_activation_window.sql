-- Activation window of a program: the start date may go back 14 days, or further while today is still inside the program (issue 314, ADR 0034).
--
-- WHY. activate_program (0026, 0036) refused a start date older than 14 days. A block that started earlier, for example an imported one that
-- is 26 days in, could not be activated with its real date, and its weeks drifted from their labels and phases. Owner decision of 2026-11-28:
-- widen the window backwards, so no program gets a narrower one. "Start at week N" is not built. Amends ADR 0015.
--
-- WHAT. One function replaced (CREATE OR REPLACE): public.activate_program(uuid, date). No table, column, policy, index, trigger, grant or row
-- is added, changed or rewritten.
--   * Back: p_starts_on >= today - greatest(7 * weeks - 1, 14), where weeks is the number of rows of program_weeks of the program (the same count
--     the app uses to tell the current week). A program of N weeks started 7N - 1 days ago has its last day today. 14 days always apply.
--   * Ahead: unchanged, at most today + 90.
--   * Today: unchanged, app.profile_today(v_user), the date in the time zone of the profile.
--
-- BEHAVIOUR, plainly.
--   * No program gets a narrower window than before.
--   * 3 weeks or more: wider (3 weeks: 20 days back; 60 weeks: 419 days back). Today is always inside the program or the start is within 14 days.
--   * No weeks, 1 or 2 weeks: 14 days back, as before. So a program of 1 or 2 weeks can still start on a day that leaves it already over today.
--   * The same rule applies when the start date of the active program is moved. Rows already stored are not checked again.
--   * Order of the checks. Sign in, inputs and the limit ahead come first, as before. The limit back now needs the program, so it comes after
--     the owner check and the finished check, under the same advisory lock and row lock. A date too far back on a program that is not the
--     caller's answers program_not_found (before: start_out_of_window), and on a finished program program_finished. The codes and the message
--     prefixes are the same set as before. Only the words after "start_out_of_window:" changed.
--   * The rest of the body is the one of 0036: SECURITY INVOKER, empty search_path, auth.uid() as the only owner, the lock per person, FOR
--     UPDATE, the dates of the program that is finished. With a start further back, that program ends the day before the new start, never before
--     its own start (the same expression as before), even if it has workouts logged on later days. No workout log is read or written.
--
-- NOT CHANGED. public.activate_meal_plan keeps 14 days back and 90 ahead, and so does the check-in window. finish_program is not touched.
--   The window binds this function only. The UPDATE grant on the status and date columns of programs, older than 0026, is not changed here.
--
-- AGENTS DO NOT APPLY THIS FILE (docs/migrations.md). The owner rehearses it on gym-QAE and then applies it to gym-dev before the PR is merged.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no personal data):
--   -- A. The function is the one of 0036 (expected: true, false)
--   SELECT pg_get_functiondef(p.oid) LIKE '%v_today - 14%' AS back_14_days, pg_get_functiondef(p.oid) LIKE '%program_weeks%' AS reads_weeks
--   FROM pg_proc p WHERE p.oid = 'public.activate_program(uuid, date)'::regprocedure;
--   -- B. Invoker, empty search_path, anon no, authenticated yes, PUBLIC no (expected: false, {search_path=""}, false, true, false)
--   SELECT p.prosecdef AS definer, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.oid = 'public.activate_program(uuid, date)'::regprocedure;
--   -- C. Programs by status, to compare with the same query after (nothing is rewritten)
--   SELECT status, count(*) FROM public.programs GROUP BY 1 ORDER BY 1;
--   -- D. Workout logs and sets, to compare with the same query after (nothing is rewritten)
--   SELECT (SELECT count(*) FROM public.workout_logs) AS workout_logs, (SELECT count(*) FROM public.set_logs) AS set_logs;
--
-- AUDIT AFTER APPLYING (compare with the numbers above):
--   -- 1. The new body (expected: false, true, true)
--   SELECT pg_get_functiondef(p.oid) LIKE '%v_today - 14%' AS back_14_days, pg_get_functiondef(p.oid) LIKE '%program_weeks%' AS reads_weeks,
--          pg_get_functiondef(p.oid) LIKE '%app.profile_today(v_user)%' AS uses_profile_today
--   FROM pg_proc p WHERE p.oid = 'public.activate_program(uuid, date)'::regprocedure;
--   -- 2. Same flags as audit B (expected: false, {search_path=""}, false, true, false)
--   SELECT p.prosecdef AS definer, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.oid = 'public.activate_program(uuid, date)'::regprocedure;
--   -- 3. Same counts as audit C
--   SELECT status, count(*) FROM public.programs GROUP BY 1 ORDER BY 1;
--   -- 4. Same counts as audit D
--   SELECT (SELECT count(*) FROM public.workout_logs) AS workout_logs, (SELECT count(*) FROM public.set_logs) AS set_logs;
--   -- 5. The menu function keeps its window (expected: true)
--   SELECT pg_get_functiondef(p.oid) LIKE '%v_today - 14%' AS menu_back_14_days
--   FROM pg_proc p WHERE p.oid = 'public.activate_meal_plan(uuid, date)'::regprocedure;
--
-- REHEARSAL on gym-QAE (owner flow, docs/migrations.md): from packages/db run pnpm db:migrate:qae, with the audit before and after, using two
--   disposable synthetic accounts only. As account A, through the API (RPC), with a draft of 4 weeks: a start 28 days back fails with
--   start_out_of_window, 27 days back works and the program page of the new app shows week 4; move the active program to 26 days back (works,
--   week 4) and to 91 days ahead (fails). With a draft of 3 weeks: 21 days back fails, 20 days back works. With a draft of 1 week, one of 2 weeks
--   and one with no weeks: 15 days back fails, 14 days back works. As account B, activate the program of A with a start 100 days back and with
--   today: program_not_found both times. Log one workout before moving the date and check that the log and its sets are the same after. Repeat the
--   edges with a profile in Pacific/Kiritimati and one in Etc/GMT+12. Check that a menu still refuses a start 15 days back. Lock check with two SQL
--   sessions: A calls the function and does not commit, B calls it for another program of the same person and waits; after the commit of A, one
--   program is active.
--
-- ROLLBACK (no data to restore, nothing was rewritten). Programs activated meanwhile keep their dates, and the previous app reads them. Roll the
--   app back first, then run this statement, the body of 0036, in one transaction (CREATE OR REPLACE keeps the grants):
--
--   CREATE OR REPLACE FUNCTION public.activate_program(p_program uuid, p_starts_on date) RETURNS uuid
--   LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
--   AS $$
--   DECLARE
--     v_user uuid := (SELECT auth.uid());
--     v_today date;
--     v_status public.program_status;
--     v_previous uuid;
--     v_end date;
--   BEGIN
--     IF v_user IS NULL THEN
--       RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
--     END IF;
--     IF p_program IS NULL OR p_starts_on IS NULL THEN
--       RAISE EXCEPTION 'invalid_input: a program and a start date are required' USING ERRCODE = '23514';
--     END IF;
--
--     -- Today in the time zone of the person, the one definition (app.profile_today, 0035), also used by the check-in window
--     v_today := app.profile_today(v_user);
--     IF p_starts_on < v_today - 14 OR p_starts_on > v_today + 90 THEN
--       RAISE EXCEPTION 'start_out_of_window: the start date must be from 14 days back to 90 days ahead' USING ERRCODE = '23514';
--     END IF;
--
--     -- One activation or finish at a time per person, released when the transaction ends
--     PERFORM pg_advisory_xact_lock(pg_catalog.hashtextextended('programs:active:' || v_user::text, 0));
--
--     SELECT p.status INTO v_status FROM public.programs p WHERE p.id = p_program AND p.user_id = v_user FOR UPDATE;
--     IF NOT FOUND THEN
--       RAISE EXCEPTION 'program_not_found' USING ERRCODE = 'P0002';
--     END IF;
--     IF v_status = 'finished' THEN
--       RAISE EXCEPTION 'program_finished: a finished program cannot be activated' USING ERRCODE = '23514';
--     END IF;
--
--     -- Finish the other active program first: the unique index is checked at the end of each statement. Its end is the day
--     -- before the new start (or today when that is later), kept if it already had an earlier one, and never before its start
--     v_end := least(p_starts_on - 1, v_today);
--     UPDATE public.programs p
--     SET status = 'finished',
--         ends_on = greatest(coalesce(p.starts_on, v_end), least(coalesce(p.ends_on, v_end), v_end))
--     WHERE p.user_id = v_user AND p.status = 'active' AND p.id <> p_program
--     RETURNING p.id INTO v_previous;
--
--     UPDATE public.programs p SET status = 'active', starts_on = p_starts_on, ends_on = NULL WHERE p.id = p_program AND p.user_id = v_user;
--
--     RETURN v_previous;
--   END;
--   $$;
--
-- DEPLOY ORDER: apply the migration first, then merge so the app deploys. The previous app keeps working on the new function, which accepts every
--   date that app offers. The new app on the old function offers dates older than 14 days that the database refuses.

-- The body of 0036 with the new window
CREATE OR REPLACE FUNCTION public.activate_program(p_program uuid, p_starts_on date) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_today date;
  v_status public.program_status;
  v_previous uuid;
  v_end date;
  v_weeks integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_program IS NULL OR p_starts_on IS NULL THEN
    RAISE EXCEPTION 'invalid_input: a program and a start date are required' USING ERRCODE = '23514';
  END IF;

  -- Today in the time zone of the person, the one definition (app.profile_today, 0035), also used by the check-in window
  v_today := app.profile_today(v_user);
  -- The limit ahead does not depend on the program, so it is checked before the program is read
  IF p_starts_on > v_today + 90 THEN
    RAISE EXCEPTION 'start_out_of_window: the start date must be at most 90 days ahead' USING ERRCODE = '23514';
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

  -- The limit back (ADR 0034): 14 days, or further while today still falls inside the program, seven days per week it has.
  -- Read after the owner check, so the answer says nothing about the program of another person
  SELECT count(*) INTO v_weeks FROM public.program_weeks w WHERE w.program_id = p_program;
  IF p_starts_on < v_today - greatest(v_weeks * 7 - 1, 14) THEN
    RAISE EXCEPTION 'start_out_of_window: a start in the past is at most 14 days back unless today still falls inside the program' USING ERRCODE = '23514';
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
REVOKE ALL ON FUNCTION public.activate_program(uuid, date) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.activate_program(uuid, date) TO authenticated;
