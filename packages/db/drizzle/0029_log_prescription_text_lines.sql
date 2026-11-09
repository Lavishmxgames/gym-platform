-- Keep the free text prescription in the copy saved when a workout is finished (issue 142). ADDITIVE: four nullable columns,
-- four CHECK constraints and the body of the trigger function that fills the copy. Nothing is dropped, renamed or rewritten, and
-- no existing row is read or changed.
--
-- The problem: migration 0027 added prescription_text, unit_text, equipment and bar_kg to workout_exercises (a line that is not
-- "sets of reps", such as "10 min easy bike"). The copy in workout_log_prescriptions (0016) was not given them, so in a
-- finished workout such a line showed no prescription.
--
-- What it adds:
--   1. workout_log_prescriptions.prescription_text (120), unit_text (120), equipment (80) and bar_kg (numeric 5,2, above 0 up
--      to 100), the same types and limits as the line they come from (0027). All optional. Rows saved before stay NULL in
--      the four, which is what they were when they were finished, and the app shows them as it always did.
--   2. app.fill_log_prescription() (the BEFORE INSERT trigger of workout_log_prescriptions that fills every value of the copy
--      from the line, whatever the caller sent) now also reads the four columns of the line and copies them. Same body as 0017
--      otherwise: same checks, same load rules, same 1RM rule. public.finish_workout(uuid) is NOT changed, it only inserts the
--      ids of the lines and the trigger does the copy, so its signature, its 55000/55006 contract and its grants stay as they are.
--   The browser still names the line and nothing else: the INSERT grant of the table is (workout_log_id, workout_exercise_id),
--   so a person cannot write the four columns by hand. The prescription stays apart from what was performed (set_logs).
--
-- The function keeps SECURITY INVOKER, an empty search_path, schema qualified names and the grants of 0016: it is a trigger
-- function, so EXECUTE is revoked from PUBLIC, anon and authenticated (function-grants.test.ts requires that no trigger function
-- is open to authenticated, and a trigger runs without that privilege). CREATE OR REPLACE keeps the grants, the REVOKE is
-- repeated so the file does not depend on that (pattern of 0018 and 0027).
--
-- AUDIT AFTER APPLYING (counts and flags only):
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'workout_log_prescriptions'
--      AND column_name IN ('prescription_text', 'unit_text', 'equipment', 'bar_kg'); -- 4 rows
--   SELECT p.oid::regprocedure, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--     FROM pg_proc p WHERE p.oid = 'app.fill_log_prescription()'::regprocedure; -- false, {search_path=""}, false, false
--   SELECT count(*) AS finished_rows_with_text FROM public.workout_log_prescriptions
--    WHERE prescription_text IS NOT NULL OR unit_text IS NOT NULL OR equipment IS NOT NULL OR bar_kg IS NOT NULL; -- 0 right after
--   -- Old copies of lines that DO have free text now (they cannot be recovered by this migration, see below):
--   SELECT count(*) FROM public.workout_log_prescriptions lp JOIN public.workout_exercises e ON e.id = lp.workout_exercise_id
--    WHERE e.prescription_text IS NOT NULL OR e.unit_text IS NOT NULL;
--
-- NO BACKFILL on purpose. The copy exists so history does not change when the program is edited, and the line may have been edited since
-- the workout ended. Filling old rows from the live line would write today's text as if it were the prescription of that day.
-- Old rows stay NULL, which is honest ("not saved then"). The count above tells how many finished workouts are in that case.
--
-- ROLLBACK (the four columns hold only copied text, nothing else reads them). Roll the app back first, the new app selects them:
--   CREATE OR REPLACE app.fill_log_prescription() with the body of 0017, then
--   ALTER TABLE public.workout_log_prescriptions DROP COLUMN prescription_text, DROP COLUMN unit_text, DROP COLUMN equipment, DROP COLUMN bar_kg;
--   (the constraints go with their columns).
--
-- COMPATIBILITY: apply the migration first, then deploy the app. The previous app never selects the four columns (it asks for
-- its fixed list), never writes them and calls finish_workout the same way, so it works on the new schema. The new app against
-- the old schema fails to open a finished workout (the select names columns that do not exist), so apply 0029 first.

ALTER TABLE "workout_log_prescriptions" ADD COLUMN "prescription_text" text;--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD COLUMN "unit_text" text;--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD COLUMN "equipment" text;--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD COLUMN "bar_kg" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_prescription_text_len" CHECK ("workout_log_prescriptions"."prescription_text" IS NULL OR char_length("workout_log_prescriptions"."prescription_text") <= 120);--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_unit_text_len" CHECK ("workout_log_prescriptions"."unit_text" IS NULL OR char_length("workout_log_prescriptions"."unit_text") <= 120);--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_equipment_len" CHECK ("workout_log_prescriptions"."equipment" IS NULL OR char_length("workout_log_prescriptions"."equipment") <= 80);--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_bar_kg_range" CHECK ("workout_log_prescriptions"."bar_kg" IS NULL OR ("workout_log_prescriptions"."bar_kg" > 0 AND "workout_log_prescriptions"."bar_kg" <= 100));--> statement-breakpoint

-- Same function as 0017 with one change: the four columns of the line are read and copied.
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
