-- Import a routine from a file (issue 140, part A, ADR 0016). ADDITIVE: five nullable columns, five CHECK constraints and the
-- body of create_program. Nothing is dropped, renamed or rewritten, no row is read or changed.
--
-- What it adds:
--   1. program_weeks.label (text, 60 characters): the free label of a week as the person writes it, for example "2-8 nov".
--   2. workout_exercises.prescription_text (120), unit_text (120), equipment (80) and bar_kg (numeric 5,2, above 0 up to 100):
--      a line that is not "sets of reps" ("10 min", "6 x 40 m @ 130 kg", "as available"), how the amount is read ("each leg",
--      "rest 2-3 min"), the equipment as written and the weight of the bar when the load is the total with the bar. The
--      cue of a line uses the notes column that already exists (500 characters, the old create_program never filled it).
--   3. create_program keeps its signature (p_name text, p_goal text, p_plan jsonb), SECURITY INVOKER, empty search_path and its
--      grants (CREATE OR REPLACE keeps them). It now also reads, all optional:
--        week: label, run_km (program_weeks.target_run_km, which already exists)
--        line: notes, prescription_text, unit_text, equipment, bar_kg, and new_exercise_key instead of exercise_id
--        plan: new_exercises, a list of at most 200 {key, slug, category, name_es, name_en}. Each one becomes a PRIVATE exercise of
--        the caller (is_public false, created_by the caller, a translation per language) in the same transaction as the program,
--        so a failure leaves neither the program nor the exercises. The inserts go through the policies of exercises and
--        exercise_translations like any insert of the person: nobody can create a public exercise or one for someone else.
--      A plan without the new keys builds exactly the same program as before (the old app keeps working).
--   4. The plan limit goes from 200000 to 600000 bytes. A 13 week block of about 70 lines a week is about 900 lines, and the plan
--      repeats each line in each week, which does not fit in 200000. The caps by level and the 3000 line cap per program stay and
--      are what protects the database, the byte limit is the second guard. Still 23514 with the prefix limit_reached:.
--
-- Origin stays 'manual' and status 'draft': nothing in the plan can change the owner, the origin or the status.
--
-- AUDIT AFTER APPLYING (counts and flags only):
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema = 'public' AND ((table_name = 'program_weeks' AND column_name = 'label')
--       OR (table_name = 'workout_exercises' AND column_name IN ('prescription_text', 'unit_text', 'equipment', 'bar_kg'))); -- 5 rows
--   SELECT p.oid::regprocedure, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--     FROM pg_proc p WHERE p.oid = 'public.create_program(text, text, jsonb)'::regprocedure; -- false, {search_path=""}, false, true
--
-- ROLLBACK (the columns hold only imported text, nothing else reads them). Roll the app back first, the new app writes them:
--   CREATE OR REPLACE public.create_program with the body of 0021, then
--   ALTER TABLE public.workout_exercises DROP COLUMN prescription_text, DROP COLUMN unit_text, DROP COLUMN equipment, DROP COLUMN bar_kg;
--   ALTER TABLE public.program_weeks DROP COLUMN label;
--   (the constraints go with their columns).
--
-- COMPATIBILITY: apply the migration first, then deploy the app. The previous app never sends the new keys and never selects the
-- new columns, so it works on the new schema. The new app against the old schema fails the import with an error (the old function
-- ignores the new keys and a line with new_exercise_key has no exercise_id), and nothing is half written.

ALTER TABLE "program_weeks" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD COLUMN "prescription_text" text;--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD COLUMN "unit_text" text;--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD COLUMN "equipment" text;--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD COLUMN "bar_kg" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "program_weeks" ADD CONSTRAINT "program_weeks_label_len" CHECK ("program_weeks"."label" IS NULL OR char_length("program_weeks"."label") <= 60);--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_prescription_text_len" CHECK ("workout_exercises"."prescription_text" IS NULL OR char_length("workout_exercises"."prescription_text") <= 120);--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_unit_text_len" CHECK ("workout_exercises"."unit_text" IS NULL OR char_length("workout_exercises"."unit_text") <= 120);--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_equipment_len" CHECK ("workout_exercises"."equipment" IS NULL OR char_length("workout_exercises"."equipment") <= 80);--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_bar_kg_range" CHECK ("workout_exercises"."bar_kg" IS NULL OR ("workout_exercises"."bar_kg" > 0 AND "workout_exercises"."bar_kg" <= 100));--> statement-breakpoint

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
  v_exercise uuid;
  v_new_id uuid;
  v_new jsonb := '{}'::jsonb;
  v_new_list jsonb;
  phase jsonb;
  week jsonb;
  workout jsonb;
  section jsonb;
  line jsonb;
  item jsonb;
  v_index integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_plan IS NULL OR jsonb_typeof(p_plan) <> 'object' THEN
    RAISE EXCEPTION 'invalid plan' USING ERRCODE = '23514';
  END IF;
  IF pg_column_size(p_plan) > 600000 THEN
    RAISE EXCEPTION 'limit_reached: plan too large' USING ERRCODE = '23514';
  END IF;

  -- Private exercises the person chose to create in the preview. Before the program, in the same transaction
  v_new_list := coalesce(p_plan -> 'new_exercises', '[]'::jsonb);
  IF jsonb_typeof(v_new_list) <> 'array' THEN
    RAISE EXCEPTION 'invalid plan' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(v_new_list) > 200 THEN
    RAISE EXCEPTION 'limit_reached: too many new exercises' USING ERRCODE = '23514';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(v_new_list) LOOP
    IF coalesce(item ->> 'key', '') = '' OR v_new ? (item ->> 'key') THEN
      RAISE EXCEPTION 'invalid plan' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.exercises (slug, category, is_public, created_by)
    VALUES (item ->> 'slug', (item ->> 'category')::public.exercise_category, false, v_user)
    RETURNING id INTO v_new_id;
    INSERT INTO public.exercise_translations (exercise_id, locale, name)
    VALUES (v_new_id, 'es', item ->> 'name_es'),
           (v_new_id, 'en', coalesce(nullif(item ->> 'name_en', ''), item ->> 'name_es'));
    v_new := v_new || jsonb_build_object(item ->> 'key', v_new_id);
  END LOOP;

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
    INSERT INTO public.program_weeks (program_id, phase_id, week_number, notes, core_level, label, target_run_km)
    VALUES (v_program, CASE WHEN v_index IS NULL THEN NULL ELSE v_phases[v_index + 1] END,
            (week ->> 'week_number')::smallint, week ->> 'notes', (week ->> 'core_level')::smallint,
            week ->> 'label', (week ->> 'run_km')::numeric)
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
          v_exercise := coalesce((line ->> 'exercise_id')::uuid, (v_new ->> (line ->> 'new_exercise_key'))::uuid);
          IF v_exercise IS NULL THEN
            RAISE EXCEPTION 'invalid plan' USING ERRCODE = '23514';
          END IF;
          INSERT INTO public.workout_exercises
            (section_id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule,
             load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds,
             notes, prescription_text, unit_text, equipment, bar_kg)
          VALUES (v_section, v_exercise, (line ->> 'position')::smallint,
                  (line ->> 'sets')::smallint, (line ->> 'reps_min')::smallint, (line ->> 'reps_max')::smallint,
                  coalesce((line ->> 'measure')::public.prescription_measure, 'reps'),
                  coalesce((line ->> 'per_side')::boolean, false),
                  coalesce((line ->> 'load_rule')::public.load_rule, 'total'),
                  (line ->> 'load_type')::public.load_type, (line ->> 'percent_1rm')::numeric,
                  (line ->> 'fixed_kg')::numeric, (line ->> 'target_rpe')::numeric, (line ->> 'rest_seconds')::smallint,
                  line ->> 'notes', line ->> 'prescription_text', line ->> 'unit_text', line ->> 'equipment',
                  (line ->> 'bar_kg')::numeric);
        END LOOP;
      END LOOP;
    END LOOP;
  END LOOP;

  RETURN v_program;
END;
$$;--> statement-breakpoint

-- CREATE OR REPLACE keeps the grants, but they are stated again so this file does not depend on that (pattern of 0011 and 0021)
REVOKE ALL ON FUNCTION public.create_program(text, text, jsonb) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_program(text, text, jsonb) TO authenticated;
