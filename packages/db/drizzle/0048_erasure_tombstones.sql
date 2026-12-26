-- Erasure log for restores: public.erasure_tombstones (issue 84, ADR 0042, proposed).
--
-- WHY. A backup is a snapshot. A person who erased the account after the date of a backup comes back when that backup is restored,
-- and the account must be erased again before anyone uses the restored project (docs/backups.md). Erasure leaves nothing behind, so the
-- list of ids to erase again had to be kept by hand. This migration keeps it by itself: one row per erased account, the opaque id and the
-- date, nothing else. No email, no name, no reason, no health data. LEGAL: whether a uuid kept after erasure is acceptable, and for how
-- long, is open for the legal review (issues 21 and 70). ADR 0042 explains the choice and the purge window.
--
-- WHAT.
--   1. public.erasure_tombstones (user_id uuid primary key, erased_at timestamptz not null default now()). NO foreign key to auth.users or
--      profiles: the account is gone when the row is written. Row level security enabled, NOT forced (as role_audit and every other table of the project). The only policy is SELECT for
--      admins (app.is_admin()). There is no insert, update or delete policy and no such grant, for any API role. anon has nothing.
--   2. public.erase_my_account(): CREATE OR REPLACE with the body of 0022 unchanged, plus ONE statement: the insert into the table,
--      right before the delete of auth.users, in the same transaction. If the erasure fails or is rolled back, no row stays. If the same id
--      is erased again (a restore brought the account back), the row is refreshed (new erased_at), never duplicated.
--      Same signature, SECURITY DEFINER, SET search_path = '', no new parameter, the person is still auth.uid() and nobody else.
--   3. public.purge_erasure_tombstones(p_older_than_days integer DEFAULT 180): admin only (it checks app.is_admin() itself), deletes the
--      rows older than that many days and returns how many. Fewer than 180 days is refused (22023), so a typo cannot wipe the log. 180 days
--      is the oldest backup we keep (about 4 months, docs/ransomware.md) plus a margin. Run it by hand, there is no schedule.
--   The migration is additive: it creates an empty table and one function and replaces one function body. No row of any table is read,
--   changed or deleted. Nothing is written to the table until the first erasure after the migration.
--
-- WHAT THIS DOES NOT DO. It does not survive a restore by itself: a restore of a backup made before an erasure brings back the account and
--   does not hold the row. The copy that survives is the file erasures.log next to the backups, written by pnpm db:erasures:export on the
--   live project (docs/backups.md). Erasures made before this migration are in no table: Source A and the owner log stay valid for them.
--
-- AGENTS DO NOT APPLY THIS FILE (docs/migrations.md). The owner rehearses it on gym-QAE, audits it, and applies it to gym-dev before the PR is merged.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no personal data):
--   -- A. The table and the function do not exist yet (expected: 0, 0, 1)
--   SELECT (SELECT count(*)::int FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = 'erasure_tombstones') AS table_exists,
--          (SELECT count(*)::int FROM pg_proc WHERE proname = 'purge_erasure_tombstones') AS purge_exists,
--          (SELECT count(*)::int FROM pg_proc WHERE proname = 'erase_my_account' AND prosecdef) AS erase_is_definer;
--   -- B. The migrating role owns the objects it creates, so it will own the table and erase_my_account (expected: the role name, and rolbypassrls true on Supabase)
--   SELECT rolname, rolbypassrls FROM pg_roles WHERE rolname = current_user;
--   -- C. Accounts and admins (informational, must stay as they are)
--   SELECT (SELECT count(*)::int FROM auth.users) AS accounts, (SELECT count(*)::int FROM public.profiles WHERE role = 'admin') AS admins;
--
-- AUDIT AFTER APPLYING (compare with the numbers above):
--   -- 1. RLS enabled and not forced, one policy, SELECT only, admin only (expected: true, false, 1, SELECT)
--   SELECT c.relrowsecurity, c.relforcerowsecurity, (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
--          (SELECT string_agg(DISTINCT p.polcmd::text, ',') FROM pg_policy p WHERE p.polrelid = c.oid) AS commands
--   FROM pg_class c WHERE c.oid = 'public.erasure_tombstones'::regclass;
--   -- 2. Grants (expected: anon false, false. authenticated can_select true, can_write false)
--   SELECT r AS role, has_table_privilege(r, 'public.erasure_tombstones', 'SELECT') AS can_select,
--          has_table_privilege(r, 'public.erasure_tombstones', 'INSERT, UPDATE, DELETE, TRUNCATE') AS can_write
--   FROM unnest(ARRAY['anon', 'authenticated']) AS r;
--   -- 3. Both functions: definer, empty search_path, anon no, authenticated yes, PUBLIC no (expected true, {search_path=""}, false, true, false)
--   SELECT p.proname, p.prosecdef AS definer, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.proname IN ('erase_my_account', 'purge_erasure_tombstones') ORDER BY 1;
--   -- 3b. The owner of erase_my_account is the owner of the table, so the insert is not blocked by row level security without a policy (expected: same_owner true).
--   --     The owner bypasses RLS because the table is not forced. rolbypassrls is informational (true on Supabase for postgres)
--   SELECT pg_get_userbyid(p.proowner) AS function_owner, pg_get_userbyid(c.relowner) AS table_owner, p.proowner = c.relowner AS same_owner, r.rolbypassrls
--   FROM pg_proc p JOIN pg_class c ON c.oid = 'public.erasure_tombstones'::regclass JOIN pg_roles r ON r.oid = p.proowner
--   WHERE p.proname IN ('erase_my_account', 'purge_erasure_tombstones') ORDER BY p.proname;
--   -- 4. The table is empty and the accounts are as before (expected: 0, then the numbers of audit C)
--   SELECT count(*)::int AS tombstones FROM public.erasure_tombstones;
--
-- REHEARSAL on gym-QAE (owner flow, docs/migrations.md). Pending for the owner, it needs the QAE DATABASE_URL. Disposable synthetic accounts only:
--   1. pnpm db:migrate:qae, audit before and after.
--   2. Create a throwaway account, erase it in the app (or with erase_my_account()). Expected: exactly one row, with its id and a recent date.
--   3. As another ordinary account, through the API: select from erasure_tombstones returns no rows, insert, update and delete are refused.
--      As an admin account: select returns the row. As anon: refused.
--   4. As an admin, purge_erasure_tombstones(180) returns 0. As an ordinary account it is refused (42501). A value below 180 is refused (22023).
--   5. pnpm db:erasures:export qae --dry-run, then without --dry-run, and check the file mode and the line format (docs/backups.md).
--   6. The full restore rehearsal of docs/backups.md, using the exported file as Source B.
--
-- ROLLBACK (no tool runs it, there is no reverse migration). Roll the APP back first (nothing in the app calls the new objects, the
-- notice text is the only change that ships with it), then run the block between the two markers in ONE transaction. It puts erase_my_account
-- back to the body of 0022 and drops the function and the table. The log is lost. Copy the file erasures.log first if any row matters.
-- ROLLBACK START
--   BEGIN;
--   DROP FUNCTION public.purge_erasure_tombstones(integer);
--   CREATE OR REPLACE FUNCTION public.erase_my_account() RETURNS void
--   LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
--   AS $$
--   DECLARE
--     v_user uuid := auth.uid();
--     v_role public.role;
--     v_deleted integer;
--   BEGIN
--     IF v_user IS NULL THEN
--       RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
--     END IF;
--     IF NOT app.signed_in_within(60) THEN
--       RAISE EXCEPTION 'recent sign in required' USING ERRCODE = '28000';
--     END IF;
--     PERFORM pg_advisory_xact_lock(hashtextextended('gym.admin_changes', 0));
--     SELECT p.role INTO v_role FROM public.profiles p WHERE p.id = v_user FOR UPDATE;
--     IF NOT FOUND THEN
--       RAISE EXCEPTION 'account not found' USING ERRCODE = 'P0002';
--     END IF;
--     IF v_role = 'admin' AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.role = 'admin' AND p.id <> v_user) THEN
--       RAISE EXCEPTION 'cannot erase the last admin' USING ERRCODE = '55000', HINT = 'Make another person an admin first.';
--     END IF;
--     PERFORM set_config('app.erasing_user', v_user::text, true);
--     UPDATE public.role_audit SET target_user_id = NULL WHERE target_user_id = v_user;
--     UPDATE public.role_audit SET actor_user_id = NULL WHERE actor_user_id = v_user;
--     PERFORM set_config('app.erasing_user', '', true);
--     BEGIN
--       DELETE FROM auth.audit_log_entries WHERE payload ->> 'actor_id' = v_user::text;
--     EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column OR undefined_function OR invalid_text_representation OR query_canceled THEN
--       RAISE NOTICE 'erase_my_account: auth.audit_log_entries was not cleaned (%)', SQLSTATE;
--     END;
--     BEGIN
--       DELETE FROM auth.flow_state WHERE user_id = v_user;
--     EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column OR undefined_function OR query_canceled THEN
--       RAISE NOTICE 'erase_my_account: auth.flow_state was not cleaned (%)', SQLSTATE;
--     END;
--     DELETE FROM auth.users WHERE id = v_user;
--     GET DIAGNOSTICS v_deleted = ROW_COUNT;
--     IF v_deleted <> 1 THEN
--       RAISE EXCEPTION 'account not found' USING ERRCODE = 'P0002';
--     END IF;
--   END
--   $$;
--   DROP TABLE public.erasure_tombstones;
--   COMMIT;
-- ROLLBACK END
-- The grants and the revokes of erase_my_account are kept by CREATE OR REPLACE, so the rollback does not touch them.
--
-- Compatibility: the previous app keeps working on the new schema, it never calls the new objects. The new app needs nothing from the schema.
-- Order: apply to gym-dev by the owner before the PR is merged. The only change that ships with the PR is the notice text and its version.

CREATE TABLE "erasure_tombstones" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"erased_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------------------------------
-- Custom SQL (issue 84). Everything below is written by hand, the part above comes from drizzle-kit.
-- ---------------------------------------------------------------------------------------------------------------------

-- 1. Row level security from day one, enabled and NOT forced: the owner of the table (the owner of the two functions) is exempt, like every
-- other table here, so erase_my_account() never depends on a policy or on the BYPASSRLS flag of the role. The Supabase role service_role
-- keeps its default access (the app uses no service key, ADR 0011, and a migration may not name that role, see backdoors.test.ts). The only policy is SELECT for admins. There is NO insert, update or
-- delete policy and NO such grant, so the API can never write: only erase_my_account() (insert) and purge_erasure_tombstones()
-- (delete) write, both as the owner of the table. The owner of the database can still change the table: that is the limit of the guarantee.
-- The column grant lists both columns on purpose, a column added later is closed until someone grants it.
ALTER TABLE public.erasure_tombstones ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.erasure_tombstones FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT SELECT (user_id, erased_at) ON public.erasure_tombstones TO authenticated;
--> statement-breakpoint
CREATE POLICY erasure_tombstones_select ON public.erasure_tombstones FOR SELECT TO authenticated
USING (app.is_admin());
--> statement-breakpoint

-- 2. erase_my_account(): the body of 0022, unchanged, plus the insert of the tombstone right before the delete of auth.users.
-- Same transaction: if the delete finds no account, the exception rolls the insert back too. The id is v_user = auth.uid(), never a
-- parameter, so the function cannot be used to write an arbitrary id. ON CONFLICT refreshes the date: a restore can bring an erased
-- account back, and a second erasure of it is a new erasure that the log must keep for the full window.
CREATE OR REPLACE FUNCTION public.erase_my_account() RETURNS void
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

  -- Best effort, see 4b of 0022. The subtransactions keep a failure here from touching anything else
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

  -- New in 0048: the opaque id and the date, to erase the account again after a restore (ADR 0042). Nothing else is kept
  INSERT INTO public.erasure_tombstones (user_id, erased_at) VALUES (v_user, now())
  ON CONFLICT (user_id) DO UPDATE SET erased_at = excluded.erased_at;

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
--> statement-breakpoint

-- 3. purge_erasure_tombstones(): admin only. SECURITY DEFINER because the API roles have no DELETE on the table. It checks
-- app.is_admin() itself, takes no id (it deletes by age only, so it cannot pick a person), refuses less than 180 days and returns
-- the number of rows deleted. No audit table: the project has no general audit pattern (role_audit is for roles) and the count is
-- noted in the Notion log by the owner. Never run it while a restore is planned from a backup older than the window.
CREATE FUNCTION public.purge_erasure_tombstones(p_older_than_days integer DEFAULT 180) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_deleted integer;
BEGIN
  IF NOT app.is_admin() THEN
    RAISE EXCEPTION 'only an admin can purge the erasure log' USING ERRCODE = '42501';
  END IF;
  IF p_older_than_days IS NULL OR p_older_than_days < 180 THEN
    RAISE EXCEPTION 'the window must be 180 days or more' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.erasure_tombstones WHERE erased_at < now() - make_interval(days => p_older_than_days);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.purge_erasure_tombstones(integer) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.purge_erasure_tombstones(integer) TO authenticated;
