-- Check-in cleanup and profile time zones (issues 123 and 124, ADR 0025).
--
-- WHY.
--   * 123: migration 0025 kept the six argument public.save_check_in for the previous app. The app now sends p_digestive_tolerance, so nothing
--     calls the old overload (searched in the app, the tests, the docs and the SQL). It does not write digestive_tolerance, so it is dropped.
--   * 124: the insert policy of daily_check_ins read pg_timezone_names twice per row and save_check_in once more. That view reads the zone
--     files on every query, and the comparison n.name = p.timezone is case sensitive while timezone() is not: a profile with europe/madrid
--     was treated as an unknown zone (UTC) by the policy and as Europe/Madrid by timezone(), so at the edge of the day the app and the
--     database could disagree. profiles.timezone was free text up to 64 characters.
--
-- WHAT. Three functions, one trigger, one policy change, one function replaced, one function dropped, one data fix. No row is deleted.
--   1. DROP FUNCTION public.save_check_in(date, numeric, smallint, smallint, text, jsonb). The seven argument one stays.
--   2. app.canonical_time_zone(text) returns text, STABLE, SECURITY INVOKER, empty search_path. Gives the name PostgreSQL knows for a zone, in
--      its own capitalization (europe/madrid gives Europe/Madrid), or NULL when it is not a name of the IANA database. 'UTC' answers at once
--      with no scan. The posix/ and right/ copies are not accepted: the app (Intl) does not know them, so they would make the two disagree.
--      Offsets (+01:00), abbreviations (PST) and POSIX rules are not names in pg_timezone_names either, so they are NULL.
--   3. app.profile_today(uuid) returns date, STABLE: today in the time zone of the person, UTC when the profile has no valid zone. It reads the
--      profile as the caller, so with row level security a person only gets a real answer for themselves (anybody else gets the UTC date,
--      which is public information).
--   4. app.in_check_in_window(uuid, date) returns boolean, STABLE: the day is from today minus 14 days to today. ONE evaluation per row,
--      against two scans before. The rule is exactly the one of 0025.
--   5. The policy daily_check_ins_insert (ALTER POLICY, so there is no instant without a policy) is user_id = auth.uid() AND
--      app.in_check_in_window(user_id, checked_on).
--   6. public.save_check_in (seven arguments) is REPLACED: the body of 0025 with ONE change, v_today comes from app.profile_today. The
--      window error now has the fixed prefix "day_out_of_window:" in front of the same text, so the app can map it by prefix (code 23514).
--   7. app.normalize_profile_time_zone() is a BEFORE INSERT OR UPDATE OF timezone trigger function on public.profiles: when the zone is new
--      or changes, it must be a name of the database and it is stored with its canonical capitalization. An unknown zone raises 23514 with
--      the fixed prefix "invalid_time_zone:". An update that does not change the zone is not checked, so a person who already has a bad
--      zone can still change their name or language. Why a trigger and not a CHECK: a CHECK would have to call a STABLE function that reads a
--      system view (a CHECK must be immutable, and it would also be re-run by every dump and restore on a server with other zone files).
--      The trigger validates every write from now on and leaves the old rows alone.
--   8. DATA FIX, capitalization only: a profile whose zone matches a name except for the capitalization (europe/madrid) is rewritten with the
--      canonical name. Same zone, nothing is lost. A zone that matches no name is NOT changed (see below).
--
-- A PERSON WITH A ZONE THAT IS NOT VALID (existing data, expected 0 rows, the audit below counts them): nothing is rewritten and nothing fails.
--   The database uses UTC for them (app.profile_today), and so does the app (isValidTimeZone, and the "UTC is used" note on the check-in
--   screen), so both agree. Their other settings keep saving. They are fixed by choosing a zone in the settings, which the trigger then
--   validates. Rewriting them to UTC in the migration was rejected: the effect is the same and it would hide that the data was bad.
--
-- NOT DONE here (issue 124 said to consider it): the partial unique index on body_metrics (user_id, measured_on) WHERE source = 'manual'.
--   It cannot be created while a person has two manual weights on one day, and removing one is a decision about health data. It also needs
--   the app to change from check then write to an upsert. The audit query F counts the duplicates. See ADR 0025.
--
-- Also not done: the two functions of migration 0026 (activate_program, finish_program) still carry their own copy of the old expression.
--   They keep working, and for a zone stored with its canonical capitalization (every write from now on, and the data fix above) they
--   give the same answer. Moving them to app.profile_today is a follow up.
--
-- GRANTS. The three helpers are in the schema app (not exposed as RPC), REVOKE from PUBLIC and anon, EXECUTE for authenticated only, because the
--   policy and the trigger run as the caller. The trigger function is closed to everybody like the other trigger functions. All SECURITY
--   INVOKER with an empty search_path and fully qualified names. Health data stays owner only: no policy was widened and no grant was added
--   on a table. app.profile_today reads profiles through the policies of the caller.
--
-- COMPATIBILITY and ORDER. The app that is deployed now already calls the seven argument function, so the drop breaks nothing. The new
--   rules make the database as strict as the app, which already refuses an unknown zone. One tightening in the app goes with this
--   migration: isValidTimeZone no longer accepts offsets such as +01:00 that Intl accepts and the database does not. Order: migration first
--   or app first, both are safe. A rollback of the migration does not affect the app.
--
-- AUDIT BEFORE APPLYING. Counts and flags only, no personal data. Rehearse on QAE:
--   -- A. Both overloads exist (expected 2 rows: 6 and 7 arguments)
--   SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'save_check_in' ORDER BY p.pronargs;
--   -- B. Calls of the six argument function, only if track_functions is on (expected 0 or no row)
--   SELECT calls FROM pg_stat_user_functions WHERE funcid = 'public.save_check_in(date, numeric, smallint, smallint, text, jsonb)'::regprocedure;
--   -- C. Nothing depends on it (expected 0 rows; DROP FUNCTION without CASCADE would fail instead of dropping something that depends on it)
--   SELECT classid::regclass, objid FROM pg_depend WHERE refobjid = 'public.save_check_in(date, numeric, smallint, smallint, text, jsonb)'::regprocedure AND deptype <> 'i';
--   -- D. Time zones of the profiles. exact = a real name already; case_only = will be rewritten with the canonical capitalization;
--   --    invalid = stays as it is and is read as UTC (expected 0). Counts first, then the invalid values without any id
--   SELECT count(*) FILTER (WHERE EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names n WHERE n.name = p.timezone AND n.name !~ '^(posix|right)/')) AS exact,
--          count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names n WHERE n.name = p.timezone AND n.name !~ '^(posix|right)/')
--                             AND EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names n WHERE lower(n.name) = lower(p.timezone) AND n.name !~ '^(posix|right)/')) AS case_only,
--          count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names n WHERE lower(n.name) = lower(p.timezone) AND n.name !~ '^(posix|right)/')) AS invalid
--   FROM public.profiles p;
--   SELECT p.timezone, count(*) FROM public.profiles p
--   WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names n WHERE lower(n.name) = lower(p.timezone) AND n.name !~ '^(posix|right)/') GROUP BY 1;
--   -- E. Check-ins of the people whose zone is read differently after the migration (case_only profiles): informational
--   SELECT count(*) FROM public.daily_check_ins c JOIN public.profiles p ON p.id = c.user_id
--   WHERE p.timezone <> 'UTC' AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names n WHERE n.name = p.timezone);
--   -- F. Manual weights with more than one row on the same day (informational: the unique index was not created because of them)
--   SELECT count(*) FROM (SELECT 1 FROM public.body_metrics WHERE source = 'manual' GROUP BY user_id, measured_on HAVING count(*) > 1) d;
--
-- AUDIT AFTER APPLYING (flags only):
--   -- 1. Only the seven argument save_check_in remains: invoker, empty search_path, closed to anon and PUBLIC, open to authenticated
--   SELECT p.oid::regprocedure AS fn, p.prosecdef AS definer, p.proconfig,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.proname = 'save_check_in' AND p.pronamespace = 'public'::regnamespace; -- 1 row: 7 arguments, false, {search_path=""}, false, true, false
--   -- 2. The helpers: STABLE (s), invoker, empty search_path, authenticated only (the trigger function: nobody)
--   SELECT p.oid::regprocedure AS fn, p.provolatile, p.prosecdef AS definer, p.proconfig,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--   FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace
--     AND p.proname IN ('canonical_time_zone', 'profile_today', 'in_check_in_window', 'normalize_profile_time_zone') ORDER BY 1;
--   -- 3. The policy and the trigger (trigger enabled = O)
--   SELECT policyname, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'daily_check_ins' AND policyname = 'daily_check_ins_insert';
--   SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass AND tgname = 'profiles_normalize_time_zone';
--   -- 4. No profile is left with a zone that only differs in capitalization (expected 0); the invalid ones are the same as in audit D
--   SELECT count(*) FROM public.profiles p WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names n WHERE n.name = p.timezone)
--     AND EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names n WHERE lower(n.name) = lower(p.timezone) AND n.name !~ '^(posix|right)/');
--
-- REHEARSAL ON QAE (beyond the audit), with a synthetic account: as the person, UPDATE public.profiles SET timezone = 'europe/madrid' and read
-- it back (Europe/Madrid); UPDATE ... SET timezone = 'Mars/Olympus' must fail with 23514 "invalid_time_zone"; save a check-in for today and for
-- 14 days back (works) and for 15 days back (fails with "day_out_of_window"); a call with the six arguments says the function does not exist.
--
-- ROLLBACK (no data is restored: the capitalization fix is the same zone, and no app needs the six argument function):
--   DROP TRIGGER profiles_normalize_time_zone ON public.profiles;
--   DROP FUNCTION app.normalize_profile_time_zone();
--   ALTER POLICY daily_check_ins_insert ON public.daily_check_ins WITH CHECK (user_id = (SELECT auth.uid()) AND checked_on BETWEEN
--     (timezone(coalesce((SELECT n.name FROM pg_catalog.pg_timezone_names n WHERE n.name = (SELECT p.timezone FROM public.profiles p WHERE p.id = user_id)), 'UTC'), now()))::date - 14
--     AND (timezone(coalesce((SELECT n.name FROM pg_catalog.pg_timezone_names n WHERE n.name = (SELECT p.timezone FROM public.profiles p WHERE p.id = user_id)), 'UTC'), now()))::date);
--   Put back public.save_check_in (seven arguments) with the body of 0025 (CREATE OR REPLACE), then
--   DROP FUNCTION app.in_check_in_window(uuid, date); DROP FUNCTION app.profile_today(uuid); DROP FUNCTION app.canonical_time_zone(text);
--   Optional, the six argument function of 0015 (body in 0015, REVOKE ALL from PUBLIC and anon, GRANT EXECUTE to authenticated).
--> statement-breakpoint

-- 1. Nothing calls the six argument overload any more
DROP FUNCTION public.save_check_in(date, numeric, smallint, smallint, text, jsonb);
--> statement-breakpoint

-- 2. The name PostgreSQL knows for a zone, or NULL. UTC is by far the most common value and needs no scan
CREATE FUNCTION app.canonical_time_zone(p_zone text) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_zone IS NULL THEN NULL
    WHEN p_zone = 'UTC' THEN 'UTC'
    ELSE (
      SELECT n.name FROM pg_catalog.pg_timezone_names n
      WHERE pg_catalog.lower(n.name) = pg_catalog.lower(p_zone) AND n.name !~ '^(posix|right)/'
      ORDER BY (n.name = p_zone) DESC, n.name
      LIMIT 1
    )
  END
$$;
--> statement-breakpoint

-- 3. Today in the time zone of the person (UTC when the profile has no valid zone). Read as the caller, row level security applies
CREATE FUNCTION app.profile_today(p_user uuid) RETURNS date
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT (pg_catalog.timezone(
    coalesce(app.canonical_time_zone((SELECT p.timezone FROM public.profiles p WHERE p.id = p_user)), 'UTC'),
    pg_catalog.now()
  ))::date
$$;
--> statement-breakpoint

-- 4. The window of the check-in: from today minus 14 days to today. A NULL day is not in the window (the policy fails closed)
CREATE FUNCTION app.in_check_in_window(p_user uuid, p_day date) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT p_day BETWEEN t.today - 14 AND t.today FROM (SELECT app.profile_today(p_user) AS today) t
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION app.canonical_time_zone(text), app.profile_today(uuid), app.in_check_in_window(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app.canonical_time_zone(text), app.profile_today(uuid), app.in_check_in_window(uuid, date) TO authenticated;
--> statement-breakpoint

-- 5. One evaluation per row. ALTER POLICY keeps the policy in place all the time
ALTER POLICY daily_check_ins_insert ON public.daily_check_ins
WITH CHECK (user_id = (SELECT auth.uid()) AND app.in_check_in_window(user_id, checked_on));
--> statement-breakpoint

-- 6. The seven argument function: the body of 0025, v_today from app.profile_today and a fixed prefix on the window error
CREATE OR REPLACE FUNCTION public.save_check_in(
  p_day date,
  p_sleep_hours numeric,
  p_sleep_quality smallint,
  p_session_effort smallint,
  p_notes text,
  p_discomforts jsonb,
  p_digestive_tolerance smallint
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_id uuid;
  v_zones public.discomfort_zone[];
  v_today date;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;

  -- Today in the time zone of the person, the same function as the insert policy
  v_today := app.profile_today(v_user);
  IF p_day IS NULL OR p_day > v_today OR p_day < v_today - 14 THEN
    RAISE EXCEPTION 'day_out_of_window: the day must be today or up to 14 days back' USING ERRCODE = '23514';
  END IF;
  IF p_discomforts IS NULL OR jsonb_typeof(p_discomforts) <> 'array' OR jsonb_array_length(p_discomforts) > 11 THEN
    RAISE EXCEPTION 'discomforts must be a list of at most 11 entries' USING ERRCODE = '23514';
  END IF;

  -- Every entry must be an object with a zone and an intensity, otherwise the error would be a cast failure
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_discomforts) AS e
    WHERE jsonb_typeof(e) <> 'object' OR NOT (e ? 'zone') OR NOT (e ? 'intensity')
  ) THEN
    RAISE EXCEPTION 'each discomfort must be an object with a zone and an intensity' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.daily_check_ins AS c (user_id, checked_on, sleep_hours, sleep_quality, session_effort, digestive_tolerance, notes)
  VALUES (v_user, p_day, p_sleep_hours, p_sleep_quality, p_session_effort, p_digestive_tolerance, p_notes)
  ON CONFLICT (user_id, checked_on) DO UPDATE
    SET sleep_hours = EXCLUDED.sleep_hours,
        sleep_quality = EXCLUDED.sleep_quality,
        session_effort = EXCLUDED.session_effort,
        digestive_tolerance = EXCLUDED.digestive_tolerance,
        notes = EXCLUDED.notes
  RETURNING c.id INTO v_id;

  -- A zone that appears twice would make the upsert touch one row twice, refuse it with a clear code
  SELECT array_agg((e ->> 'zone')::public.discomfort_zone) INTO v_zones FROM jsonb_array_elements(p_discomforts) AS e;
  IF coalesce(cardinality(v_zones), 0) <> (SELECT count(DISTINCT z) FROM unnest(coalesce(v_zones, '{}')) AS z) THEN
    RAISE EXCEPTION 'a zone can appear once' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.check_in_discomforts AS d (check_in_id, zone, intensity)
  SELECT v_id, (e ->> 'zone')::public.discomfort_zone, (e ->> 'intensity')::smallint
  FROM jsonb_array_elements(p_discomforts) AS e
  ON CONFLICT (check_in_id, zone) DO UPDATE SET intensity = EXCLUDED.intensity;

  DELETE FROM public.check_in_discomforts d
  WHERE d.check_in_id = v_id AND NOT (d.zone = ANY (coalesce(v_zones, '{}')));

  RETURN v_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.save_check_in(date, numeric, smallint, smallint, text, jsonb, smallint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_check_in(date, numeric, smallint, smallint, text, jsonb, smallint) TO authenticated;
--> statement-breakpoint

-- 7. A zone that is written must be a name of the database, stored with its canonical capitalization. An update that leaves the zone as it
-- is (including a bad one that exists today) is not checked
CREATE FUNCTION app.normalize_profile_time_zone() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_zone text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.timezone IS NOT DISTINCT FROM OLD.timezone THEN
    RETURN NEW;
  END IF;
  v_zone := app.canonical_time_zone(NEW.timezone);
  IF v_zone IS NULL THEN
    RAISE EXCEPTION 'invalid_time_zone: the time zone must be a name of the IANA database' USING ERRCODE = '23514';
  END IF;
  NEW.timezone := v_zone;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.normalize_profile_time_zone() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

-- 8. The data fix runs BEFORE the trigger exists, so it fires nothing. Capitalization only, a zone that matches no name is left as it is
UPDATE public.profiles p
SET timezone = app.canonical_time_zone(p.timezone)
WHERE p.timezone <> 'UTC'
  AND app.canonical_time_zone(p.timezone) IS NOT NULL
  AND app.canonical_time_zone(p.timezone) <> p.timezone;
--> statement-breakpoint

CREATE TRIGGER profiles_normalize_time_zone BEFORE INSERT OR UPDATE OF timezone ON public.profiles
FOR EACH ROW EXECUTE FUNCTION app.normalize_profile_time_zone();
