-- Row level security for every table with personal data.
-- Rules come from docs/adr/0006-supabase-auth-and-role-model.md
-- Assumes the Supabase roles `anon` and `authenticated` and the function `auth.uid()` exist.

-- 1. Secure by default: nothing is reachable unless it is granted below
CREATE SCHEMA IF NOT EXISTS app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO authenticated;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

-- 2. Role helpers. Security definer so they can read the tables without recursion
CREATE FUNCTION app.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'admin') $$;
--> statement-breakpoint

CREATE FUNCTION app.is_coach() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'coach') $$;
--> statement-breakpoint

-- A coach can see a client only while they are still a coach, through an
-- accepted link that includes the scope
CREATE FUNCTION app.coach_can(client uuid, needed public.coach_scope) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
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

-- 3. Program helpers. Lookups return nothing unless the caller may read the program,
-- so they cannot be used to find out who owns an id
CREATE FUNCTION app.can_read_program(pid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.programs p
    WHERE p.id = pid
      AND (p.user_id = (SELECT auth.uid()) OR app.coach_can(p.user_id, 'training'))
  )
$$;
--> statement-breakpoint

-- The owner writes everything, a coach only the programs they created for a client who allows training
CREATE FUNCTION app.can_write_program(pid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.programs p
    WHERE p.id = pid
      AND (
        p.user_id = (SELECT auth.uid())
        OR (p.created_by = (SELECT auth.uid()) AND app.coach_can(p.user_id, 'training'))
      )
  )
$$;
--> statement-breakpoint

CREATE FUNCTION app.program_user(pid uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT p.user_id FROM public.programs p WHERE p.id = pid AND app.can_read_program(pid) $$;
--> statement-breakpoint

CREATE FUNCTION app.program_of_week(wid uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT w.program_id FROM public.program_weeks w WHERE w.id = wid AND app.can_read_program(w.program_id) $$;
--> statement-breakpoint

CREATE FUNCTION app.program_of_workout(wid uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT pw.program_id
  FROM public.workouts w JOIN public.program_weeks pw ON pw.id = w.program_week_id
  WHERE w.id = wid AND app.can_read_program(pw.program_id)
$$;
--> statement-breakpoint

CREATE FUNCTION app.program_of_section(sid uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT pw.program_id
  FROM public.workout_sections s
  JOIN public.workouts w ON w.id = s.workout_id
  JOIN public.program_weeks pw ON pw.id = w.program_week_id
  WHERE s.id = sid AND app.can_read_program(pw.program_id)
$$;
--> statement-breakpoint

CREATE FUNCTION app.program_of_workout_exercise(eid uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT pw.program_id
  FROM public.workout_exercises e
  JOIN public.workout_sections s ON s.id = e.section_id
  JOIN public.workouts w ON w.id = s.workout_id
  JOIN public.program_weeks pw ON pw.id = w.program_week_id
  WHERE e.id = eid AND app.can_read_program(pw.program_id)
$$;
--> statement-breakpoint

CREATE FUNCTION app.phase_in_program(phase uuid, prog uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.program_phases ph WHERE ph.id = phase AND ph.program_id = prog) $$;
--> statement-breakpoint

CREATE FUNCTION app.user_of_workout_log(lid uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT l.user_id FROM public.workout_logs l
  WHERE l.id = lid
    AND (l.user_id = (SELECT auth.uid()) OR app.coach_can(l.user_id, 'training'))
$$;
--> statement-breakpoint

-- 4. Visibility helpers for references. They run as the caller, so row level security
-- applies: a foreign key alone would accept ids of rows the caller cannot see
CREATE FUNCTION app.exercise_visible(eid uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.exercises e WHERE e.id = eid) $$;
--> statement-breakpoint

CREATE FUNCTION app.bar_visible(bid uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT bid IS NULL OR EXISTS (SELECT 1 FROM public.bars b WHERE b.id = bid) $$;
--> statement-breakpoint

CREATE FUNCTION app.food_visible(fid uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT fid IS NULL OR EXISTS (SELECT 1 FROM public.foods f WHERE f.id = fid) $$;
--> statement-breakpoint

-- 5. Account lifecycle
-- Only an admin changes a role. Never the own role, never an unknown profile.
-- Leaving the coach role removes every client link at once.
CREATE FUNCTION app.set_role(target uuid, new_role public.role) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT app.is_admin() THEN
    RAISE EXCEPTION 'only an admin can change roles' USING ERRCODE = '42501';
  END IF;
  IF target = (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'an admin cannot change their own role' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.profiles WHERE id = target;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown profile' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.profiles SET role = new_role WHERE id = target;
  IF new_role <> 'coach' THEN
    DELETE FROM public.coach_clients WHERE coach_id = target;
  END IF;
END
$$;
--> statement-breakpoint

-- A profile is created for every new account. The role always starts as user and never
-- comes from user editable metadata. The name is left empty, the person chooses it
CREATE FUNCTION app.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id) VALUES (new.id) ON CONFLICT (id) DO NOTHING;
  RETURN new;
END
$$;
--> statement-breakpoint

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION app.handle_new_user();
--> statement-breakpoint

-- Deleting an account must always work. The set logs of the person are removed first,
-- otherwise the order of the cascades could block the deletion of their own exercises
CREATE FUNCTION app.erase_user_data() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.workout_logs WHERE user_id = old.id;
  RETURN old;
END
$$;
--> statement-breakpoint

CREATE TRIGGER on_auth_user_deleted
BEFORE DELETE ON auth.users
FOR EACH ROW EXECUTE FUNCTION app.erase_user_data();
--> statement-breakpoint

-- 6. Function privileges: the policies need the helpers, nothing else needs to be callable
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  app.is_admin(),
  app.is_coach(),
  app.coach_can(uuid, public.coach_scope),
  app.can_read_program(uuid),
  app.can_write_program(uuid),
  app.program_user(uuid),
  app.program_of_week(uuid),
  app.program_of_workout(uuid),
  app.program_of_section(uuid),
  app.program_of_workout_exercise(uuid),
  app.phase_in_program(uuid, uuid),
  app.user_of_workout_log(uuid),
  app.exercise_visible(uuid),
  app.bar_visible(uuid),
  app.food_visible(uuid),
  app.set_role(uuid, public.role)
TO authenticated;
--> statement-breakpoint

-- 7. profiles: read your own. A coach reads a client only through an accepted link with a scope
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (display_name, locale, weight_unit, distance_unit, height_cm, birth_date, sex, timezone)
  ON public.profiles TO authenticated;

CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
USING (
  id = (SELECT auth.uid())
  OR (
    app.is_coach()
    AND EXISTS (
      SELECT 1 FROM public.coach_clients c
      WHERE c.coach_id = (SELECT auth.uid())
        AND c.client_id = profiles.id
        AND c.status = 'accepted'
        AND cardinality(c.scopes) > 0
    )
  )
);

CREATE POLICY profiles_update ON public.profiles FOR UPDATE TO authenticated
USING (id = (SELECT auth.uid()))
WITH CHECK (id = (SELECT auth.uid()));
--> statement-breakpoint

-- 8. coach_clients: the client decides, the coach only asks
ALTER TABLE public.coach_clients ENABLE ROW LEVEL SECURITY;
GRANT SELECT, DELETE ON public.coach_clients TO authenticated;
GRANT INSERT (coach_id, client_id) ON public.coach_clients TO authenticated;
GRANT UPDATE (status, scopes, responded_at) ON public.coach_clients TO authenticated;

CREATE POLICY coach_clients_select ON public.coach_clients FOR SELECT TO authenticated
USING (coach_id = (SELECT auth.uid()) OR client_id = (SELECT auth.uid()) OR app.is_admin());

CREATE POLICY coach_clients_insert ON public.coach_clients FOR INSERT TO authenticated
WITH CHECK (coach_id = (SELECT auth.uid()) AND client_id <> coach_id AND app.is_coach());

CREATE POLICY coach_clients_update ON public.coach_clients FOR UPDATE TO authenticated
USING (client_id = (SELECT auth.uid()))
WITH CHECK (client_id = (SELECT auth.uid()));

CREATE POLICY coach_clients_delete ON public.coach_clients FOR DELETE TO authenticated
USING (coach_id = (SELECT auth.uid()) OR client_id = (SELECT auth.uid()));
--> statement-breakpoint

-- 9. Library: bars, exercises, translations
ALTER TABLE public.bars ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bars TO authenticated;

CREATE POLICY bars_select ON public.bars FOR SELECT TO authenticated
USING (user_id IS NULL OR user_id = (SELECT auth.uid()));

CREATE POLICY bars_write ON public.bars FOR ALL TO authenticated
USING (user_id = (SELECT auth.uid()) OR (user_id IS NULL AND app.is_admin()))
WITH CHECK (user_id = (SELECT auth.uid()) OR (user_id IS NULL AND app.is_admin()));
--> statement-breakpoint

-- Private exercises belong to a person. Public ones have no owner and only an admin manages them.
-- An admin never reads the private content of users.
ALTER TABLE public.exercises ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.exercises TO authenticated;

CREATE POLICY exercises_select ON public.exercises FOR SELECT TO authenticated
USING (is_public OR created_by = (SELECT auth.uid()));

CREATE POLICY exercises_insert ON public.exercises FOR INSERT TO authenticated
WITH CHECK (
  (created_by = (SELECT auth.uid()) AND NOT is_public)
  OR (is_public AND created_by IS NULL AND app.is_admin())
);

CREATE POLICY exercises_update ON public.exercises FOR UPDATE TO authenticated
USING ((created_by = (SELECT auth.uid()) AND NOT is_public) OR (is_public AND app.is_admin()))
WITH CHECK ((created_by = (SELECT auth.uid()) AND NOT is_public) OR (is_public AND created_by IS NULL AND app.is_admin()));

CREATE POLICY exercises_delete ON public.exercises FOR DELETE TO authenticated
USING ((created_by = (SELECT auth.uid()) AND NOT is_public) OR (is_public AND app.is_admin()));
--> statement-breakpoint

ALTER TABLE public.exercise_translations ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.exercise_translations TO authenticated;

CREATE POLICY exercise_translations_select ON public.exercise_translations FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.exercises e WHERE e.id = exercise_id));

CREATE POLICY exercise_translations_write ON public.exercise_translations FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.exercises e
    WHERE e.id = exercise_id
      AND ((e.created_by = (SELECT auth.uid()) AND NOT e.is_public) OR (e.is_public AND app.is_admin()))
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.exercises e
    WHERE e.id = exercise_id
      AND ((e.created_by = (SELECT auth.uid()) AND NOT e.is_public) OR (e.is_public AND app.is_admin()))
  )
);
--> statement-breakpoint

-- 10. Tables owned by one person, readable by a coach only with the matching scope
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('one_rep_maxes', 'training'),
    ('goals', 'training'),
    ('test_results', 'training'),
    ('workout_logs', 'training'),
    ('run_logs', 'training'),
    ('body_metrics', 'body_metrics'),
    ('food_logs', 'nutrition'),
    ('nutrition_targets', 'nutrition'),
    ('health_samples', 'health_samples')
  ) AS v(tbl, scope)
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', r.tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()) OR app.coach_can(user_id, %L))',
      r.tbl || '_select', r.tbl, r.scope);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()))',
      r.tbl || '_insert', r.tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()))',
      r.tbl || '_update', r.tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()))',
      r.tbl || '_delete', r.tbl);
  END LOOP;
END
$$;
--> statement-breakpoint

-- A coach can set nutrition targets for a client who allows nutrition
CREATE POLICY nutrition_targets_coach_insert ON public.nutrition_targets FOR INSERT TO authenticated
WITH CHECK (source = 'coach' AND app.is_coach() AND app.coach_can(user_id, 'nutrition'));

CREATE POLICY nutrition_targets_coach_update ON public.nutrition_targets FOR UPDATE TO authenticated
USING (source = 'coach' AND app.is_coach() AND app.coach_can(user_id, 'nutrition'))
WITH CHECK (source = 'coach' AND app.is_coach() AND app.coach_can(user_id, 'nutrition'));

-- Provenance cannot be forged: a person writes manual targets, only a coach with consent writes coach targets
CREATE POLICY nutrition_targets_provenance_insert ON public.nutrition_targets AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  source = 'manual'
  OR (source = 'coach' AND app.is_coach() AND user_id <> (SELECT auth.uid()) AND app.coach_can(user_id, 'nutrition'))
);

CREATE POLICY nutrition_targets_provenance_update ON public.nutrition_targets AS RESTRICTIVE FOR UPDATE TO authenticated
WITH CHECK (
  source = 'manual'
  OR (source = 'coach' AND app.is_coach() AND user_id <> (SELECT auth.uid()) AND app.coach_can(user_id, 'nutrition'))
);
--> statement-breakpoint

-- 11. Programs and everything inside them
ALTER TABLE public.programs ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON public.programs TO authenticated;
-- The owner, the creator and the origin of a program can never be changed after creation
GRANT UPDATE (name, goal, starts_on, ends_on, status) ON public.programs TO authenticated;

CREATE POLICY programs_select ON public.programs FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) OR app.coach_can(user_id, 'training'));

CREATE POLICY programs_insert ON public.programs FOR INSERT TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND (
    (user_id = (SELECT auth.uid()) AND origin = 'manual')
    OR (origin = 'coach' AND app.is_coach() AND user_id <> (SELECT auth.uid()) AND app.coach_can(user_id, 'training'))
  )
);

CREATE POLICY programs_update ON public.programs FOR UPDATE TO authenticated
USING (app.can_write_program(id))
WITH CHECK (app.can_write_program(id));

CREATE POLICY programs_delete ON public.programs FOR DELETE TO authenticated
USING (app.can_write_program(id));
--> statement-breakpoint

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('program_phases', 'app.can_read_program(program_id)', 'app.can_write_program(program_id)'),
    ('program_weeks', 'app.can_read_program(program_id)', 'app.can_write_program(program_id)'),
    ('workouts', 'app.can_read_program(app.program_of_week(program_week_id))', 'app.can_write_program(app.program_of_week(program_week_id))'),
    ('workout_sections', 'app.can_read_program(app.program_of_workout(workout_id))', 'app.can_write_program(app.program_of_workout(workout_id))'),
    ('workout_exercises', 'app.can_read_program(app.program_of_section(section_id))', 'app.can_write_program(app.program_of_section(section_id))'),
    ('run_plans', 'app.can_read_program(app.program_of_workout(workout_id))', 'app.can_write_program(app.program_of_workout(workout_id))')
  ) AS v(tbl, can_read, can_write)
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', r.tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (%s)',
      r.tbl || '_select', r.tbl, r.can_read);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',
      r.tbl || '_write', r.tbl, r.can_write, r.can_write);
  END LOOP;
END
$$;
--> statement-breakpoint

-- The person owns the proposals made for their program, a coach can read them
ALTER TABLE public.plan_revisions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.plan_revisions TO authenticated;

CREATE POLICY plan_revisions_select ON public.plan_revisions FOR SELECT TO authenticated
USING (app.can_read_program(program_id));

CREATE POLICY plan_revisions_write ON public.plan_revisions FOR ALL TO authenticated
USING (app.program_user(program_id) = (SELECT auth.uid()))
WITH CHECK (app.program_user(program_id) = (SELECT auth.uid()));
--> statement-breakpoint

-- 12. Set logs follow their workout log
ALTER TABLE public.set_logs ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.set_logs TO authenticated;

CREATE POLICY set_logs_select ON public.set_logs FOR SELECT TO authenticated
USING (app.user_of_workout_log(workout_log_id) IS NOT NULL);

CREATE POLICY set_logs_write ON public.set_logs FOR ALL TO authenticated
USING (app.user_of_workout_log(workout_log_id) = (SELECT auth.uid()))
WITH CHECK (app.user_of_workout_log(workout_log_id) = (SELECT auth.uid()));
--> statement-breakpoint

-- 13. Foods: shared database plus your own custom foods
ALTER TABLE public.foods ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.foods TO authenticated;

CREATE POLICY foods_select ON public.foods FOR SELECT TO authenticated
USING (created_by IS NULL OR created_by = (SELECT auth.uid()));

CREATE POLICY foods_insert ON public.foods FOR INSERT TO authenticated
WITH CHECK ((created_by = (SELECT auth.uid()) AND source = 'custom') OR (created_by IS NULL AND app.is_admin()));

CREATE POLICY foods_update ON public.foods FOR UPDATE TO authenticated
USING (created_by = (SELECT auth.uid()) OR (created_by IS NULL AND app.is_admin()))
WITH CHECK (created_by = (SELECT auth.uid()) OR (created_by IS NULL AND app.is_admin()));

CREATE POLICY foods_delete ON public.foods FOR DELETE TO authenticated
USING (created_by = (SELECT auth.uid()) OR (created_by IS NULL AND app.is_admin()));
--> statement-breakpoint

-- 14. References: a foreign key accepts the id of any row, even one the caller cannot see.
-- These restrictive policies make every reference point to something the caller owns or may read.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('workout_exercises', 'app.exercise_visible(exercise_id)'),
    ('one_rep_maxes', 'app.exercise_visible(exercise_id) AND app.bar_visible(bar_id)'),
    ('set_logs', 'app.exercise_visible(exercise_id) AND app.bar_visible(bar_id) AND (workout_exercise_id IS NULL OR app.program_user(app.program_of_workout_exercise(workout_exercise_id)) = app.user_of_workout_log(workout_log_id))'),
    ('exercises', 'app.bar_visible(default_bar_id)'),
    ('goals', 'program_id IS NULL OR app.program_user(program_id) = user_id'),
    ('test_results', 'program_id IS NULL OR app.program_user(program_id) = user_id'),
    ('workout_logs', 'workout_id IS NULL OR app.program_user(app.program_of_workout(workout_id)) = user_id'),
    ('run_logs', 'workout_id IS NULL OR app.program_user(app.program_of_workout(workout_id)) = user_id'),
    ('program_weeks', 'phase_id IS NULL OR app.phase_in_program(phase_id, program_id)'),
    ('food_logs', 'app.food_visible(food_id)')
  ) AS v(tbl, check_expr)
  LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (%s)',
      r.tbl || '_refs_insert', r.tbl, r.check_expr);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated WITH CHECK (%s)',
      r.tbl || '_refs_update', r.tbl, r.check_expr);
  END LOOP;
END
$$;
--> statement-breakpoint

-- 15. Safety net: any table created later in public gets row level security enabled.
-- Without a policy it is closed to everyone until a policy is written on purpose.
CREATE FUNCTION app.enforce_rls() RETURNS event_trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  obj record;
BEGIN
  FOR obj IN
    SELECT * FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND schema_name = 'public'
  LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', obj.object_identity);
  END LOOP;
END
$$;
--> statement-breakpoint

REVOKE EXECUTE ON FUNCTION app.enforce_rls() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

CREATE EVENT TRIGGER enforce_rls ON ddl_command_end
WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
EXECUTE FUNCTION app.enforce_rls();
