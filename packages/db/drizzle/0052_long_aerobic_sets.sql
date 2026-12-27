-- Long aerobic sets: distance and time together (issue 193, ADR 0050, proposed).
--
-- WHY. A set took at most 3600 seconds or 2000 meters, so a 5 km run or a long bike ride could not be logged.
--
-- WHAT. Only shape and sanity ranges. No policy, grant, function or trigger changes.
--   1. set_logs.reps becomes integer (smallint stops at 32767 meters). Performed ceilings: 200 reps, 86400 seconds, 500000 meters.
--   2. set_logs.duration_seconds, the time of a distance. Only for measure 'meters' with a distance.
--   3. Prescribed ceilings: 200 reps, 28800 seconds, 30000 meters. These columns stay smallint, so create_program does not change.
--
-- LOCKS. The type change rewrites set_logs under an exclusive lock. The pilot table holds a few thousand rows at most.
--
-- AUDIT before and after (the numbers must be the same):
--   SELECT count(*), coalesce(sum(reps), 0), count(*) FILTER (WHERE reps IS NULL) FROM public.set_logs;
--
-- ROLLBACK. Safe only while no value passes the old ceilings, and it loses the logged times. All three counts must be 0:
--   SELECT count(*) FROM public.set_logs WHERE duration_seconds IS NOT NULL OR (measure = 'seconds' AND reps > 3600) OR (measure = 'meters' AND reps > 2000);
--   SELECT count(*) FROM public.workout_exercises WHERE (measure = 'seconds' AND greatest(reps_min, reps_max) > 3600) OR (measure = 'meters' AND greatest(reps_min, reps_max) > 2000);
--   SELECT count(*) FROM public.workout_log_prescriptions WHERE (measure = 'seconds' AND greatest(reps_min, reps_max) > 3600) OR (measure = 'meters' AND greatest(reps_min, reps_max) > 2000);
--   Then, in one transaction: drop set_logs_duration, set_logs_reps_range, workout_exercises_reps_range and workout_log_prescriptions_reps_range,
--   drop the column duration_seconds, set reps back to smallint, and add the three *_reps_range checks of migrations 0012, 0014 and 0016 again.
ALTER TABLE "set_logs" DROP CONSTRAINT "set_logs_reps_range";
--> statement-breakpoint
ALTER TABLE "set_logs" ALTER COLUMN "reps" SET DATA TYPE integer;
--> statement-breakpoint
ALTER TABLE "set_logs" ADD COLUMN "duration_seconds" integer;
--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_reps_range" CHECK ("set_logs"."reps" IS NULL OR "set_logs"."reps" BETWEEN 1 AND (CASE "set_logs"."measure" WHEN 'reps' THEN 200 WHEN 'seconds' THEN 86400 ELSE 500000 END));
--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_duration" CHECK ("set_logs"."duration_seconds" IS NULL OR ("set_logs"."measure" = 'meters' AND "set_logs"."reps" IS NOT NULL AND "set_logs"."duration_seconds" BETWEEN 1 AND 86400));
--> statement-breakpoint
ALTER TABLE "workout_exercises" DROP CONSTRAINT "workout_exercises_reps_range";
--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_reps_range" CHECK (("workout_exercises"."reps_min" IS NULL OR "workout_exercises"."reps_min" BETWEEN 1 AND (CASE "workout_exercises"."measure" WHEN 'reps' THEN 200 WHEN 'seconds' THEN 28800 ELSE 30000 END)) AND ("workout_exercises"."reps_max" IS NULL OR "workout_exercises"."reps_max" BETWEEN 1 AND (CASE "workout_exercises"."measure" WHEN 'reps' THEN 200 WHEN 'seconds' THEN 28800 ELSE 30000 END)) AND ("workout_exercises"."reps_min" IS NULL OR "workout_exercises"."reps_max" IS NULL OR "workout_exercises"."reps_min" <= "workout_exercises"."reps_max"));
--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" DROP CONSTRAINT "workout_log_prescriptions_reps_range";
--> statement-breakpoint
ALTER TABLE "workout_log_prescriptions" ADD CONSTRAINT "workout_log_prescriptions_reps_range" CHECK (("workout_log_prescriptions"."reps_min" IS NULL OR "workout_log_prescriptions"."reps_min" BETWEEN 1 AND (CASE "workout_log_prescriptions"."measure" WHEN 'reps' THEN 200 WHEN 'seconds' THEN 28800 ELSE 30000 END)) AND ("workout_log_prescriptions"."reps_max" IS NULL OR "workout_log_prescriptions"."reps_max" BETWEEN 1 AND (CASE "workout_log_prescriptions"."measure" WHEN 'reps' THEN 200 WHEN 'seconds' THEN 28800 ELSE 30000 END)) AND ("workout_log_prescriptions"."reps_min" IS NULL OR "workout_log_prescriptions"."reps_max" IS NULL OR "workout_log_prescriptions"."reps_min" <= "workout_log_prescriptions"."reps_max"));
