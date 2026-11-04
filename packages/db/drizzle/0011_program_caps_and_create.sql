-- Caps on how much one person can create, and one function that builds a whole program in a single transaction.
-- Found in the review of the program screens (issue 52): nothing stopped a script from creating thousands of rows,
-- and writing level by level from the app could leave a half built program when the service failed midway.

-- Row caps. The check runs under a lock on the parent, so two requests at once cannot both pass.
-- The code 23514 is a check violation, not a 5xx code, so the app does not report it as a service failure.
CREATE FUNCTION app.limit_program_rows() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  used integer;
  cap integer;
BEGIN
  IF TG_TABLE_NAME = 'programs' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('programs:user:' || NEW.user_id::text, 0));
    SELECT count(*) INTO used FROM public.programs WHERE user_id = NEW.user_id;
    cap := 20;
  ELSIF TG_TABLE_NAME = 'program_weeks' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('program_weeks:' || NEW.program_id::text, 0));
    SELECT count(*) INTO used FROM public.program_weeks WHERE program_id = NEW.program_id;
    cap := 60;
  ELSIF TG_TABLE_NAME = 'workouts' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('workouts:' || NEW.program_week_id::text, 0));
    SELECT count(*) INTO used FROM public.workouts WHERE program_week_id = NEW.program_week_id;
    cap := 14;
  ELSIF TG_TABLE_NAME = 'workout_sections' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('workout_sections:' || NEW.workout_id::text, 0));
    SELECT count(*) INTO used FROM public.workout_sections WHERE workout_id = NEW.workout_id;
    cap := 12;
  ELSIF TG_TABLE_NAME = 'workout_exercises' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('workout_exercises:' || NEW.section_id::text, 0));
    SELECT count(*) INTO used FROM public.workout_exercises WHERE section_id = NEW.section_id;
    cap := 30;
  ELSE
    RETURN NEW;
  END IF;
  IF used >= cap THEN
    RAISE EXCEPTION 'too many rows in %', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.limit_program_rows() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER programs_limit BEFORE INSERT ON public.programs FOR EACH ROW EXECUTE FUNCTION app.limit_program_rows();
--> statement-breakpoint
CREATE TRIGGER program_weeks_limit BEFORE INSERT ON public.program_weeks FOR EACH ROW EXECUTE FUNCTION app.limit_program_rows();
--> statement-breakpoint
CREATE TRIGGER workouts_limit BEFORE INSERT ON public.workouts FOR EACH ROW EXECUTE FUNCTION app.limit_program_rows();
--> statement-breakpoint
CREATE TRIGGER workout_sections_limit BEFORE INSERT ON public.workout_sections FOR EACH ROW EXECUTE FUNCTION app.limit_program_rows();
--> statement-breakpoint
CREATE TRIGGER workout_exercises_limit BEFORE INSERT ON public.workout_exercises FOR EACH ROW EXECUTE FUNCTION app.limit_program_rows();
--> statement-breakpoint

-- Builds a program of the signed in person from a plan, everything or nothing. It runs as the caller (SECURITY INVOKER),
-- so row level security, the checks and the caps apply to every row exactly as if the person had written them one by one.
-- The owner is always the caller and the origin is always manual, nothing in the plan can change that.
CREATE FUNCTION public.create_program(p_name text, p_goal text, p_plan jsonb)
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
    INSERT INTO public.program_weeks (program_id, phase_id, week_number, notes)
    VALUES (v_program, CASE WHEN v_index IS NULL THEN NULL ELSE v_phases[v_index + 1] END,
            (week ->> 'week_number')::smallint, week ->> 'notes')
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
            (section_id, exercise_id, position, sets, reps_min, reps_max, load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds)
          VALUES (v_section, (line ->> 'exercise_id')::uuid, (line ->> 'position')::smallint,
                  (line ->> 'sets')::smallint, (line ->> 'reps_min')::smallint, (line ->> 'reps_max')::smallint,
                  (line ->> 'load_type')::public.load_type, (line ->> 'percent_1rm')::numeric,
                  (line ->> 'fixed_kg')::numeric, (line ->> 'target_rpe')::numeric, (line ->> 'rest_seconds')::smallint);
        END LOOP;
      END LOOP;
    END LOOP;
  END LOOP;

  RETURN v_program;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.create_program(text, text, jsonb) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_program(text, text, jsonb) TO authenticated;
