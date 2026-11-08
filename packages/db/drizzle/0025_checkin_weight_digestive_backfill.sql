-- Check-in: digestive tolerance, a weight range and a window for the day (issue 82, ADR 0013).
--
-- 1. daily_check_ins.digestive_tolerance, nullable smallint with CHECK 1 to 5, the same shape as sleep_quality.
--    The authenticated role may update it (column grant). The export needs no change: export_my_data (0022, 0024) builds
--    each check-in with to_jsonb(c), so the new column is exported as it is, and the account erasure cascades from profiles.
-- 2. body_metrics.weight_kg gets CHECK 20 to 500 kg, added NOT VALID: rows that exist are not scanned or refused, every new
--    insert and update is checked. The weekly weight of the app is stored here, in kg.
-- 3. The insert policy of daily_check_ins (0015: not later than tomorrow in UTC) becomes a window in the TIME ZONE OF THE
--    PERSON: from today minus 14 days to today, today being the date in profiles.timezone (UTC when the profile has no zone
--    that PostgreSQL knows). Why a policy and not a CHECK: a CHECK cannot use now() (it must be immutable). Why a policy and not
--    a trigger: it sits in the same place as the rule it replaces, it is declarative, it needs no new function (no new EXECUTE
--    grant to audit) and it does not fire for maintenance, restores or the erasure, which run outside the policies. The
--    policy is checked on the proposed row of INSERT ... ON CONFLICT DO UPDATE too, so a day outside the window cannot be
--    written or edited through save_check_in. Rows that already exist are not touched, a day older than 14 days stays readable
--    and removable, and the columns that can be updated never include the day.
-- 4. A NEW function public.save_check_in with a seventh argument, p_digestive_tolerance, and the same window check with the
--    clear error code 23514 (the policy would answer 42501). It is a new overload with its own REVOKE and GRANT: authenticated
--    only, SECURITY INVOKER, empty search path, no owner argument. The six argument function of 0015 is NOT touched.
--
-- Note: the DROP POLICY and the CREATE POLICY of daily_check_ins_insert must be applied in the same transaction. The drizzle
-- migrator does it. If someone applies the SQL by parts there is an instant with no insert policy, which fails closed
-- (nobody can insert, nothing is exposed).
--
-- Not changed: policies are still owner only for daily_check_ins and check_in_discomforts, no coach scope (issue 81).
--
-- ADDITIVE. One nullable column, one NOT VALID constraint, one policy that is stricter for new rows only, one new function.
-- No row is read, changed or deleted. COMPATIBILITY: the previous app keeps working on the new schema, it calls the six
-- argument function, which stays as it is. The safe order is the migration first and then the app, and the opposite order
-- is safe too (the new app calls the seven argument function, which only exists after the migration, so until then its
-- save fails with a clear error and nothing is lost). The six argument function does not write digestive_tolerance (it stays
-- null) and, being SECURITY INVOKER, is subject to the new window policy: it can only write today and the 14 days before it.
-- Both are accepted for as long as the previous app is in use.
-- FOLLOW UP: drop the six argument function in a later migration, once the new app has been deployed for a while.
--
-- AUDIT. Queries for after it is applied (flags and counts only, no personal data):
--
--   -- 1. The column and its constraints (3 rows: the column, the two constraints)
--   SELECT 'column' AS what, data_type FROM information_schema.columns WHERE table_name = 'daily_check_ins' AND column_name = 'digestive_tolerance'
--   UNION ALL SELECT conname, convalidated::text FROM pg_constraint WHERE conname IN ('daily_check_ins_digestive_tolerance_range', 'body_metrics_weight_kg_range');
--
--   -- 2. Weights that would not pass the new range (rows that existed before). NOT VALID leaves them alone. If it is 0,
--   --    ALTER TABLE public.body_metrics VALIDATE CONSTRAINT body_metrics_weight_kg_range; can be run later
--   SELECT count(*) FROM public.body_metrics WHERE weight_kg IS NOT NULL AND weight_kg NOT BETWEEN 20 AND 500;
--
--   -- 3. Profiles whose time zone PostgreSQL does not know. The database uses UTC for them, the app uses its own check,
--   --    so a day on the edge can differ. Expected 0
--   SELECT count(*) FROM public.profiles p WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names n WHERE n.name = p.timezone);
--
--   -- 4. Policy and function in their new shape (policy 1 row with the window, function: invoker, empty search path, no anon)
--   SELECT policyname, with_check FROM pg_policies WHERE tablename = 'daily_check_ins' AND policyname = 'daily_check_ins_insert';
--   SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--   FROM pg_proc p WHERE p.oid = 'public.save_check_in(date, numeric, smallint, smallint, text, jsonb, smallint)'::regprocedure;
--   -- The six argument function must still exist with the same flags
--   SELECT p.prosecdef, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can
--   FROM pg_proc p WHERE p.oid = 'public.save_check_in(date, numeric, smallint, smallint, text, jsonb)'::regprocedure;
--
-- ROLLBACK (the column and the weights are kept on purpose, nothing is deleted):
--   DROP FUNCTION public.save_check_in(date, numeric, smallint, smallint, text, jsonb, smallint);  (the six argument one stays)
--   DROP POLICY daily_check_ins_insert ON public.daily_check_ins;
--   CREATE POLICY daily_check_ins_insert ON public.daily_check_ins FOR INSERT TO authenticated
--     WITH CHECK (user_id = (SELECT auth.uid()) AND checked_on <= (timezone('UTC', now()))::date + 1);
--   REVOKE UPDATE (digestive_tolerance) ON public.daily_check_ins FROM authenticated;
--   ALTER TABLE public.body_metrics DROP CONSTRAINT body_metrics_weight_kg_range;
--   ALTER TABLE public.daily_check_ins DROP CONSTRAINT daily_check_ins_digestive_tolerance_range;
--   and, only to remove the data too, ALTER TABLE public.daily_check_ins DROP COLUMN digestive_tolerance;
--> statement-breakpoint

-- Generated by drizzle-kit from schema.ts: the column and the two constraints
ALTER TABLE "daily_check_ins" ADD COLUMN "digestive_tolerance" smallint;--> statement-breakpoint
-- Hand edited: NOT VALID so existing rows are not scanned or refused, see the header
ALTER TABLE "body_metrics" ADD CONSTRAINT "body_metrics_weight_kg_range" CHECK ("body_metrics"."weight_kg" IS NULL OR ("body_metrics"."weight_kg" BETWEEN 20 AND 500)) NOT VALID;--> statement-breakpoint
ALTER TABLE "daily_check_ins" ADD CONSTRAINT "daily_check_ins_digestive_tolerance_range" CHECK ("daily_check_ins"."digestive_tolerance" IS NULL OR ("daily_check_ins"."digestive_tolerance" BETWEEN 1 AND 5));--> statement-breakpoint

-- Hand written from here on
GRANT UPDATE (digestive_tolerance) ON public.daily_check_ins TO authenticated;
--> statement-breakpoint

-- The window of the day, in the time zone of the person. The subquery on profiles runs as the caller, who reads the own
-- profile. A zone PostgreSQL does not know (the column is free text) falls back to UTC instead of making the insert fail
DROP POLICY daily_check_ins_insert ON public.daily_check_ins;
CREATE POLICY daily_check_ins_insert ON public.daily_check_ins FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND checked_on BETWEEN
    (timezone(coalesce((SELECT n.name FROM pg_catalog.pg_timezone_names n WHERE n.name = (SELECT p.timezone FROM public.profiles p WHERE p.id = user_id)), 'UTC'), now()))::date - 14
    AND (timezone(coalesce((SELECT n.name FROM pg_catalog.pg_timezone_names n WHERE n.name = (SELECT p.timezone FROM public.profiles p WHERE p.id = user_id)), 'UTC'), now()))::date
);
--> statement-breakpoint

-- A new overload, the six argument one of 0015 stays. Same body as 0015 with three changes: the argument p_digestive_tolerance, the window check in place of "not later than
-- tomorrow", and the new column in the upsert
CREATE FUNCTION public.save_check_in(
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

  -- Today in the time zone of the person, the same expression as the insert policy
  v_today := (timezone(coalesce((SELECT n.name FROM pg_catalog.pg_timezone_names n WHERE n.name = (SELECT p.timezone FROM public.profiles p WHERE p.id = v_user)), 'UTC'), now()))::date;
  IF p_day IS NULL OR p_day > v_today OR p_day < v_today - 14 THEN
    RAISE EXCEPTION 'the day must be today or up to 14 days back' USING ERRCODE = '23514';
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
