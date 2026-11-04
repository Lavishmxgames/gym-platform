ALTER TABLE "set_logs" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_number_unique" UNIQUE("workout_log_id","exercise_id","set_number");--> statement-breakpoint
ALTER TABLE "bars" ADD CONSTRAINT "bars_weight_range" CHECK ("bars"."weight_kg" > 0 AND "bars"."weight_kg" <= 100);--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_set_number_positive" CHECK ("set_logs"."set_number" > 0);--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_reps_range" CHECK ("set_logs"."reps" IS NULL OR ("set_logs"."reps" BETWEEN 1 AND 200));--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_load_range" CHECK ("set_logs"."load_kg" IS NULL OR ("set_logs"."load_kg" >= 0 AND "set_logs"."load_kg" <= 2000));--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_bar_range" CHECK ("set_logs"."bar_kg" IS NULL OR ("set_logs"."bar_kg" >= 0 AND "set_logs"."bar_kg" <= 100));--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_load_covers_bar" CHECK ("set_logs"."load_kg" IS NULL OR "set_logs"."bar_kg" IS NULL OR "set_logs"."load_kg" >= "set_logs"."bar_kg");--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_rpe_range" CHECK ("set_logs"."rpe" IS NULL OR ("set_logs"."rpe" BETWEEN 1 AND 10));--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_entered_positive" CHECK ("set_logs"."entered_value" IS NULL OR "set_logs"."entered_value" > 0);--> statement-breakpoint
ALTER TABLE "workout_logs" ADD CONSTRAINT "workout_logs_effort_range" CHECK ("workout_logs"."perceived_effort" IS NULL OR ("workout_logs"."perceived_effort" BETWEEN 1 AND 10));--> statement-breakpoint
ALTER TABLE "workout_logs" ADD CONSTRAINT "workout_logs_end_after_start" CHECK ("workout_logs"."ended_at" IS NULL OR "workout_logs"."started_at" IS NULL OR "workout_logs"."ended_at" >= "workout_logs"."started_at");