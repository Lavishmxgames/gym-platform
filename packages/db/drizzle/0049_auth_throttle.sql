-- Limits of failed sign ins and of recovery requests, per account and per address, enforced in the database (issue 49, ADR 0044).
--
-- WHY. Supabase Auth limits requests per IP address of the caller, and every call of the app comes from the servers of the host, so those
-- limits are not per person. Nothing limits the failed sign ins of ONE account. Before this file, only the counter of password checks of a
-- signed in person existed (0019). This counter works before there is a session.
--
-- WHAT.
--   1. public.auth_throttle: one row per scope ('account' or 'client'), action ('sign_in' or 'recovery') and key. The key is a 64 character
--      hex HMAC that the server of the app makes with a secret (AUTH_THROTTLE_SECRET) from the email or the address. The table never holds an
--      email or an IP. Row level security is on, NO policy and NO grant for PUBLIC, anon or authenticated. Rows bounded by the closed lists,
--      the key shape, failures between 0 and 1000, and a cap of 10000 rows (see record_auth_failure).
--   2. public.check_auth_throttle(action, account_key, client_key): read only, says whether the next attempt may go on and how many seconds
--      are left. Not allowed when the account OR the address is over its limit.
--   3. public.record_auth_failure(action, account_key, client_key): counts one failure (sign in) or one request (recovery) for both keys.
--      The app calls it only after Supabase checked the CAPTCHA, so a request without a solved challenge counts for nothing.
--
-- LIMITS (fixed window that starts with the first count).
--   sign_in   account 10 per 15 minutes, address 30 per 15 minutes
--   recovery  account  5 per 60 minutes, address 15 per 60 minutes
--
-- WHO CAN CALL. anon and authenticated, because the person is not signed in. That is why the keys are keyed hashes: whoever calls the API
-- directly without the secret cannot make the key of another person, so cannot lock them out. What they can do is add rows with random keys.
-- The cap stops that growth: expired rows are deleted on every call (200 at most), and at 10000 rows the oldest rows with at most 1 count are
-- deleted to make room (200 at most). Only if the table is still full (every row has 2 or more counts, which costs an attacker about 20000 calls
-- in an hour) is a NEW key not stored, and the limit of new keys is off until rows expire. Supabase limits and the CAPTCHA still apply. Residual risk.
-- SECURITY DEFINER because the table has no grants. search_path is empty and every name is schema qualified.
--
-- KNOWN LIMITS, plainly.
--   * A race: the check and the count are two calls, so requests sent at the same moment can pass together. Each one needs a solved CAPTCHA
--     (a token works once), which is the real brake.
--   * A person who knows an email and holds solved challenges can lock that account out of sign in for up to 15 minutes. Accepted.
--   * Behind a shared address (a gym wifi) the address limit is shared.
--
-- AGENTS DO NOT APPLY THIS FILE (docs/migrations.md). The owner rehearses it on gym-QAE and applies it to gym-dev BEFORE the PR is merged,
-- and sets AUTH_THROTTLE_SECRET in Vercel before the deploy, or sign in and recovery answer "unavailable" (no counter, no attempt).
--
-- AUDIT BEFORE APPLYING (counts and flags only):
--   -- A. Nothing of this migration exists yet (expected: 0, 0)
--   SELECT (SELECT count(*)::int FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = 'auth_throttle') AS tables,
--          (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('check_auth_throttle', 'record_auth_failure')) AS functions;
--
-- AUDIT AFTER APPLYING:
--   -- 1. Nobody touches the table directly (expected: false, false) and row level security is on (expected: true)
--   SELECT r AS role, has_table_privilege(r, 'public.auth_throttle', 'SELECT, INSERT, UPDATE, DELETE') AS any_access
--   FROM unnest(ARRAY['anon', 'authenticated']) AS r;
--   SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auth_throttle'::regclass;
--   -- 2. Both functions: definer, empty search_path, anon and authenticated can run them (expected: true, {search_path=""}, true, true)
--   SELECT p.proname, p.prosecdef AS definer, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--   FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('check_auth_throttle', 'record_auth_failure');
--   -- 3. Rows and accounts over the limit right now (counts only, the keys are hashes)
--   SELECT scope, action, count(*)::int AS rows, count(*) FILTER (WHERE failures >= 5)::int AS at_least_5 FROM public.auth_throttle GROUP BY 1, 2;
--
-- REHEARSAL on gym-QAE: apply, then call check_auth_throttle and record_auth_failure as anon with two made up 64 hex keys, count 11 sign in
-- failures for one account key and see the 11th check answer false, then see another key still answer true. Clean up with DELETE FROM
-- public.auth_throttle as the owner.
--
-- ROLLBACK (no reverse migration, run in one transaction, roll the APP back first: the new app calls both functions):
--   DROP FUNCTION public.check_auth_throttle(text, text, text);
--   DROP FUNCTION public.record_auth_failure(text, text, text);
--   DROP TABLE public.auth_throttle;
-- The previous app never calls them, so the migration can be applied before the app. The new app does not work without it.

CREATE TABLE "auth_throttle" (
	"scope" text NOT NULL,
	"action" text NOT NULL,
	"key_hash" text NOT NULL,
	"failures" smallint DEFAULT 0 NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_throttle_pk" PRIMARY KEY("scope","action","key_hash"),
	CONSTRAINT "auth_throttle_scope_known" CHECK ("auth_throttle"."scope" IN ('account', 'client')),
	CONSTRAINT "auth_throttle_action_known" CHECK ("auth_throttle"."action" IN ('sign_in', 'recovery')),
	CONSTRAINT "auth_throttle_key_shape" CHECK ("auth_throttle"."key_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "auth_throttle_failures_range" CHECK ("auth_throttle"."failures" BETWEEN 0 AND 1000)
);
--> statement-breakpoint
CREATE INDEX "auth_throttle_window_idx" ON "auth_throttle" USING btree ("window_started_at");
--> statement-breakpoint
ALTER TABLE public.auth_throttle ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.auth_throttle FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

CREATE FUNCTION public.check_auth_throttle(p_action text, p_account_key text, p_client_key text)
RETURNS TABLE (allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_window interval;
  v_account_max integer;
  v_client_max integer;
  v_retry integer := 0;
  r record;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('sign_in', 'recovery') THEN
    RAISE EXCEPTION 'unknown action' USING ERRCODE = '22023';
  END IF;
  IF p_account_key IS NULL OR p_account_key !~ '^[0-9a-f]{64}$' OR (p_client_key IS NOT NULL AND p_client_key !~ '^[0-9a-f]{64}$') THEN
    RAISE EXCEPTION 'bad key' USING ERRCODE = '22023';
  END IF;
  IF p_action = 'sign_in' THEN
    v_window := interval '15 minutes'; v_account_max := 10; v_client_max := 30;
  ELSE
    v_window := interval '60 minutes'; v_account_max := 5; v_client_max := 15;
  END IF;

  FOR r IN
    SELECT t.scope, t.failures, t.window_started_at FROM public.auth_throttle t
    WHERE t.action = p_action
      AND ((t.scope = 'account' AND t.key_hash = p_account_key) OR (t.scope = 'client' AND t.key_hash = p_client_key))
  LOOP
    IF v_now < r.window_started_at + v_window
       AND r.failures >= (CASE r.scope WHEN 'account' THEN v_account_max ELSE v_client_max END) THEN
      v_retry := greatest(v_retry, greatest(1, ceil(extract(epoch FROM (r.window_started_at + v_window - v_now)))::integer));
    END IF;
  END LOOP;

  RETURN QUERY SELECT v_retry = 0, v_retry;
END;
$$;
--> statement-breakpoint

CREATE FUNCTION public.record_auth_failure(p_action text, p_account_key text, p_client_key text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  c_cap constant integer := 10000;
  v_now timestamptz := clock_timestamp();
  v_window interval;
  v_full boolean;
  v_scope text;
  v_key text;
  v_rows integer;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('sign_in', 'recovery') THEN
    RAISE EXCEPTION 'unknown action' USING ERRCODE = '22023';
  END IF;
  IF p_account_key IS NULL OR p_account_key !~ '^[0-9a-f]{64}$' OR (p_client_key IS NOT NULL AND p_client_key !~ '^[0-9a-f]{64}$') THEN
    RAISE EXCEPTION 'bad key' USING ERRCODE = '22023';
  END IF;
  v_window := CASE p_action WHEN 'sign_in' THEN interval '15 minutes' ELSE interval '60 minutes' END;

  -- Old rows go first, a few at a time, so the table never needs a job. 1 hour is longer than the longest window
  DELETE FROM public.auth_throttle WHERE ctid IN (
    SELECT t.ctid FROM public.auth_throttle t WHERE t.window_started_at < v_now - interval '1 hour' LIMIT 200
  );
  v_full := (SELECT count(*) FROM (SELECT 1 FROM public.auth_throttle LIMIT c_cap) x) >= c_cap;
  -- At the cap, make room first: the oldest rows with at most 1 count go (200 at most). Rows that are really near a limit have more
  -- counts, so a flood of one off random keys evicts itself and not the keys of people who failed more than once
  IF v_full THEN
    DELETE FROM public.auth_throttle WHERE ctid IN (
      SELECT t.ctid FROM public.auth_throttle t WHERE t.failures <= 1 ORDER BY t.window_started_at LIMIT 200
    );
    v_full := (SELECT count(*) FROM (SELECT 1 FROM public.auth_throttle LIMIT c_cap) x) >= c_cap;
  END IF;

  FOR v_scope, v_key IN SELECT * FROM (VALUES ('account', p_account_key), ('client', p_client_key)) AS k(scope, key) WHERE k.key IS NOT NULL
  LOOP
    UPDATE public.auth_throttle t
    SET failures = CASE WHEN v_now >= t.window_started_at + v_window THEN 1 ELSE least(t.failures + 1, 1000) END,
        window_started_at = CASE WHEN v_now >= t.window_started_at + v_window THEN v_now ELSE t.window_started_at END
    WHERE t.scope = v_scope AND t.action = p_action AND t.key_hash = v_key;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 AND NOT v_full THEN
      INSERT INTO public.auth_throttle (scope, action, key_hash, failures, window_started_at)
      VALUES (v_scope, p_action, v_key, 1, v_now)
      ON CONFLICT (scope, action, key_hash) DO UPDATE SET failures = least(public.auth_throttle.failures + 1, 1000);
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION public.check_auth_throttle(text, text, text) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_auth_failure(text, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.check_auth_throttle(text, text, text) TO anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.record_auth_failure(text, text, text) TO anon, authenticated;
