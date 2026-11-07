-- Privacy consent stored with the profile (issue 104, ADR 0012).
--
-- At sign up the person ticks a required box. The web action sends two values in the sign up metadata (privacy_consent
-- true and privacy_notice_version, a date string) and the trigger app.handle_new_user copies them into two new nullable
-- columns of public.profiles: privacy_consent_at (set by the DATABASE clock, never read from the metadata) and
-- privacy_notice_version. The migration is additive: two nullable columns, two CHECK constraints that accept NULL and one
-- function replaced with the same signature. No row is read, changed or deleted: the two existing accounts keep NULL in both
-- columns, which means "signed up before the notice existed, no consent recorded".
--
-- WHO CAN WRITE THEM. Nobody through the API:
--   * profiles has a column level UPDATE grant (0001: display_name, locale, weight_unit, distance_unit, height_cm,
--     birth_date, sex, timezone) and the new columns are NOT in it, so an UPDATE of them is "permission denied"
--   * authenticated has no INSERT on profiles, rows are created only by the trigger
--   * the trigger runs on INSERT into auth.users only, so changing user metadata later (auth.updateUser) changes nothing
-- WHO CAN READ THEM. The person, through profiles_select (their own row). A coach with an accepted link and scopes reads the
-- profile of the client under the same policy (as every other column of 0001), an admin does not (support list, 0022,
-- picks five columns by name and these are not among them). They travel in export_my_data because it puts the whole
-- profile row in the document with to_jsonb, no change to that function was needed.
--
-- HONEST LIMIT. The consent is evidence of the WEB flow only. A person who calls the sign up API directly can send
-- privacy_consent = true in the metadata without ever having seen the checkbox, and it is recorded: the database cannot
-- know what the person saw. A person who sends nothing (or something malformed) stays at NULL, and the web action refuses
-- that case before calling Supabase. A person can also send any well formed version date for THEIR OWN account: the database
-- cannot know which notice versions are real, it checks the format and that the date is not in the future. The trigger
-- never blocks a sign up, a malformed value is stored as NULL: an account must always be creatable and the consent is
-- evidence, not a gate of the database.
--
-- AUDIT. Queries for after it is applied (counts and flags only, no personal data):
--
--   -- 1. The API roles cannot update the consent columns (can_update must be false for both on both roles)
--   SELECT r AS role, c AS col, has_column_privilege(r, 'public.profiles', c, 'UPDATE') AS can_update
--   FROM unnest(ARRAY['anon', 'authenticated']) AS r, unnest(ARRAY['privacy_consent_at', 'privacy_notice_version']) AS c;
--
--   -- 2. The trigger function is definer with an empty search_path and closed to anon and PUBLIC
--   SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--   FROM pg_proc p WHERE p.oid = 'app.handle_new_user()'::regprocedure;
--
--   -- 3. How many accounts have a consent recorded, and which notice versions (the two old accounts stay at NULL)
--   SELECT privacy_notice_version, count(*) FROM public.profiles GROUP BY 1 ORDER BY 1;
--
-- Rollback (there is no reverse migration, run in this order, the recorded consents are lost). The function goes FIRST:
-- the new body inserts into the new columns, so dropping the columns before restoring it would make every sign up fail.
--   CREATE OR REPLACE FUNCTION app.handle_new_user() ... back to the body of migration 0001 (same signature, SECURITY DEFINER,
--     SET search_path = ''): INSERT INTO public.profiles (id) VALUES (new.id) ON CONFLICT (id) DO NOTHING; RETURN new;
--   ALTER TABLE public.profiles DROP CONSTRAINT profiles_privacy_notice_version_format;
--   ALTER TABLE public.profiles DROP CONSTRAINT profiles_privacy_consent_pair;
--   ALTER TABLE public.profiles DROP COLUMN privacy_notice_version, DROP COLUMN privacy_consent_at;
-- Order matters: roll the APP back first, then the schema (the new app sends the metadata, the old trigger just ignores it).
--
-- Compatibility: the previous app keeps working on the new schema (it sends no metadata, both columns stay NULL). The new
-- app also works on the old schema: the old trigger ignores the metadata, so the person signs up with no consent stored.
-- Apply this migration BEFORE the PR is deployed so that the first pilot accounts get their consent recorded.

ALTER TABLE "profiles" ADD COLUMN "privacy_consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "privacy_notice_version" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_privacy_consent_pair" CHECK (("profiles"."privacy_consent_at" IS NULL) = ("profiles"."privacy_notice_version" IS NULL));--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_privacy_notice_version_format" CHECK ("profiles"."privacy_notice_version" IS NULL OR "profiles"."privacy_notice_version" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');

-- ---------------------------------------------------------------------------------------------------------------------
-- Custom SQL (issue 104). Everything below is written by hand, the part above comes from drizzle-kit.
-- ---------------------------------------------------------------------------------------------------------------------
--> statement-breakpoint

-- app.handle_new_user, same signature and same behaviour as 0001 (a profile for every new account, the role always starts
-- as user and never comes from the metadata), plus the consent. The metadata is user supplied, so every value is validated:
--   * privacy_consent must be the JSON boolean true (the string 'true', 1 or anything else is not consent)
--   * privacy_notice_version must be a JSON string of the form YYYY-MM-DD that is a real date, not in the future
-- The moment of the consent is clock_timestamp() of the database, the person cannot choose it. Anything that does not
-- validate leaves both columns NULL and the sign up goes on. SECURITY DEFINER with an empty search_path as in 0001, and
-- closed to everybody: it is a trigger function, it needs no EXECUTE grant (src/function-grants.test.ts).
CREATE OR REPLACE FUNCTION app.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_meta jsonb := new.raw_user_meta_data;
  v_version text;
  v_consent_at timestamptz;
BEGIN
  IF jsonb_typeof(v_meta) = 'object'
     AND v_meta -> 'privacy_consent' = 'true'::jsonb
     AND jsonb_typeof(v_meta -> 'privacy_notice_version') = 'string' THEN
    v_version := v_meta ->> 'privacy_notice_version';
    IF v_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      BEGIN
        -- a date that does not exist (2026-02-31) raises, and a date in the future is not a version that was published
        IF v_version::date <= (current_date + 1) THEN
          v_consent_at := clock_timestamp();
        END IF;
      EXCEPTION WHEN others THEN
        v_consent_at := NULL;
      END;
    END IF;
  END IF;

  IF v_consent_at IS NULL THEN
    v_version := NULL;
  END IF;

  INSERT INTO public.profiles (id, privacy_consent_at, privacy_notice_version)
  VALUES (new.id, v_consent_at, v_version)
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END
$$;
--> statement-breakpoint
-- CREATE OR REPLACE keeps the grants, they are stated again so the file shows the intent
REVOKE ALL ON FUNCTION app.handle_new_user() FROM PUBLIC, anon, authenticated;
