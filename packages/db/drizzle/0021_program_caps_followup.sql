-- Follow up of the review of the program caps (PR 69, issue 70). Additive: nothing is dropped, no table or column changes,
-- only the body of one trigger function, two new trigger functions, new triggers and the body of create_program.
--
-- What it does:
--   1. A cap of 60 phases per program (one phase per week at most, the same ceiling as the weeks) and a cap of 3000
--      lines (workout_exercises) per program, on top of the per level caps of 0011: 20 programs per person, 60 weeks per
--      program, 14 sessions per week, 12 sections per session, 30 lines per section. The per level caps allow 302400 lines
--      in one program, which is not a program. 3000 covers 60 weeks x 5 sessions x 10 lines and is far above what
--      create_program can build (the 200000 byte plan limit stops near 1500 lines), so only direct writes feel it
--   2. The parent of a row can no longer change. The caps run on INSERT; an UPDATE of the foreign key moved a row
--      into another parent without any check, so a cap could be skipped by inserting under a free parent and moving.
--      The tables give UPDATE on every column, so removing the key columns from the grants would mean a REVOKE and a
--      grant per column on five tables that must be kept in step with every new column. A BEFORE UPDATE OF trigger that
--      refuses a changed parent is short, covers future columns and also closes the indirect bypass (moving a week or a
--      section carries all its lines to the new program). No screen and no function moves rows today. A future "move"
--      feature needs its own migration with the cap checks
--   3. The 20 programs cap counts EVERY program the person owns (user_id), whatever its origin, manual or coach. It
--      already did in 0011, this file only states it. A program a coach made for a client takes one of the 20 slots of
--      the client: the safe side for storage, because the cap protects the database and the person can always delete
--      a program. The price is that a coach can fill the slots of a client, accepted for the pilot, see docs/programs.md
--   4. A reached cap raises SQLSTATE 23514 with a message that starts with "limit_reached:". An out of range value
--      raises a plain CHECK violation, also 23514, without that prefix. The app tells them apart by the prefix. The
--      code stays 23514 on purpose so the app that is deployed before this change (which maps 23514 to "limit reached")
--      keeps showing a sensible message for caps, and nothing becomes a 5xx. The plan too large error of create_program
--      also carries the prefix
-- create_program keeps its signature, SECURITY INVOKER, empty search_path and its grants.
--
-- AUDIT BEFORE APPLYING (each query must return no row for the new caps not to refuse existing data; they only matter
-- for new rows, existing rows are never touched). On gym-dev there are no programs:
--
--   SELECT user_id, count(*) FROM public.programs GROUP BY 1 HAVING count(*) > 20;
--   SELECT program_id, count(*) FROM public.program_phases GROUP BY 1 HAVING count(*) > 60;
--   SELECT k.program_id, count(*) FROM public.workout_exercises e
--     JOIN public.workout_sections s ON s.id = e.section_id
--     JOIN public.workouts w ON w.id = s.workout_id
--     JOIN public.program_weeks k ON k.id = w.program_week_id GROUP BY 1 HAVING count(*) > 3000;
--
-- AUDIT AFTER APPLYING (11 rows: 6 cap triggers, one per level, and 5 keep_parent triggers):
--
--   SELECT c.relname, t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
--    WHERE NOT t.tgisinternal AND (t.tgname LIKE '%\_limit' OR t.tgname LIKE '%\_keep_parent') ORDER BY 1, 2;
--
-- Rollback (no data is involved, safe at any time):
--   DROP TRIGGER program_phases_limit ON public.program_phases;
--   DROP TRIGGER program_phases_keep_parent ON public.program_phases;
--   DROP TRIGGER program_weeks_keep_parent ON public.program_weeks;
--   DROP TRIGGER workouts_keep_parent ON public.workouts;
--   DROP TRIGGER workout_sections_keep_parent ON public.workout_sections;
--   DROP TRIGGER workout_exercises_keep_parent ON public.workout_exercises;
--   DROP FUNCTION app.keep_program_parent();
--   then CREATE OR REPLACE app.limit_program_rows() with the body of 0011 and public.create_program with the body of 0013.
-- Roll back the app together with the migration: the new app against a schema without 0021 would show "value out of
-- range" for a reached cap, because the old messages have no limit_reached: prefix.
--
-- Lock order: a line takes the lock of the lines of its program first and the lock of its section second, always in
-- that order, so two transactions on the same program cannot deadlock. The other levels take one lock each.
--
-- Known weak spot, accepted: the cap trigger is SECURITY DEFINER, so an authenticated person who inserts a line with the
-- id of a section that is not theirs gets 23514 when that section is full and 42501 (row level security) otherwise,
-- a weak oracle on whether a random uuid is a full section. It needs a guessed uuid and leaks nothing else. Same
-- pattern as 0011.
--
-- Compatibility: applied to gym-dev by the owner right BEFORE the PR that carries it is merged and deployed. The previous
-- app keeps working on the new schema: it calls create_program with the same signature and plans, the new caps are far
-- above what its templates build, and a cap still answers 23514, which it shows as "limit reached". It never updates
-- the parent of a row. The only visible difference is that an out of range value also answers 23514, as before.
--
-- New functions follow the rule of packages/db/README.md: REVOKE EXECUTE FROM PUBLIC, anon; the trigger functions need no
-- grant to authenticated, PostgreSQL does not check EXECUTE when a trigger fires.

CREATE OR REPLACE FUNCTION app.limit_program_rows() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  used integer;
  cap integer;
  v_program uuid;
BEGIN
  -- A line takes the lock of the lines of its program FIRST and the lock of its section second. Both are held to the end
  -- of the transaction, so a fixed order is what stops two transactions on the same program from deadlocking (one
  -- holding a section and waiting for the program lock, the other the reverse). It is safe to look the program up
  -- before locking because the parent of a row can no longer change (keep_program_parent below)
  IF TG_TABLE_NAME = 'workout_exercises' THEN
    SELECT k.program_id INTO v_program
    FROM public.workout_sections s
    JOIN public.workouts w ON w.id = s.workout_id
    JOIN public.program_weeks k ON k.id = w.program_week_id
    WHERE s.id = NEW.section_id;
    IF v_program IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('program_lines:' || v_program::text, 0));
    END IF;
  END IF;

  IF TG_TABLE_NAME = 'programs' THEN
    -- Counts every program of the person, whatever its origin (manual or made by a coach), see the header
    PERFORM pg_advisory_xact_lock(hashtextextended('programs:user:' || NEW.user_id::text, 0));
    SELECT count(*) INTO used FROM public.programs WHERE user_id = NEW.user_id;
    cap := 20;
  ELSIF TG_TABLE_NAME = 'program_phases' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('program_phases:' || NEW.program_id::text, 0));
    SELECT count(*) INTO used FROM public.program_phases WHERE program_id = NEW.program_id;
    cap := 60;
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
    RAISE EXCEPTION 'limit_reached: too many rows in %', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;

  -- Total of lines of the whole program, under the lock taken at the top
  IF TG_TABLE_NAME = 'workout_exercises' AND v_program IS NOT NULL THEN
    SELECT count(*) INTO used
    FROM public.workout_exercises e
    JOIN public.workout_sections s ON s.id = e.section_id
    JOIN public.workouts w ON w.id = s.workout_id
    JOIN public.program_weeks k ON k.id = w.program_week_id
    WHERE k.program_id = v_program;
    IF used >= 3000 THEN
      RAISE EXCEPTION 'limit_reached: too many lines in the program' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.limit_program_rows() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER program_phases_limit BEFORE INSERT ON public.program_phases FOR EACH ROW EXECUTE FUNCTION app.limit_program_rows();
--> statement-breakpoint

-- The parent of a row never changes, so a cap cannot be skipped by moving rows. Runs as the caller, reads nothing.
CREATE FUNCTION app.keep_program_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  moved boolean := false;
BEGIN
  -- One branch per table: a field the table does not have must not be named in an expression that runs for it
  IF TG_TABLE_NAME IN ('program_phases', 'program_weeks') THEN
    moved := NEW.program_id IS DISTINCT FROM OLD.program_id;
  ELSIF TG_TABLE_NAME = 'workouts' THEN
    moved := NEW.program_week_id IS DISTINCT FROM OLD.program_week_id;
  ELSIF TG_TABLE_NAME = 'workout_sections' THEN
    moved := NEW.workout_id IS DISTINCT FROM OLD.workout_id;
  ELSIF TG_TABLE_NAME = 'workout_exercises' THEN
    moved := NEW.section_id IS DISTINCT FROM OLD.section_id;
  END IF;
  IF moved THEN
    RAISE EXCEPTION 'a row of a program cannot move to another parent' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.keep_program_parent() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER program_phases_keep_parent BEFORE UPDATE OF program_id ON public.program_phases FOR EACH ROW EXECUTE FUNCTION app.keep_program_parent();
--> statement-breakpoint
CREATE TRIGGER program_weeks_keep_parent BEFORE UPDATE OF program_id ON public.program_weeks FOR EACH ROW EXECUTE FUNCTION app.keep_program_parent();
--> statement-breakpoint
CREATE TRIGGER workouts_keep_parent BEFORE UPDATE OF program_week_id ON public.workouts FOR EACH ROW EXECUTE FUNCTION app.keep_program_parent();
--> statement-breakpoint
CREATE TRIGGER workout_sections_keep_parent BEFORE UPDATE OF workout_id ON public.workout_sections FOR EACH ROW EXECUTE FUNCTION app.keep_program_parent();
--> statement-breakpoint
CREATE TRIGGER workout_exercises_keep_parent BEFORE UPDATE OF section_id ON public.workout_exercises FOR EACH ROW EXECUTE FUNCTION app.keep_program_parent();
--> statement-breakpoint

-- create_program is the body of 0013 with one change: a plan that is too large says "limit_reached:" (a limit), while a
-- plan that is not a json object stays "invalid plan" (a bad value). Same signature, SECURITY INVOKER, same grants.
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
  IF p_plan IS NULL OR jsonb_typeof(p_plan) <> 'object' THEN
    RAISE EXCEPTION 'invalid plan' USING ERRCODE = '23514';
  END IF;
  IF pg_column_size(p_plan) > 200000 THEN
    RAISE EXCEPTION 'limit_reached: plan too large' USING ERRCODE = '23514';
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.create_program(text, text, jsonb) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_program(text, text, jsonb) TO authenticated;
