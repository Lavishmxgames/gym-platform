-- A stable comparison for finished workouts (issue 78).
--
-- Two things are stored when the data is written, never read live from the program afterwards:
--   1. set_logs.load_rule and set_logs.per_side: how the load of the set was read when it was logged, and
--      set_logs.planned_line_id, a copy of the line id with no foreign key that survives a deleted line or program.
--   2. workout_log_prescriptions: the prescription of a workout (sets, reps, load) and the load in kilograms computed
--      with the 1RM of the day performed_on, written by public.finish_workout in the same transaction that ends it.
-- Prescribed and performed data stay in separate columns and tables.
--
-- AUDIT BEFORE APPLYING. The migration is additive and blocks nothing, these queries only show what it will do.
-- Nothing below must be fixed first, but read the numbers:
--
--   -- 1. Sets that stay "unknown" (no line to copy the rule from): they keep NULL and the history shows them apart
--   SELECT count(*) AS sets_without_line FROM public.set_logs WHERE workout_exercise_id IS NULL;
--
--   -- 2. Linked sets that will be backfilled from the line AS IT IS NOW. If the line was edited after the set was
--   -- logged the backfill copies the new rule. Review the ones where the rule is not the plain total on both sides
--   SELECT s.id, s.workout_log_id, e.load_rule, e.per_side
--   FROM public.set_logs s
--   JOIN public.workout_exercises e ON e.id = s.workout_exercise_id
--   WHERE e.load_rule <> 'total' OR e.per_side;
--
--   -- 3. Finished workouts of a program that get no snapshot (they keep the live comparison with a visible note)
--   SELECT count(*) AS finished_without_snapshot FROM public.workout_logs
--   WHERE workout_id IS NOT NULL AND ended_at IS NOT NULL;
--
-- Rollback (there is no reverse migration, run in this order):
--   DROP FUNCTION public.finish_workout(uuid);
--   DROP TABLE public.workout_log_prescriptions;
--   DROP FUNCTION app.fill_log_prescription();
--   DROP TRIGGER set_logs_snapshot ON public.set_logs; DROP FUNCTION app.set_log_snapshot();
--   ALTER TABLE public.set_logs DROP CONSTRAINT set_logs_rule_pair, DROP COLUMN load_rule, DROP COLUMN per_side;
--   (also drop the trigger workout_logs_no_reopen and app.no_reopen_log(), the function app.percent_load_kg and the column planned_line_id)
-- Order matters: roll the APP back first, then the schema. The previous app keeps working on the new schema (it ends
-- a workout with a plain update and reads the program for the rule), the reverse is not true: the new app needs the
-- new columns and the function. 0016 is applied from a clean main right BEFORE the PR that needs it is merged.
-- Dropping the columns loses the rule of free sets. The old history read it from the line, so the app of the
-- previous version keeps working after the rollback.

CREATE TABLE "workout_log_prescriptions" (
	"workout_log_id" uuid NOT NULL,
	"workout_exercise_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"line_order" smallint NOT NULL,
	"sets" smallint,
	"reps_min" smallint,
	"reps_max" smallint,
	"measure" "prescription_measure" NOT NULL,
	"per_side" boolean NOT NULL,
	"load_rule" "load_rule" NOT NULL,
	"load_type" "load_type" NOT NULL,
	"percent_1rm" numeric(5, 2),
	"fixed_kg" numeric(7, 3),
	"target_rpe" numeric(3, 1),
	"one_rep_max_kg" numeric(7, 3),
	"prescribed_load_kg" numeric(7, 3),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workout_log_prescriptions_pk" PRIMARY KEY("workout_log_id","workout_exercise_id"),
	CONSTRAINT "workout_log_prescriptions_order_range" CHECK ("workout_log_prescriptions"."line_order" BETWEEN 1 AND 1000),
	CONSTRAINT "workout_log_prescriptions_sets_range" CHECK ("workout_log_prescriptions"."sets" IS NULL OR "workout_log_prescriptions"."sets" BETWEEN 1 AND 100),
	CONSTRAINT "workout_log_prescriptions_reps_range" CHECK (("workout_log_prescriptions"."reps_min" IS NULL OR "workout_log_prescriptions"."reps_min" BETWEEN 1 AND (CASE "workout_log_prescriptions"."measure" WHEN 'reps' THEN 200 WHEN 'seconds' THEN 3600 ELSE 2000 END)) AND ("workout_log_prescriptions"."reps_max" IS NULL OR "workout_log_prescriptions"."reps_max" BETWEEN 1 AND (CASE "workout_log_prescriptions"."measure" WHEN 'reps' THEN 200 WHEN 'seconds' THEN 3600 ELSE 2000 END)) AND ("workout_log_prescriptions"."reps_min" IS NULL OR "workout_log_prescriptions"."reps_max" IS NULL OR "workout_log_prescriptions"."reps_min" <= "workout_log_prescriptions"."reps_max")),
	CONSTRAINT "workout_log_prescriptions_percent_range" CHECK ("workout_log_prescriptions"."percent_1rm" IS NULL OR ("workout_log_prescriptions"."percent_1rm" > 0 AND "workout_log_prescriptions"."percent_1rm" <= 120)),
	CONSTRAINT "workout_log_prescriptions_fixed_range" CHECK ("workout_log_prescriptions"."fixed_kg" IS NULL OR ("workout_log_prescriptions"."fixed_kg" >= 0 AND "workout_log_prescriptions"."fixed_kg" <= 2000)),
	CONSTRAINT "workout_log_prescriptions_rpe_range" CHECK ("workout_log_prescriptions"."target_rpe" IS NULL OR "workout_log_prescriptions"."target_rpe" BETWEEN 1 AND 10),
	CONSTRAINT "workout_log_prescriptions_max_range" CHECK ("workout_log_prescriptions"."one_rep_max_kg" IS NULL OR ("workout_log_prescriptions"."one_rep_max_kg" > 0 AND "workout_log_prescriptions"."one_rep_max_kg" <= 2000)),
	CONSTRAINT "workout_log_prescriptions_load_range" CHECK ("workout_log_prescriptions"."prescribed_load_kg" IS NULL OR ("workout_log_prescriptions"."prescribed_load_kg" >= 0 AND "workout_log_prescriptions"."prescribed_load_kg" <= 2000))
);
--> statement-breakpoint
ALTER TABLE "set_logs" ADD COLUMN "load_rule" "load_rule";--> statement-breakpoint
ALTER TABLE "set_logs" ADD COLUMN "per_side" boolean;--> statement-breakpoint
ALTER TABLE "set_logs" ADD COLUMN "planned_line_id" uuid;--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_workout_log_id_workout_logs_id_fk" FOREIGN KEY ("workout_log_id") REFERENCES "public"."workout_logs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_rule_pair" CHECK (("set_logs"."load_rule" IS NULL) = ("set_logs"."per_side" IS NULL));
--> statement-breakpoint

-- Backfill of the sets that answer a line: the rule and the side the line has now. Sets without a line stay NULL
-- (unknown). This runs before the trigger exists, so it is a plain copy, and it never overwrites a stored rule.
UPDATE public.set_logs s
SET load_rule = e.load_rule, per_side = e.per_side
FROM public.workout_exercises e
WHERE e.id = s.workout_exercise_id AND s.load_rule IS NULL;
--> statement-breakpoint

-- The copy of the line id, for every linked set, even when the rule could not be copied
UPDATE public.set_logs SET planned_line_id = workout_exercise_id WHERE workout_exercise_id IS NOT NULL AND planned_line_id IS NULL;
--> statement-breakpoint

-- From now on the database decides, the browser cannot forge it: a set linked to a line takes the rule and the side
-- of that line, a free set takes total and both sides unless it says otherwise. Updates keep what is stored, so the
-- link cleared by a deleted line, or by the audit fix, never turns an old set into a guess. `planned_line_id` is a
-- copy of the line id with no foreign key, only this trigger writes it. SECURITY INVOKER, the line
-- is read under the policies of the caller.
CREATE FUNCTION app.set_log_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  line record;
BEGIN
  IF NEW.workout_exercise_id IS NOT NULL THEN
    SELECT e.load_rule, e.per_side INTO line FROM public.workout_exercises e WHERE e.id = NEW.workout_exercise_id;
    -- A line the caller cannot see is refused by the policies of the table, the error stays theirs. Nothing is guessed
    NEW.load_rule := line.load_rule;
    NEW.per_side := line.per_side;
    NEW.planned_line_id := NEW.workout_exercise_id;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.load_rule := coalesce(NEW.load_rule, 'total');
    NEW.per_side := coalesce(NEW.per_side, false);
    NEW.planned_line_id := NULL;
  ELSE
    -- The link is null: a deleted line or program (ON DELETE SET NULL), or the owner clearing it. What was stored
    -- stays, whatever the client sends, and the copy of the line id is never cleared
    NEW.load_rule := OLD.load_rule;
    NEW.per_side := OLD.per_side;
    NEW.planned_line_id := OLD.planned_line_id;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.set_log_snapshot() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER set_logs_snapshot BEFORE INSERT OR UPDATE OF workout_exercise_id, load_rule, per_side, planned_line_id ON public.set_logs
FOR EACH ROW EXECUTE FUNCTION app.set_log_snapshot();
--> statement-breakpoint

-- Snapshot of the prescription of a finished workout. Owner only through the log: a coach reads nothing here.
ALTER TABLE public.workout_log_prescriptions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- The browser can name the line and nothing else: every value column is filled by the trigger below. Rows are never
-- updated, and they can only be added or removed while the workout is open, so a finished workout cannot change
GRANT SELECT, DELETE ON public.workout_log_prescriptions TO authenticated;
GRANT INSERT (workout_log_id, workout_exercise_id) ON public.workout_log_prescriptions TO authenticated;
--> statement-breakpoint

CREATE POLICY workout_log_prescriptions_select ON public.workout_log_prescriptions FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.workout_logs l WHERE l.id = workout_log_prescriptions.workout_log_id AND l.user_id = (SELECT auth.uid())));

CREATE POLICY workout_log_prescriptions_insert ON public.workout_log_prescriptions FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.workout_logs l WHERE l.id = workout_log_prescriptions.workout_log_id AND l.user_id = (SELECT auth.uid()) AND l.ended_at IS NULL));

CREATE POLICY workout_log_prescriptions_delete ON public.workout_log_prescriptions FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.workout_logs l WHERE l.id = workout_log_prescriptions.workout_log_id AND l.user_id = (SELECT auth.uid()) AND l.ended_at IS NULL));
--> statement-breakpoint

-- The load of a percent of the 1RM, in kilograms, rounded to the plates of the unit (2.5 kg, or 5 lb, a tie goes up) with
-- three decimals. The same rule as loadAtPercent and roundLoadKg in packages/shared, a test compares both over a grid.
-- NULL for a percent outside 0 to 120, a max that is not above zero, or a result above the 2000 kg ceiling.
CREATE FUNCTION app.percent_load_kg(p_max numeric, p_percent numeric, p_unit public.weight_unit) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path = ''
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
GRANT EXECUTE ON FUNCTION app.percent_load_kg(numeric, numeric, public.weight_unit) TO authenticated;
--> statement-breakpoint

-- A finished workout cannot be reopened: ended_at never goes from a value back to NULL. The end can still be set by a
-- direct update of an open workout (legacy path, no snapshot), see the notes of the log.
CREATE FUNCTION app.no_reopen_log() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF OLD.ended_at IS NOT NULL AND NEW.ended_at IS NULL THEN
    RAISE EXCEPTION 'a finished workout cannot be reopened' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.no_reopen_log() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER workout_logs_no_reopen BEFORE UPDATE OF ended_at ON public.workout_logs
FOR EACH ROW EXECUTE FUNCTION app.no_reopen_log();
--> statement-breakpoint

-- Fills every value of a snapshot row from the program and the 1RM, whatever the caller sent. The line must belong
-- to the session of the log. The load follows loadAtPercent of packages/shared: a percent of the 1RM of the day
-- performed_on (the latest measured on or before that day, the one saved last on a tie), rounded to the plates of
-- the unit of the person (2.5 kg or 5 lb, a tie goes up) and kept with three decimals. A load above the column
-- ceiling, or a percent outside 0 to 120, or no 1RM, leaves the load NULL. SECURITY INVOKER: it reads under the
-- policies of the caller.
CREATE FUNCTION app.fill_log_prescription() RETURNS trigger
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
--> statement-breakpoint
CREATE TRIGGER workout_log_prescriptions_fill BEFORE INSERT ON public.workout_log_prescriptions
FOR EACH ROW EXECUTE FUNCTION app.fill_log_prescription();
--> statement-breakpoint

-- Finishes a workout and saves the prescription it was compared with, in one transaction. SECURITY INVOKER, so the
-- policies of every table apply. The owner is always auth.uid(), the end is now(), and the only argument is the id of
-- the log: the lines, the percents and the 1RM are read here, nothing numeric comes from the client. A workout that
-- is not the caller's does not exist for them, and a workout that is already finished is refused, so the first end
-- and the first snapshot are kept. Rows of the log written before (by hand, while it was open) are replaced.
CREATE FUNCTION public.finish_workout(p_log uuid) RETURNS timestamptz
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
    RAISE EXCEPTION 'the workout could not be finished' USING ERRCODE = '55000';
  END IF;
  RETURN v_ended;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.finish_workout(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finish_workout(uuid) TO authenticated;
