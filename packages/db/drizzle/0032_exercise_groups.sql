-- Groups of exercises done back to back: biseries, triseries and circuits (issue 146, phase 1, ADR 0022). ADDITIVE: eight
-- nullable columns, eleven CHECK constraints, one deferred constraint trigger and the bodies of two functions. Nothing is
-- dropped, renamed or rewritten, and no existing row is read or changed.
--
-- The model, in one paragraph. A group lives on the lines of workout_exercises, no new table. Four nullable columns say which
-- group a line is in: group_label (one letter A to Z, names the group inside its section), group_position (1 to 10, the number
-- of the line inside the group: A1, A2), group_rounds (1 to 100, the sets the group shares) and group_rest_seconds (0 to 7200,
-- the ONE rest after finishing a round). Rounds and rest are repeated on every line of the group. Row CHECKs say that the four
-- come together, their ranges, that the sets of a line equal the rounds, and that a grouped line has no rest of its own. A
-- deferred constraint trigger checks the rest at COMMIT, because it concerns several rows: a group has at least two lines,
-- positions are 1..n in the order of the lines, rounds and rest are equal on all of them, and the lines are consecutive
-- inside the section (no line of another group or of none between them). The label (biserie, triserie, circuit) is NOT
-- stored: it is derived from the number of lines.
--
-- What it adds:
--   1. workout_exercises.group_label (char 1), group_position, group_rounds, group_rest_seconds (smallint), all optional.
--   2. The same four columns, optional, on workout_log_prescriptions (the copy saved when a workout is finished, 0016).
--      app.fill_log_prescription() copies them from the line, like every other value. The browser still names the line
--      and nothing else (the INSERT grant is (workout_log_id, workout_exercise_id)), so nobody can write them by hand.
--      The copy has no cross row check: it is a frozen snapshot made by the trigger from a line that was valid.
--   3. app.check_exercise_group(), a trigger function, and the constraint trigger workout_exercises_group_check (DEFERRABLE
--      INITIALLY DEFERRED, AFTER INSERT or UPDATE OF position and the group columns, NOT after DELETE: a delete can come from
--      a cascade (deleting an exercise or an account) and erasure must never be blocked by a group rule. A delete that leaves
--      a group broken is caught by the next INSERT or UPDATE in that section, so the screens must renumber the positions of
--      the group in the same transaction as the delete of a line, and delete a whole group in one statement. It is SECURITY INVOKER with an
--      empty search_path: whoever may write a line may read the lines of its section (same policy), so it needs no more power.
--      It takes an advisory lock per section before reading, so two transactions that edit the same group cannot both pass on
--      a stale view. Errors are SQLSTATE 23514 with the message prefix invalid_group: (a limit uses limit_reached: as always).
--      Deferred on purpose: a group is built one line at a time (create_program inserts line by line), and a statement that
--      edits both lines of a group at once must be allowed. Consequence for the app: write the lines of a group in ONE
--      statement or ONE transaction, a request that leaves a group with one line fails at commit.
--   4. create_program keeps its signature (p_name text, p_goal text, p_plan jsonb), SECURITY INVOKER, empty search_path and
--      its grants. It now also reads, all optional, per line: group_label, group_position, group_rounds, group_rest_seconds.
--      It checks their shape first and answers with a clear message: invalid_group: (a bad label, a missing position or
--      rounds, group fields without a label) or limit_reached: a group has at most 10 lines. A plan without the new keys
--      builds exactly the same program as before (the old app keeps working).
--   export_my_data is NOT changed: it builds the rows of workout_exercises and workout_log_prescriptions with to_jsonb(row),
--   so the new columns are in the export by themselves (a test proves it).
--
-- AUDIT BEFORE APPLYING (nothing to fix: no existing row has the columns, they are new):
--   SELECT count(*) FROM public.workout_exercises; -- only to know the size of the table that gets six constraints
--
-- AUDIT AFTER APPLYING (counts and flags only):
--   SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'
--    AND table_name IN ('workout_exercises', 'workout_log_prescriptions')
--    AND column_name IN ('group_label', 'group_position', 'group_rounds', 'group_rest_seconds') ORDER BY 1, 2; -- 8 rows
--   SELECT conrelid::regclass, conname FROM pg_constraint WHERE conname LIKE '%\_group\_%' AND contype = 'c' ORDER BY 1, 2; -- 11 CHECKs (the trigger has a row of type t)
--   SELECT tgname, tgdeferrable, tginitdeferred FROM pg_trigger WHERE tgname = 'workout_exercises_group_check'; -- true, true
--   SELECT p.oid::regprocedure, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--     FROM pg_proc p WHERE p.oid IN ('app.check_exercise_group()'::regprocedure, 'app.fill_log_prescription()'::regprocedure); -- false, {search_path=""}, false, false
--   SELECT p.oid::regprocedure, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--     FROM pg_proc p WHERE p.oid = 'public.create_program(text, text, jsonb)'::regprocedure; -- false, {search_path=""}, false, true
--   SELECT count(*) FROM public.workout_exercises WHERE group_label IS NOT NULL; -- 0 right after
--   SELECT count(*) FROM public.workout_log_prescriptions WHERE group_label IS NOT NULL; -- 0 right after and always for old rows
--   -- Row level security is untouched: the policies of both tables are the same list as before
--   SELECT tablename, count(*) FROM pg_policies WHERE tablename IN ('workout_exercises', 'workout_log_prescriptions') GROUP BY 1;
--
-- REHEARSAL ON QAE (beyond the audit): import a routine with groups and time it; finish a workout that has a group; delete an
-- auth user from the dashboard that owns a line inside a group (erasure must go through); two concurrent transactions on one
-- section (the advisory lock cannot be tested in PGlite). On a big table, ADD CONSTRAINT should be NOT VALID then VALIDATE.
--
-- NO BACKFILL on purpose. The lines that today join exercises with a plus sign ("Easy row + band pull apart") stay text lines
-- until a person splits them. Old finished workouts stay without a group, which is honest: they were not groups then.
--
-- ROLLBACK (the columns hold only group data, nothing else reads them). Roll the app back first, the new app selects them:
--   DROP TRIGGER workout_exercises_group_check ON public.workout_exercises;
--   DROP FUNCTION app.check_exercise_group();
--   CREATE OR REPLACE public.create_program with the body of 0027 and app.fill_log_prescription() with the body of 0029, then
--   ALTER TABLE public.workout_exercises DROP COLUMN group_label, DROP COLUMN group_position, DROP COLUMN group_rounds, DROP COLUMN group_rest_seconds;
--   ALTER TABLE public.workout_log_prescriptions DROP COLUMN group_label, DROP COLUMN group_position, DROP COLUMN group_rounds, DROP COLUMN group_rest_seconds;
--   (the constraints go with their columns). A grouped line loses its group and becomes a plain line; its rest is lost, so
--   take a copy first if there are groups: SELECT id, group_label, group_position, group_rounds, group_rest_seconds FROM public.workout_exercises WHERE group_label IS NOT NULL;
--
-- COMPATIBILITY: apply the migration first, then deploy the app. The previous app never selects, writes or sends the new
-- columns and keys (it asks for its fixed list of columns and calls create_program and finish_workout as before), so it
-- works on the new schema. The new app against the old schema fails: the old create_program ignores the group keys, so a
-- grouped line would be written as a plain one and lose its rest silently. Apply 0032 first.

ALTER TABLE "workout_exercises" ADD COLUMN "group_label" char(1);--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD COLUMN "group_position" smallint;--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD COLUMN "group_rounds" smallint;--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD COLUMN "group_rest_seconds" smallint;--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD COLUMN "group_label" char(1);--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD COLUMN "group_position" smallint;--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD COLUMN "group_rounds" smallint;--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD COLUMN "group_rest_seconds" smallint;--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_group_together" CHECK (("workout_exercises"."group_label" IS NULL) = ("workout_exercises"."group_position" IS NULL) AND ("workout_exercises"."group_label" IS NULL) = ("workout_exercises"."group_rounds" IS NULL) AND ("workout_exercises"."group_label" IS NOT NULL OR "workout_exercises"."group_rest_seconds" IS NULL));--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_group_label_letter" CHECK ("workout_exercises"."group_label" IS NULL OR "workout_exercises"."group_label" ~ '^[A-Z]$');--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_group_position_range" CHECK ("workout_exercises"."group_position" IS NULL OR "workout_exercises"."group_position" BETWEEN 1 AND 10);--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_group_rounds_range" CHECK ("workout_exercises"."group_rounds" IS NULL OR "workout_exercises"."group_rounds" BETWEEN 1 AND 100);--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_group_rest_range" CHECK ("workout_exercises"."group_rest_seconds" IS NULL OR "workout_exercises"."group_rest_seconds" BETWEEN 0 AND 7200);--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_group_sets_match" CHECK ("workout_exercises"."group_label" IS NULL OR (("workout_exercises"."sets" IS NULL OR "workout_exercises"."sets" = "workout_exercises"."group_rounds") AND "workout_exercises"."rest_seconds" IS NULL));--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_group_together" CHECK (("workout_log_prescriptions"."group_label" IS NULL) = ("workout_log_prescriptions"."group_position" IS NULL) AND ("workout_log_prescriptions"."group_label" IS NULL) = ("workout_log_prescriptions"."group_rounds" IS NULL) AND ("workout_log_prescriptions"."group_label" IS NOT NULL OR "workout_log_prescriptions"."group_rest_seconds" IS NULL));--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_group_label_letter" CHECK ("workout_log_prescriptions"."group_label" IS NULL OR "workout_log_prescriptions"."group_label" ~ '^[A-Z]$');--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_group_position_range" CHECK ("workout_log_prescriptions"."group_position" IS NULL OR "workout_log_prescriptions"."group_position" BETWEEN 1 AND 10);--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_group_rounds_range" CHECK ("workout_log_prescriptions"."group_rounds" IS NULL OR "workout_log_prescriptions"."group_rounds" BETWEEN 1 AND 100);--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_group_rest_range" CHECK ("workout_log_prescriptions"."group_rest_seconds" IS NULL OR "workout_log_prescriptions"."group_rest_seconds" BETWEEN 0 AND 7200);--> statement-breakpoint

-- The rules that concern several lines of a group, checked at COMMIT for every section a statement touched. Reads with the
-- rights of the caller (the policies of workout_exercises already let a writer read the lines of the section).
CREATE FUNCTION app.check_exercise_group() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_sections uuid[];
  v_section uuid;
  g record;
BEGIN
  -- INSERT and UPDATE only: the trigger is not fired by DELETE (see the header). OLD does not exist on INSERT
  IF TG_OP = 'INSERT' THEN
    v_sections := ARRAY[NEW.section_id];
  ELSE
    v_sections := ARRAY[NEW.section_id, OLD.section_id];
  END IF;

  FOR v_section IN SELECT DISTINCT s FROM unnest(v_sections) AS s LOOP
    -- Two transactions editing the same section take turns, so neither validates a view the other is about to change.
    -- The lock is held to the end of the transaction and the lines are read after getting it (new snapshot per statement)
    PERFORM pg_advisory_xact_lock(hashtextextended('exercise_group:' || v_section::text, 0));

    FOR g IN
      SELECT e.group_label AS label,
             count(*) AS lines,
             count(DISTINCT e.group_position) AS distinct_positions,
             min(e.group_position) AS first_position,
             max(e.group_position) AS last_position,
             count(DISTINCT e.group_rounds) AS distinct_rounds,
             count(DISTINCT coalesce(e.group_rest_seconds, -1)) AS distinct_rests,
             count(DISTINCT e.position) AS distinct_line_positions,
             min(e.position) AS first_line,
             max(e.position) AS last_line
      FROM public.workout_exercises e
      WHERE e.section_id = v_section AND e.group_label IS NOT NULL
      GROUP BY e.group_label
    LOOP
      IF g.lines < 2 THEN
        RAISE EXCEPTION 'invalid_group: group % needs at least two lines', g.label USING ERRCODE = '23514';
      END IF;
      IF g.distinct_positions <> g.lines OR g.first_position <> 1 OR g.last_position <> g.lines THEN
        RAISE EXCEPTION 'invalid_group: the positions of group % must be 1 to % with no gap or repeat', g.label, g.lines USING ERRCODE = '23514';
      END IF;
      IF g.distinct_rounds <> 1 OR g.distinct_rests <> 1 THEN
        RAISE EXCEPTION 'invalid_group: every line of group % must have the same rounds and the same rest', g.label USING ERRCODE = '23514';
      END IF;
      IF g.distinct_line_positions <> g.lines THEN
        RAISE EXCEPTION 'invalid_group: two lines of group % share a position in the section', g.label USING ERRCODE = '23514';
      END IF;
      -- Consecutive: no line of the section that is not in this group sits between the first and the last line of the group
      IF EXISTS (
        SELECT 1 FROM public.workout_exercises o
        WHERE o.section_id = v_section AND o.position BETWEEN g.first_line AND g.last_line
          AND o.group_label IS DISTINCT FROM g.label
      ) THEN
        RAISE EXCEPTION 'invalid_group: the lines of group % must be consecutive in the section', g.label USING ERRCODE = '23514';
      END IF;
      -- The number inside the group follows the order of the lines (A1 before A2)
      IF EXISTS (
        SELECT 1 FROM (
          SELECT e.group_position AS number, row_number() OVER (ORDER BY e.position) AS place
          FROM public.workout_exercises e WHERE e.section_id = v_section AND e.group_label = g.label
        ) ordered WHERE ordered.number <> ordered.place
      ) THEN
        RAISE EXCEPTION 'invalid_group: the numbers of group % must follow the order of its lines', g.label USING ERRCODE = '23514';
      END IF;
    END LOOP;
  END LOOP;
  RETURN NULL;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION app.check_exercise_group() FROM PUBLIC, anon, authenticated;--> statement-breakpoint

CREATE CONSTRAINT TRIGGER workout_exercises_group_check
AFTER INSERT OR UPDATE OF position, group_label, group_position, group_rounds, group_rest_seconds ON public.workout_exercises
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.check_exercise_group();--> statement-breakpoint

-- create_program is the body of 0027 with one change: each line may carry group_label, group_position, group_rounds and
-- group_rest_seconds. Same signature, SECURITY INVOKER, empty search_path and the same grants. Everything else is as it was.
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

          -- Group fields: a clear message for the shape of the values. What concerns several lines (at least two, the
          -- numbers, equal rounds and rest, consecutive) is checked by workout_exercises_group_check at commit
          IF line ->> 'group_label' IS NOT NULL THEN
            IF line ->> 'group_label' !~ '^[A-Z]$' THEN
              RAISE EXCEPTION 'invalid_group: the label of a group is one letter from A to Z' USING ERRCODE = '23514';
            END IF;
            IF line ->> 'group_position' IS NULL OR line ->> 'group_rounds' IS NULL THEN
              RAISE EXCEPTION 'invalid_group: a line of a group needs group_position and group_rounds' USING ERRCODE = '23514';
            END IF;
            -- At most 4 digits, so the cast to integer and to smallint cannot overflow with a raw error
            IF line ->> 'group_position' !~ '^[0-9]{1,4}$' OR line ->> 'group_rounds' !~ '^[0-9]{1,4}$'
               OR coalesce(line ->> 'group_rest_seconds', '0') !~ '^[0-9]{1,4}$' THEN
              RAISE EXCEPTION 'invalid_group: position, rounds and rest of a group are whole numbers up to 4 digits' USING ERRCODE = '23514';
            END IF;
            IF (line ->> 'group_position')::integer > 10 THEN
              RAISE EXCEPTION 'limit_reached: a group has at most 10 lines' USING ERRCODE = '23514';
            END IF;
            IF (line ->> 'group_position')::integer < 1 OR (line ->> 'group_rounds')::integer NOT BETWEEN 1 AND 100
               OR coalesce((line ->> 'group_rest_seconds')::integer, 0) > 7200 THEN
              RAISE EXCEPTION 'invalid_group: position is 1 to 10, rounds 1 to 100 and rest 0 to 7200 seconds' USING ERRCODE = '23514';
            END IF;
          ELSIF line ->> 'group_position' IS NOT NULL OR line ->> 'group_rounds' IS NOT NULL OR line ->> 'group_rest_seconds' IS NOT NULL THEN
            RAISE EXCEPTION 'invalid_group: group_position, group_rounds and group_rest_seconds need a group_label' USING ERRCODE = '23514';
          END IF;

          INSERT INTO public.workout_exercises
            (section_id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule,
             load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds,
             notes, prescription_text, unit_text, equipment, bar_kg,
             group_label, group_position, group_rounds, group_rest_seconds)
          VALUES (v_section, v_exercise, (line ->> 'position')::smallint,
                  (line ->> 'sets')::smallint, (line ->> 'reps_min')::smallint, (line ->> 'reps_max')::smallint,
                  coalesce((line ->> 'measure')::public.prescription_measure, 'reps'),
                  coalesce((line ->> 'per_side')::boolean, false),
                  coalesce((line ->> 'load_rule')::public.load_rule, 'total'),
                  (line ->> 'load_type')::public.load_type, (line ->> 'percent_1rm')::numeric,
                  (line ->> 'fixed_kg')::numeric, (line ->> 'target_rpe')::numeric, (line ->> 'rest_seconds')::smallint,
                  line ->> 'notes', line ->> 'prescription_text', line ->> 'unit_text', line ->> 'equipment',
                  (line ->> 'bar_kg')::numeric,
                  line ->> 'group_label', (line ->> 'group_position')::smallint, (line ->> 'group_rounds')::smallint,
                  (line ->> 'group_rest_seconds')::smallint);
        END LOOP;
      END LOOP;
    END LOOP;
  END LOOP;

  RETURN v_program;
END;
$$;--> statement-breakpoint

-- CREATE OR REPLACE keeps the grants, but they are stated again so this file does not depend on that (pattern of 0011, 0021 and 0027)
REVOKE ALL ON FUNCTION public.create_program(text, text, jsonb) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_program(text, text, jsonb) TO authenticated;--> statement-breakpoint

-- Same function as 0029 with one change: the four group columns of the line are read and copied. Same checks, same load rules,
-- same 1RM rule, same SECURITY INVOKER, empty search_path and grants (a trigger function, closed to everybody).
CREATE OR REPLACE FUNCTION app.fill_log_prescription() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_log record;
  v_line record;
  v_unit public.weight_unit;
  v_max numeric;
BEGIN
  SELECT l.user_id, l.workout_id, l.performed_on INTO v_log FROM public.workout_logs l WHERE l.id = NEW.workout_log_id;
  IF NOT FOUND OR v_log.workout_id IS NULL THEN
    RAISE EXCEPTION 'the workout has no planned session' USING ERRCODE = '23514';
  END IF;

  SELECT e.id, e.exercise_id, e.sets, e.reps_min, e.reps_max, e.measure, e.per_side, e.load_rule, e.load_type,
         e.percent_1rm, e.fixed_kg, e.target_rpe, e.prescription_text, e.unit_text, e.equipment, e.bar_kg,
         e.group_label, e.group_position, e.group_rounds, e.group_rest_seconds,
         e.position AS line_position, s.position AS section_position
  INTO v_line
  FROM public.workout_exercises e
  JOIN public.workout_sections s ON s.id = e.section_id
  WHERE e.id = NEW.workout_exercise_id AND s.workout_id = v_log.workout_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the line is not part of the session of this workout' USING ERRCODE = '23514';
  END IF;

  SELECT count(*) + 1 INTO NEW.line_order
  FROM public.workout_exercises e2
  JOIN public.workout_sections s2 ON s2.id = e2.section_id
  WHERE s2.workout_id = v_log.workout_id
    AND (s2.position, e2.position, e2.id) < (v_line.section_position, v_line.line_position, v_line.id);

  NEW.exercise_id := v_line.exercise_id;
  NEW.sets := v_line.sets;
  NEW.reps_min := v_line.reps_min;
  NEW.reps_max := v_line.reps_max;
  NEW.measure := v_line.measure;
  NEW.per_side := v_line.per_side;
  NEW.load_rule := v_line.load_rule;
  NEW.load_type := v_line.load_type;
  NEW.percent_1rm := v_line.percent_1rm;
  NEW.fixed_kg := v_line.fixed_kg;
  NEW.target_rpe := v_line.target_rpe;
  NEW.prescription_text := v_line.prescription_text;
  NEW.unit_text := v_line.unit_text;
  NEW.equipment := v_line.equipment;
  NEW.bar_kg := v_line.bar_kg;
  NEW.group_label := v_line.group_label;
  NEW.group_position := v_line.group_position;
  NEW.group_rounds := v_line.group_rounds;
  NEW.group_rest_seconds := v_line.group_rest_seconds;
  NEW.one_rep_max_kg := NULL;
  NEW.prescribed_load_kg := NULL;
  NEW.created_at := now();

  IF v_line.load_type = 'fixed_kg' THEN
    NEW.prescribed_load_kg := v_line.fixed_kg;
  ELSIF v_line.load_type = 'percent_1rm' THEN
    SELECT m.value_kg INTO v_max
    FROM public.one_rep_maxes m
    WHERE m.user_id = v_log.user_id AND m.exercise_id = v_line.exercise_id AND m.measured_on <= v_log.performed_on
      AND NOT EXISTS (SELECT 1 FROM public.one_rep_maxes c WHERE c.corrects_id = m.id)
    ORDER BY m.measured_on DESC, m.created_at DESC, m.id DESC
    LIMIT 1;
    IF v_max IS NOT NULL AND v_max > 0 THEN
      NEW.one_rep_max_kg := v_max;
      SELECT p.weight_unit INTO v_unit FROM public.profiles p WHERE p.id = v_log.user_id;
      NEW.prescribed_load_kg := app.percent_load_kg(v_max, v_line.percent_1rm, coalesce(v_unit, 'kg'));
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION app.fill_log_prescription() FROM PUBLIC, anon, authenticated;
