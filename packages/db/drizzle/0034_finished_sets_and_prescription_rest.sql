-- Finished workouts stay read only, and the prescription copy keeps the rest of the line (issues 181, 182 and 158, ADR 0014 and ADR 0024).
--
-- WHY.
--   * 181: the history is read only (issue 152) but the database still let the owner DELETE a set of a FINISHED workout, and a finished
--     workout itself (policy workout_logs_delete of 0001 is only user_id = auth.uid()). The app hid the button, a direct API call still worked.
--   * 182: workout_log_prescriptions does not keep the rest of the line, so the finished detail cannot show it in the Prescribed box.
--   * 158: the discard of an open log had a test with a mocked client only. With the policy below, a test against the real policies proves it.
--
-- WHAT. One column, one constraint, one policy change, one trigger function with two triggers, and one function replaced. No row is read or changed by the migration.
--
--   1. A set of a finished workout cannot be DELETED, MOVED OUT of it, or MOVED INTO it. Two triggers on public.set_logs call ONE function,
--      app.refuse_finished_set_delete: BEFORE DELETE (set_logs_no_delete_finished) and BEFORE UPDATE OF workout_log_id
--      (set_logs_no_move_finished). The move matters: set_logs_write and set_logs_line_update let the owner change workout_log_id, so
--      without it UPDATE set_logs SET workout_log_id = <own open log> would take a set out of the history. An update that does not change
--      workout_log_id is not touched (freezing reps and load of a finished log is OUT of scope, see ADR 0024).
--      The function locks the log rows it reads with FOR SHARE (ordered by id, so two moves cannot deadlock): finish_workout updates the
--      log and waits for it, so a delete or move that read the log as open cannot run side by side with the finish. The lock is on the
--      log of the owner, which the owner may lock (SELECT and UPDATE policies), and never taken in a cascade (the log row is gone).
--      SECURITY INVOKER, search_path = '', trigger function closed to PUBLIC, anon and authenticated like app.no_reopen_log.
--      It raises 55000 with the fixed prefix "set_of_finished_workout" (the app maps the prefix). The policy set_logs_write still decides
--      WHO may delete (the owner), the trigger decides WHEN (only while the workout is open). A row the policy hides never reaches it.
--      WHAT STAYS WORKING: deleting a set of an OPEN workout, discarding an OPEN workout (the sets go by ON DELETE CASCADE) and erasing an
--      account (public.erase_my_account deletes auth.users, the trigger app.erase_user_data deletes the logs, finished ones too). In those
--      cascades the workout log row is already gone when the foreign key deletes the sets, so the trigger finds no finished log and lets
--      them go. A cascade never UPDATEs workout_log_id. Only a delete or move of a set whose workout still exists and has ended_at is refused.
--      KNOWN LIMIT, plainly: an INSERT of a NEW set into a finished workout is NOT refused by the database (only the app refuses it).
--      Adding is not losing history, and it is tracked in a follow up issue. A single finished workout cannot be deleted from the app
--      either (decision of the owner for the pilot): a delete on request is a whole account erasure, or an operator action as the owner
--      of the database.
--   2. workout_logs_delete is tightened (ALTER POLICY): the owner may delete only an OPEN log (user_id = auth.uid() AND ended_at IS NULL).
--      A finished log is history, and its sets and its saved prescription go with it by cascade, so it must not be deletable through the API.
--      The policy hides the row: a delete of a finished log changes 0 rows and raises no error, the same answer as a log of somebody else.
--      The account erasure runs inside a SECURITY DEFINER function owned by the migrating role and is not subject to the policy.
--   3. workout_log_prescriptions.rest_seconds smallint NULL, CHECK 0 to 7200 (the range of workout_exercises.rest_seconds and of the group rest).
--      Filled only by app.fill_log_prescription from the line. There is NO grant to write it: INSERT stays granted on
--      (workout_log_id, workout_exercise_id) only, and there is no UPDATE. Copies saved before stay NULL, nothing is backfilled (ADR 0017).
--   4. app.fill_log_prescription() is REPLACED (CREATE OR REPLACE): the body of 0033 with ONE addition, rest_seconds read from the line and copied.
--      Every check, the FOR KEY SHARE on the exercise and the second read of the line, the group columns, the load rules, SECURITY INVOKER,
--      the empty search_path and the REVOKE are the same as 0033.
--
-- COMPATIBILITY and ORDER. Additive for the data. The previous app keeps working on the new schema (a delete of a set of an open workout
-- works, a finished one is refused and it shows its generic "could not be removed" message). The new app needs the migration: it reads
-- rest_seconds from the copy. Order: apply the migration first, then deploy the app. Rollback: the app first, then the schema.
--
-- AUDIT BEFORE APPLYING (counts only, no personal data). Rehearse on QAE:
--   -- A. Sets that live in finished workouts: after the migration none of them can be deleted through the API (informational)
--   SELECT count(*) AS sets_in_finished_workouts FROM public.set_logs s JOIN public.workout_logs l ON l.id = s.workout_log_id WHERE l.ended_at IS NOT NULL;
--   -- B. Finished and open workouts: the owner could delete the finished ones before, only the open ones after
--   SELECT count(*) FILTER (WHERE ended_at IS NOT NULL) AS finished, count(*) FILTER (WHERE ended_at IS NULL) AS open FROM public.workout_logs;
--   -- C. The column does not exist yet (expected 0 rows) and the delete policy is the old one
--   SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'workout_log_prescriptions' AND column_name = 'rest_seconds';
--   SELECT policyname, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'workout_logs' AND cmd = 'DELETE';
--   -- D. Copies that will stay without a rest (all of them, they are not backfilled)
--   SELECT count(*) AS copies_without_rest FROM public.workout_log_prescriptions;
--
-- AUDIT AFTER APPLYING (flags only):
--   -- 1. The column: smallint, nullable, no copy with a value yet (older copies stay null), and the range check exists
--   SELECT data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'workout_log_prescriptions' AND column_name = 'rest_seconds'; -- smallint, YES
--   SELECT count(rest_seconds) AS copies_with_rest FROM public.workout_log_prescriptions; -- 0 right after applying
--   SELECT conname FROM pg_constraint WHERE conrelid = 'public.workout_log_prescriptions'::regclass AND conname = 'workout_log_prescriptions_rest_range'; -- 1 row
--   -- 2. Nobody can write the new column and there is still no UPDATE on the copy (expected: false, false, false)
--   SELECT has_column_privilege('authenticated', 'public.workout_log_prescriptions', 'rest_seconds', 'INSERT') AS can_insert,
--          has_column_privilege('authenticated', 'public.workout_log_prescriptions', 'rest_seconds', 'UPDATE') AS can_update,
--          has_table_privilege('authenticated', 'public.workout_log_prescriptions', 'UPDATE') AS can_update_table;
--   -- 3. The new policy and the two triggers (expected: O for both)
--   SELECT policyname, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'workout_logs' AND cmd = 'DELETE'; -- user_id = auth.uid() AND ended_at IS NULL
--   SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'public.set_logs'::regclass AND tgname IN ('set_logs_no_delete_finished', 'set_logs_no_move_finished') ORDER BY 1; -- O, O (enabled)
--   -- 4. The two functions: invoker, empty search_path, closed to everybody (expected for both: false, {search_path=""}, false, false, false)
--   SELECT p.oid::regprocedure AS fn, p.prosecdef AS definer, p.proconfig,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.oid IN ('app.refuse_finished_set_delete()'::regprocedure, 'app.fill_log_prescription()'::regprocedure);
--   -- 5. After a rehearsal with a synthetic person on QAE: a workout finished AFTER the migration has the rest of its lines
--   SELECT count(*) FILTER (WHERE p.rest_seconds IS NOT NULL) AS with_rest, count(*) AS total
--   FROM public.workout_log_prescriptions p JOIN public.workout_logs l ON l.id = p.workout_log_id WHERE l.ended_at > now() - interval '1 hour';
--
-- REHEARSAL ON QAE (beyond the audit), with two synthetic accounts. Include the PATCH case: as the owner, UPDATE public.set_logs SET
-- workout_log_id = <own OPEN log> WHERE id = <a set of a FINISHED log> must fail with 55000 "set_of_finished_workout" and the set must
-- stay (also the other way: a set of the open log moved INTO a finished one). Through the API: PATCH /rest/v1/set_logs?id=eq.<set>
-- with {"workout_log_id": "<open log>"}. delete a set of an open workout (works), finish it and try again
-- (55000 "set_of_finished_workout"), delete the finished workout through the API (0 rows), discard an open workout that has sets (works,
-- the sets go), finish a workout whose line has a rest and read rest_seconds in its copy, and erase a synthetic account that has a
-- finished workout with sets (works).
--
-- ROLLBACK (the column holds only copied data; roll the app back first). Also put back app.fill_log_prescription() with the body of 0033:
--   DROP TRIGGER set_logs_no_delete_finished ON public.set_logs;
--   DROP TRIGGER set_logs_no_move_finished ON public.set_logs;
--   DROP FUNCTION app.refuse_finished_set_delete();
--   ALTER POLICY workout_logs_delete ON public.workout_logs USING (user_id = (SELECT auth.uid()));
--   ALTER TABLE public.workout_log_prescriptions DROP CONSTRAINT workout_log_prescriptions_rest_range;
--   ALTER TABLE public.workout_log_prescriptions DROP COLUMN rest_seconds;  -- loses the saved rests, take a copy first if you need them

ALTER TABLE "workout_log_prescriptions" ADD COLUMN "rest_seconds" smallint;--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_rest_range" CHECK ("workout_log_prescriptions"."rest_seconds" IS NULL OR "workout_log_prescriptions"."rest_seconds" BETWEEN 0 AND 7200);--> statement-breakpoint

-- Only an open workout can be deleted by its owner. A finished one is history (and the cascade would take its sets and its copy)
ALTER POLICY workout_logs_delete ON public.workout_logs USING (user_id = (SELECT auth.uid()) AND ended_at IS NULL);
--> statement-breakpoint

-- A set of a finished workout is never deleted, moved out of it or moved into it. Deleting a log (discard, erasure) removes the log first and
-- the foreign key cascade finds no log left, so it passes. Reads workout_logs with the rights of the caller: the owner always sees their own
-- log. FOR SHARE (in id order) makes a concurrent finish_workout wait for this statement, or this statement wait for the finish
CREATE FUNCTION app.refuse_finished_set_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_ended timestamptz;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.workout_log_id IS NOT DISTINCT FROM OLD.workout_log_id THEN
    RETURN NEW;
  END IF;
  FOR v_ended IN
    SELECT l.ended_at FROM public.workout_logs l
    WHERE l.id = OLD.workout_log_id OR (TG_OP = 'UPDATE' AND l.id = NEW.workout_log_id)
    ORDER BY l.id FOR SHARE
  LOOP
    IF v_ended IS NOT NULL THEN
      IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'set_of_finished_workout: a set cannot be moved out of or into a finished workout' USING ERRCODE = '55000';
      END IF;
      RAISE EXCEPTION 'set_of_finished_workout: a set of a finished workout cannot be deleted' USING ERRCODE = '55000';
    END IF;
  END LOOP;
  IF TG_OP = 'UPDATE' THEN
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.refuse_finished_set_delete() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER set_logs_no_delete_finished BEFORE DELETE ON public.set_logs
FOR EACH ROW EXECUTE FUNCTION app.refuse_finished_set_delete();
--> statement-breakpoint
CREATE TRIGGER set_logs_no_move_finished BEFORE UPDATE OF workout_log_id ON public.set_logs
FOR EACH ROW EXECUTE FUNCTION app.refuse_finished_set_delete();
--> statement-breakpoint

-- Same function as 0033 (the latest body: text lines, bar, groups, only the current max, the lock and the second read of the line)
-- with ONE change: rest_seconds of the line is copied. Same checks, same load rules, same SECURITY INVOKER, empty search_path, closed to everybody.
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
         e.group_label, e.group_position, e.group_rounds, e.group_rest_seconds, e.rest_seconds,
         e.position AS line_position, s.position AS section_position
  INTO v_line
  FROM public.workout_exercises e
  JOIN public.workout_sections s ON s.id = e.section_id
  WHERE e.id = NEW.workout_exercise_id AND s.workout_id = v_log.workout_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the line is not part of the session of this workout' USING ERRCODE = '23514';
  END IF;

  -- 0033 (issue 163): this copy has NO foreign key to exercises, so nothing else stops it from naming an exercise that
  -- public.merge_own_exercise is removing. FOR KEY SHARE is what an insert with a foreign key would take: it waits for a merge
  -- that holds FOR UPDATE on the exercise. When the wait ends the exercise may be gone because the line was repointed, so the line
  -- is READ AGAIN and its fresh exercise_id is used. A merge that comes after us waits for us and then repoints this copy
  -- (app.repoint_log_prescriptions sees it, it is committed by then). A public exercise or one the caller cannot lock gives no row:
  -- nothing to protect there. The lock is held to the end of the transaction.
  PERFORM x.id FROM public.exercises x WHERE x.id = v_line.exercise_id FOR KEY SHARE;

  SELECT e.id, e.exercise_id, e.sets, e.reps_min, e.reps_max, e.measure, e.per_side, e.load_rule, e.load_type,
         e.percent_1rm, e.fixed_kg, e.target_rpe, e.prescription_text, e.unit_text, e.equipment, e.bar_kg,
         e.group_label, e.group_position, e.group_rounds, e.group_rest_seconds, e.rest_seconds,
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
  NEW.rest_seconds := v_line.rest_seconds;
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.fill_log_prescription() FROM PUBLIC, anon, authenticated;
