CREATE TYPE "public"."coach_link_status" AS ENUM('pending', 'accepted', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."coach_scope" AS ENUM('training', 'nutrition', 'body_metrics', 'health_samples');--> statement-breakpoint
CREATE TYPE "public"."data_source" AS ENUM('manual', 'health');--> statement-breakpoint
CREATE TYPE "public"."distance_unit" AS ENUM('km', 'mi');--> statement-breakpoint
CREATE TYPE "public"."exercise_category" AS ENUM('strength', 'plyometric', 'sprint', 'core', 'mobility', 'neck', 'conditioning');--> statement-breakpoint
CREATE TYPE "public"."food_source" AS ENUM('open_food_facts', 'usda', 'custom');--> statement-breakpoint
CREATE TYPE "public"."health_source" AS ENUM('apple_health', 'health_connect');--> statement-breakpoint
CREATE TYPE "public"."load_type" AS ENUM('percent_1rm', 'fixed_kg', 'bodyweight', 'rpe');--> statement-breakpoint
CREATE TYPE "public"."locale" AS ENUM('es', 'en');--> statement-breakpoint
CREATE TYPE "public"."meal" AS ENUM('breakfast', 'lunch', 'dinner', 'snack');--> statement-breakpoint
CREATE TYPE "public"."nutrition_source" AS ENUM('manual', 'coach', 'ai');--> statement-breakpoint
CREATE TYPE "public"."one_rep_max_source" AS ENUM('test', 'estimated', 'manual');--> statement-breakpoint
CREATE TYPE "public"."phase_kind" AS ENUM('strength', 'deload', 'power', 'peak', 'test', 'holiday', 'custom');--> statement-breakpoint
CREATE TYPE "public"."plan_revision_status" AS ENUM('proposed', 'accepted', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."program_origin" AS ENUM('manual', 'coach', 'ai');--> statement-breakpoint
CREATE TYPE "public"."program_status" AS ENUM('draft', 'active', 'finished');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('user', 'coach', 'admin');--> statement-breakpoint
CREATE TYPE "public"."run_kind" AS ENUM('walk', 'easy', 'long', 'intervals');--> statement-breakpoint
CREATE TYPE "public"."run_zone" AS ENUM('z1', 'z2', 'z3');--> statement-breakpoint
CREATE TYPE "public"."section_kind" AS ENUM('warmup', 'plyometric', 'strength', 'core', 'sprint', 'neck', 'mobility');--> statement-breakpoint
CREATE TYPE "public"."test_stage" AS ENUM('start', 'end', 'other');--> statement-breakpoint
CREATE TYPE "public"."weight_unit" AS ENUM('kg', 'lb');--> statement-breakpoint
CREATE TYPE "public"."workout_kind" AS ENUM('gym', 'run', 'rest', 'mobility');--> statement-breakpoint
CREATE TABLE "bars" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"name" text NOT NULL,
	"weight_kg" numeric(7, 3) NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "body_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"measured_on" date NOT NULL,
	"weight_kg" numeric(7, 3),
	"body_fat_percent" numeric(4, 1),
	"source" "data_source" DEFAULT 'manual' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coach_clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coach_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"status" "coach_link_status" DEFAULT 'pending' NOT NULL,
	"scopes" "coach_scope"[] DEFAULT '{}' NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	CONSTRAINT "coach_clients_pair" UNIQUE("coach_id","client_id")
);
--> statement-breakpoint
CREATE TABLE "exercise_translations" (
	"exercise_id" uuid NOT NULL,
	"locale" "locale" NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"cues" text,
	CONSTRAINT "exercise_translations_unique" UNIQUE("exercise_id","locale")
);
--> statement-breakpoint
CREATE TABLE "exercises" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"category" "exercise_category" NOT NULL,
	"primary_muscles" text[] DEFAULT '{}' NOT NULL,
	"equipment" text,
	"default_bar_id" uuid,
	"animation_path" text,
	"is_public" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exercises_slug_per_owner" UNIQUE("created_by","slug")
);
--> statement-breakpoint
CREATE TABLE "food_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"logged_on" date NOT NULL,
	"meal" "meal" NOT NULL,
	"food_id" uuid,
	"grams" numeric(8, 2) NOT NULL,
	"kcal" numeric(8, 2) NOT NULL,
	"protein_g" numeric(8, 2) DEFAULT 0 NOT NULL,
	"carbs_g" numeric(8, 2) DEFAULT 0 NOT NULL,
	"fat_g" numeric(8, 2) DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "foods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" "food_source" NOT NULL,
	"external_id" text,
	"name" text NOT NULL,
	"brand" text,
	"kcal_per_100g" numeric(8, 2) NOT NULL,
	"protein_g" numeric(8, 2) DEFAULT 0 NOT NULL,
	"carbs_g" numeric(8, 2) DEFAULT 0 NOT NULL,
	"fat_g" numeric(8, 2) DEFAULT 0 NOT NULL,
	"created_by" uuid
);
--> statement-breakpoint
CREATE TABLE "goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"program_id" uuid,
	"metric" text NOT NULL,
	"baseline" numeric,
	"target" numeric NOT NULL,
	"unit" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "health_samples" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"value" numeric NOT NULL,
	"unit" text NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone,
	"source" "health_source" NOT NULL,
	"external_id" text NOT NULL,
	CONSTRAINT "health_samples_external" UNIQUE("user_id","source","external_id")
);
--> statement-breakpoint
CREATE TABLE "nutrition_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"valid_from" date NOT NULL,
	"kcal" numeric(8, 2) NOT NULL,
	"protein_g" numeric(8, 2),
	"carbs_g" numeric(8, 2),
	"fat_g" numeric(8, 2),
	"source" "nutrition_source" DEFAULT 'manual' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "one_rep_maxes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"value_kg" numeric(7, 3) NOT NULL,
	"entered_value" numeric(7, 3),
	"entered_unit" "weight_unit",
	"bar_id" uuid,
	"measured_on" date NOT NULL,
	"source" "one_rep_max_source" DEFAULT 'manual' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plan_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"input_summary" jsonb,
	"proposal" jsonb,
	"model" text,
	"status" "plan_revision_status" DEFAULT 'proposed' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"role" "role" DEFAULT 'user' NOT NULL,
	"display_name" text,
	"locale" "locale" DEFAULT 'es' NOT NULL,
	"weight_unit" "weight_unit" DEFAULT 'kg' NOT NULL,
	"distance_unit" "distance_unit" DEFAULT 'km' NOT NULL,
	"height_cm" numeric(5, 1),
	"birth_date" date,
	"sex" text,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "program_phases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "phase_kind" NOT NULL,
	"first_week" smallint NOT NULL,
	"last_week" smallint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "program_weeks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"phase_id" uuid,
	"week_number" smallint NOT NULL,
	"starts_on" date,
	"target_run_km" numeric(5, 1),
	"notes" text,
	CONSTRAINT "program_weeks_unique" UNIQUE("program_id","week_number")
);
--> statement-breakpoint
CREATE TABLE "programs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_by" uuid,
	"name" text NOT NULL,
	"goal" text,
	"starts_on" date,
	"ends_on" date,
	"status" "program_status" DEFAULT 'draft' NOT NULL,
	"origin" "program_origin" DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "run_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workout_id" uuid,
	"performed_on" date NOT NULL,
	"distance_km" numeric(6, 2),
	"duration_seconds" integer,
	"avg_heart_rate" smallint,
	"source" "data_source" DEFAULT 'manual' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "run_plans" (
	"workout_id" uuid PRIMARY KEY NOT NULL,
	"distance_km" numeric(5, 2),
	"zone" "run_zone",
	"kind" "run_kind" DEFAULT 'easy' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "set_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workout_log_id" uuid NOT NULL,
	"workout_exercise_id" uuid,
	"exercise_id" uuid NOT NULL,
	"set_number" smallint NOT NULL,
	"reps" smallint,
	"load_kg" numeric(7, 3),
	"bar_id" uuid,
	"bar_kg" numeric(7, 3),
	"entered_value" numeric(7, 3),
	"entered_unit" "weight_unit",
	"rpe" numeric(3, 1),
	"completed" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"program_id" uuid,
	"metric" text NOT NULL,
	"value" numeric NOT NULL,
	"unit" text NOT NULL,
	"measured_on" date NOT NULL,
	"stage" "test_stage" DEFAULT 'other' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workout_exercises" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"section_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"sets" smallint,
	"reps_min" smallint,
	"reps_max" smallint,
	"load_type" "load_type" DEFAULT 'bodyweight' NOT NULL,
	"percent_1rm" numeric(5, 2),
	"fixed_kg" numeric(7, 3),
	"target_rpe" numeric(3, 1),
	"rest_seconds" smallint,
	"tempo" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "workout_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workout_id" uuid,
	"performed_on" date NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"perceived_effort" smallint,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "workout_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workout_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"label" text NOT NULL,
	"kind" "section_kind" NOT NULL,
	"duration_minutes" smallint
);
--> statement-breakpoint
CREATE TABLE "workouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_week_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"title" text NOT NULL,
	"kind" "workout_kind" DEFAULT 'gym' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bars" ADD CONSTRAINT "bars_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "body_metrics" ADD CONSTRAINT "body_metrics_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_clients" ADD CONSTRAINT "coach_clients_coach_id_profiles_id_fk" FOREIGN KEY ("coach_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_clients" ADD CONSTRAINT "coach_clients_client_id_profiles_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercise_translations" ADD CONSTRAINT "exercise_translations_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercises" ADD CONSTRAINT "exercises_default_bar_id_bars_id_fk" FOREIGN KEY ("default_bar_id") REFERENCES "public"."bars"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercises" ADD CONSTRAINT "exercises_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health_samples" ADD CONSTRAINT "health_samples_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nutrition_targets" ADD CONSTRAINT "nutrition_targets_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "one_rep_maxes" ADD CONSTRAINT "one_rep_maxes_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "one_rep_maxes" ADD CONSTRAINT "one_rep_maxes_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "one_rep_maxes" ADD CONSTRAINT "one_rep_maxes_bar_id_bars_id_fk" FOREIGN KEY ("bar_id") REFERENCES "public"."bars"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_revisions" ADD CONSTRAINT "plan_revisions_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_id_users_id_fk" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_phases" ADD CONSTRAINT "program_phases_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_weeks" ADD CONSTRAINT "program_weeks_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_weeks" ADD CONSTRAINT "program_weeks_phase_id_program_phases_id_fk" FOREIGN KEY ("phase_id") REFERENCES "public"."program_phases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_logs" ADD CONSTRAINT "run_logs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_logs" ADD CONSTRAINT "run_logs_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_plans" ADD CONSTRAINT "run_plans_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_workout_log_id_workout_logs_id_fk" FOREIGN KEY ("workout_log_id") REFERENCES "public"."workout_logs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_workout_exercise_id_workout_exercises_id_fk" FOREIGN KEY ("workout_exercise_id") REFERENCES "public"."workout_exercises"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "set_logs" ADD CONSTRAINT "set_logs_bar_id_bars_id_fk" FOREIGN KEY ("bar_id") REFERENCES "public"."bars"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_results" ADD CONSTRAINT "test_results_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_results" ADD CONSTRAINT "test_results_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_section_id_workout_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."workout_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_logs" ADD CONSTRAINT "workout_logs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_logs" ADD CONSTRAINT "workout_logs_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_sections" ADD CONSTRAINT "workout_sections_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_program_week_id_program_weeks_id_fk" FOREIGN KEY ("program_week_id") REFERENCES "public"."program_weeks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "body_metrics_user_date" ON "body_metrics" USING btree ("user_id","measured_on");--> statement-breakpoint
CREATE INDEX "coach_clients_client" ON "coach_clients" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "exercises_slug_public" ON "exercises" USING btree ("slug") WHERE "exercises"."is_public";--> statement-breakpoint
CREATE INDEX "food_logs_user_date" ON "food_logs" USING btree ("user_id","logged_on");--> statement-breakpoint
CREATE UNIQUE INDEX "foods_external" ON "foods" USING btree ("source","external_id") WHERE "foods"."source" <> 'custom';--> statement-breakpoint
CREATE INDEX "one_rep_maxes_lookup" ON "one_rep_maxes" USING btree ("user_id","exercise_id","measured_on");--> statement-breakpoint
CREATE INDEX "programs_user" ON "programs" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "run_logs_user_date" ON "run_logs" USING btree ("user_id","performed_on");--> statement-breakpoint
CREATE INDEX "workout_logs_user_date" ON "workout_logs" USING btree ("user_id","performed_on");