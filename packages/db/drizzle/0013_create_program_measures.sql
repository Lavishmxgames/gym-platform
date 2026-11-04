-- create_program now carries the fields added in 0012: measure, per_side and load_rule on every line, core_level on
-- every week (issue 58). All four are optional in the plan: a missing key keeps the column default, so the plans that the
-- app sends today build exactly the same program. Same signature, same grants, still SECURITY INVOKER: row level security,
-- the checks and the caps apply to every row as before.
-- Rollback: apply the body of 0011 for create_program again (CREATE OR REPLACE with the old insert lists).

CREATE OR REPLACE FUNCTION public.create_program(p_name text, p_goal text, p_plan jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_program uuid;
  v_phases uuid[] := '{}';
  v_phase uuid;
  v_week uuid;
  v_workout uuid;
  v_section uuid;
  phase jsonb;
  week jsonb;
  workout jsonb;
  section jsonb;
  line jsonb;
  v_index integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_plan IS NULL OR jsonb_typeof(p_plan) <> 'object' OR pg_column_size(p_plan) > 200000 THEN
    RAISE EXCEPTION 'invalid plan' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.programs (user_id, created_by, origin, status, name, goal)
  VALUES (v_user, v_user, 'manual', 'draft', p_name, p_goal)
  RETURNING id INTO v_program;

  FOR phase IN SELECT value FROM jsonb_array_elements(coalesce(p_plan -> 'phases', '[]'::jsonb)) LOOP
    INSERT INTO public.program_phases (program_id, name, kind, first_week, last_week)
    VALUES (v_program, phase ->> 'name', (phase ->> 'kind')::public.phase_kind,
            (phase ->> 'first_week')::smallint, (phase ->> 'last_week')::smallint)
    RETURNING id INTO v_phase;
    v_phases := array_append(v_phases, v_phase);
  END LOOP;

  FOR week IN SELECT value FROM jsonb_array_elements(coalesce(p_plan -> 'weeks', '[]'::jsonb)) LOOP
    v_index := (week ->> 'phase_index')::integer;
    INSERT INTO public.program_weeks (program_id, phase_id, week_number, notes, core_level)
    VALUES (v_program, CASE WHEN v_index IS NULL THEN NULL ELSE v_phases[v_index + 1] END,
            (week ->> 'week_number')::smallint, week ->> 'notes', (week ->> 'core_level')::smallint)
    RETURNING id INTO v_week;

    FOR workout IN SELECT value FROM jsonb_array_elements(coalesce(week -> 'workouts', '[]'::jsonb)) LOOP
      INSERT INTO public.workouts (program_week_id, weekday, title, kind)
      VALUES (v_week, (workout ->> 'weekday')::smallint, workout ->> 'title', (workout ->> 'kind')::public.workout_kind)
      RETURNING id INTO v_workout;

      FOR section IN SELECT value FROM jsonb_array_elements(coalesce(workout -> 'sections', '[]'::jsonb)) LOOP
        INSERT INTO public.workout_sections (workout_id, position, label, kind, duration_minutes)
        VALUES (v_workout, (section ->> 'position')::smallint, section ->> 'label',
                (section ->> 'kind')::public.section_kind, (section ->> 'duration_minutes')::smallint)
        RETURNING id INTO v_section;

        FOR line IN SELECT value FROM jsonb_array_elements(coalesce(section -> 'exercises', '[]'::jsonb)) LOOP
          INSERT INTO public.workout_exercises
            (section_id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule,
             load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds)
          VALUES (v_section, (line ->> 'exercise_id')::uuid, (line ->> 'position')::smallint,
                  (line ->> 'sets')::smallint, (line ->> 'reps_min')::smallint, (line ->> 'reps_max')::smallint,
                  coalesce((line ->> 'measure')::public.prescription_measure, 'reps'),
                  coalesce((line ->> 'per_side')::boolean, false),
                  coalesce((line ->> 'load_rule')::public.load_rule, 'total'),
                  (line ->> 'load_type')::public.load_type, (line ->> 'percent_1rm')::numeric,
                  (line ->> 'fixed_kg')::numeric, (line ->> 'target_rpe')::numeric, (line ->> 'rest_seconds')::smallint);
        END LOOP;
      END LOOP;
    END LOOP;
  END LOOP;

  RETURN v_program;
END;
$$;
