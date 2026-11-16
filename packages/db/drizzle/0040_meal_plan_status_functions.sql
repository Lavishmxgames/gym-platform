-- Menus: activate, finish and remove through functions, and no direct change of status (issue 212, ADR 0015, ADR 0030, review of migration 0039).
--
-- WHY. Migration 0039 let the owner change status, starts_on and ends_on of a menu with a plain UPDATE (like programs before 0026). The review of 0039
-- left this as a BINDING criterion of issue 212: with that grant a person (or a hand made API call) could move a menu from draft to active, move a
-- FINISHED menu back to active (ADR 0015 forbids it), activate with no start date or with one in 2099, and leave the previous active menu active
-- until the unique index complained. The index only guarantees ONE active menu, it does not carry the rules of ADR 0015.
--
-- WHAT. Three functions and one REVOKE. No table, column, row, policy, index or type is added or changed.
--   1. public.activate_meal_plan(p_plan uuid, p_starts_on date) RETURNS uuid: the id of the menu that was active and is now finished, or NULL.
--      The same rules as activate_program (0026, 0036): the owner is auth.uid() and cannot be passed; the start date must be from 14 days back to
--      90 days ahead of TODAY IN THE ZONE OF THE PERSON (app.profile_today, the one definition of today); one lock per person so two activations at
--      once run one after the other; the other active menu is FINISHED in the same transaction (its end is the day before the new start, or today
--      when that is later, never before its own start and never after an end it already had); a FINISHED menu is never activated again; an ACTIVE menu
--      can be activated again to move its start date and finishes nothing; the menu gets starts_on = the date and ends_on = NULL.
--      DECISION, an empty menu: a DRAFT with no lines cannot be activated (plan_empty:). Activating finishes the menu the person uses today, so
--      swapping it for a menu with nothing in it would silently switch the menu of the day off, and there is nothing to copy to the log. The
--      person adds lines (or imports a file) first. An active menu that was emptied afterwards can still move its date.
--   2. public.finish_meal_plan(p_plan uuid) RETURNS void: finishes an ACTIVE menu; ends_on is filled only when empty and never before the start.
--      Finishing a finished menu changes nothing (a second click is harmless). DECISION: a DRAFT cannot be finished (plan_not_active:). A draft that
--      is not wanted is removed; turning it into "finished" would create a state ADR 0015 does not have (draft to finished) and a menu that can
--      never be used. finish_program lets it through and the app never offers it; here the database refuses it.
--   3. public.remove_meal_plan(p_plan uuid) RETURNS void: deletes the menu of the person, in any status. Its lines go by ON DELETE CASCADE. The
--      log keeps what was eaten: food_logs.plan_item_id is a plain uuid with no foreign key (ADR 0030), so no log row is touched.
--   4. REVOKE UPDATE (status, starts_on, ends_on) ON public.meal_plans FROM authenticated. What stays updatable is name and notes (the screens
--      may rename a menu). INSERT still has no status (a plan is born as a draft) and still takes starts_on and ends_on, because create_meal_plan
--      writes them from an imported file as plain information of a draft (activation overwrites both). The only way to change status is now the
--      two functions above.
--
-- SECURITY DEFINER, and why it differs from the "SECURITY INVOKER" of the other functions. activate_meal_plan and finish_meal_plan MUST write the
--   columns that authenticated can no longer update, so as INVOKER they would fail for everybody. A trigger that "allows the write when a flag is set"
--   is worse (any caller can set a transaction flag), so the functions own the write. They are hardened like erase_my_account and the auth_attempts
--   functions: SET search_path = '' and every name schema qualified, no dynamic SQL, no owner argument (the person is auth.uid(), and a caller with
--   no session gets 42501), EVERY statement filters by user_id = that person (the definer bypasses row level security, so the check is written in
--   each statement and not left to a policy), a menu of another person is "not found" exactly like a missing id (no existence oracle), REVOKE from
--   PUBLIC and anon, EXECUTE for authenticated only. A coach or an admin gets nothing special: the functions only look at the rows of auth.uid(), and
--   a coach has no row in meal_plans. remove_meal_plan stays SECURITY INVOKER: DELETE is still granted to the owner, so it needs no extra right, and
--   row level security applies to it as before.
--
-- ERRORS (fixed texts, the message never repeats what was sent; the app only looks at the code and the prefix):
--   42501 'not signed in'                       no person
--   23514 'invalid_plan: ...'                   a null menu id or start date
--   23514 'start_out_of_window: ...'            the date is outside today minus 14 days to today plus 90 days (checked before the menu is read, so it says
--                                               nothing about whether a menu exists)
--   P0002 'plan_not_found'                      no such menu for this person (also somebody else's menu)
--   23514 'plan_finished: ...'                  activating a finished menu
--   23514 'plan_empty: ...'                     activating a draft with no lines
--   23514 'plan_not_active: ...'                finishing a draft
--
-- BEHAVIOUR NOTES.
--   * The start can be in the future (up to 90 days). The previous active menu is finished at once (as programs do), and the new one is "active"
--     with a later start: the app shows no menu of the day before that date and says when it starts.
--   * Concurrency: pg_advisory_xact_lock on the person serialises activate, finish and remove for one person. The unique index of 0039 stays as the
--     second guard. PGlite runs one query at a time, so the tests cover calls one after the other and the index; real concurrency with two
--     connections is part of the REHEARSAL below.
--   * The check "has lines" and the delete of a line are not serialised with each other (a line deleted a millisecond after the check can leave an
--     active empty menu). That is harmless: an active empty menu shows an empty menu of the day.
--   * Rows already stored are not rewritten: an active menu with no start date stays as it is. The person can finish it, or activate it again with
--     a date. No migration step stops on data.
--   * export_my_data() is NOT replaced: no table or column changed, it is SECURITY INVOKER and reads meal_plans with the SELECT grant, which this file
--     does not touch. The test of the export runs after this migration.
--
-- AUDIT BEFORE APPLYING (counts only, no personal data; run on QAE and gym-dev):
--   -- A. 0039 is applied and 0040 is not (expected: true, true, false, false, false)
--   SELECT to_regclass('public.meal_plans') IS NOT NULL AS has_meal_plans, to_regprocedure('public.create_meal_plan(jsonb)') IS NOT NULL AS has_create,
--          to_regprocedure('public.activate_meal_plan(uuid, date)') IS NOT NULL AS has_activate, to_regprocedure('public.finish_meal_plan(uuid)') IS NOT NULL AS has_finish,
--          to_regprocedure('public.remove_meal_plan(uuid)') IS NOT NULL AS has_remove;
--   -- B. Menus by status, to compare with the same query after (nothing is rewritten)
--   SELECT status, count(*) FROM public.meal_plans GROUP BY 1 ORDER BY 1;
--   -- C. Rows the new rules would not have allowed, informational (the migration keeps them): active with no start date, active with a start outside
--   --    today minus 14 days to plus 90 days (UTC is close enough for a count), finished with no end date, active menus with no lines
--   SELECT count(*) FILTER (WHERE status = 'active' AND starts_on IS NULL) AS active_no_start,
--          count(*) FILTER (WHERE status = 'active' AND starts_on < current_date - 14) AS active_start_far_back,
--          count(*) FILTER (WHERE status = 'active' AND starts_on > current_date + 90) AS active_start_far_ahead,
--          count(*) FILTER (WHERE status = 'finished' AND ends_on IS NULL) AS finished_no_end,
--          count(*) FILTER (WHERE status = 'active' AND NOT EXISTS (SELECT 1 FROM public.meal_plan_items i WHERE i.meal_plan_id = m.id)) AS active_empty
--   FROM public.meal_plans m;
--   -- D. People with more than one active menu (expected: 0 rows, the unique index guarantees it)
--   SELECT user_id, count(*) FROM public.meal_plans WHERE status = 'active' GROUP BY 1 HAVING count(*) > 1;
--   -- E. Column grants for authenticated on meal_plans BEFORE (expected UPDATE: ends_on,name,notes,starts_on,status)
--   SELECT privilege_type, string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.column_privileges
--     WHERE table_schema = 'public' AND table_name = 'meal_plans' AND grantee = 'authenticated' AND privilege_type IN ('INSERT', 'UPDATE') GROUP BY 1 ORDER BY 1;
--   -- F. The names this file creates are free (expected: 0 rows)
--   SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('activate_meal_plan', 'finish_meal_plan', 'remove_meal_plan');
--
-- AUDIT AFTER APPLYING (counts and flags only):
--   -- 1. The column grants (expected: INSERT ends_on,name,notes,source,starts_on,user_id; UPDATE name,notes)
--   SELECT privilege_type, string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.column_privileges
--     WHERE table_schema = 'public' AND table_name = 'meal_plans' AND grantee = 'authenticated' AND privilege_type IN ('INSERT', 'UPDATE') GROUP BY 1 ORDER BY 1;
--   -- 2. The three functions: argument types, definer or invoker, empty search_path, anon no, authenticated yes, PUBLIC no
--   --    (expected: activate uuid,date definer true; finish uuid definer true; remove uuid definer false; all {search_path=""}, false, true, false)
--   SELECT p.oid::regprocedure AS fn, p.proargtypes::regtype[] AS args, p.prosecdef AS definer, p.proconfig,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('activate_meal_plan', 'finish_meal_plan', 'remove_meal_plan') ORDER BY 1;
--   -- 3. The functions use app.profile_today and never read the zone view (expected: true, false for activate and finish)
--   SELECT p.proname, pg_get_functiondef(p.oid) LIKE '%app.profile_today(v_user)%' AS uses_profile_today, pg_get_functiondef(p.oid) LIKE '%pg_timezone_names%' AS reads_zone_view
--   FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('activate_meal_plan', 'finish_meal_plan') ORDER BY 1;
--   -- 4. Same counts as audit B and D (nothing was rewritten)
--   SELECT status, count(*) FROM public.meal_plans GROUP BY 1 ORDER BY 1;
--   -- 5. The one active index and the policies are unchanged (expected: 1 row; 4 policies)
--   SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'meal_plans_one_active_per_user';
--   SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'meal_plans';
--
-- REHEARSAL ON QAE (this file is never applied by an agent), with TWO synthetic accounts, through the API as the owner (RPC):
--   1. Run the BEFORE audit and keep the numbers. Apply in one transaction (pnpm db:migrate:qae). Run the AFTER audit.
--   2. As account A, with two menus that have one line each (create_meal_plan): activate_meal_plan(first, today) returns null; activate the second
--      with a start 3 days back: it returns the id of the first, the first is finished with ends_on = the day before the second start or today.
--   3. activate_meal_plan(first) again: fails plan_finished. activate with a start 15 days back and with 91 days ahead: start_out_of_window.
--      activate with the id of account B: plan_not_found, the same answer as for a random uuid. Create a menu with NO lines and activate it: plan_empty.
--   4. finish_meal_plan(second) twice: the second call changes nothing. finish a draft: plan_not_active. remove_meal_plan(active menu): the lines go.
--   5. PATCH /rest/v1/meal_plans?id=eq.<id> with {"status":"active"}, then with {"starts_on":"2099-01-01"}: both fail with permission denied for the
--      column. PATCH {"name":"Renamed"} still works. As anon and as a coach with an accepted link: the three functions are refused or find nothing.
--   6. Repeat 2 with a synthetic profile whose time zone is Pacific/Kiritimati and another with Etc/GMT+12 (the window edges move with the zone).
--   7. Concurrency, two connections: in transaction 1 call activate_meal_plan(x) and do not commit; in transaction 2 call activate_meal_plan(y) for the
--      same person: it waits, then after the commit it finishes x and activates y. Never two active rows.
--   8. Run pnpm --filter @gym/db test (every migration in one transaction on a fresh PGlite, and the upgrade from 0039 with rows). Log it in Notion.
--
-- ROLLBACK (no data is restored, nothing was rewritten). Roll the app back FIRST (it calls the functions), then in ONE transaction:
--   DROP FUNCTION public.remove_meal_plan(uuid);
--   DROP FUNCTION public.finish_meal_plan(uuid);
--   DROP FUNCTION public.activate_meal_plan(uuid, date);
--   GRANT UPDATE (starts_on, ends_on, status) ON public.meal_plans TO authenticated;
--   Statuses and dates stay as they are. After the rollback the owner can again change status with a direct UPDATE (the gap of 0039).
--
-- COMPATIBILITY and ORDER. APPLY THE MIGRATION FIRST, THEN DEPLOY THE APP. The app of PR 224 (import) only INSERTS drafts through
--   create_meal_plan and READS meal_plans (one select of ids for the duplicate draft check): no code updates status, starts_on or ends_on
--   (searched with grep in apps/ and packages/ before this migration), so it keeps working on the new schema. The new app calls the three
--   functions, which exist only after the migration: against the old schema activating fails with a clear message and nothing is lost. The
--   tests of 0039 that updated status directly are rewritten to go through the functions.

CREATE FUNCTION public.activate_meal_plan(p_plan uuid, p_starts_on date) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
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
  IF p_plan IS NULL OR p_starts_on IS NULL THEN
    RAISE EXCEPTION 'invalid_plan: a menu and a start date are required' USING ERRCODE = '23514';
  END IF;

  -- Today in the time zone of the person, the one definition (app.profile_today, 0035), like activate_program
  v_today := app.profile_today(v_user);
  IF p_starts_on < v_today - 14 OR p_starts_on > v_today + 90 THEN
    RAISE EXCEPTION 'start_out_of_window: the start date must be from 14 days back to 90 days ahead' USING ERRCODE = '23514';
  END IF;

  -- One activation, finish or removal at a time per person, released when the transaction ends
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('meal_plans:active:' || v_user::text, 0));

  SELECT m.status INTO v_status FROM public.meal_plans m WHERE m.id = p_plan AND m.user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'plan_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'finished' THEN
    RAISE EXCEPTION 'plan_finished: a finished menu cannot be activated' USING ERRCODE = '23514';
  END IF;
  -- An empty draft is not activated: it would finish the menu in use and leave nothing to show or to copy to the log
  IF v_status = 'draft' AND NOT EXISTS (SELECT 1 FROM public.meal_plan_items i WHERE i.meal_plan_id = p_plan) THEN
    RAISE EXCEPTION 'plan_empty: a menu with no lines cannot be activated' USING ERRCODE = '23514';
  END IF;

  -- Finish the other active menu first: the unique index is checked at the end of each statement. Its end is the day before the new start (or
  -- today when that is later), kept if it already had an earlier one, and never before its start
  v_end := least(p_starts_on - 1, v_today);
  UPDATE public.meal_plans m
  SET status = 'finished',
      ends_on = greatest(coalesce(m.starts_on, v_end), least(coalesce(m.ends_on, v_end), v_end))
  WHERE m.user_id = v_user AND m.status = 'active' AND m.id <> p_plan
  RETURNING m.id INTO v_previous;

  UPDATE public.meal_plans m SET status = 'active', starts_on = p_starts_on, ends_on = NULL WHERE m.id = p_plan AND m.user_id = v_user;

  RETURN v_previous;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.activate_meal_plan(uuid, date) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.activate_meal_plan(uuid, date) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION public.finish_meal_plan(p_plan uuid) RETURNS void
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
  IF p_plan IS NULL THEN
    RAISE EXCEPTION 'invalid_plan: a menu is required' USING ERRCODE = '23514';
  END IF;
  v_today := app.profile_today(v_user);

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('meal_plans:active:' || v_user::text, 0));

  SELECT m.status INTO v_status FROM public.meal_plans m WHERE m.id = p_plan AND m.user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'plan_not_found' USING ERRCODE = 'P0002';
  END IF;
  -- Finishing twice (a second click) changes nothing
  IF v_status = 'finished' THEN
    RETURN;
  END IF;
  IF v_status = 'draft' THEN
    RAISE EXCEPTION 'plan_not_active: only an active menu can be finished' USING ERRCODE = '23514';
  END IF;

  -- ends_on is only filled when empty, and never before the start of the menu
  UPDATE public.meal_plans m
  SET status = 'finished', ends_on = coalesce(m.ends_on, greatest(v_today, coalesce(m.starts_on, v_today)))
  WHERE m.id = p_plan AND m.user_id = v_user;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.finish_meal_plan(uuid) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.finish_meal_plan(uuid) TO authenticated;
--> statement-breakpoint

-- Removal stays SECURITY INVOKER: DELETE is granted to the owner and the policy meal_plans_delete applies. The lines go by ON DELETE CASCADE
CREATE FUNCTION public.remove_meal_plan(p_plan uuid) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_plan IS NULL THEN
    RAISE EXCEPTION 'invalid_plan: a menu is required' USING ERRCODE = '23514';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('meal_plans:active:' || v_user::text, 0));

  DELETE FROM public.meal_plans m WHERE m.id = p_plan AND m.user_id = v_user RETURNING m.id INTO v_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'plan_not_found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.remove_meal_plan(uuid) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.remove_meal_plan(uuid) TO authenticated;
--> statement-breakpoint

-- The only way to change status, starts_on and ends_on is now the functions above. name and notes stay updatable
REVOKE UPDATE (status, starts_on, ends_on) ON public.meal_plans FROM authenticated;
