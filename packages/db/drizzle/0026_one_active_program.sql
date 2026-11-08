-- One active program per person, activation with a start date, finishing a program (issue 128, ADR 0015).
--
-- 1. A partial UNIQUE index, programs_one_active_per_user on programs (user_id) WHERE status = 'active'. The database, and not
--    the app, guarantees that a person has at most one active program. It counts every program of the person, whoever created
--    it (the person, or a coach with consent).
-- 2. public.activate_program(p_program, p_starts_on): in one transaction it takes a lock per person, finishes the program that
--    was active (if any, and another one), and sets the chosen program to active with the start date. Returns the id of the
--    program it finished, or null. The person never sees an error just for switching.
-- 3. public.finish_program(p_program): status finished and ends_on set to today when it was empty.
--
-- Decisions (owner, see ADR 0015):
--   * Only the own program: the function reads auth.uid() and has no owner argument, the lookup names user_id = caller. A
--     program of another person is "not found" for the caller, no different from one that does not exist.
--   * A finished program cannot be activated again (the error message starts with "program_finished"). An active one can be
--     activated again to move its start date, nothing is finished then and the function returns null. A draft is activated.
--   * The start date is validated here, not only in the app: from 14 days back to 90 days ahead of today in the time zone of the
--     person (profiles.timezone, UTC when PostgreSQL does not know the zone), the same expression as the check-in window of 0025.
--     Outside it: error 23514 with a message that starts with "start_out_of_window".
--   * The program that was active is finished with ends_on = least(new start - 1 day, today), never before its own starts_on
--     and never after an ends_on it already had. A new program that starts today ends the old one yesterday; one that starts in
--     the future ends the old one today (the person decided today); one dated in the past ends it the day before that start.
--   * Two clicks at once: both calls take the same advisory lock (per person, until the end of the transaction), so they run one
--     after the other, and the unique index is the second guard if anything ever skips the function. finish_program takes the
--     same lock. The statement that finishes the old program runs BEFORE the one that activates the new one, because a unique
--     index is checked at the end of each statement.
--   * Both functions are SECURITY INVOKER with an empty search path and write only through the policies of programs (owner or
--     coach with write access) and the column grants of 0001 (status, starts_on, ends_on), so nothing is widened.
--   * An active program that has no start date can no longer be made by the app. Old rows stay as they are.
--
-- WHAT IF A PERSON ALREADY HAS TWO ACTIVE PROGRAMS: the migration STOPS before creating the index, with a message that says how
-- many people are affected, and changes nothing (the whole migration is one transaction). Why not finish all but the newest
-- one: that is a guess about health data of a person who never chose it, and the program that "wins" is the one the person
-- trains from. Doing it by hand is two UPDATEs after reading the audit query 1. The app of before this migration cannot set
-- status, so it can only happen through a coach or a manual edit. gym-dev has no programs. Apply to gym-QAE first, run the audit,
-- then gym-dev, then merge.
--
-- ADDITIVE. One index, two functions, no column, no row read or changed. COMPATIBILITY: the previous app never sets status or
-- starts_on, so it keeps working on the new schema: create_program inserts drafts (status is not in its column list), and the
-- index only looks at status = 'active'. The new app calls the new functions, which only exist after the migration: until then
-- activating fails with a clear error and nothing is lost. Order: migration first, then the app.
--
-- AUDIT. Queries for before and after (counts and flags only, no personal data):
--
--   -- 1. BEFORE: people with more than one active program. Must be 0 rows, otherwise the migration stops on purpose
--   SELECT user_id, count(*) FROM public.programs WHERE status = 'active' GROUP BY 1 HAVING count(*) > 1;
--
--   -- 2. AFTER: the index exists, is unique and partial
--   SELECT indexname, indexdef FROM pg_indexes WHERE indexname = 'programs_one_active_per_user';
--
--   -- 3. AFTER: the two functions, invoker, empty search path, no anon (anon_can false, authenticated_can true, definer false)
--   SELECT p.oid::regprocedure AS fn, p.prosecdef AS definer, p.proconfig,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--   FROM pg_proc p WHERE p.oid IN ('public.activate_program(uuid, date)'::regprocedure, 'public.finish_program(uuid)'::regprocedure);
--
--   -- 4. AFTER: active programs without a start date (rows made outside the app). Expected 0
--   SELECT count(*) FROM public.programs WHERE status = 'active' AND starts_on IS NULL;
--
-- ROLLBACK (no data is deleted, the status and dates of programs stay as they are):
--   DROP FUNCTION public.finish_program(uuid);
--   DROP FUNCTION public.activate_program(uuid, date);
--   DROP INDEX public.programs_one_active_per_user;
--> statement-breakpoint

-- Hand written: stop with a clear message instead of a bare "could not create unique index", and change nothing
DO $$
DECLARE
  v_people integer;
BEGIN
  SELECT count(*) INTO v_people FROM (
    SELECT 1 FROM public.programs WHERE status = 'active' GROUP BY user_id HAVING count(*) > 1
  ) AS dup;
  IF v_people > 0 THEN
    RAISE EXCEPTION 'one active program per person cannot be enforced: % person(s) have more than one active program. Run audit query 1 of migration 0026, finish all but one by hand, and apply again', v_people;
  END IF;
END
$$;
--> statement-breakpoint

-- Generated by drizzle-kit from schema.ts
CREATE UNIQUE INDEX "programs_one_active_per_user" ON "programs" USING btree ("user_id") WHERE "programs"."status" = 'active';--> statement-breakpoint

-- Hand written from here on
CREATE FUNCTION public.activate_program(p_program uuid, p_starts_on date) RETURNS uuid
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

  -- Today in the time zone of the person, the same expression as the check-in window (0025)
  v_today := (timezone(coalesce((SELECT n.name FROM pg_catalog.pg_timezone_names n WHERE n.name = (SELECT p.timezone FROM public.profiles p WHERE p.id = v_user)), 'UTC'), now()))::date;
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

CREATE FUNCTION public.finish_program(p_program uuid) RETURNS void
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
  v_today := (timezone(coalesce((SELECT n.name FROM pg_catalog.pg_timezone_names n WHERE n.name = (SELECT p.timezone FROM public.profiles p WHERE p.id = v_user)), 'UTC'), now()))::date;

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
