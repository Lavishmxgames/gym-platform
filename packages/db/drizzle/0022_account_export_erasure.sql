-- Account export, account erasure, role audit log and a support list for admins (issue 32, ADR 0011).
--
-- No service role key is needed: everything is a database function that acts for auth.uid() and nobody else.
--   1. public.export_my_data(): SECURITY INVOKER, one jsonb document (format_version 1) with every row the caller owns.
--      3 exports per hour (public.begin_export_attempt, new action 'export_data' in auth_attempts), size measured BEFORE building (50000 rows, 8 MiB,
--      a too large answer is a value, not an exception, and it counts as an export), needs a
--      password sign in in the last 60 seconds (app.signed_in_within, read from the claims of the token)
--   2. public.erase_my_account(): SECURITY DEFINER, deletes the auth.users row of the caller. Cascades to everything,
--      after the trigger of 0001 clears the workout logs. Refuses the last admin, needs the same recent sign in, takes an
--      advisory lock (shared with app.set_role) so two clicks or two admins at once cannot leave zero admins.
--      role_audit rows are anonymised (the person id goes to NULL), never deleted. Best effort: the rows of the person in
--      auth.audit_log_entries and auth.flow_state are deleted too, a missing privilege never blocks the erasure
--   3. public.role_audit: append only table, admin read only, filled by a trigger on profiles. app.set_role is replaced
--      with the same rules plus the lock and a final "there must always be an admin" check
--   4. public.admin_support_profiles(): id, role, created_at, display_name, locale. Nothing else, admins only
-- The migration is additive and erases nothing: it creates an empty table and functions, widens one CHECK constraint
-- (auth_attempts_action_known gets 'export_data') and replaces app.set_role by a stricter body with the same signature.
-- Safe on gym-dev (two accounts, about one workout log and one max): no row is read, changed or deleted.
--
-- AUDIT. Queries for after it is applied (counts and flags only, no personal data):
--
--   -- 1. Only signed in people run the new functions (anon_can false, authenticated_can true on every row)
--   SELECT p.oid::regprocedure::text AS fn,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--   FROM pg_proc p WHERE p.proname IN ('export_my_data', 'erase_my_account', 'begin_export_attempt', 'admin_support_profiles', 'signed_in_within');
--
--   -- 2. role_audit is closed: the API roles hold SELECT only (insert, update, delete must be false)
--   SELECT r AS role, has_table_privilege(r, 'public.role_audit', 'SELECT') AS can_select,
--          has_table_privilege(r, 'public.role_audit', 'INSERT, UPDATE, DELETE, TRUNCATE') AS can_write
--   FROM unnest(ARRAY['anon', 'authenticated']) AS r;
--
--   -- 3. Who is an admin (must stay at least one) and how many role changes were recorded
--   SELECT (SELECT count(*) FROM public.profiles WHERE role = 'admin') AS admins, (SELECT count(*) FROM public.role_audit) AS audit_rows;
--
--   -- 4. The function is invoker, the two others are definer (prosecdef) with an empty search_path
--   SELECT proname, prosecdef, proconfig FROM pg_proc WHERE proname IN ('export_my_data', 'erase_my_account', 'begin_export_attempt', 'admin_support_profiles');
--
--   -- 5. The migrating role may delete from auth.users (erase_my_account depends on it) and, for the best effort cleanup,
--   --    from auth.audit_log_entries and auth.flow_state (a false there never blocks an erasure, those rows then stay)
--   SELECT has_table_privilege(current_user, 'auth.users', 'DELETE') AS can_delete_auth_users,
--          has_table_privilege(current_user, 'auth.audit_log_entries', 'DELETE') AS can_delete_audit_log_entries,
--          has_table_privilege(current_user, 'auth.flow_state', 'DELETE') AS can_delete_flow_state;
--
-- Rollback (there is no reverse migration, run in this order, role_audit loses its history):
--   DROP TRIGGER profiles_role_audit ON public.profiles;
--   DROP FUNCTION app.audit_role_change();
--   DROP FUNCTION public.erase_my_account();
--   DROP FUNCTION public.export_my_data();
--   DROP FUNCTION public.begin_export_attempt();
--   DROP FUNCTION public.admin_support_profiles(integer, integer);
--   DROP FUNCTION app.signed_in_within(integer);
--   DROP TABLE public.role_audit;   -- its triggers go with it
--   DROP FUNCTION app.role_audit_guard();
--   DELETE FROM public.auth_attempts WHERE action = 'export_data';
--   ALTER TABLE public.auth_attempts DROP CONSTRAINT auth_attempts_action_known;
--   ALTER TABLE public.auth_attempts ADD CONSTRAINT auth_attempts_action_known CHECK (action IN ('current_password'));
--   -- and put app.set_role back to the body of migration 0001 (CREATE OR REPLACE FUNCTION app.set_role ... without the lock)
-- Erasures that already happened cannot be rolled back. Order matters: roll the APP back first, then the schema.
--
-- Compatibility: the previous app keeps working on the new schema. It never calls the new functions or reads role_audit,
-- app.set_role keeps its signature and behaviour for every case the old one allowed, and the widened CHECK only adds a value
-- it never writes. The new app does NOT work on the old schema (the functions would be missing), so 0022 is applied to
-- gym-dev by the owner right BEFORE the PR that needs it is merged and deployed.
-- Every new function: REVOKE EXECUTE FROM PUBLIC and anon, GRANT to authenticated explicitly (src/function-grants.test.ts).

CREATE TABLE "role_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"target_user_id" uuid,
	"actor_user_id" uuid,
	"old_role" "role" NOT NULL,
	"new_role" "role" NOT NULL,
	"reason" text,
	CONSTRAINT "role_audit_reason_len" CHECK ("role_audit"."reason" IS NULL OR char_length("role_audit"."reason") <= 200),
	CONSTRAINT "role_audit_role_changed" CHECK ("role_audit"."old_role" <> "role_audit"."new_role")
);
--> statement-breakpoint
ALTER TABLE "auth_attempts" DROP CONSTRAINT "auth_attempts_action_known";--> statement-breakpoint
CREATE INDEX "role_audit_changed_at" ON "role_audit" USING btree ("changed_at");--> statement-breakpoint
CREATE INDEX "role_audit_target" ON "role_audit" USING btree ("target_user_id");--> statement-breakpoint
CREATE INDEX "role_audit_actor" ON "role_audit" USING btree ("actor_user_id");--> statement-breakpoint
ALTER TABLE "auth_attempts" ADD CONSTRAINT "auth_attempts_action_known" CHECK ("auth_attempts"."action" IN ('current_password', 'export_data'));

-- ---------------------------------------------------------------------------------------------------------------------
-- Custom SQL (issue 32). Everything below is written by hand, the part above comes from drizzle-kit.
-- ---------------------------------------------------------------------------------------------------------------------

-- 1. role_audit: append only, admin read only, no way in or out for the API roles.
-- Row level security from day one. The only policy is SELECT for admins. There is NO insert, update or delete policy and
-- NO such grant, so the API can never write. The rows are written by the trigger of profiles (section 2), which runs as
-- the owner of the table. A trigger on the table itself refuses every delete, every truncate and every update except the
-- anonymisation of an erased account (a person id going from a value to NULL), so even a grant added by mistake later
-- cannot rewrite the history. The owner of the database can still drop the table or disable the triggers: that is the
-- limit of the guarantee, say so in the review.
ALTER TABLE public.role_audit ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.role_audit FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT SELECT ON public.role_audit TO authenticated;
--> statement-breakpoint
CREATE POLICY role_audit_select ON public.role_audit FOR SELECT TO authenticated
USING (app.is_admin());
--> statement-breakpoint

-- Invoker on purpose: it reads and writes nothing, it only decides. The one update it lets through is the anonymisation
-- done by erase_my_account: target_user_id or actor_user_id going from a value to NULL, every other column unchanged, and
-- ONLY for the person named in the transaction local setting app.erasing_user, which erase_my_account sets (and clears)
-- around its two updates. So nobody can hide WHO changed a role by nulling an id without going through an erasure of that
-- very person. Honest limit: the owner of the database can set that setting by hand, it narrows the way, it does not stop
-- a key holder; the guarantee against a key holder is the history of the migrations and the logs of the hosting.
CREATE FUNCTION app.role_audit_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_erasing text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_erasing := nullif(current_setting('app.erasing_user', true), '');
    IF NEW.id = OLD.id
       AND NEW.changed_at = OLD.changed_at
       AND NEW.old_role = OLD.old_role
       AND NEW.new_role = OLD.new_role
       AND NEW.reason IS NOT DISTINCT FROM OLD.reason
       AND (NEW.target_user_id IS NOT DISTINCT FROM OLD.target_user_id
            OR (NEW.target_user_id IS NULL AND v_erasing IS NOT NULL AND OLD.target_user_id::text = v_erasing))
       AND (NEW.actor_user_id IS NOT DISTINCT FROM OLD.actor_user_id
            OR (NEW.actor_user_id IS NULL AND v_erasing IS NOT NULL AND OLD.actor_user_id::text = v_erasing)) THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'role_audit is append only' USING ERRCODE = '55000';
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.role_audit_guard() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER role_audit_no_change BEFORE UPDATE OR DELETE ON public.role_audit
FOR EACH ROW EXECUTE FUNCTION app.role_audit_guard();
--> statement-breakpoint
CREATE TRIGGER role_audit_no_truncate BEFORE TRUNCATE ON public.role_audit
FOR EACH STATEMENT EXECUTE FUNCTION app.role_audit_guard();
--> statement-breakpoint

-- 2. The audit row is written by a trigger on profiles, so EVERY change of a role is recorded: through app.set_role, and
-- also through the SQL editor or the service role (actor is NULL there, auth.uid() is empty). A no op update of the role
-- is not recorded. Security definer because the callers have no INSERT on the table. The actor is auth.uid() and nothing
-- else, there is no parameter to forge. Cap (ADR 0009): an actor can change at most 100 roles per hour, so the table
-- cannot be flooded by a loop. If the audit row cannot be written, the role change fails too: no audit, no change.
CREATE FUNCTION app.audit_role_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NOT NULL AND (
    SELECT count(*) FROM public.role_audit a WHERE a.actor_user_id = v_actor AND a.changed_at > now() - interval '1 hour'
  ) >= 100 THEN
    RAISE EXCEPTION 'too many role changes in the last hour' USING ERRCODE = '53400';
  END IF;
  -- clock_timestamp(), not now(): several changes in one transaction keep their real order
  INSERT INTO public.role_audit (changed_at, target_user_id, actor_user_id, old_role, new_role)
  VALUES (clock_timestamp(), new.id, v_actor, old.role, new.role);
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.audit_role_change() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER profiles_role_audit AFTER UPDATE OF role ON public.profiles
FOR EACH ROW WHEN (old.role IS DISTINCT FROM new.role) EXECUTE FUNCTION app.audit_role_change();
--> statement-breakpoint

-- 3. app.set_role, same signature and same rules as in 0001, plus: every change of admins is serialised with an advisory
-- lock (the same one erase_my_account takes), the admin check is made again after the lock, and a final check refuses to
-- leave the database without an admin. Without the lock, two admins demoting each other at the same moment would both pass
-- the check of 0001 and leave zero admins. CREATE OR REPLACE keeps the grants (authenticated only).
CREATE OR REPLACE FUNCTION app.set_role(target uuid, new_role public.role) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT app.is_admin() THEN
    RAISE EXCEPTION 'only an admin can change roles' USING ERRCODE = '42501';
  END IF;
  IF target = (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'an admin cannot change their own role' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('gym.admin_changes', 0));
  -- A new statement after the lock sees what the transaction that held it committed
  IF NOT app.is_admin() THEN
    RAISE EXCEPTION 'only an admin can change roles' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.profiles WHERE id = target;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown profile' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.profiles SET role = new_role WHERE id = target;
  IF new_role <> 'coach' THEN
    DELETE FROM public.coach_clients WHERE coach_id = target;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin') THEN
    RAISE EXCEPTION 'there must always be an admin' USING ERRCODE = '55000';
  END IF;
END
$$;
--> statement-breakpoint

-- 4. A support view for admins with BASIC profile fields only. An admin cannot read profiles (row level security, stricter
-- than ADR 0006), so a security invoker view would show nothing, and widening the policy would expose the birth date and
-- sex. Instead this function runs as the owner, checks app.is_admin() itself and returns five columns picked by name:
-- id, role, created_at, display_name, locale. Never birth date, sex, units, height, time zone, email or any health data.
-- A person who is not an admin gets an error, not an empty list. At most 100 rows per call.
CREATE FUNCTION public.admin_support_profiles(p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS TABLE (id uuid, role public.role, created_at timestamptz, display_name text, locale public.locale)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT app.is_admin() THEN
    RAISE EXCEPTION 'only an admin can list profiles' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT p.id, p.role, p.created_at, p.display_name, p.locale
  FROM public.profiles p
  ORDER BY p.created_at, p.id
  LIMIT least(greatest(coalesce(p_limit, 50), 1), 100)
  OFFSET greatest(coalesce(p_offset, 0), 0);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.admin_support_profiles(integer, integer) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_support_profiles(integer, integer) TO authenticated;
--> statement-breakpoint

-- 5. Recent sign in, decided by the database. The claims of the verified token (set by the API for the request) carry the
-- authentication methods (amr). True only when the claims belong to auth.uid() and hold a `password` entry no older than
-- p_seconds (and not more than a minute in the future). Export and erase use 60 seconds: the web signs in again right
-- before the call. What the database guarantees, exactly: an access token whose password sign in is older than 60 seconds
-- cannot export or erase through the API directly, and a fresh one needs the password. It does NOT make a fresh token
-- harmless: whoever gets the password can sign in and do both. Fails closed on anything unexpected.
-- Invoker: it reads a setting and nothing else.
CREATE FUNCTION app.signed_in_within(p_seconds integer) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_claims jsonb;
  v_entry jsonb;
  v_now numeric := extract(epoch FROM clock_timestamp());
BEGIN
  IF p_seconds IS NULL OR p_seconds < 1 OR auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  BEGIN
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    RETURN false;
  END;
  IF v_claims IS NULL OR jsonb_typeof(v_claims) <> 'object'
     OR v_claims ->> 'sub' IS DISTINCT FROM auth.uid()::text
     OR jsonb_typeof(v_claims -> 'amr') <> 'array' THEN
    RETURN false;
  END IF;
  FOR v_entry IN SELECT e FROM jsonb_array_elements(v_claims -> 'amr') AS e LOOP
    IF jsonb_typeof(v_entry) = 'object'
       AND v_entry ->> 'method' = 'password'
       AND jsonb_typeof(v_entry -> 'timestamp') = 'number'
       AND (v_entry ->> 'timestamp')::numeric BETWEEN v_now - p_seconds AND v_now + 60 THEN
      RETURN true;
    END IF;
  END LOOP;
  RETURN false;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.signed_in_within(integer) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.signed_in_within(integer) TO authenticated;
--> statement-breakpoint

-- 6. Counter of exports: 3 per hour per account, same pattern as begin_password_attempt (0019): the row is locked while it
-- is counted, a refused call changes nothing and does not extend the window, nothing resets the count. The table is
-- auth_attempts with the new action 'export_data'. Security definer for the same reason as 0019: the table has no grants.
-- export_my_data calls it, so the limit also holds for someone who calls the function straight through the API.
CREATE FUNCTION public.begin_export_attempt()
RETURNS TABLE (allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  c_max_exports constant integer := 3;
  c_window constant interval := interval '1 hour';
  c_action constant text := 'export_data';
  v_user uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_count integer;
  v_started timestamptz;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.auth_attempts (user_id, action, failures, window_started_at)
  VALUES (v_user, c_action, 0, v_now)
  ON CONFLICT (user_id, action) DO NOTHING;

  SELECT a.failures, a.window_started_at INTO v_count, v_started
  FROM public.auth_attempts a
  WHERE a.user_id = v_user AND a.action = c_action
  FOR UPDATE;

  IF v_now >= v_started + c_window THEN
    v_count := 0;
    v_started := v_now;
  END IF;

  IF v_count >= c_max_exports THEN
    RETURN QUERY SELECT false, greatest(1, ceil(extract(epoch FROM (v_started + c_window - v_now)))::integer);
    RETURN;
  END IF;

  UPDATE public.auth_attempts a
  SET failures = v_count + 1, window_started_at = v_started
  WHERE a.user_id = v_user AND a.action = c_action;
  RETURN QUERY SELECT true, 0;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.begin_export_attempt() FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.begin_export_attempt() TO authenticated;
--> statement-breakpoint

-- 7. public.export_my_data(): ONE jsonb document with every row the signed in person owns, format version 1.
-- SECURITY INVOKER: it runs as the caller, so row level security filters every read. On top of that EVERY query filters
-- by the own id explicitly, because row level security alone also lets a coach with consent (or an admin for some tables)
-- read rows of other people: a coach with every scope must still get only their own data here. Nothing about another
-- person is included: programs created by a coach show only 'self' or 'other' in created_by, coach links drop the id of
-- the other side, the public exercise library is not copied (lines keep the slug, which is NULL for a line that uses a
-- private exercise of somebody else). auth_attempts and role_audit are not included on purpose: security bookkeeping, and
-- the audit rows about the person are left out as a decision (they are about what an admin did, not data the person gave).
-- Guards, all in the database and all BEFORE any document is built:
--   * signed in, and a password sign in in the last 60 seconds (app.signed_in_within)
--   * at most 3 exports per hour (begin_export_attempt), error 53400 with the seconds to wait in DETAIL
--   * the size is measured first, table by table, with the same filters the document uses: row count and the stored size of
--     the rows (pg_column_size of the whole row, times 2 for the keys and quotes of JSON); plan_revisions, the one table
--     with big json, is counted first (at most 500) and measured by the length of its text, because pg_column_size reports
--     the compressed size and repetitive json would look tiny (each column is coalesced: a NULL column must not erase
--     the estimate of its row). The five biggest tables are counted before everything else is sized. More than 50000 rows, or an estimate above 8 MiB, or a final
--     document above 8 MiB, ends the call
--   * a document that is too large is NOT an exception: the function returns {"format":"gym-account-export-error",
--     "error":"export_too_large", ...} so that the transaction commits and the export is CHARGED to the 3 per hour. An
--     exception would roll the counter back and let someone repeat an expensive measurement without limit. The measurement
--     is the cost we charge for. Every other failure (not signed in, no recent sign in, limit reached) raises and charges
--     nothing, because nothing expensive ran
-- The cap is 50000 rows because under SECURITY INVOKER row level security runs for every row read (policies call helper
-- functions on the larger tables). The measuring query touches each row once and the document touches it again.
-- Add a table with personal data: add it here (counts and document) AND to src/account-export.test.ts, the test fails otherwise.
CREATE FUNCTION public.export_my_data() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  c_max_rows constant bigint := 50000;
  c_max_bytes constant bigint := 8388608;
  c_max_revisions constant bigint := 500;
  v_user uuid := auth.uid();
  v_gate record;
  v_rows bigint;
  v_bytes bigint;
  v_revisions bigint;
  v_doc jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF NOT app.signed_in_within(60) THEN
    RAISE EXCEPTION 'recent sign in required' USING ERRCODE = '28000';
  END IF;

  SELECT g.allowed, g.retry_after_seconds INTO v_gate FROM public.begin_export_attempt() g;
  IF NOT v_gate.allowed THEN
    RAISE EXCEPTION 'export limit reached' USING ERRCODE = '53400', DETAIL = 'retry_after_seconds=' || v_gate.retry_after_seconds;
  END IF;

  -- The big json first, by count only: a flood of revisions never reaches the measuring of their text
  SELECT count(*) INTO v_revisions
  FROM public.plan_revisions rv JOIN public.programs rp ON rp.id = rv.program_id WHERE rp.user_id = v_user;
  IF v_revisions > c_max_revisions THEN
    RETURN jsonb_build_object('format', 'gym-account-export-error', 'error', 'export_too_large', 'reason', 'plan_revisions',
                              'rows', v_revisions, 'max_rows', c_max_revisions);
  END IF;

  -- The biggest tables first, by count only: an account far over the cap never reaches the sizing of everything else
  SELECT (SELECT count(*) FROM public.health_samples t WHERE t.user_id = v_user)
       + (SELECT count(*) FROM public.set_logs t JOIN public.workout_logs l ON l.id = t.workout_log_id WHERE l.user_id = v_user)
       + (SELECT count(*) FROM public.food_logs t WHERE t.user_id = v_user)
       + (SELECT count(*) FROM public.body_metrics t WHERE t.user_id = v_user)
       + (SELECT count(*) FROM public.run_logs t WHERE t.user_id = v_user)
  INTO v_rows;
  IF v_rows > c_max_rows THEN
    RETURN jsonb_build_object('format', 'gym-account-export-error', 'error', 'export_too_large', 'reason', 'counted',
                              'rows', v_rows, 'max_rows', c_max_rows);
  END IF;

  -- Every table of the document, with the filters of the document. Nested tables go through their parents
  WITH sizes AS (
    SELECT count(*) AS n, 2 * coalesce(sum(pg_column_size(t.*)), 0) AS b FROM public.profiles t WHERE t.id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.coach_clients t WHERE t.client_id = v_user OR t.coach_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.bars t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.exercises t WHERE t.created_by = v_user AND NOT t.is_public
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.exercise_translations t
      JOIN public.exercises e ON e.id = t.exercise_id WHERE e.created_by = v_user AND NOT e.is_public
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.programs t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.program_phases t
      JOIN public.programs p ON p.id = t.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.program_weeks t
      JOIN public.programs p ON p.id = t.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.workouts t
      JOIN public.program_weeks k ON k.id = t.program_week_id JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.workout_sections t
      JOIN public.workouts w ON w.id = t.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id
      JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.workout_exercises t
      JOIN public.workout_sections s ON s.id = t.section_id JOIN public.workouts w ON w.id = s.workout_id
      JOIN public.program_weeks k ON k.id = w.program_week_id JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.run_plans t
      JOIN public.workouts w ON w.id = t.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id
      JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), coalesce(sum(coalesce(octet_length(t.input_summary::text), 0) + coalesce(octet_length(t.proposal::text), 0) + 200), 0) FROM public.plan_revisions t
      JOIN public.programs p ON p.id = t.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.one_rep_maxes t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.goals t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.test_results t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.workout_logs t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.set_logs t
      JOIN public.workout_logs l ON l.id = t.workout_log_id WHERE l.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.workout_log_prescriptions t
      JOIN public.workout_logs l ON l.id = t.workout_log_id WHERE l.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.run_logs t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.body_metrics t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.daily_check_ins t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.check_in_discomforts t
      JOIN public.daily_check_ins c ON c.id = t.check_in_id WHERE c.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.foods t WHERE t.created_by = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.food_logs t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.nutrition_targets t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.health_samples t WHERE t.user_id = v_user
  )
  SELECT sum(n), sum(b) INTO v_rows, v_bytes FROM sizes;
  IF v_rows > c_max_rows OR v_bytes > c_max_bytes THEN
    RETURN jsonb_build_object('format', 'gym-account-export-error', 'error', 'export_too_large', 'reason', 'measured',
                              'rows', v_rows, 'estimated_bytes', v_bytes, 'max_rows', c_max_rows, 'max_bytes', c_max_bytes);
  END IF;

  v_doc := jsonb_build_object(
    'format', 'gym-account-export',
    'format_version', 1,
    'exported_at', to_jsonb(now()),
    'user_id', v_user,
    'profile', (SELECT to_jsonb(p) FROM public.profiles p WHERE p.id = v_user),
    'programs', (
      SELECT coalesce(jsonb_agg(
        (to_jsonb(pr) - 'created_by') || jsonb_build_object(
          'created_by', CASE WHEN pr.created_by IS NULL THEN NULL WHEN pr.created_by = v_user THEN 'self' ELSE 'other' END,
          'phases', (SELECT coalesce(jsonb_agg(to_jsonb(ph) ORDER BY ph.first_week, ph.id), '[]'::jsonb) FROM public.program_phases ph WHERE ph.program_id = pr.id),
          'weeks', (
            SELECT coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object('workouts', (
              SELECT coalesce(jsonb_agg(to_jsonb(wo) || jsonb_build_object(
                'run_plan', (SELECT to_jsonb(rp) FROM public.run_plans rp WHERE rp.workout_id = wo.id),
                'sections', (
                  SELECT coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('lines', (
                    SELECT coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object(
                      'exercise_slug', (SELECT e.slug FROM public.exercises e WHERE e.id = l.exercise_id)
                    ) ORDER BY l.position, l.id), '[]'::jsonb)
                    FROM public.workout_exercises l WHERE l.section_id = s.id
                  )) ORDER BY s.position, s.id), '[]'::jsonb)
                  FROM public.workout_sections s WHERE s.workout_id = wo.id
                )
              ) ORDER BY wo.weekday, wo.id), '[]'::jsonb)
              FROM public.workouts wo WHERE wo.program_week_id = w.id
            )) ORDER BY w.week_number, w.id), '[]'::jsonb)
            FROM public.program_weeks w WHERE w.program_id = pr.id
          ),
          'plan_revisions', (SELECT coalesce(jsonb_agg(to_jsonb(rv) ORDER BY rv.created_at, rv.id), '[]'::jsonb) FROM public.plan_revisions rv WHERE rv.program_id = pr.id)
        ) ORDER BY pr.created_at, pr.id), '[]'::jsonb)
      FROM public.programs pr WHERE pr.user_id = v_user
    ),
    'workout_logs', (
      SELECT coalesce(jsonb_agg(to_jsonb(wl) || jsonb_build_object(
        'sets', (
          SELECT coalesce(jsonb_agg(to_jsonb(sl) || jsonb_build_object(
            'exercise_slug', (SELECT e.slug FROM public.exercises e WHERE e.id = sl.exercise_id)
          ) ORDER BY sl.set_number, sl.id), '[]'::jsonb)
          FROM public.set_logs sl WHERE sl.workout_log_id = wl.id
        ),
        'prescriptions', (
          SELECT coalesce(jsonb_agg(to_jsonb(lp) ORDER BY lp.line_order, lp.workout_exercise_id), '[]'::jsonb)
          FROM public.workout_log_prescriptions lp WHERE lp.workout_log_id = wl.id
        )
      ) ORDER BY wl.performed_on, wl.id), '[]'::jsonb)
      FROM public.workout_logs wl WHERE wl.user_id = v_user
    ),
    'one_rep_maxes', (
      SELECT coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object(
        'exercise_slug', (SELECT e.slug FROM public.exercises e WHERE e.id = m.exercise_id)
      ) ORDER BY m.measured_on, m.created_at, m.id), '[]'::jsonb)
      FROM public.one_rep_maxes m WHERE m.user_id = v_user
    ),
    'daily_check_ins', (
      SELECT coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'discomforts', (SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.zone), '[]'::jsonb) FROM public.check_in_discomforts d WHERE d.check_in_id = c.id)
      ) ORDER BY c.checked_on, c.id), '[]'::jsonb)
      FROM public.daily_check_ins c WHERE c.user_id = v_user
    ),
    'body_metrics', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.measured_on, t.id), '[]'::jsonb) FROM public.body_metrics t WHERE t.user_id = v_user),
    'goals', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id), '[]'::jsonb) FROM public.goals t WHERE t.user_id = v_user),
    'test_results', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.measured_on, t.id), '[]'::jsonb) FROM public.test_results t WHERE t.user_id = v_user),
    'run_logs', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.performed_on, t.id), '[]'::jsonb) FROM public.run_logs t WHERE t.user_id = v_user),
    'food_logs', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.logged_on, t.id), '[]'::jsonb) FROM public.food_logs t WHERE t.user_id = v_user),
    'nutrition_targets', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.valid_from, t.id), '[]'::jsonb) FROM public.nutrition_targets t WHERE t.user_id = v_user),
    'health_samples', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.start_at, t.id), '[]'::jsonb) FROM public.health_samples t WHERE t.user_id = v_user),
    'bars', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at, t.id), '[]'::jsonb) FROM public.bars t WHERE t.user_id = v_user),
    'private_exercises', (
      SELECT coalesce(jsonb_agg(to_jsonb(x) || jsonb_build_object(
        'translations', (SELECT coalesce(jsonb_agg(to_jsonb(tr) ORDER BY tr.locale), '[]'::jsonb) FROM public.exercise_translations tr WHERE tr.exercise_id = x.id)
      ) ORDER BY x.created_at, x.id), '[]'::jsonb)
      FROM public.exercises x WHERE x.created_by = v_user AND NOT x.is_public
    ),
    'custom_foods', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.name, t.id), '[]'::jsonb) FROM public.foods t WHERE t.created_by = v_user),
    'coach_links', (
      SELECT coalesce(jsonb_agg(
        (to_jsonb(k) - 'coach_id' - 'client_id') || jsonb_build_object('my_side', CASE WHEN k.client_id = v_user THEN 'client' ELSE 'coach' END)
        ORDER BY k.requested_at, k.id), '[]'::jsonb)
      FROM public.coach_clients k WHERE k.client_id = v_user OR k.coach_id = v_user
    )
  );

  -- The estimate is not exact: the real size has the last word, with the same answer and the same charge
  IF octet_length(v_doc::text) > c_max_bytes THEN
    RETURN jsonb_build_object('format', 'gym-account-export-error', 'error', 'export_too_large', 'reason', 'built',
                              'rows', v_rows, 'estimated_bytes', octet_length(v_doc::text), 'max_rows', c_max_rows, 'max_bytes', c_max_bytes);
  END IF;
  RETURN v_doc;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.export_my_data() FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.export_my_data() TO authenticated;
--> statement-breakpoint

-- 8. public.erase_my_account(): irreversible erasure of the signed in account.
-- Why SECURITY DEFINER: deleting from auth.users and anonymising role_audit need the owner. It is safe because the person
-- is ALWAYS auth.uid() (no id parameter), search_path is empty, every name is schema qualified and only authenticated
-- can run it. What it does, in ONE transaction (all or nothing):
--   1. a password sign in in the last 60 seconds is required (app.signed_in_within), decided by the database. The web action
--      signs in again right before, so an access token older than 60 seconds cannot erase an account through the API directly
--   2. takes the advisory lock shared with app.set_role, then locks the own profile row: two clicks at once wait for each
--      other, the second finds no account (P0002) and changes nothing
--   3. refuses the last admin (55000): the database never ends up with zero admins, promote someone else first
--   4. anonymises role_audit: the person id goes to NULL in target_user_id and actor_user_id, the rows stay. The guard of
--      the table only lets that happen while app.erasing_user names this very person (set for these two updates only)
--   4b. best effort: deletes the rows of the person in auth.audit_log_entries (payload actor_id) and auth.flow_state (user_id),
--      each in its own subtransaction. A missing privilege, a missing table or a different column NEVER blocks the erasure:
--      it is reported with a NOTICE (no personal data in it) and the erasure goes on. What cannot be deleted stays where it is
--   5. DELETE FROM auth.users: the trigger on_auth_user_deleted (0001) clears the workout logs first, then the foreign
--      keys cascade through profiles to everything of the person. The role of the migrating user must be allowed to delete
--      from auth.users, as in every Supabase project (it owns the trigger on that table already). NOT verifiable without
--      a real project: check it on gym-dev with a throwaway account, see docs/account-export-erasure.md
-- Backups of the hosting provider are outside this function.
CREATE FUNCTION public.erase_my_account() RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_role public.role;
  v_deleted integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF NOT app.signed_in_within(60) THEN
    RAISE EXCEPTION 'recent sign in required' USING ERRCODE = '28000';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('gym.admin_changes', 0));

  SELECT p.role INTO v_role FROM public.profiles p WHERE p.id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'account not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_role = 'admin' AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.role = 'admin' AND p.id <> v_user) THEN
    RAISE EXCEPTION 'cannot erase the last admin' USING ERRCODE = '55000', HINT = 'Make another person an admin first.';
  END IF;

  PERFORM set_config('app.erasing_user', v_user::text, true);
  UPDATE public.role_audit SET target_user_id = NULL WHERE target_user_id = v_user;
  UPDATE public.role_audit SET actor_user_id = NULL WHERE actor_user_id = v_user;
  PERFORM set_config('app.erasing_user', '', true);

  -- Best effort, see 4b. The subtransactions keep a failure here from touching anything else
  BEGIN
    DELETE FROM auth.audit_log_entries WHERE payload ->> 'actor_id' = v_user::text;
  EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column OR undefined_function OR invalid_text_representation OR query_canceled THEN
    RAISE NOTICE 'erase_my_account: auth.audit_log_entries was not cleaned (%)', SQLSTATE;
  END;
  BEGIN
    DELETE FROM auth.flow_state WHERE user_id = v_user;
  EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column OR undefined_function OR query_canceled THEN
    RAISE NOTICE 'erase_my_account: auth.flow_state was not cleaned (%)', SQLSTATE;
  END;

  DELETE FROM auth.users WHERE id = v_user;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted <> 1 THEN
    RAISE EXCEPTION 'account not found' USING ERRCODE = 'P0002';
  END IF;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.erase_my_account() FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.erase_my_account() TO authenticated;
