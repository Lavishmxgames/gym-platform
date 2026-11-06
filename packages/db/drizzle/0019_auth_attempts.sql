-- Counter of password checks per account, enforced in the database (issue 72).
--
-- The app asks for the current password before it changes the email or the password of a signed in person, and checks
-- it with a sign in. This counter limits how many checks the two forms can make, right passwords included.
--   1. public.auth_attempts: one row per person and action (today only 'current_password'), with the checks counted in
--      the current window (the column is called failures, it counts every check) and when the window started. Row level
--      security is on, there are NO policies and NO grants for anon, authenticated or PUBLIC, so nobody reads or writes
--      the table directly, not even the own row. Rows are removed with the profile (cascade)
--   2. public.begin_password_attempt(action): called BEFORE the password is checked. It counts the check first and
--      answers whether it may go on, so ten requests sent at once cannot all pass (the row is locked with FOR UPDATE).
--      Five checks per window of 30 minutes, per account. The sixth is refused until the window ends, and a refused
--      call does not extend the window. Returns (allowed, retry_after_seconds)
--   There is deliberately NO function to clear the count: a right password does not reset it, and nobody who is signed
--   in can reset it. Only the end of the window does. Without a delete, the row cannot disappear between the insert and
--   the lock, so a check cannot slip through uncounted.
-- Why SECURITY DEFINER: the table has no grants on purpose, so the function has to run as its owner. It is safe because
-- the person is always auth.uid() (it is never a parameter, so a forged id cannot reach another row), the action is
-- checked against a fixed list, search_path is empty, every name is schema qualified and only authenticated can run it.
-- Abuse limits (ADR 0009): one row per person and action, the action is a closed list and failures stay between 0 and 100,
-- so the table cannot grow with the input of a caller.
-- Known limits: the counter only covers the two forms of the app. Anyone who knows an email can try passwords straight
-- against Supabase (POST /auth/v1/token), where only the limit per address of Supabase and a CAPTCHA (issue 45) apply.
-- And whoever holds a stolen session can use up the five checks and lock the owner out of the email and password
-- changes for 30 minutes. That cost is accepted.
--
-- AUDIT. The migration is additive and creates an empty table. These queries are for after it is applied:
--
--   -- 1. Accounts that used up their checks in the current window (counts only, no email, no password)
--   SELECT user_id, action, failures, window_started_at + interval '30 minutes' AS retry_after
--   FROM public.auth_attempts WHERE failures >= 5 AND window_started_at + interval '30 minutes' > now();
--
--   -- 2. Nobody can touch the table directly (any_access must be false for both roles)
--   SELECT r AS role,
--          has_table_privilege(r, 'public.auth_attempts', 'SELECT, INSERT, UPDATE, DELETE') AS any_access
--   FROM unnest(ARRAY['anon', 'authenticated']) AS r;
--
--   -- 3. Only signed in people can run the function (anon false, authenticated true)
--   SELECT has_function_privilege('anon', 'public.begin_password_attempt(text)', 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', 'public.begin_password_attempt(text)', 'EXECUTE') AS authenticated_can;
--
-- Rollback (there is no reverse migration, run in this order):
--   DROP FUNCTION public.begin_password_attempt(text);
--   DROP TABLE public.auth_attempts;
-- Order matters: roll the APP back first, then the schema, the app of this change calls the function.
-- The previous app keeps working on the new schema: it never calls the function and never reads the table, the
-- migration only adds objects and changes none. The new app does NOT work on the old schema (the function would be
-- missing and the change of email would answer "unavailable"), so 0019 is applied to gym-dev by the owner right BEFORE
-- the PR that needs it is merged and deployed.


CREATE TABLE "auth_attempts" (
	"user_id" uuid NOT NULL,
	"action" text NOT NULL,
	"failures" smallint DEFAULT 0 NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_attempts_pk" PRIMARY KEY("user_id","action"),
	CONSTRAINT "auth_attempts_action_known" CHECK ("auth_attempts"."action" IN ('current_password')),
	CONSTRAINT "auth_attempts_failures_range" CHECK ("auth_attempts"."failures" BETWEEN 0 AND 100)
);
--> statement-breakpoint
ALTER TABLE "auth_attempts" ADD CONSTRAINT "auth_attempts_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Row level security from day one, with no policy: without a grant nobody gets in, and if a grant is ever added by
-- mistake, row level security still shows no row to the API roles. Only the functions below (owner) touch the table.
ALTER TABLE public.auth_attempts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.auth_attempts FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

-- Counts the attempt first and then says whether it may go on. The row is locked while it is read and written, so
-- attempts made at once are counted one after the other. Nothing ever deletes or resets the row except the end of the window.
CREATE FUNCTION public.begin_password_attempt(p_action text)
RETURNS TABLE (allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  c_max_failures constant integer := 5;
  c_window constant interval := interval '30 minutes';
  v_user uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_failures integer;
  v_started timestamptz;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('current_password') THEN
    RAISE EXCEPTION 'unknown action' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.auth_attempts (user_id, action, failures, window_started_at)
  VALUES (v_user, p_action, 0, v_now)
  ON CONFLICT (user_id, action) DO NOTHING;

  SELECT a.failures, a.window_started_at INTO v_failures, v_started
  FROM public.auth_attempts a
  WHERE a.user_id = v_user AND a.action = p_action
  FOR UPDATE;

  -- A window that ended starts over. Nothing else resets the count, a refused call changes nothing
  IF v_now >= v_started + c_window THEN
    v_failures := 0;
    v_started := v_now;
  END IF;

  IF v_failures >= c_max_failures THEN
    RETURN QUERY SELECT false, greatest(1, ceil(extract(epoch FROM (v_started + c_window - v_now)))::integer);
    RETURN;
  END IF;

  UPDATE public.auth_attempts a
  SET failures = v_failures + 1, window_started_at = v_started
  WHERE a.user_id = v_user AND a.action = p_action;
  RETURN QUERY SELECT true, 0;
END;
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION public.begin_password_attempt(text) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.begin_password_attempt(text) TO authenticated;
