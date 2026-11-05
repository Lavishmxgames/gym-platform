-- Logging against a planned session (issue 53).
--
-- AUDIT BEFORE APPLYING. Run both queries on the target database, each must return no rows:
--
--   -- 1. A person with more than one open workout: the unique index below would fail to build
--   SELECT user_id, count(*) FROM public.workout_logs WHERE ended_at IS NULL GROUP BY user_id HAVING count(*) > 1;
--
--   -- 2. Legacy sets linked to a prescription line outside the workout of their log. The new policies do not
--   -- touch stored rows, but such a row could not be updated again and the comparison would not show it
--   SELECT s.id, s.workout_log_id, s.workout_exercise_id
--   FROM public.set_logs s
--   JOIN public.workout_logs l ON l.id = s.workout_log_id
--   WHERE s.workout_exercise_id IS NOT NULL
--     AND NOT EXISTS (
--       SELECT 1 FROM public.workout_exercises e
--       JOIN public.workout_sections ws ON ws.id = e.section_id
--       WHERE e.id = s.workout_exercise_id AND ws.workout_id = l.workout_id
--     );
--
-- Fix any row found by finishing the older open workouts (set ended_at) or clearing the link (set workout_exercise_id to NULL).
--
-- Rollback: drop the index workout_logs_one_open, the two policies on set_logs, the policy on workout_logs, the two
-- functions, the column set_logs.measure, and restore set_logs_reps_range as BETWEEN 1 AND 200.

ALTER TABLE "set_logs" DROP CONSTRAINT "set_logs_reps_range";--> statement-breakpoint
ALTER TABLE "set_logs" ADD COLUMN "measure" "prescription_measure" DEFAULT 'reps' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "workout_logs_one_open" ON "workout_logs" USING btree ("user_id") WHERE "workout_logs"."ended_at" IS NULL;--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_reps_range" CHECK ("set_logs"."reps" IS NULL OR "set_logs"."reps" BETWEEN 1 AND (CASE "set_logs"."measure" WHEN 'reps' THEN 200 WHEN 'seconds' THEN 3600 ELSE 2000 END));
--> statement-breakpoint

-- Logging against a planned session (issue 53). The older policies already refuse a workout_id or a
-- workout_exercise_id that belongs to the program of someone else. They did not check that the line
-- belongs to the workout of the log, nor that the set repeats the exercise and the measure of the line.

CREATE FUNCTION app.line_fits_log(line uuid, lid uuid, eid uuid, m public.prescription_measure) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workout_logs l
    JOIN public.workout_sections s ON s.workout_id = l.workout_id
    JOIN public.workout_exercises e ON e.section_id = s.id
    WHERE l.id = lid
      AND l.user_id = (SELECT auth.uid())
      AND e.id = line
      AND e.exercise_id = eid
      AND e.measure = m
  )
$$;
--> statement-breakpoint

CREATE FUNCTION app.log_links_ok(lid uuid, wid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.set_logs sl
    WHERE sl.workout_log_id = lid
      AND sl.workout_exercise_id IS NOT NULL
      AND (
        wid IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM public.workout_exercises e
          JOIN public.workout_sections s ON s.id = e.section_id
          WHERE e.id = sl.workout_exercise_id AND s.workout_id = wid
        )
      )
  )
$$;
--> statement-breakpoint

GRANT EXECUTE ON FUNCTION app.line_fits_log(uuid, uuid, uuid, public.prescription_measure), app.log_links_ok(uuid, uuid) TO authenticated;
--> statement-breakpoint

-- A set linked to a line must belong to a log of the same workout, repeat the exercise and use the measure of the line
CREATE POLICY set_logs_line_insert ON public.set_logs AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (workout_exercise_id IS NULL OR app.line_fits_log(workout_exercise_id, workout_log_id, exercise_id, measure));
--> statement-breakpoint

CREATE POLICY set_logs_line_update ON public.set_logs AS RESTRICTIVE FOR UPDATE TO authenticated
WITH CHECK (workout_exercise_id IS NULL OR app.line_fits_log(workout_exercise_id, workout_log_id, exercise_id, measure));
--> statement-breakpoint

-- The workout of a log cannot be changed or cleared while linked sets point to lines of the old one
CREATE POLICY workout_logs_links_update ON public.workout_logs AS RESTRICTIVE FOR UPDATE TO authenticated
WITH CHECK (app.log_links_ok(id, workout_id));
