-- Fixes reported by the Supabase Performance Advisor on the real project.
-- None of this changes who can do what, the policy tests prove the behaviour is the same.

-- 1. Multiple permissive policies. A FOR ALL policy also applies to SELECT, so it ran next to the
-- SELECT policy on every read. Each write policy is split into INSERT, UPDATE and DELETE.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('bars',
     '(user_id = (SELECT auth.uid()) OR (user_id IS NULL AND app.is_admin()))'),
    ('exercise_translations',
     '(EXISTS (SELECT 1 FROM public.exercises e WHERE e.id = exercise_id AND ((e.created_by = (SELECT auth.uid()) AND NOT e.is_public) OR (e.is_public AND app.is_admin()))))'),
    ('plan_revisions',
     '(app.program_user(program_id) = (SELECT auth.uid()))'),
    ('set_logs',
     '(app.user_of_workout_log(workout_log_id) = (SELECT auth.uid()))'),
    ('program_phases',
     '(app.can_write_program(program_id))'),
    ('program_weeks',
     '(app.can_write_program(program_id))'),
    ('workouts',
     '(app.can_write_program(app.program_of_week(program_week_id)))'),
    ('workout_sections',
     '(app.can_write_program(app.program_of_workout(workout_id)))'),
    ('workout_exercises',
     '(app.can_write_program(app.program_of_section(section_id)))'),
    ('run_plans',
     '(app.can_write_program(app.program_of_workout(workout_id)))')
  ) AS v(tbl, rule)
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.tbl || '_write', r.tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK %s',
      r.tbl || '_insert', r.tbl, r.rule);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING %s WITH CHECK %s',
      r.tbl || '_update', r.tbl, r.rule, r.rule);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING %s',
      r.tbl || '_delete', r.tbl, r.rule);
  END LOOP;
END
$$;
--> statement-breakpoint

-- Nutrition targets had one policy for the owner and one for the coach on the same actions.
-- They become one policy per action with the same two rules joined by OR.
DROP POLICY nutrition_targets_insert ON public.nutrition_targets;
DROP POLICY nutrition_targets_update ON public.nutrition_targets;
DROP POLICY nutrition_targets_coach_insert ON public.nutrition_targets;
DROP POLICY nutrition_targets_coach_update ON public.nutrition_targets;

CREATE POLICY nutrition_targets_insert ON public.nutrition_targets FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  OR (source = 'coach' AND app.is_coach() AND app.coach_can(user_id, 'nutrition'))
);

CREATE POLICY nutrition_targets_update ON public.nutrition_targets FOR UPDATE TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR (source = 'coach' AND app.is_coach() AND app.coach_can(user_id, 'nutrition'))
)
WITH CHECK (
  user_id = (SELECT auth.uid())
  OR (source = 'coach' AND app.is_coach() AND app.coach_can(user_id, 'nutrition'))
);
--> statement-breakpoint

-- 2. Foreign keys without an index. Cascades, account deletion and the lookups inside the policies
-- all filter by these columns, so each one gets an index.
CREATE INDEX IF NOT EXISTS bars_user_id_idx ON public.bars (user_id);
CREATE INDEX IF NOT EXISTS exercises_default_bar_id_idx ON public.exercises (default_bar_id);
CREATE INDEX IF NOT EXISTS food_logs_food_id_idx ON public.food_logs (food_id);
CREATE INDEX IF NOT EXISTS foods_created_by_idx ON public.foods (created_by);
CREATE INDEX IF NOT EXISTS goals_program_id_idx ON public.goals (program_id);
CREATE INDEX IF NOT EXISTS goals_user_id_idx ON public.goals (user_id);
CREATE INDEX IF NOT EXISTS nutrition_targets_user_id_idx ON public.nutrition_targets (user_id);
CREATE INDEX IF NOT EXISTS one_rep_maxes_bar_id_idx ON public.one_rep_maxes (bar_id);
CREATE INDEX IF NOT EXISTS one_rep_maxes_exercise_id_idx ON public.one_rep_maxes (exercise_id);
CREATE INDEX IF NOT EXISTS plan_revisions_program_id_idx ON public.plan_revisions (program_id);
CREATE INDEX IF NOT EXISTS program_phases_program_id_idx ON public.program_phases (program_id);
CREATE INDEX IF NOT EXISTS program_weeks_phase_id_idx ON public.program_weeks (phase_id);
CREATE INDEX IF NOT EXISTS programs_created_by_idx ON public.programs (created_by);
CREATE INDEX IF NOT EXISTS run_logs_workout_id_idx ON public.run_logs (workout_id);
CREATE INDEX IF NOT EXISTS set_logs_bar_id_idx ON public.set_logs (bar_id);
CREATE INDEX IF NOT EXISTS set_logs_exercise_id_idx ON public.set_logs (exercise_id);
CREATE INDEX IF NOT EXISTS set_logs_workout_exercise_id_idx ON public.set_logs (workout_exercise_id);
CREATE INDEX IF NOT EXISTS set_logs_workout_log_id_idx ON public.set_logs (workout_log_id);
CREATE INDEX IF NOT EXISTS test_results_program_id_idx ON public.test_results (program_id);
CREATE INDEX IF NOT EXISTS test_results_user_id_idx ON public.test_results (user_id);
CREATE INDEX IF NOT EXISTS workout_exercises_exercise_id_idx ON public.workout_exercises (exercise_id);
CREATE INDEX IF NOT EXISTS workout_exercises_section_id_idx ON public.workout_exercises (section_id);
CREATE INDEX IF NOT EXISTS workout_logs_workout_id_idx ON public.workout_logs (workout_id);
CREATE INDEX IF NOT EXISTS workout_sections_workout_id_idx ON public.workout_sections (workout_id);
CREATE INDEX IF NOT EXISTS workouts_program_week_id_idx ON public.workouts (program_week_id);
