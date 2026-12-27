-- New device notice, the database half (issue 123, ADR 0040, option B).
--
-- WHY. A sign in from a browser the person has not used before is worth telling them about, after a stolen password. Supabase Auth keeps a user
-- agent and an IP per session, but the app cannot read the auth schema and has no secret key (ADR 0011). So the app keeps its own small record of
-- browser families, and the database decides whether one is new and whether a notice may go out.
--
-- WHAT. Two private tables and one function. Nothing existing changes.
--   1. known_devices(user_id, device_hash, first_seen_at): one row per person and browser family. device_hash is the SHA-256 of the person's salt
--      and the family text, in hex. Never the user agent, never an IP, never a place. Capped at 20 rows per person, the oldest goes first.
--   2. device_secrets(user_id, salt, last_notice_at): the random salt of each person and the time of the last notice. It is a table of its own so
--      the salt never sits beside the hashes (a hash of a few dozen families is easy to reverse with the salt next to it).
--   3. public.register_device(p_family text) returns boolean: for the session person only. Records the family and returns true only when a notice
--      may be sent: the family is new, it is NOT the first device of the person, and no notice went out in the last hour. The hour is counted here,
--      in a row, and not in memory (a serverless instance forgets).
--
-- WHO CAN DO WHAT. Both tables have row level security on, no policy and no grant for anon or authenticated: nobody reads or writes them through
-- the API, so they cannot be read as a device list. Only register_device touches them (security definer, empty search_path). The function takes no
-- user id: it always works on auth.uid(), so a person cannot register or read a device of someone else. anon has no EXECUTE. Both tables cascade with
-- the profile, so an account erasure removes them (docs/privacy.md is updated in the same PR).
--
-- WHAT IT DOES NOT DO. It sends no email. The app calls it after a sign in and sends the notice through the sender chosen in issue 142, in a later
-- PR. Until that PR is merged nothing calls the function, so this file changes no behaviour.
--
-- AGENTS DO NOT APPLY THIS FILE (docs/migrations.md). The owner rehearses it on gym-QAE and applies it to gym-dev BEFORE the PR that calls it is merged.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no personal data):
--   -- A. The objects do not exist yet (expected: 0, 0)
--   SELECT (SELECT count(*)::int FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('known_devices', 'device_secrets')) AS tables,
--          (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'register_device') AS fns;
--   -- B. Definer functions with an empty search_path today, to compare after (record the number)
--   SELECT count(*)::int FROM pg_proc WHERE pronamespace IN ('app'::regnamespace, 'public'::regnamespace) AND prosecdef AND proconfig @> ARRAY['search_path=""'];
--
-- AUDIT AFTER APPLYING:
--   -- 1. Both tables have RLS on and no policy (expected: two rows, rls true, policies 0)
--   SELECT c.relname, c.relrowsecurity AS rls, (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
--   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('known_devices', 'device_secrets') ORDER BY 1;
--   -- 2. No API role has any privilege on them (expected: false, false for both tables)
--   SELECT c.relname, has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS anon_any, has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS auth_any
--   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('known_devices', 'device_secrets') ORDER BY 1;
--   -- 3. The function is definer with an empty search_path, authenticated may run it and anon may not (expected: true, search_path="", true, false)
--   SELECT p.prosecdef, p.proconfig, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_can, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can
--   FROM pg_proc p WHERE p.oid = 'public.register_device(text)'::regprocedure;
--   -- 4. Both tables are empty (expected: 0, 0). Nothing calls the function yet
--   SELECT (SELECT count(*)::int FROM public.known_devices) AS devices, (SELECT count(*)::int FROM public.device_secrets) AS secrets;
--
-- REHEARSAL on gym-QAE (disposable synthetic accounts only, never real people):
--   1. Apply with pnpm db:migrate:qae and run the audit after.
--   2. As a synthetic person in one transaction that ends with ROLLBACK:
--        BEGIN; SET LOCAL ROLE authenticated;
--        SELECT set_config('request.jwt.claims', '{"sub":"<synthetic id>","role":"authenticated"}', true);
--        SELECT public.register_device('Firefox on Windows');  -- false: the first device never sends a notice
--        SELECT public.register_device('Chrome on Android');   -- true: a new one, and no notice in the last hour
--        SELECT public.register_device('Safari on iPhone');    -- false: a notice already went out in the last hour
--        SELECT public.register_device('Chrome on Android');   -- false: already known
--        SELECT count(*) FROM public.known_devices;            -- permission denied
--        ROLLBACK;
--
-- ROLLBACK NOTE. Nothing calls the function until the PR that uses it is merged. If that PR is live, roll the app back first. Then, in one transaction:
--   DROP FUNCTION public.register_device(text);
--   DROP TABLE public.known_devices;
--   DROP TABLE public.device_secrets;
-- This loses only the list of known browser families, which is rebuilt on the next sign in (the next sign in after the rollback is simply a first device).

CREATE TABLE "device_secrets" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"salt" text NOT NULL,
	"last_notice_at" timestamp with time zone,
	CONSTRAINT "device_secrets_salt_length" CHECK (length("device_secrets"."salt") BETWEEN 32 AND 128)
);
--> statement-breakpoint
CREATE TABLE "known_devices" (
	"user_id" uuid NOT NULL,
	"device_hash" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "known_devices_pk" PRIMARY KEY("user_id","device_hash"),
	CONSTRAINT "known_devices_hash_shape" CHECK ("known_devices"."device_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "device_secrets" ADD CONSTRAINT "device_secrets_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "known_devices" ADD CONSTRAINT "known_devices_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

ALTER TABLE public.known_devices ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.device_secrets ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON public.known_devices FROM PUBLIC, anon, authenticated;--> statement-breakpoint
REVOKE ALL ON public.device_secrets FROM PUBLIC, anon, authenticated;--> statement-breakpoint

CREATE FUNCTION public.register_device(p_family text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  c_cap constant integer := 20;
  c_gap constant interval := interval '1 hour';
  v_uid uuid := (SELECT auth.uid());
  v_family text := pg_catalog.btrim(p_family);
  v_salt text;
  v_last timestamptz;
  v_hash text;
  v_inserted integer;
  v_others integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  -- A short text of letters, digits, spaces and a few marks: the family, not a user agent. Nothing else is accepted
  IF v_family IS NULL OR pg_catalog.length(v_family) NOT BETWEEN 1 AND 80 OR v_family !~ '^[[:alnum:] ._+()/-]+$' THEN
    RAISE EXCEPTION 'invalid device family' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_uid) THEN
    RETURN false;
  END IF;

  -- One row per person, created on the first call. The salt is two random uuids, 244 random bits. FOR UPDATE serializes two sign ins of one person
  INSERT INTO public.device_secrets (user_id, salt)
  VALUES (v_uid, pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '') || pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''))
  ON CONFLICT (user_id) DO NOTHING;
  SELECT s.salt, s.last_notice_at INTO v_salt, v_last FROM public.device_secrets s WHERE s.user_id = v_uid FOR UPDATE;

  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_salt || ':' || pg_catalog.lower(v_family), 'UTF8')), 'hex');

  SELECT pg_catalog.count(*)::integer INTO v_others FROM public.known_devices d WHERE d.user_id = v_uid;
  INSERT INTO public.known_devices (user_id, device_hash) VALUES (v_uid, v_hash) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN false;
  END IF;

  -- Keep the table small: the 20 most recent families stay
  DELETE FROM public.known_devices d
  WHERE d.user_id = v_uid
    AND d.device_hash IN (
      SELECT k.device_hash FROM public.known_devices k WHERE k.user_id = v_uid ORDER BY k.first_seen_at DESC, k.device_hash OFFSET c_cap
    );

  -- No notice for the first device, and none within an hour of the last one
  IF v_others = 0 OR (v_last IS NOT NULL AND pg_catalog.clock_timestamp() < v_last + c_gap) THEN
    RETURN false;
  END IF;
  UPDATE public.device_secrets s SET last_notice_at = pg_catalog.clock_timestamp() WHERE s.user_id = v_uid;
  RETURN true;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.register_device(text) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.register_device(text) TO authenticated;
