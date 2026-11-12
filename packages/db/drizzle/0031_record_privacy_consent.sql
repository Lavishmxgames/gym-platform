-- Record the privacy consent of an account that has none (issue 176, ADR 0021, follows ADR 0012 and migration 0023).
--
-- WHY. The sign up trigger of 0023 fills privacy_consent_at and privacy_notice_version from the sign up metadata. An account made
-- from the Supabase dashboard (Add user, Auto Confirm) never goes through the web sign up, so both columns stay NULL and nothing
-- asked for the consent. The app now sends a signed in person with NULL to a consent screen, and that screen calls this function.
--
-- WHAT. public.record_privacy_consent(p_version text) RETURNS boolean, SECURITY DEFINER with an empty search_path:
--   * it acts ONLY on auth.uid(). It takes no id, so nobody can record (or fabricate) the consent of somebody else
--   * it writes ONLY where privacy_consent_at IS NULL: a second call, a double click or a call with another version never
--     overwrites a consent that exists. It returns true when it recorded the consent just now and false when there was one
--   * the moment is clock_timestamp() of the database, there is no timestamp parameter and a client cannot choose it
--   * the version is validated exactly as the sign up trigger does: the form YYYY-MM-DD, a date that exists, not later than
--     tomorrow (current_date + 1, the same slack for time zones). A bad version raises 22023 with "invalid_version". The
--     database cannot know which versions of the notice were really published, as in 0023: it checks the shape
--   * not signed in: error 42501 "not signed in". A profile that does not exist: P0002 "profile_not_found"
--   * both columns are set in ONE statement, so the pair CHECK of 0023 (both NULL or both set) always holds
--   * REVOKE ALL FROM PUBLIC and anon, EXECUTE only for authenticated (the sweep of 0020 and function-grants.test.ts)
--
-- WHY DEFINER. The column grants of 0001 do not include the two consent columns, on purpose (0023): no API role can UPDATE them.
-- Only a function that runs as its owner can write them, and this one narrows that to the own row, a NULL value, the database
-- clock and a well formed version. The owner is the migration role, as for erase_my_account (0022).
--
-- HONEST LIMIT. As with the sign up, the database cannot know what the person SAW. A person who calls this RPC directly records
-- a consent for THEIR OWN account without reading the notice. It is evidence of the web flow only, and nothing else can write
-- it: no admin metadata, no service key path in the app. The layout redirect that leads people here is UX, not security (ADR 0021).
--
-- ADDITIVE. One new function, no table, no column, no row read or changed. Existing consents are untouched by design.
-- COMPATIBILITY. The previous app never calls it. The new app calls it only from the consent screen, which a person with a consent
-- never sees: until this migration is applied that screen would fail with "function does not exist" and say it could not save.
-- Order: apply the migration first, then deploy the app.
--
-- AUDIT. Queries for after it is applied (counts and flags only, no personal data):
--
--   -- 1. The function is definer, empty search_path, closed to anon and PUBLIC, open to authenticated
--   --    (expected: definer true, proconfig {search_path=""}, anon_can false, public_can false, authenticated_can true)
--   SELECT p.prosecdef AS definer, p.proconfig,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.oid = 'public.record_privacy_consent(text)'::regprocedure;
--
--   -- 2. How many accounts still wait for the consent screen, and which versions were recorded
--   SELECT count(*) FILTER (WHERE privacy_consent_at IS NULL) AS without_consent, count(*) AS total FROM public.profiles;
--   SELECT privacy_notice_version, count(*) FROM public.profiles GROUP BY 1 ORDER BY 1;
--
--   -- 3. Still nobody can write the columns through the API (can_update must be false in the four rows)
--   SELECT r AS role, c AS col, has_column_privilege(r, 'public.profiles', c, 'UPDATE') AS can_update
--   FROM unnest(ARRAY['anon', 'authenticated']) AS r, unnest(ARRAY['privacy_consent_at', 'privacy_notice_version']) AS c;
--
--   -- 4. The pair CHECK holds (expected 0): a consent without a version or a version without a consent
--   SELECT count(*) FROM public.profiles WHERE (privacy_consent_at IS NULL) <> (privacy_notice_version IS NULL);
--
-- ROLLBACK (recorded consents stay, they are data of the profiles; the app must be rolled back first or the screen says it
-- could not save and the person stays out):
--   DROP FUNCTION public.record_privacy_consent(text);

CREATE FUNCTION public.record_privacy_consent(p_version text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_valid boolean := false;
  v_rows integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;

  -- The same rule as app.handle_new_user (0023): the form, a date that exists, not in the future
  IF p_version IS NOT NULL AND p_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    BEGIN
      v_valid := p_version::date <= (current_date + 1);
    EXCEPTION WHEN others THEN
      v_valid := false;
    END;
  END IF;
  IF NOT v_valid THEN
    RAISE EXCEPTION 'invalid_version: the notice version must be a past date as YYYY-MM-DD' USING ERRCODE = '22023';
  END IF;

  -- Only the own row, only while it has no consent, both columns together, the moment from the clock of the database
  UPDATE public.profiles p
  SET privacy_consent_at = clock_timestamp(), privacy_notice_version = p_version
  WHERE p.id = v_user AND p.privacy_consent_at IS NULL;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 1 THEN
    RETURN true;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_user) THEN
    RAISE EXCEPTION 'profile_not_found' USING ERRCODE = 'P0002';
  END IF;
  -- There was a consent already, it is kept as it is
  RETURN false;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_privacy_consent(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_privacy_consent(text) TO authenticated;
