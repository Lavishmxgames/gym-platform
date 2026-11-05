-- Follow up of the review of the stable comparison, migration 0016 (issue 93). Only functions change, CREATE OR REPLACE,
-- no table, column or policy is touched (one grant changes, see below), and 0016 is not edited.
--   1. app.set_log_snapshot: the rule and the side are copied from the line again only on INSERT, or when the link
--      (workout_exercise_id) really changes (IS DISTINCT FROM OLD). An update that sends the same link, or touches
--      load_rule or per_side, keeps what is stored, so the historical rule of a set never moves by an update to the same value
--   2. app.set_log_snapshot: when the line is not visible to the caller (nothing found), an UPDATE keeps the stored values
--      instead of writing NULL. An INSERT of a link that cannot be read still stores the rule as unknown (NULL), as in 0016
--   3. public.finish_workout: "the workout could not be finished" is now SQLSTATE 55006, so 55000 only means
--      "already finished" and the app can treat 55000 as done without hiding a real failure
--   4. app.percent_load_kg: marked PARALLEL SAFE. It is NOT marked STRICT on purpose: with a NULL unit the 0016 body falls
--      to the kilogram branch and returns a number, and STRICT would return NULL. Same inputs, same outputs
-- app.fill_log_prescription is not changed, it stays as 0017 left it. Every function keeps SECURITY INVOKER (where it
-- had it), the empty search_path, schema qualified names and the grants of 0016 (CREATE OR REPLACE keeps them, the
-- REVOKE and GRANT lines are repeated so the file says so). One grant DOES change: app.percent_load_kg had the default
-- PUBLIC execute in 0016, so anon could call it. It is revoked from PUBLIC and anon here (anon has no privilege on
-- anything in this project), and authenticated keeps EXECUTE so the trigger path of a signed in person still works.
-- The fifth point of the issue, the partial comparison by the set of line ids, lives in the app (packages/shared).
--
-- AUDIT BEFORE APPLYING. The migration is additive and blocks nothing, these queries only show what it touches:
--
--   -- 1. The functions as they are now: all invoker, percent_load_kg with parallel = 'u' (unsafe), after 0018 it is 's'
--   SELECT n.nspname, p.proname, p.prosecdef AS definer, p.proisstrict AS strict, p.proparallel AS parallel
--   FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--   WHERE p.proname IN ('set_log_snapshot', 'percent_load_kg', 'finish_workout');
--
--   -- 2. Linked sets whose copy of the line id does not match the link (0 rows expected, a row is a set the old trigger rewrote)
--   SELECT id, workout_log_id FROM public.set_logs WHERE workout_exercise_id IS NOT NULL AND planned_line_id IS DISTINCT FROM workout_exercise_id;
--
--   -- 3. Sets of a finished workout with a snapshot that answered a line the snapshot does not have (the page shows the partial note)
--   SELECT s.id, s.workout_log_id, s.planned_line_id
--   FROM public.set_logs s JOIN public.workout_logs l ON l.id = s.workout_log_id
--   WHERE l.ended_at IS NOT NULL AND s.planned_line_id IS NOT NULL
--     AND EXISTS (SELECT 1 FROM public.workout_log_prescriptions p WHERE p.workout_log_id = l.id)
--     AND NOT EXISTS (SELECT 1 FROM public.workout_log_prescriptions p WHERE p.workout_log_id = l.id AND p.workout_exercise_id = s.planned_line_id);
--
-- Rollback (there is no reverse migration, no data changes, so it is safe at any time): run CREATE OR REPLACE with the
-- bodies of 0016 for app.set_log_snapshot, public.finish_workout and app.percent_load_kg (copy them from
-- 0016_set_snapshot_and_log_prescriptions.sql). The last one also drops PARALLEL SAFE, which CREATE OR REPLACE does by
-- default when the keyword is missing. To also undo the revoke: GRANT EXECUTE ON FUNCTION app.percent_load_kg(numeric, numeric, public.weight_unit) TO PUBLIC.
-- WARNING 1: do NOT roll public.finish_workout back to the 0016 body while the new app is deployed. The old body raises
-- 55000 for "could not be finished", and the new app reads 55000 as already finished, so a real failure would look like success.
-- Roll the app back first.
-- WARNING 2: rolling app.set_log_snapshot back to the 0016 body reintroduces the rewrite of the historical rule of a set
-- on any update that touches workout_exercise_id, load_rule or per_side.
-- Compatibility: 0018 is applied to gym-dev by the owner right BEFORE the PR that needs it is merged and deployed. The
-- previous app keeps working on the new schema: it never calls finish_workout with a different contract (it reads 55000
-- as "finished" and every other code as a failure, and 55006 is a failure for it, which is the right reading of
-- "could not be finished"), and the trigger only keeps stored values more often. The new app on the old schema would
-- read the old 55000 of "could not be finished" as done, so apply 0018 first.

-- The rule of the load of a set is decided by the database. It is copied from the line when the set is inserted and when
-- the link really moves to another line, never again. SECURITY INVOKER, the line is read under the policies of the caller.
CREATE OR REPLACE FUNCTION app.set_log_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  line record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.workout_exercise_id IS NOT NULL THEN
      SELECT e.load_rule, e.per_side INTO line FROM public.workout_exercises e WHERE e.id = NEW.workout_exercise_id;
      IF FOUND THEN
        NEW.load_rule := line.load_rule;
        NEW.per_side := line.per_side;
      ELSE
        -- A line the caller cannot see is refused by the policies of the table, the error stays theirs. Nothing is guessed
        NEW.load_rule := NULL;
        NEW.per_side := NULL;
      END IF;
      NEW.planned_line_id := NEW.workout_exercise_id;
    ELSE
      NEW.load_rule := coalesce(NEW.load_rule, 'total');
      NEW.per_side := coalesce(NEW.per_side, false);
      NEW.planned_line_id := NULL;
    END IF;
  ELSIF NEW.workout_exercise_id IS NOT NULL AND NEW.workout_exercise_id IS DISTINCT FROM OLD.workout_exercise_id THEN
    -- The set now answers another line: the rule and the side are read from it once
    SELECT e.load_rule, e.per_side INTO line FROM public.workout_exercises e WHERE e.id = NEW.workout_exercise_id;
    IF FOUND THEN
      NEW.load_rule := line.load_rule;
      NEW.per_side := line.per_side;
      NEW.planned_line_id := NEW.workout_exercise_id;
    ELSE
      -- The line is not visible to the caller: what was stored stays, nothing is turned into NULL
      NEW.load_rule := OLD.load_rule;
      NEW.per_side := OLD.per_side;
      NEW.planned_line_id := OLD.planned_line_id;
    END IF;
  ELSE
    -- The link is the same, or it is null (a deleted line or program through ON DELETE SET NULL, or the owner clearing it).
    -- What was stored stays whatever the client sends, and the copy of the line id is never cleared
    NEW.load_rule := OLD.load_rule;
    NEW.per_side := OLD.per_side;
    NEW.planned_line_id := coalesce(OLD.planned_line_id, NEW.workout_exercise_id);
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.set_log_snapshot() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

-- Same body as 0016 with PARALLEL SAFE (it reads nothing and writes nothing). Not STRICT: see the header
CREATE OR REPLACE FUNCTION app.percent_load_kg(p_max numeric, p_percent numeric, p_unit public.weight_unit) RETURNS numeric
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $$
  SELECT CASE WHEN r <= 2000 THEN r END
  FROM (
    SELECT CASE
      WHEN p_max IS NULL OR p_max <= 0 OR p_percent IS NULL OR p_percent <= 0 OR p_percent > 120 THEN NULL
      WHEN p_unit = 'lb' THEN round(floor(p_max * p_percent / 100 / 0.45359237 / 5 + 0.5) * 5 * 0.45359237, 3)
      ELSE round(floor(p_max * p_percent / 100 / 2.5 + 0.5) * 2.5, 3)
    END AS r
  ) x
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.percent_load_kg(numeric, numeric, public.weight_unit) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app.percent_load_kg(numeric, numeric, public.weight_unit) TO authenticated;
--> statement-breakpoint

-- Same body as 0016 with one change: "could not be finished" is 55006, 55000 stays "already finished"
CREATE OR REPLACE FUNCTION public.finish_workout(p_log uuid) RETURNS timestamptz
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_log record;
  v_ended timestamptz;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;

  SELECT l.id, l.workout_id, l.started_at, l.ended_at INTO v_log
  FROM public.workout_logs l
  WHERE l.id = p_log AND l.user_id = v_user
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'workout not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_log.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'the workout is already finished' USING ERRCODE = '55000';
  END IF;

  DELETE FROM public.workout_log_prescriptions WHERE workout_log_id = p_log;

  IF v_log.workout_id IS NOT NULL THEN
    INSERT INTO public.workout_log_prescriptions (workout_log_id, workout_exercise_id)
    SELECT p_log, e.id
    FROM public.workout_sections s
    JOIN public.workout_exercises e ON e.section_id = s.id
    WHERE s.workout_id = v_log.workout_id;
  END IF;

  UPDATE public.workout_logs SET ended_at = greatest(now(), coalesce(v_log.started_at, now())) WHERE id = p_log AND user_id = v_user AND ended_at IS NULL
  RETURNING ended_at INTO v_ended;
  IF v_ended IS NULL THEN
    RAISE EXCEPTION 'the workout could not be finished' USING ERRCODE = '55006';
  END IF;
  RETURN v_ended;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.finish_workout(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finish_workout(uuid) TO authenticated;
