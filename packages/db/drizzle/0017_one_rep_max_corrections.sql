-- Corrections of a saved one rep max, append only (issue 76).
--
-- By convention in the app, a wrong max is not edited or removed to fix it (the grants of the table still allow the
-- owner to update and delete their own rows). The fix is a NEW row with corrects_id pointing at the wrong one.
-- The wrong row stays in the history, marked as replaced, and only rows nobody corrects count as the current max.
--   1. one_rep_maxes.corrects_id: nullable, the row this one replaces
--   2. composite foreign key (corrects_id, user_id, exercise_id) -> (id, user_id, exercise_id): a correction must be
--      of the same person and the same exercise, so an id of another person never matches (it is the same error as a
--      missing id, nothing leaks). If the corrected row is deleted, only corrects_id becomes NULL
--   3. unique constraint on (corrects_id, user_id, exercise_id), also the index of the foreign key: a row is corrected
--      once, which also refuses correcting a row that is already replaced. Rows with no correction hold NULL and never collide
--   4. check corrects_id <> id, and a trigger that freezes corrects_id on update, so no cycle can be built afterwards
--   5. app.fill_log_prescription now skips replaced rows when it reads the 1RM of the day, same tie rule as before
--      (latest measured_on, then created_at, then id)
-- Deleting a correction makes the replaced row current again, on purpose: it is how a correction is undone.
-- Row level security does not change: the policies of 0001 already limit a person to their own rows, and the table
-- already has CHECK limits of ADR 0009 (value range, typed value pair). No function is needed, a correction is one
-- plain insert, atomic by itself.
--
-- AUDIT BEFORE APPLYING. The migration is additive. These queries only show data the new tie rule touches:
--
--   -- 1. Maxes of the same person, exercise and day (ordered now by created_at, then id). Rows come back only when two of them were saved in the same instant
--   SELECT user_id, exercise_id, measured_on, count(*) AS rows_that_day, count(DISTINCT created_at) AS distinct_instants
--   FROM public.one_rep_maxes GROUP BY 1, 2, 3 HAVING count(*) > count(DISTINCT created_at);
--
--   -- 2. After applying: nothing is replaced yet, and no row points to another person (must return 0 rows)
--   SELECT id FROM public.one_rep_maxes WHERE corrects_id IS NOT NULL;
--
-- Rollback (there is no reverse migration, run in this order):
--   -- first put back the 0016 version of app.fill_log_prescription, without the NOT EXISTS clause (copy it from 0016_set_snapshot_and_log_prescriptions.sql)
--   DROP TRIGGER one_rep_maxes_corrects_frozen ON public.one_rep_maxes;
--   DROP FUNCTION app.one_rep_max_corrects_frozen();
--   ALTER TABLE public.one_rep_maxes DROP CONSTRAINT one_rep_maxes_corrects_fk;
--   ALTER TABLE public.one_rep_maxes DROP CONSTRAINT one_rep_maxes_corrected_once;
--   ALTER TABLE public.one_rep_maxes DROP CONSTRAINT one_rep_maxes_not_self;
--   ALTER TABLE public.one_rep_maxes DROP CONSTRAINT one_rep_maxes_owner_exercise_key;
--   ALTER TABLE public.one_rep_maxes DROP COLUMN corrects_id;
-- The foreign key goes first and each drop is its own statement: the unique constraints are what it depends on.
-- Order matters: roll the APP back first, then the schema. The previous app keeps working on the new schema (it
-- never reads or writes corrects_id, it only sees every row as current). Rolling back loses which rows were
-- replaced: the wrong rows would count again, list them with the audit query 2 before dropping the column.
-- 0017 is applied to gym-dev by the owner right BEFORE the PR that needs it is merged and deployed.

ALTER TABLE "one_rep_maxes" ADD COLUMN "corrects_id" uuid;--> statement-breakpoint
ALTER TABLE "one_rep_maxes" ADD CONSTRAINT "one_rep_maxes_owner_exercise_key" UNIQUE("id","user_id","exercise_id");--> statement-breakpoint
ALTER TABLE "one_rep_maxes" ADD CONSTRAINT "one_rep_maxes_corrected_once" UNIQUE("corrects_id","user_id","exercise_id");--> statement-breakpoint
ALTER TABLE "one_rep_maxes" ADD CONSTRAINT "one_rep_maxes_not_self" CHECK ("one_rep_maxes"."corrects_id" IS NULL OR "one_rep_maxes"."corrects_id" <> "one_rep_maxes"."id");--> statement-breakpoint
ALTER TABLE "one_rep_maxes" ADD CONSTRAINT "one_rep_maxes_corrects_fk" FOREIGN KEY ("corrects_id", "user_id", "exercise_id") REFERENCES "public"."one_rep_maxes"("id", "user_id", "exercise_id") ON DELETE SET NULL ("corrects_id");--> statement-breakpoint

-- Which row a correction replaces never changes once it is saved. Without this, an update could point two rows at each
-- other and leave an exercise with no current max. SECURITY INVOKER, nothing is read.
CREATE FUNCTION app.one_rep_max_corrects_frozen() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF NEW.corrects_id IS DISTINCT FROM OLD.corrects_id AND NEW.corrects_id IS NOT NULL THEN
    RAISE EXCEPTION 'the row a correction replaces cannot be changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.one_rep_max_corrects_frozen() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER one_rep_maxes_corrects_frozen BEFORE UPDATE OF corrects_id ON public.one_rep_maxes
FOR EACH ROW EXECUTE FUNCTION app.one_rep_max_corrects_frozen();
--> statement-breakpoint

-- Same function as 0016 with one change: a replaced row (one a correction points at) is never the 1RM of the day.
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
         e.percent_1rm, e.fixed_kg, e.target_rpe, e.position AS line_position, s.position AS section_position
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
$$;
