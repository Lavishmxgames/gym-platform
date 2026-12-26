-- Second factor (TOTP) for coach and admin, enforced in the database (issue 130, ADR 0041, option B).
--
-- WHY. A coach reads health data of other people and an admin changes roles. Today a password is the only factor. Supabase Auth issues a token
-- whose claim `aal` is 'aal1' after the password and 'aal2' after a verified second factor (TOTP). The app asks for the code, but the app is not
-- the authority (CLAUDE.md): the database refuses the coach and admin paths unless the token says aal2.
--
-- WHAT. Only these objects change. Nothing is created, so there is no new table, no new function and no new grant (CREATE OR REPLACE keeps the grants):
--   1. app.coach_can(client, needed): returns true only when the token has aal2 AND the old rule holds (accepted link, scope, still a coach). Every
--      coach read and write of a client's data goes through it (programs, nutrition rows with source coach, and anything that calls can_read_program or
--      can_write_program), so one change covers all of them. The rule for the own data is not touched: `user_id = auth.uid()` never calls it.
--   2. app.set_role(target, new_role): after the admin check, refuses a token that is not aal2 (42501). Everything else is the body of 0022 (advisory
--      lock, never the own role, at least one admin left).
--   3. public.admin_support_profiles(limit, offset): after the admin check, refuses a token that is not aal2 (42501). The list shows the role and the
--      basic fields of every person, the screen that changes roles needs it.
--   4. policy coach_clients_select: a coach sees the own link rows (the ids of the clients) only at aal2, and an admin sees every row only at aal2.
--      A client always sees the own rows, at any level.
--   5. policy role_audit_select: an admin reads the audit of role changes only at aal2.
--   6. policy profiles_select: a coach reads the profile of a client (name, height, sex, birth date) only at aal2. The own row is always readable.
--
-- WHO IS AFFECTED. Only a person who is a coach or an admin: every changed rule already needs that role, and then the claim. An athlete (role user)
-- never runs any of them at all, so nothing changes for an athlete, with or without a factor. A coach or admin at aal1 still reads and writes their
-- own rows (own profile, own check-ins, own workouts) because those policies use auth.uid() only. They can also reach enrollment, which is an Auth
-- API call and not a table, so a coach with no factor yet is never locked out of enrolling.
-- The claim is read with auth.jwt(), which Supabase provides and which reads the claims set for the request. A token with no `aal` fails closed.
--
-- WHAT IS NOT COVERED, plainly. Public catalog edits by an admin (exercises, foods with is_public), the erasure tombstones of an admin, and the coach
-- INSERT of a link request still need only the role. They are not health data of other people. An athlete who enrolls a factor is protected by the
-- screens of the app only: their own rows still answer to a password only token, because ADR 0041 enforces the factor for coach and admin only.
-- Until a coach or admin enrolls the FIRST factor, the password is the only protection of that account, and whoever has the password could enroll their
-- own authenticator. The owner enrolls the pilot coaches and the admins right after the app is deployed (docs/mfa.md).
--
-- LOCKOUT RISK AND ORDER. If this file is applied before every coach and admin has a factor, they read nothing of other people and the admin cannot change
-- roles until they enroll and sign in with the code. Order for the owner: 1. turn MFA on in Supabase (Authentication, Multi-Factor), 2. deploy the app,
-- 3. the owner enrolls two factors for the admin account and signs in with the code once, 4. every pilot coach enrolls, 5. rehearse on gym-QAE,
-- 6. apply to gym-dev. The owner should also check that the dashboard (Authentication, Users, remove factor) works for them before step 6: it is the only
-- recovery path (docs/mfa.md). THE OWNER CONFIRMS THE RECOVERY PATH BEFORE THIS FILE IS APPLIED.
--
-- AGENTS DO NOT APPLY THIS FILE (docs/migrations.md). The owner rehearses it on gym-QAE and applies it to gym-dev BEFORE the PR is merged.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no personal data):
--   -- A. Nothing mentions aal yet (expected: 0)
--   SELECT count(*)::int FROM pg_proc WHERE pronamespace IN ('app'::regnamespace, 'public'::regnamespace) AND prosrc LIKE '%aal2%';
--   -- B. Who would be affected: people with the coach or admin role and whether they have a verified factor (counts only)
--   SELECT p.role, count(*)::int AS people,
--          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p.id AND f.status = 'verified'))::int AS with_verified_factor
--   FROM public.profiles p WHERE p.role IN ('coach', 'admin') GROUP BY 1 ORDER BY 1;
--   -- C. The grants of the functions (they must be the same after): expected authenticated true, anon false
--   SELECT p.oid::regprocedure::text AS fn, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can
--   FROM pg_proc p WHERE p.oid IN ('app.coach_can(uuid, public.coach_scope)'::regprocedure, 'app.set_role(uuid, public.role)'::regprocedure, 'public.admin_support_profiles(integer, integer)'::regprocedure);
--
-- AUDIT AFTER APPLYING:
--   -- 1. Exactly three functions mention aal2 (expected: app.coach_can, app.set_role, public.admin_support_profiles), all still definer with an empty search_path
--   SELECT p.oid::regprocedure::text AS fn, p.prosecdef AS definer, p.proconfig FROM pg_proc p
--   WHERE p.pronamespace IN ('app'::regnamespace, 'public'::regnamespace) AND p.prosrc LIKE '%aal2%' ORDER BY 1;
--   -- 2. Exactly three policies mention aal2 (expected: coach_clients_select, profiles_select, role_audit_select)
--   SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND coalesce(qual, '') LIKE '%aal2%' ORDER BY 1, 2;
--   -- 3. The grants are the same as in audit C
--
-- GATE B1, BEFORE APPLYING (docs/mfa.md, section "Gate: adding a factor at aal1"). Whether Supabase refuses to enroll or verify a NEW factor
-- from a session that is only aal1, for an account that already has a verified factor, is NOT verified. Our server action refuses it, but the
-- Auth API can be called without our app. Run the script packages/db/scripts/mfa-aal1-check.mjs on gym-QAE with a synthetic account. If it prints
-- anything but PASS (FAIL, INCONCLUSIVE or PRECONDITION), do NOT apply this file: INCONCLUSIVE proves nothing and is never a PASS (docs/mfa.md says
-- how to read each result). The aal2 term of profiles_select is defense in depth: no behavior test tells it apart, coach_clients_select already hides
-- the subquery at aal1, and the shape test of this migration pins it.
--
-- REHEARSAL on gym-QAE (disposable synthetic accounts only, never real people):
--   1. Create a synthetic coach, a synthetic athlete who accepted the coach for training, and a synthetic admin. Give the athlete one program.
--   2. As the owner, in one transaction that ends with ROLLBACK, act as the coach with each level (the claims are what PostgREST sets):
--        BEGIN; SET LOCAL ROLE authenticated;
--        SELECT set_config('request.jwt.claims', '{"sub":"<coach id>","role":"authenticated","aal":"aal1"}', true);
--        SELECT count(*) FROM public.programs WHERE user_id = '<athlete id>';   -- expected 0
--        SELECT count(*) FROM public.programs WHERE user_id = '<coach id>';     -- the own rows, unchanged
--        SELECT set_config('request.jwt.claims', '{"sub":"<coach id>","role":"authenticated","aal":"aal2"}', true);
--        SELECT count(*) FROM public.programs WHERE user_id = '<athlete id>';   -- expected 1
--        ROLLBACK;
--      Repeat as the admin with SELECT app.set_role('<athlete id>', 'user'): aal1 answers 'a second factor is required', aal2 works.
--   3. With the deployed preview of the app on gym-QAE: enroll a synthetic coach with a fixed test seed, sign in with the code and see the coach read
--      work, sign in without the code and see it read nothing. Do not run the end to end suite against gym-dev or production.
--   4. Run the audits before and after and compare.
--   5. Run the gate B1 script above and see PASS.
--
-- ROLLBACK (no reverse migration, run in one transaction, nothing else depends on the new text; the app does not call anything new in SQL):
--   BEGIN;
--   CREATE OR REPLACE FUNCTION app.coach_can(client uuid, needed public.coach_scope) RETURNS boolean
--   LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
--   AS $$ SELECT EXISTS (SELECT 1 FROM public.coach_clients c JOIN public.profiles coach ON coach.id = c.coach_id AND coach.role = 'coach'
--     WHERE c.coach_id = (SELECT auth.uid()) AND c.client_id = client AND c.status = 'accepted' AND needed = ANY (c.scopes)) $$;
--   -- app.set_role: re run the CREATE OR REPLACE of 0022 (section 3) as it is written there
--   -- public.admin_support_profiles: re run the CREATE FUNCTION body of 0022 (section 4) with CREATE OR REPLACE, as it is written there
--   DROP POLICY coach_clients_select ON public.coach_clients;
--   CREATE POLICY coach_clients_select ON public.coach_clients FOR SELECT TO authenticated
--     USING (coach_id = (SELECT auth.uid()) OR client_id = (SELECT auth.uid()) OR app.is_admin());
--   DROP POLICY profiles_select ON public.profiles;
--   CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
--     USING (id = (SELECT auth.uid()) OR (app.is_coach() AND EXISTS (SELECT 1 FROM public.coach_clients c WHERE c.coach_id = (SELECT auth.uid())
--       AND c.client_id = profiles.id AND c.status = 'accepted' AND cardinality(c.scopes) > 0)));
--   DROP POLICY role_audit_select ON public.role_audit;
--   CREATE POLICY role_audit_select ON public.role_audit FOR SELECT TO authenticated USING (app.is_admin());
--   COMMIT;
--   Then remove the aal2 checks from the tests and the docs in the same revert.

-- 1. A coach reads a client only with a second factor. coalesce keeps the answer a plain boolean when the claim is missing
CREATE OR REPLACE FUNCTION app.coach_can(client uuid, needed public.coach_scope) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce(((SELECT auth.jwt()) ->> 'aal') = 'aal2', false) AND EXISTS (
    SELECT 1
    FROM public.coach_clients c
    JOIN public.profiles coach ON coach.id = c.coach_id AND coach.role = 'coach'
    WHERE c.coach_id = (SELECT auth.uid())
      AND c.client_id = client
      AND c.status = 'accepted'
      AND needed = ANY (c.scopes)
  )
$$;
--> statement-breakpoint

-- 2. Role changes need a second factor. Same body as 0022 plus the check right after the admin check
CREATE OR REPLACE FUNCTION app.set_role(target uuid, new_role public.role) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT app.is_admin() THEN
    RAISE EXCEPTION 'only an admin can change roles' USING ERRCODE = '42501';
  END IF;
  IF coalesce(((SELECT auth.jwt()) ->> 'aal') <> 'aal2', true) THEN
    RAISE EXCEPTION 'a second factor is required' USING ERRCODE = '42501';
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

-- 3. The list of people for the screen that changes roles needs a second factor too
CREATE OR REPLACE FUNCTION public.admin_support_profiles(p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS TABLE (id uuid, role public.role, created_at timestamptz, display_name text, locale public.locale)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT app.is_admin() THEN
    RAISE EXCEPTION 'only an admin can list profiles' USING ERRCODE = '42501';
  END IF;
  IF coalesce(((SELECT auth.jwt()) ->> 'aal') <> 'aal2', true) THEN
    RAISE EXCEPTION 'a second factor is required' USING ERRCODE = '42501';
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

-- 4. The link rows: the client always sees the own rows. The coach and the admin side need aal2
DROP POLICY coach_clients_select ON public.coach_clients;
--> statement-breakpoint
CREATE POLICY coach_clients_select ON public.coach_clients FOR SELECT TO authenticated
USING (
  client_id = (SELECT auth.uid())
  OR (((SELECT auth.jwt()) ->> 'aal') = 'aal2' AND (coach_id = (SELECT auth.uid()) OR app.is_admin()))
);
--> statement-breakpoint

-- 5. The audit of role changes
DROP POLICY role_audit_select ON public.role_audit;
--> statement-breakpoint
CREATE POLICY role_audit_select ON public.role_audit FOR SELECT TO authenticated
USING (((SELECT auth.jwt()) ->> 'aal') = 'aal2' AND app.is_admin());
--> statement-breakpoint

-- 6. The profile of a client (name, height, sex, birth date). The own row is always readable. Same rule as 0001 plus aal2 on the coach side
DROP POLICY profiles_select ON public.profiles;
--> statement-breakpoint
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
USING (
  id = (SELECT auth.uid())
  OR (
    ((SELECT auth.jwt()) ->> 'aal') = 'aal2'
    AND app.is_coach()
    AND EXISTS (
      SELECT 1 FROM public.coach_clients c
      WHERE c.coach_id = (SELECT auth.uid())
        AND c.client_id = profiles.id
        AND c.status = 'accepted'
        AND cardinality(c.scopes) > 0
    )
  )
);
