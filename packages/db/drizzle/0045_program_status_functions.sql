-- Programs: status and dates change only through activate_program and finish_program (issue 318, ADR 0036).
--
-- WHY. The grants of 0001 let authenticated UPDATE status, starts_on and ends_on of public.programs, and INSERT any value of them. A direct API
-- call could write a start date outside the window of ADR 0034, bring a finished program back, or leave the dates of the one that was active
-- as they were. The rules of activate_program (0026, 0036, 0043) and finish_program did not apply on that path. Menus closed the same gap in 0040.
--
-- WHAT. Two functions replaced, one REVOKE and one policy. No table, column, row, index, type or trigger is added, changed or rewritten.
--   1. public.activate_program(uuid, date) and public.finish_program(uuid): the bodies of 0043 and 0036, now SECURITY DEFINER.
--   2. REVOKE UPDATE (status, starts_on, ends_on) ON public.programs FROM authenticated. name and goal stay updatable.
--   3. programs_insert_as_draft, a RESTRICTIVE insert policy for authenticated: a new program is a draft with no start and no end date. It adds
--      to programs_insert, which still decides WHO may insert. create_program (invoker) already inserts drafts only.
--
-- SECURITY DEFINER, why. The two functions MUST write columns that authenticated can no longer update. A trigger that allows the write when a
--   flag is set is worse, since any caller can set it. Hardening, as in 0040: SET search_path = '' with every name schema qualified, no dynamic
--   SQL, no owner argument (the person is auth.uid(), no session gets 42501), EVERY read and write of a program filters user_id = that person
--   (the definer bypasses row level security), the weeks are counted only after that check, another person's program answers program_not_found
--   like a missing id, EXECUTE for authenticated only. A coach or an admin gets nothing special.
--
-- BEHAVIOUR. Rules, error codes and message prefixes of both functions do not change.
--   * A direct UPDATE of status, starts_on or ends_on fails with 42501 (permission denied), for the owner and for a coach.
--   * A direct INSERT with another status or with a date fails with 42501 (row level security).
--   * A coach can still insert and rename the draft programs the coach made, and cannot change their status or dates: no screen of the app did.
--   * Removing a program stays a plain DELETE under programs_delete.
--   * Rows already stored are not checked or rewritten (audit C counts them).
--   * The floor of 0044 (a log is not older than the start of its routine) now rests on a start date that only activate_program sets.
--     A person can still move that start back inside the window of ADR 0034.
--   * export_my_data() is not replaced: no table or column changed, and SELECT is not touched.
--
-- AGENTS DO NOT APPLY THIS FILE (docs/migrations.md). The owner rehearses it on gym-QAE and then applies it to gym-dev before the PR is merged.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no personal data):
--   -- A. Column grants of authenticated (expected UPDATE: ends_on,goal,name,starts_on,status)
--   SELECT string_agg(column_name, ',' ORDER BY column_name) AS update_columns FROM information_schema.column_privileges
--     WHERE table_schema = 'public' AND table_name = 'programs' AND grantee = 'authenticated' AND privilege_type = 'UPDATE';
--   -- B. Both functions are invoker (expected: false, false) and the policy is new (expected: 0)
--   SELECT proname, prosecdef FROM pg_proc WHERE oid IN ('public.activate_program(uuid, date)'::regprocedure, 'public.finish_program(uuid)'::regprocedure) ORDER BY 1;
--   SELECT count(*)::int AS new_policy FROM pg_policies WHERE schemaname = 'public' AND tablename = 'programs' AND policyname = 'programs_insert_as_draft';
--   -- C. Programs by status, and rows the functions would not have written (informational, they stay as they are)
--   SELECT status, count(*)::int FROM public.programs GROUP BY 1 ORDER BY 1;
--   SELECT count(*) FILTER (WHERE status = 'draft' AND (starts_on IS NOT NULL OR ends_on IS NOT NULL))::int AS draft_with_dates,
--          count(*) FILTER (WHERE status = 'active' AND (starts_on IS NULL OR ends_on IS NOT NULL))::int AS active_odd_dates,
--          count(*) FILTER (WHERE status = 'finished' AND ends_on IS NULL)::int AS finished_no_end
--   FROM public.programs;
--
-- AUDIT AFTER APPLYING (compare with the numbers above):
--   -- 1. The column grants (expected: goal,name)
--   SELECT string_agg(column_name, ',' ORDER BY column_name) AS update_columns FROM information_schema.column_privileges
--     WHERE table_schema = 'public' AND table_name = 'programs' AND grantee = 'authenticated' AND privilege_type = 'UPDATE';
--   -- 2. Definer, empty search_path, anon no, authenticated yes, PUBLIC no (expected for both: true, {search_path=""}, false, true, false)
--   SELECT p.proname, p.prosecdef AS definer, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.oid IN ('public.activate_program(uuid, date)'::regprocedure, 'public.finish_program(uuid)'::regprocedure) ORDER BY 1;
--   -- 3. The policy (expected: RESTRICTIVE, INSERT, {authenticated})
--   SELECT permissive, cmd, roles FROM pg_policies WHERE schemaname = 'public' AND tablename = 'programs' AND policyname = 'programs_insert_as_draft';
--   -- 4. Same counts as audit C
--
-- REHEARSAL on gym-QAE (owner flow, docs/migrations.md), with two disposable synthetic accounts, through the API:
--   1. Apply with pnpm db:migrate:qae, audit before and after.
--   2. As account A: create two programs (create_program). activate_program(first, today) returns null; activate the second: returns the first,
--      which is finished. Move the start of the second 3 days back. finish_program twice: the second call changes nothing.
--   3. PATCH /rest/v1/programs?id=eq.<id> with {"status":"active"}, {"starts_on":"2099-01-01"} and {"ends_on":"2099-01-01"}: 42501 each, and the
--      row reads unchanged. PATCH {"name":"Renamed"} works. POST /rest/v1/programs with status active, then with starts_on: refused. A plain
--      draft POST works.
--   4. As account B: activate and finish the program of A: program_not_found. PATCH its name: no row changes. As anon: both functions refused.
--   5. Remove a program of A (works). With the app: create, import, activate, move the start, finish and remove a routine.
--
-- ROLLBACK (no data to restore, nothing was rewritten). In one transaction:
--   DROP POLICY programs_insert_as_draft ON public.programs;
--   GRANT UPDATE (starts_on, ends_on, status) ON public.programs TO authenticated;
--   ALTER FUNCTION public.activate_program(uuid, date) SECURITY INVOKER;
--   ALTER FUNCTION public.finish_program(uuid) SECURITY INVOKER;
--   After it a direct API call can again write status and dates.
--
-- DEPLOY ORDER: any. The app only calls the two functions, create_program and DELETE, which work before and after (searched in apps/web).

-- The body of 0043, as definer
CREATE OR REPLACE FUNCTION public.activate_program(p_program uuid, p_starts_on date) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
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
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('programs:active:' || v_user::text, 0));

  SELECT p.status INTO v_status FROM public.programs p WHERE p.id = p_program AND p.user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'program_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'finished' THEN
    RAISE EXCEPTION 'program_finished: a finished program cannot be activated' USING ERRCODE = '23514';
  END IF;

  -- The limit back (ADR 0034): 14 days, or further while today still falls inside the program, seven days per week it has.
  -- Read after the owner check, so the answer says nothing about the program of another person
  SELECT pg_catalog.count(*) INTO v_weeks FROM public.program_weeks w WHERE w.program_id = p_program;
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
GRANT EXECUTE ON FUNCTION public.activate_program(uuid, date) TO authenticated;--> statement-breakpoint

-- The body of 0036, as definer
CREATE OR REPLACE FUNCTION public.finish_program(p_program uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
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

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('programs:active:' || v_user::text, 0));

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
REVOKE ALL ON FUNCTION public.finish_program(uuid) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.finish_program(uuid) TO authenticated;--> statement-breakpoint

-- The only way to change status, starts_on and ends_on is now the two functions above. name and goal stay updatable
REVOKE UPDATE (status, starts_on, ends_on) ON public.programs FROM authenticated;--> statement-breakpoint

-- A new program is a draft with no dates, so the insert path cannot go around the functions either
CREATE POLICY programs_insert_as_draft ON public.programs AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (status = 'draft' AND starts_on IS NULL AND ends_on IS NULL);
