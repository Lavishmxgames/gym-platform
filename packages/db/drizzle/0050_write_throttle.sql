-- Rate limit of the writes of a signed in person, enforced in the database (issue 100, ADR 0046).
--
-- WHY. A person with a valid session, or a stolen one, can call the API without our app and repeat writes without end. Row caps and size
-- limits bound how much is kept, but not how fast it is written. Supabase Auth limits only sign in and email. A limit in our server code or
-- in the proxy would not hold against a direct call of the REST API, so the limit lives in the database, like the caps (ADR 0030).
--
-- WHAT.
--   1. public.write_throttle: one row per person and bucket, with a count of writes, the start of a fixed window and the id of the last
--      transaction that counted. Row level security on, NO policy and NO grant for PUBLIC, anon or authenticated (like auth_attempts, 0019).
--      The only personal data is user_id, with ON DELETE CASCADE, so erasing the account removes the rows. At most 11 rows per person.
--   2. app.limit_write_rate(bucket): a statement level trigger function, SECURITY DEFINER because the table has no grants. It reads
--      auth.uid(), so it counts only the session person and never another one. It does nothing when there is no session, or when the
--      role is not 'authenticated' (the owner of the database, migrations, restores and the seed run as other roles). Calls a person
--      makes with the API always have both, and there is no service key in the app (ADR 0011).
--   3. A BEFORE trigger on each table a person writes, per bucket. ONE write counts per TRANSACTION, not per row or per statement: a
--      program import or a saved check-in runs several statements in one call and counts once. Row caps still bound the rows.
--      A refused write raises SQLSTATE GY429 with the fixed message 'write_rate_limited', and the whole transaction rolls back, so a
--      refused write counts for nothing and changes nothing.
--
-- BUCKETS AND LIMITS (fixed window of 10 minutes that starts with the first counted write).
--   workout_sets     set_logs                                           200   a heavy session has about 100 sets, logging it late fits
--   workout_logs     workout_logs, run_logs, workout_log_prescriptions   40   start, finish, discard
--   check_ins        daily_check_ins, check_in_discomforts, body_metrics 40
--   maxes            one_rep_maxes, test_results, goals                  60
--   food_log         food_logs                                          200   a whole day logged late, or a menu copied line by line
--   water            water_logs                                         100
--   nutrition_setup  nutrition_targets, nutrition_preferences            60
--   profile          profiles (UPDATE of the own settings, not role or consent)                            30
--   library          exercises, exercise_translations, foods, food_portions, programs, program_phases, program_weeks, workouts,
--                    workout_sections, workout_exercises, run_plans, plan_revisions, bars, meal_plan_items, meal_plans   60
--   health_samples   health_samples                                     200   a sync sends a batch, one call counts once
--   coach_links      coach_clients                                       60   requests and answers, above the cap of 50 pending requests
-- Normal use is far below: 200 sets in 10 minutes is one every 3 seconds. A script is stopped within seconds.
--
-- WHO CAN CALL. Nobody: the function is a trigger function, closed to PUBLIC, anon and authenticated. It fires for any write of a
-- signed in person. The counter is per person and bucket, so one person at the limit leaves everyone else untouched.
-- Fail closed: if the counter cannot be written the write fails.
--
-- KNOWN LIMITS, plainly.
--   * Two transactions of one person at the same instant take turns on the counter row, so the limit is exact, not racy.
--   * A write of a person that the owner role makes (a restore, an admin tool) is not counted.
--   * Deletes are not counted: they are bounded by the rows that exist, and every row costs an insert that is counted.
--
-- AGENTS DO NOT APPLY THIS FILE (docs/migrations.md). The owner rehearses it on gym-QAE and applies it to gym-dev BEFORE the PR is merged.
-- The old app keeps working on the new schema (it never touches the table). The new app maps the refusal to a translated message.
--
-- AUDIT BEFORE APPLYING (counts only):
--   -- A. Nothing of this migration exists yet (expected: 0, 0)
--   SELECT (SELECT count(*)::int FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = 'write_throttle') AS tables,
--          (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname = 'limit_write_rate') AS functions;
--
-- AUDIT AFTER APPLYING:
--   -- 1. Nobody touches the table directly (expected: false, false) and row level security is on (expected: true)
--   SELECT r AS role, has_table_privilege(r, 'public.write_throttle', 'SELECT, INSERT, UPDATE, DELETE') AS any_access
--   FROM unnest(ARRAY['anon', 'authenticated']) AS r;
--   SELECT relrowsecurity FROM pg_class WHERE oid = 'public.write_throttle'::regclass;
--   -- 2. The function: definer, empty search_path, nobody can run it (expected: true, {search_path=""}, false, false)
--   SELECT p.prosecdef AS definer, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--   FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'limit_write_rate';
--   -- 3. The triggers (expected: 32 rows)
--   SELECT c.relname, t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE t.tgname LIKE '%\_write\_rate' ORDER BY 1;
--   -- 4. Rows per bucket and people near a limit right now (counts only)
--   SELECT bucket, count(*)::int AS rows, max(writes) AS highest FROM public.write_throttle GROUP BY 1;
--
-- REHEARSAL on gym-QAE: apply, sign in as a test user and log 201 sets in a loop through the API in under 10 minutes, see the 201st refused
-- with code GY429, see another test user still log a set, wait 10 minutes (or set window_started_at back as the owner) and log again.
-- Clean up with DELETE FROM public.write_throttle as the owner.
--
-- ROLLBACK (no reverse migration, run in one transaction). The old app never calls any of this, so the migration can also be rolled back alone:
--   DROP TRIGGER set_logs_write_rate ON public.set_logs;  -- and the other 31 triggers named *_write_rate, see audit 3
--   DROP FUNCTION app.limit_write_rate();
--   DROP TABLE public.write_throttle;

CREATE TABLE "write_throttle" (
	"user_id" uuid NOT NULL,
	"bucket" text NOT NULL,
	"writes" integer DEFAULT 0 NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_xid" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "write_throttle_pk" PRIMARY KEY("user_id","bucket"),
	CONSTRAINT "write_throttle_bucket_known" CHECK ("write_throttle"."bucket" IN ('workout_sets', 'workout_logs', 'check_ins', 'maxes', 'food_log', 'water', 'nutrition_setup', 'profile', 'library', 'health_samples', 'coach_links')),
	CONSTRAINT "write_throttle_writes_range" CHECK ("write_throttle"."writes" BETWEEN 0 AND 100000)
) WITH (fillfactor = 70);
--> statement-breakpoint
ALTER TABLE "write_throttle" ADD CONSTRAINT "write_throttle_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE public.write_throttle ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.write_throttle FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

CREATE FUNCTION app.limit_write_rate() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  c_window constant interval := interval '10 minutes';
  v_bucket text := TG_ARGV[0];
  v_uid uuid := (SELECT auth.uid());
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_xid bigint := pg_catalog.txid_current();
  v_max integer;
  v_writes integer;
BEGIN
  -- Only a person on the API is counted. No session or another role (the owner, a migration, a restore) is not a person writing
  IF v_uid IS NULL OR pg_catalog.current_setting('role', true) IS DISTINCT FROM 'authenticated' THEN
    RETURN NULL;
  END IF;
  v_max := CASE v_bucket
    WHEN 'workout_sets' THEN 200
    WHEN 'workout_logs' THEN 40
    WHEN 'check_ins' THEN 40
    WHEN 'maxes' THEN 60
    WHEN 'food_log' THEN 200
    WHEN 'water' THEN 100
    WHEN 'nutrition_setup' THEN 60
    WHEN 'profile' THEN 30
    WHEN 'library' THEN 60
    WHEN 'health_samples' THEN 200
    WHEN 'coach_links' THEN 60
  END;
  IF v_max IS NULL THEN
    RAISE EXCEPTION 'unknown bucket' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.write_throttle AS t (user_id, bucket, writes, window_started_at, last_xid)
  SELECT v_uid, v_bucket, 1, v_now, v_xid WHERE EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_uid)
  ON CONFLICT (user_id, bucket) DO UPDATE SET
    writes = CASE
      WHEN v_now >= t.window_started_at + c_window THEN 1
      WHEN t.last_xid = v_xid THEN t.writes
      ELSE least(t.writes + 1, 100000)
    END,
    window_started_at = CASE WHEN v_now >= t.window_started_at + c_window THEN v_now ELSE t.window_started_at END,
    last_xid = v_xid
  RETURNING t.writes INTO v_writes;

  -- A session with no profile cannot write anything (row level security refuses), and has no row to count on
  IF v_writes IS NULL THEN
    RETURN NULL;
  END IF;
  -- Over the limit: the error rolls the transaction back, the write and this count with it. The message is fixed, nothing about the person
  IF v_writes > v_max THEN
    RAISE EXCEPTION 'write_rate_limited: too many writes, try again in a few minutes' USING ERRCODE = 'GY429';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.limit_write_rate() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

CREATE TRIGGER set_logs_write_rate BEFORE INSERT OR UPDATE ON public.set_logs FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('workout_sets');--> statement-breakpoint
CREATE TRIGGER workout_logs_write_rate BEFORE INSERT OR UPDATE ON public.workout_logs FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('workout_logs');--> statement-breakpoint
CREATE TRIGGER daily_check_ins_write_rate BEFORE INSERT OR UPDATE ON public.daily_check_ins FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('check_ins');--> statement-breakpoint
CREATE TRIGGER check_in_discomforts_write_rate BEFORE INSERT OR UPDATE ON public.check_in_discomforts FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('check_ins');--> statement-breakpoint
CREATE TRIGGER body_metrics_write_rate BEFORE INSERT OR UPDATE ON public.body_metrics FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('check_ins');--> statement-breakpoint
CREATE TRIGGER one_rep_maxes_write_rate BEFORE INSERT OR UPDATE ON public.one_rep_maxes FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('maxes');--> statement-breakpoint
CREATE TRIGGER test_results_write_rate BEFORE INSERT OR UPDATE ON public.test_results FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('maxes');--> statement-breakpoint
CREATE TRIGGER goals_write_rate BEFORE INSERT OR UPDATE ON public.goals FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('maxes');--> statement-breakpoint
CREATE TRIGGER food_logs_write_rate BEFORE INSERT OR UPDATE ON public.food_logs FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('food_log');--> statement-breakpoint
CREATE TRIGGER water_logs_write_rate BEFORE INSERT OR UPDATE ON public.water_logs FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('water');--> statement-breakpoint
CREATE TRIGGER nutrition_targets_write_rate BEFORE INSERT OR UPDATE ON public.nutrition_targets FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('nutrition_setup');--> statement-breakpoint
CREATE TRIGGER nutrition_preferences_write_rate BEFORE INSERT OR UPDATE ON public.nutrition_preferences FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('nutrition_setup');--> statement-breakpoint
CREATE TRIGGER profiles_write_rate BEFORE UPDATE OF display_name, locale, weight_unit, distance_unit, height_cm, birth_date, sex, timezone, hide_weight ON public.profiles FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('profile');--> statement-breakpoint
CREATE TRIGGER exercises_write_rate BEFORE INSERT OR UPDATE ON public.exercises FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER exercise_translations_write_rate BEFORE INSERT OR UPDATE ON public.exercise_translations FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER foods_write_rate BEFORE INSERT OR UPDATE ON public.foods FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER food_portions_write_rate BEFORE INSERT OR UPDATE ON public.food_portions FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER programs_write_rate BEFORE INSERT OR UPDATE ON public.programs FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER meal_plans_write_rate BEFORE INSERT OR UPDATE ON public.meal_plans FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER program_phases_write_rate BEFORE INSERT OR UPDATE ON public.program_phases FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER program_weeks_write_rate BEFORE INSERT OR UPDATE ON public.program_weeks FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER workouts_write_rate BEFORE INSERT OR UPDATE ON public.workouts FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER workout_sections_write_rate BEFORE INSERT OR UPDATE ON public.workout_sections FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER workout_exercises_write_rate BEFORE INSERT OR UPDATE ON public.workout_exercises FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER run_plans_write_rate BEFORE INSERT OR UPDATE ON public.run_plans FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER plan_revisions_write_rate BEFORE INSERT OR UPDATE ON public.plan_revisions FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER bars_write_rate BEFORE INSERT OR UPDATE ON public.bars FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER run_logs_write_rate BEFORE INSERT OR UPDATE ON public.run_logs FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('workout_logs');--> statement-breakpoint
CREATE TRIGGER health_samples_write_rate BEFORE INSERT OR UPDATE ON public.health_samples FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('health_samples');--> statement-breakpoint
CREATE TRIGGER coach_clients_write_rate BEFORE INSERT OR UPDATE ON public.coach_clients FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('coach_links');--> statement-breakpoint
CREATE TRIGGER meal_plan_items_write_rate BEFORE INSERT OR UPDATE ON public.meal_plan_items FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('library');--> statement-breakpoint
CREATE TRIGGER workout_log_prescriptions_write_rate BEFORE INSERT OR UPDATE ON public.workout_log_prescriptions FOR EACH STATEMENT EXECUTE FUNCTION app.limit_write_rate('workout_logs');
