-- Nutrition: targets, foods, daily log, water and preferences, and the real closing of the coach access (issue 207, ADR 0029 and ADR 0030).
--
-- WHY. Tables foods, food_logs and nutrition_targets exist since 0000 with a required kcal, required grams, macros that default to 0 (so "not
-- given" and "zero" look the same), no portions, no water, and policies that let a coach with the nutrition scope read the log and write
-- targets. No screen ever used them. Phase 2 needs a diary where numbers are optional, targets with a history that is not rewritten, and
-- nothing about food visible to anybody but the person (not even whether nutrition is on).
--
-- WHAT. Everything is in this one file, because drizzle migrate() runs ALL pending migrations in ONE transaction (also on a fresh database
-- and in the PGlite helper): a type created here is used here, and NO ALTER TYPE ... ADD VALUE exists anywhere.
--   1. New enums: nutrition_target_source (manual, import) and food_entered_unit (g, ml, oz, fl_oz, cup_liquid, portion).
--   2. nutrition_targets: kcal becomes nullable, new weekday (1 to 7), water_ml and created_at. At least one of the five values is required.
--      source is switched to nutrition_target_source with the mapping import -> import and anything else (manual, coach, ai) -> manual. The
--      old type nutrition_source stays in the database, used by no column. Two partial unique indexes (NULL weekday does not escape the
--      rule), tighter ranges, a cap of 500 rows per person.
--   3. foods: only custom foods of a person. kcal_per_100g, protein_g, carbs_g and fat_g are nullable, the DEFAULT 0 is removed, source
--      defaults to custom. CHECKs: custom only with an owner, ranges per 100 g, protein + carbs + fat at most 105. Unique per person on
--      lower(name), cap of 500. The unique index foods_external is dropped (it covered only non custom sources, now forbidden).
--   4. food_logs: new name (required for NEW rows through a CHECK that is NOT VALID on purpose, old rows may have no name), entered_value,
--      entered_unit, portion_label, ml, plan_item_id (a copy with no foreign key), notes and created_at. kcal and grams become nullable and the
--      macros lose DEFAULT 0 and NOT NULL. CHECKs: ranges, portion_label if and only if the unit is portion, value and unit together, one
--      canonical amount (grams or ml, never both), the canonical value matches the entered one, a food needs g, oz or portion. Cap of 100
--      per person and day.
--   5. New tables: food_portions (own portions of a food, owner through the food, cap of 20 per food, unique per food on lower(label)),
--      water_logs (one row per addition, cap of 50 per person and day) and nutrition_preferences (nutrition_enabled, hide_calories,
--      hide_macros, OWNER ONLY, a table apart from profiles because a coach with an accepted link reads the profile row).
--   6. Coach access CLOSED. Policies as they really are (0001 section 10 and 13, 0003): food_logs_select and nutrition_targets_select had
--      OR app.coach_can(user_id, 'nutrition'); nutrition_targets_insert and _update had the coach branch (source = 'coach' AND app.is_coach()
--      AND app.coach_can(...)); the restrictive nutrition_targets_provenance_* let a coach write source = 'coach'; foods_* had an admin
--      branch for rows with created_by IS NULL and showed those rows to everybody. All of them are DROPPED and CREATED again owner only (creator
--      only for foods). There is NO coach policy and NO admin policy and nothing for anon. Permissive policies are ORed, so the old ones had
--      to go, a new policy next to them would have defeated the rule. 'nutrition' is removed from every coach_clients.scopes with array_remove
--      BEFORE the CHECK coach_clients_no_nutrition_scope is added; every old nutrition grant is void. A link left with empty scopes stays
--      accepted and harmless. The enum value stays (it cannot be dropped) and app.coach_can(..., 'nutrition') is used by no policy.
--   7. The 14 day window and immutability. food_logs and water_logs: insert, and update (USING and WITH CHECK), only while
--      app.in_check_in_window(user_id, logged_on) holds. nutrition_targets: insert only with valid_from from today up to today + 366 days, update only
--      with valid_from >= today (app.profile_today), so a past row never changes, no earlier valid_from can be added and no date years away is planted. Delete stays owner only without a window (the person may remove old
--      rows, a delete rewrites no other row).
--   8. The table level INSERT and UPDATE that 0001 granted are REVOKED on food_logs, nutrition_targets and foods BEFORE the column level
--      grants (a table grant makes every column grant meaningless). Never updatable: user_id, logged_on, created_at, id on the log;
--      user_id, valid_from, weekday, source on targets; created_by, source, external_id on foods.
--   9. Trigger functions for the caps (SECURITY INVOKER, counts under row level security, they return early when the owner of the new row is not
--      the caller so no lock is taken and no count leaks for somebody else; advisory lock per person so two requests at once cannot both pass,
--      error 23514 with the prefix limit_reached:), closed to PUBLIC, anon and authenticated. Plus app.touch_nutrition_preferences (updated_at).
--      NOTE for the app: INSERT ... ON CONFLICT DO UPDATE still fires the BEFORE INSERT cap trigger, so a person at the cap cannot upsert an
--      existing row. Update by id instead.
--  10. export_my_data() is replaced (CREATE OR REPLACE, same signature and grants): the key custom_foods stays, and food_portions, water_logs and
--      nutrition_preferences are ADDED, food_logs and nutrition_targets keep their keys with the new columns. meal_plans comes with 0039.
--      Erasure: every new table has a foreign key to profiles (or to foods, which cascades from profiles) ON DELETE CASCADE, so erase_my_account
--      needs no change.
--
-- BEHAVIOUR NOTES.
--   * Prescribed (nutrition_targets) and performed (food_logs, water_logs) data never share a table. plan_item_id is a plain uuid.
--   * Deleting a food keeps the history: food_logs.food_id is ON DELETE SET NULL and the values were copied at log time.
--   * The check "a portion needs a food" is write time only (a CHECK cannot see the food, and food_id may become NULL by SET NULL).
--   * The ranges are sanity ranges against typing mistakes and hostile input. They are not health limits (ADR 0029).
--   * Fail closed: nutrition_preferences has no row for anybody after this migration. The app treats "no row" and "cannot read" as nutrition
--     off with calories and macros hidden. That is app behaviour, the database only keeps the flags owner only.
--
-- AUDIT BEFORE APPLYING (counts only, no personal data; run on QAE and gym-dev, ALL the "expected 0" ones must be 0 or the migration may stop):
--   -- A. Rows in the three old tables (expected 0 each: no screen ever wrote them)
--   SELECT (SELECT count(*) FROM public.nutrition_targets) AS nutrition_targets, (SELECT count(*) FROM public.food_logs) AS food_logs, (SELECT count(*) FROM public.foods) AS foods;
--   -- B. Targets by source. coach and ai rows become manual (expected 0 rows of those)
--   SELECT source, count(*) FROM public.nutrition_targets GROUP BY 1 ORDER BY 1;
--   -- C. Foods that the new CHECK would refuse: no owner or not custom (expected 0). The migration STOPS on them, decide what to do first
--   SELECT count(*) AS foods_without_owner_or_not_custom FROM public.foods WHERE created_by IS NULL OR source <> 'custom' OR external_id IS NOT NULL;
--   -- D. Links with the nutrition scope (they are changed: the scope is removed) and how many of them are accepted
--   SELECT count(*) AS links_with_nutrition, count(*) FILTER (WHERE status = 'accepted') AS accepted FROM public.coach_clients WHERE 'nutrition' = ANY (scopes);
--   -- E. Duplicates that the new unique indexes would refuse (expected 0 and 0)
--   SELECT count(*) AS duplicate_target_days FROM (SELECT 1 FROM public.nutrition_targets GROUP BY user_id, valid_from HAVING count(*) > 1) d;
--   SELECT count(*) AS duplicate_food_names FROM (SELECT 1 FROM public.foods GROUP BY created_by, lower(name) HAVING count(*) > 1) d;
--   -- F. Old rows outside the new ranges (expected 0, counts only)
--   SELECT (SELECT count(*) FROM public.nutrition_targets WHERE kcal <= 0 OR kcal > 10000 OR protein_g <= 0 OR protein_g > 500 OR carbs_g <= 0 OR carbs_g > 1500 OR fat_g <= 0 OR fat_g > 500) AS targets_out_of_range,
--          (SELECT count(*) FROM public.food_logs WHERE grams <= 0 OR grams > 5000 OR kcal < 0 OR kcal > 8000 OR protein_g > 1000 OR carbs_g > 1000 OR fat_g > 1000) AS logs_out_of_range,
--          (SELECT count(*) FROM public.foods WHERE kcal_per_100g > 1000 OR protein_g > 100 OR carbs_g > 100 OR fat_g > 100 OR protein_g + carbs_g + fat_g > 105) AS foods_out_of_range;
--   -- G. The policies that exist now (to compare with AFTER)
--   SELECT tablename, policyname, cmd, permissive FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('foods', 'food_logs', 'nutrition_targets') ORDER BY 1, 2;
--
-- AUDIT AFTER APPLYING (counts and flags only):
--   -- 1. The old policies are gone, the new ones are owner only. No policy of these tables mentions coach_can, is_coach or is_admin (expected 0 rows)
--   SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public'
--     AND tablename IN ('foods', 'food_logs', 'nutrition_targets', 'food_portions', 'water_logs', 'nutrition_preferences')
--     AND (coalesce(qual, '') || coalesce(with_check, '')) ~ '(coach_can|is_coach|is_admin|''coach'')';
--   -- 2. Every policy of the new and reshaped tables (expected: food_logs 6, nutrition_targets 6, foods 4, food_portions 6, water_logs 4, nutrition_preferences 4)
--   SELECT tablename, count(*) FROM pg_policies WHERE schemaname = 'public'
--     AND tablename IN ('foods', 'food_logs', 'nutrition_targets', 'food_portions', 'water_logs', 'nutrition_preferences') GROUP BY 1 ORDER BY 1;
--   -- 3. No role but the owner has table level INSERT or UPDATE on the reshaped tables (expected 0 rows), anon has nothing anywhere (expected 0 rows)
--   SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public'
--     AND table_name IN ('foods', 'food_logs', 'nutrition_targets') AND privilege_type IN ('INSERT', 'UPDATE') AND grantee IN ('authenticated', 'anon');
--   SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee = 'anon'
--     AND table_name IN ('foods', 'food_logs', 'nutrition_targets', 'food_portions', 'water_logs', 'nutrition_preferences');
--   -- 4. Column grants (expected: user_id, logged_on, valid_from, weekday, source, created_by NOT updatable)
--   SELECT table_name, column_name FROM information_schema.column_privileges WHERE table_schema = 'public' AND grantee = 'authenticated'
--     AND privilege_type = 'UPDATE' AND table_name IN ('foods', 'food_logs', 'nutrition_targets', 'food_portions', 'water_logs', 'nutrition_preferences') ORDER BY 1, 2;
--   -- 5. No link keeps the nutrition scope (expected 0), same number of links as before, and the CHECK exists
--   SELECT count(*) FROM public.coach_clients WHERE 'nutrition' = ANY (scopes);
--   SELECT conname FROM pg_constraint WHERE conrelid = 'public.coach_clients'::regclass AND conname = 'coach_clients_no_nutrition_scope';
--   -- 6. The row counts of the old tables are the ones of the BEFORE audit, and the source mapping holds (only manual and import)
--   SELECT (SELECT count(*) FROM public.nutrition_targets) AS targets, (SELECT count(*) FROM public.food_logs) AS logs, (SELECT count(*) FROM public.foods) AS foods;
--   SELECT source, count(*) FROM public.nutrition_targets GROUP BY 1;
--   -- 7. New enums exist with their labels, and the new tables are empty
--   SELECT t.typname, string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid WHERE t.typname IN ('nutrition_target_source', 'food_entered_unit') GROUP BY 1;
--   SELECT (SELECT count(*) FROM public.food_portions) + (SELECT count(*) FROM public.water_logs) + (SELECT count(*) FROM public.nutrition_preferences) AS new_rows; -- 0
--   -- 8. The caps and the window helpers are in place (expected 5 INVOKER cap functions plus app.touch_nutrition_preferences, prosecdef false, closed to PUBLIC, anon and authenticated)
--   SELECT p.proname, p.prosecdef, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--     FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('touch_nutrition_preferences', 'limit_foods', 'limit_food_portions', 'limit_nutrition_targets', 'limit_food_logs', 'limit_water_logs');
--   -- 9. export_my_data keeps the same shape (invoker, empty search_path, closed to anon) and its body names the new keys
--   SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          position('''custom_foods''' IN pg_get_functiondef(p.oid)) > 0 AS keeps_custom_foods, position('''food_portions''' IN pg_get_functiondef(p.oid)) > 0 AS has_portions,
--          position('''water_logs''' IN pg_get_functiondef(p.oid)) > 0 AS has_water, position('''nutrition_preferences''' IN pg_get_functiondef(p.oid)) > 0 AS has_preferences
--     FROM pg_proc p WHERE p.oid = 'public.export_my_data()'::regprocedure;
--
-- REHEARSAL (QAE first, then gym-dev, owner decision of 2026-11-15; this file is never applied by an agent):
--   1. On a copy or on QAE run the BEFORE audit and keep the numbers. Expected: A all 0, B no rows, C 0, E 0 and 0, F 0, 0 and 0.
--   2. Apply the migration in ONE transaction (pnpm db:migrate:qae). It must finish without error. If C, E or F were not 0 it stops with a
--      CHECK or index error and NOTHING is changed (the whole migration is one transaction): fix or decide the data, then run it again.
--   3. Run the AFTER audit. Sign in as a test user and check by hand: an entry 3 days back saves, one 20 days back is refused, a target
--      from today saves and an earlier valid_from is refused, an accepted coach link reads no nutrition row.
--   4. Run the tests: pnpm --filter @gym/db test (they apply every migration on PGlite in one transaction and on a database upgraded from 0037 with rows).
--   5. Only then gym-dev. Log the rehearsal in the Notion log.
--
-- ROLLBACK (additive: no old row, column or type is dropped, except the unique index foods_external which can be created again). Roll the app
-- back first (it will not exist before issue 209), then, in ONE transaction:
--   DROP TABLE public.nutrition_preferences, public.water_logs, public.food_portions;
--   DROP FUNCTION app.limit_foods(), app.limit_food_portions(), app.limit_nutrition_targets(), app.limit_food_logs(), app.limit_water_logs(), app.touch_nutrition_preferences();  -- drop the triggers first or with CASCADE
--   ALTER TABLE public.coach_clients DROP CONSTRAINT coach_clients_no_nutrition_scope;  -- the removed 'nutrition' scopes are NOT restored
--   ALTER TABLE public.nutrition_targets ALTER COLUMN source DROP DEFAULT, ALTER COLUMN source TYPE public.nutrition_source USING 'manual'::public.nutrition_source, ALTER COLUMN source SET DEFAULT 'manual';
--     (import has no home in the old type, so it becomes manual; drop the policies that mention source first or ALTER TYPE fails)
--   ALTER TABLE public.nutrition_targets DROP COLUMN weekday, DROP COLUMN water_ml, DROP COLUMN created_at, ALTER COLUMN kcal SET NOT NULL;  -- needs no row with a NULL kcal
--   ALTER TABLE public.food_logs DROP COLUMN name, DROP COLUMN entered_value, DROP COLUMN entered_unit, DROP COLUMN portion_label, DROP COLUMN ml,
--     DROP COLUMN plan_item_id, DROP COLUMN notes, DROP COLUMN created_at, ALTER COLUMN grams SET NOT NULL, ALTER COLUMN kcal SET NOT NULL;  -- plus the DEFAULT 0 / NOT NULL of the macros
--   Restore the policies of 0001 (sections 10 and 13) and 0003 (lines 45 to 66), the old ones with the coach branch, ONLY if the owner decides so.
--   DROP TYPE public.nutrition_target_source, public.food_entered_unit;  CREATE OR REPLACE public.export_my_data() with the body of 0024.
--   No enum value was added, so there is no enum change to undo. DATA LOST on rollback: everything logged in the new columns and tables.
--
-- COMPATIBILITY and ORDER. APPLY THE MIGRATION FIRST, THEN DEPLOY THE APP. The previous app does not use these tables: apps/web has no query
--   on nutrition_targets, food_logs, foods or any new table (checked in the issue 207 PR; the only mention is the home page text key
--   log.nutrition). Its export route and the account export read export_my_data(), which keeps every key it had, so it works on the new
--   schema. The new app (issue 209 and later) against the old schema would fail on the missing tables and columns, so the migration goes first.
--   Anything that inserted into food_logs without a name now fails the name CHECK, and anything that set scopes with 'nutrition' fails the
--   new CHECK, on purpose.

-- 1. Enums. Created here and used in this same file, a type created in a migration can be used in the same transaction
CREATE TYPE "public"."food_entered_unit" AS ENUM('g', 'ml', 'oz', 'fl_oz', 'cup_liquid', 'portion');--> statement-breakpoint
CREATE TYPE "public"."nutrition_target_source" AS ENUM('manual', 'import');--> statement-breakpoint

-- 2. The coach access to nutrition is void. Remove the scope from every link BEFORE the CHECK, otherwise the CHECK would fail on old rows
UPDATE public.coach_clients SET scopes = array_remove(scopes, 'nutrition') WHERE 'nutrition' = ANY (scopes);--> statement-breakpoint
ALTER TABLE "coach_clients" ADD CONSTRAINT "coach_clients_no_nutrition_scope" CHECK (array_position("coach_clients"."scopes", 'nutrition') IS NULL);--> statement-breakpoint

-- 3. Drop every old permissive and restrictive policy that could be ORed with the new rules or that depends on the column source.
-- food_logs_delete, nutrition_targets_delete (owner only, no window) and food_logs_refs_insert / _update (restrictive, app.food_visible) stay
DROP POLICY food_logs_select ON public.food_logs;--> statement-breakpoint
DROP POLICY food_logs_insert ON public.food_logs;--> statement-breakpoint
DROP POLICY food_logs_update ON public.food_logs;--> statement-breakpoint
DROP POLICY nutrition_targets_select ON public.nutrition_targets;--> statement-breakpoint
DROP POLICY nutrition_targets_insert ON public.nutrition_targets;--> statement-breakpoint
DROP POLICY nutrition_targets_update ON public.nutrition_targets;--> statement-breakpoint
DROP POLICY nutrition_targets_provenance_insert ON public.nutrition_targets;--> statement-breakpoint
DROP POLICY nutrition_targets_provenance_update ON public.nutrition_targets;--> statement-breakpoint
DROP POLICY foods_select ON public.foods;--> statement-breakpoint
DROP POLICY foods_insert ON public.foods;--> statement-breakpoint
DROP POLICY foods_update ON public.foods;--> statement-breakpoint
DROP POLICY foods_delete ON public.foods;--> statement-breakpoint

-- 4. nutrition_targets
ALTER TABLE "nutrition_targets" ALTER COLUMN "kcal" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "nutrition_targets" ADD COLUMN "weekday" smallint;--> statement-breakpoint
ALTER TABLE "nutrition_targets" ADD COLUMN "water_ml" numeric(8, 2);--> statement-breakpoint
ALTER TABLE "nutrition_targets" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "nutrition_targets" ALTER COLUMN "source" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "nutrition_targets" ALTER COLUMN "source" SET DATA TYPE "public"."nutrition_target_source" USING (CASE "source"::text WHEN 'import' THEN 'import' ELSE 'manual' END)::"public"."nutrition_target_source";--> statement-breakpoint
ALTER TABLE "nutrition_targets" ALTER COLUMN "source" SET DEFAULT 'manual';--> statement-breakpoint
ALTER TABLE "nutrition_targets" ADD CONSTRAINT "nutrition_targets_weekday_range" CHECK ("nutrition_targets"."weekday" IS NULL OR "nutrition_targets"."weekday" BETWEEN 1 AND 7);--> statement-breakpoint
ALTER TABLE "nutrition_targets" ADD CONSTRAINT "nutrition_targets_one_value" CHECK ("nutrition_targets"."kcal" IS NOT NULL OR "nutrition_targets"."protein_g" IS NOT NULL OR "nutrition_targets"."carbs_g" IS NOT NULL OR "nutrition_targets"."fat_g" IS NOT NULL OR "nutrition_targets"."water_ml" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "nutrition_targets" ADD CONSTRAINT "nutrition_targets_kcal_range" CHECK ("nutrition_targets"."kcal" IS NULL OR ("nutrition_targets"."kcal" > 0 AND "nutrition_targets"."kcal" <= 10000));--> statement-breakpoint
ALTER TABLE "nutrition_targets" ADD CONSTRAINT "nutrition_targets_protein_range" CHECK ("nutrition_targets"."protein_g" IS NULL OR ("nutrition_targets"."protein_g" > 0 AND "nutrition_targets"."protein_g" <= 500));--> statement-breakpoint
ALTER TABLE "nutrition_targets" ADD CONSTRAINT "nutrition_targets_carbs_range" CHECK ("nutrition_targets"."carbs_g" IS NULL OR ("nutrition_targets"."carbs_g" > 0 AND "nutrition_targets"."carbs_g" <= 1500));--> statement-breakpoint
ALTER TABLE "nutrition_targets" ADD CONSTRAINT "nutrition_targets_fat_range" CHECK ("nutrition_targets"."fat_g" IS NULL OR ("nutrition_targets"."fat_g" > 0 AND "nutrition_targets"."fat_g" <= 500));--> statement-breakpoint
ALTER TABLE "nutrition_targets" ADD CONSTRAINT "nutrition_targets_water_range" CHECK ("nutrition_targets"."water_ml" IS NULL OR ("nutrition_targets"."water_ml" > 0 AND "nutrition_targets"."water_ml" <= 10000));--> statement-breakpoint
CREATE UNIQUE INDEX "nutrition_targets_day_unique" ON "nutrition_targets" USING btree ("user_id","valid_from") WHERE "nutrition_targets"."weekday" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "nutrition_targets_weekday_unique" ON "nutrition_targets" USING btree ("user_id","valid_from","weekday") WHERE "nutrition_targets"."weekday" IS NOT NULL;--> statement-breakpoint

-- 5. foods: only custom foods of a person, every value optional
DROP INDEX "foods_external";--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "source" SET DEFAULT 'custom';--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "kcal_per_100g" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "protein_g" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "protein_g" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "carbs_g" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "carbs_g" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "fat_g" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "fat_g" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_custom_only" CHECK ("foods"."source" = 'custom' AND "foods"."created_by" IS NOT NULL AND "foods"."external_id" IS NULL);--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_name_not_blank" CHECK (char_length(btrim("foods"."name")) >= 1);--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_kcal_range" CHECK ("foods"."kcal_per_100g" IS NULL OR ("foods"."kcal_per_100g" >= 0 AND "foods"."kcal_per_100g" <= 1000));--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_protein_range" CHECK ("foods"."protein_g" IS NULL OR ("foods"."protein_g" >= 0 AND "foods"."protein_g" <= 100));--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_carbs_range" CHECK ("foods"."carbs_g" IS NULL OR ("foods"."carbs_g" >= 0 AND "foods"."carbs_g" <= 100));--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_fat_range" CHECK ("foods"."fat_g" IS NULL OR ("foods"."fat_g" >= 0 AND "foods"."fat_g" <= 100));--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_macro_sum" CHECK (coalesce("foods"."protein_g", 0) + coalesce("foods"."carbs_g", 0) + coalesce("foods"."fat_g", 0) <= 105);--> statement-breakpoint
CREATE UNIQUE INDEX "foods_owner_name_unique" ON "foods" USING btree ("created_by",lower("name"));--> statement-breakpoint

-- 6. food_logs: the diary. Old columns stay, kcal and grams stop being required, the macros stop defaulting to 0
ALTER TABLE "food_logs" ALTER COLUMN "grams" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "food_logs" ALTER COLUMN "kcal" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "food_logs" ALTER COLUMN "protein_g" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "food_logs" ALTER COLUMN "protein_g" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "food_logs" ALTER COLUMN "carbs_g" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "food_logs" ALTER COLUMN "carbs_g" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "food_logs" ALTER COLUMN "fat_g" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "food_logs" ALTER COLUMN "fat_g" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "food_logs" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "food_logs" ADD COLUMN "entered_value" numeric(9, 3);--> statement-breakpoint
ALTER TABLE "food_logs" ADD COLUMN "entered_unit" "public"."food_entered_unit";--> statement-breakpoint
ALTER TABLE "food_logs" ADD COLUMN "portion_label" text;--> statement-breakpoint
ALTER TABLE "food_logs" ADD COLUMN "ml" numeric(8, 2);--> statement-breakpoint
ALTER TABLE "food_logs" ADD COLUMN "plan_item_id" uuid;--> statement-breakpoint
ALTER TABLE "food_logs" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "food_logs" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- NOT VALID on purpose and never validated: it applies to every new or updated row, while old rows (written before this migration, none
-- expected) may have no name. Do not run VALIDATE CONSTRAINT on it
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_name_required" CHECK ("food_logs"."name" IS NOT NULL) NOT VALID;--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_name_len" CHECK ("food_logs"."name" IS NULL OR char_length(btrim("food_logs"."name")) BETWEEN 1 AND 120);--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_notes_len" CHECK ("food_logs"."notes" IS NULL OR char_length("food_logs"."notes") <= 500);--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_portion_label_len" CHECK ("food_logs"."portion_label" IS NULL OR char_length(btrim("food_logs"."portion_label")) BETWEEN 1 AND 60);--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_portion_label_iff_portion" CHECK (("food_logs"."entered_unit" IS NOT NULL AND "food_logs"."entered_unit" = 'portion' AND "food_logs"."portion_label" IS NOT NULL) OR (("food_logs"."entered_unit" IS NULL OR "food_logs"."entered_unit" <> 'portion') AND "food_logs"."portion_label" IS NULL));--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_value_with_unit" CHECK (("food_logs"."entered_value" IS NULL) = ("food_logs"."entered_unit" IS NULL));--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_entered_value_range" CHECK ("food_logs"."entered_value" IS NULL OR ("food_logs"."entered_value" > 0 AND "food_logs"."entered_value" <= 100000));--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_grams_range" CHECK ("food_logs"."grams" IS NULL OR ("food_logs"."grams" > 0 AND "food_logs"."grams" <= 5000));--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_ml_range" CHECK ("food_logs"."ml" IS NULL OR ("food_logs"."ml" > 0 AND "food_logs"."ml" <= 5000));--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_kcal_range" CHECK ("food_logs"."kcal" IS NULL OR ("food_logs"."kcal" >= 0 AND "food_logs"."kcal" <= 8000));--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_protein_range" CHECK ("food_logs"."protein_g" IS NULL OR ("food_logs"."protein_g" >= 0 AND "food_logs"."protein_g" <= 1000));--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_carbs_range" CHECK ("food_logs"."carbs_g" IS NULL OR ("food_logs"."carbs_g" >= 0 AND "food_logs"."carbs_g" <= 1000));--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_fat_range" CHECK ("food_logs"."fat_g" IS NULL OR ("food_logs"."fat_g" >= 0 AND "food_logs"."fat_g" <= 1000));--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_one_canonical_amount" CHECK ("food_logs"."grams" IS NULL OR "food_logs"."ml" IS NULL);--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_amount_matches_unit" CHECK ("food_logs"."entered_unit" IS NULL OR CASE "food_logs"."entered_unit"
    WHEN 'g' THEN "food_logs"."grams" IS NOT NULL AND "food_logs"."ml" IS NULL AND abs("food_logs"."grams" - "food_logs"."entered_value") <= 0.01
    WHEN 'oz' THEN "food_logs"."grams" IS NOT NULL AND "food_logs"."ml" IS NULL AND abs("food_logs"."grams" - "food_logs"."entered_value" * 28.349523125) <= 0.01
    WHEN 'portion' THEN "food_logs"."grams" IS NOT NULL AND "food_logs"."ml" IS NULL
    WHEN 'ml' THEN "food_logs"."ml" IS NOT NULL AND "food_logs"."grams" IS NULL AND abs("food_logs"."ml" - "food_logs"."entered_value") <= 0.01
    WHEN 'fl_oz' THEN "food_logs"."ml" IS NOT NULL AND "food_logs"."grams" IS NULL AND abs("food_logs"."ml" - "food_logs"."entered_value" * 29.5735295625) <= 0.01
    WHEN 'cup_liquid' THEN "food_logs"."ml" IS NOT NULL AND "food_logs"."grams" IS NULL AND abs("food_logs"."ml" - "food_logs"."entered_value" * 240) <= 0.01
  END);--> statement-breakpoint
ALTER TABLE "food_logs" ADD CONSTRAINT "food_logs_food_needs_mass_unit" CHECK ("food_logs"."food_id" IS NULL OR "food_logs"."entered_unit" IS NULL OR "food_logs"."entered_unit" IN ('g', 'oz', 'portion'));--> statement-breakpoint

-- 7. New tables
CREATE TABLE "food_portions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"food_id" uuid NOT NULL,
	"label" text NOT NULL,
	"grams" numeric(8, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_portions_label_len" CHECK (char_length(btrim("food_portions"."label")) BETWEEN 1 AND 60),
	CONSTRAINT "food_portions_grams_range" CHECK ("food_portions"."grams" > 0 AND "food_portions"."grams" <= 5000)
);
--> statement-breakpoint
CREATE TABLE "water_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"logged_on" date NOT NULL,
	"entered_value" numeric(9, 3) NOT NULL,
	"entered_unit" "food_entered_unit" NOT NULL,
	"ml" numeric(8, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "water_logs_unit" CHECK ("water_logs"."entered_unit" IN ('ml', 'fl_oz', 'cup_liquid')),
	CONSTRAINT "water_logs_entered_value_range" CHECK ("water_logs"."entered_value" > 0 AND "water_logs"."entered_value" <= 100000),
	CONSTRAINT "water_logs_ml_range" CHECK ("water_logs"."ml" > 0 AND "water_logs"."ml" <= 5000),
	CONSTRAINT "water_logs_amount_matches_unit" CHECK (abs("water_logs"."ml" - "water_logs"."entered_value" * CASE "water_logs"."entered_unit" WHEN 'fl_oz' THEN 29.5735295625 WHEN 'cup_liquid' THEN 240 ELSE 1 END) <= 0.01)
);
--> statement-breakpoint
CREATE TABLE "nutrition_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"nutrition_enabled" boolean DEFAULT false NOT NULL,
	"hide_calories" boolean DEFAULT false NOT NULL,
	"hide_macros" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "food_portions" ADD CONSTRAINT "food_portions_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "water_logs" ADD CONSTRAINT "water_logs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nutrition_preferences" ADD CONSTRAINT "nutrition_preferences_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "food_portions_food_label_unique" ON "food_portions" USING btree ("food_id",lower("label"));--> statement-breakpoint
CREATE INDEX "food_portions_food_id_idx" ON "food_portions" USING btree ("food_id");--> statement-breakpoint
CREATE INDEX "water_logs_user_date" ON "water_logs" USING btree ("user_id","logged_on");--> statement-breakpoint
ALTER TABLE public.food_portions ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.water_logs ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.nutrition_preferences ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

-- 8. Caps per person (ADR 0030), the pattern of app.limit_pending_coach_requests (0009). Assumes READ COMMITTED, the default of Supabase.
-- SECURITY INVOKER: the counts run under row level security, so they only see rows of the caller. A BEFORE ROW trigger runs BEFORE the WITH CHECK
-- of the policy and uses an id the caller wrote, so a function that counted as the owner would tell a stranger how many rows somebody else has
-- (the error 23514 at a threshold) and would take the advisory lock of somebody else. Each function therefore returns early when the owner of the
-- new row is not the caller, and the policy refuses the row as usual. An advisory lock per person (or per food, or per day) so two requests at once
-- cannot both pass. 23514 is a check violation, not a 5xx code. Trigger functions need no EXECUTE for the caller, so nobody has it
CREATE FUNCTION app.limit_foods() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  -- Another person's id: no lock, no count. The row level security policy of the insert refuses it with its usual error.
  -- Without a signed in person (the owner of the database, a migration) the cap still applies
  IF (SELECT auth.uid()) IS NOT NULL AND NEW.created_by IS DISTINCT FROM (SELECT auth.uid()) THEN
    RETURN NEW;
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('foods:' || NEW.created_by::text, 0));
  IF (SELECT pg_catalog.count(*) FROM public.foods f WHERE f.created_by = NEW.created_by) >= 500 THEN
    RAISE EXCEPTION 'limit_reached: at most 500 own foods per person' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION app.limit_food_portions() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  -- A food the caller cannot see (somebody else's) is invisible under row level security: no lock, no count, the policy refuses the row
  IF NOT EXISTS (SELECT 1 FROM public.foods f WHERE f.id = NEW.food_id) THEN
    RETURN NEW;
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('food_portions:' || NEW.food_id::text, 0));
  IF (SELECT pg_catalog.count(*) FROM public.food_portions p WHERE p.food_id = NEW.food_id) >= 20 THEN
    RAISE EXCEPTION 'limit_reached: at most 20 portions per food' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION app.limit_nutrition_targets() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  -- Another person's id: no lock, no count. The row level security policy of the insert refuses it with its usual error.
  -- Without a signed in person (the owner of the database, a migration) the cap still applies
  IF (SELECT auth.uid()) IS NOT NULL AND NEW.user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
    RETURN NEW;
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('nutrition_targets:' || NEW.user_id::text, 0));
  IF (SELECT pg_catalog.count(*) FROM public.nutrition_targets t WHERE t.user_id = NEW.user_id) >= 500 THEN
    RAISE EXCEPTION 'limit_reached: at most 500 target rows per person' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION app.limit_food_logs() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  -- Another person's id: no lock, no count. The row level security policy of the insert refuses it with its usual error.
  -- Without a signed in person (the owner of the database, a migration) the cap still applies
  IF (SELECT auth.uid()) IS NOT NULL AND NEW.user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
    RETURN NEW;
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('food_logs:' || NEW.user_id::text || ':' || NEW.logged_on::text, 0));
  IF (SELECT pg_catalog.count(*) FROM public.food_logs l WHERE l.user_id = NEW.user_id AND l.logged_on = NEW.logged_on) >= 100 THEN
    RAISE EXCEPTION 'limit_reached: at most 100 food entries per person and day' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION app.limit_water_logs() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  -- Another person's id: no lock, no count. The row level security policy of the insert refuses it with its usual error.
  -- Without a signed in person (the owner of the database, a migration) the cap still applies
  IF (SELECT auth.uid()) IS NOT NULL AND NEW.user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
    RETURN NEW;
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('water_logs:' || NEW.user_id::text || ':' || NEW.logged_on::text, 0));
  IF (SELECT pg_catalog.count(*) FROM public.water_logs w WHERE w.user_id = NEW.user_id AND w.logged_on = NEW.logged_on) >= 50 THEN
    RAISE EXCEPTION 'limit_reached: at most 50 water additions per person and day' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- The time of the last change of the preferences is set by the database, whatever the client sends
CREATE FUNCTION app.touch_nutrition_preferences() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.limit_foods(), app.limit_food_portions(), app.limit_nutrition_targets(), app.limit_food_logs(), app.limit_water_logs(), app.touch_nutrition_preferences() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER foods_limit BEFORE INSERT ON public.foods FOR EACH ROW EXECUTE FUNCTION app.limit_foods();--> statement-breakpoint
CREATE TRIGGER food_portions_limit BEFORE INSERT ON public.food_portions FOR EACH ROW EXECUTE FUNCTION app.limit_food_portions();--> statement-breakpoint
CREATE TRIGGER nutrition_targets_limit BEFORE INSERT ON public.nutrition_targets FOR EACH ROW EXECUTE FUNCTION app.limit_nutrition_targets();--> statement-breakpoint
CREATE TRIGGER food_logs_limit BEFORE INSERT ON public.food_logs FOR EACH ROW EXECUTE FUNCTION app.limit_food_logs();--> statement-breakpoint
CREATE TRIGGER water_logs_limit BEFORE INSERT ON public.water_logs FOR EACH ROW EXECUTE FUNCTION app.limit_water_logs();--> statement-breakpoint
CREATE TRIGGER nutrition_preferences_touch BEFORE UPDATE ON public.nutrition_preferences FOR EACH ROW EXECUTE FUNCTION app.touch_nutrition_preferences();--> statement-breakpoint

-- 9. Grants. The table level INSERT and UPDATE of 0001 are REVOKED first: with a table level grant every column grant is meaningless
REVOKE INSERT, UPDATE ON public.food_logs FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE ON public.nutrition_targets FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE ON public.foods FROM authenticated;--> statement-breakpoint

-- The day, the owner and the creation time of a log entry never change after the insert. The id and created_at come from defaults
GRANT INSERT (user_id, logged_on, meal, name, food_id, entered_value, entered_unit, portion_label, grams, ml, kcal, protein_g, carbs_g, fat_g, plan_item_id, notes) ON public.food_logs TO authenticated;--> statement-breakpoint
GRANT UPDATE (meal, name, food_id, entered_value, entered_unit, portion_label, grams, ml, kcal, protein_g, carbs_g, fat_g, plan_item_id, notes) ON public.food_logs TO authenticated;--> statement-breakpoint

-- A target row keeps its owner, its date, its weekday and its source for good. Only the values can be edited (and only from today on)
GRANT INSERT (user_id, valid_from, weekday, kcal, protein_g, carbs_g, fat_g, water_ml, source) ON public.nutrition_targets TO authenticated;--> statement-breakpoint
GRANT UPDATE (kcal, protein_g, carbs_g, fat_g, water_ml) ON public.nutrition_targets TO authenticated;--> statement-breakpoint

-- Own foods: the creator and the source are set at insert and never change, external_id cannot be written at all
GRANT INSERT (name, brand, kcal_per_100g, protein_g, carbs_g, fat_g, created_by) ON public.foods TO authenticated;--> statement-breakpoint
GRANT UPDATE (name, brand, kcal_per_100g, protein_g, carbs_g, fat_g) ON public.foods TO authenticated;--> statement-breakpoint

GRANT SELECT, DELETE ON public.food_portions TO authenticated;--> statement-breakpoint
GRANT INSERT (food_id, label, grams) ON public.food_portions TO authenticated;--> statement-breakpoint
GRANT UPDATE (label, grams) ON public.food_portions TO authenticated;--> statement-breakpoint

GRANT SELECT, DELETE ON public.water_logs TO authenticated;--> statement-breakpoint
GRANT INSERT (user_id, logged_on, entered_value, entered_unit, ml) ON public.water_logs TO authenticated;--> statement-breakpoint
GRANT UPDATE (entered_value, entered_unit, ml) ON public.water_logs TO authenticated;--> statement-breakpoint

-- Like hide_weight (0028): the three flags and the time, never the owner. The row is created by the app on the first change (an upsert)
GRANT SELECT, DELETE ON public.nutrition_preferences TO authenticated;--> statement-breakpoint
GRANT INSERT (user_id, nutrition_enabled, hide_calories, hide_macros) ON public.nutrition_preferences TO authenticated;--> statement-breakpoint
GRANT UPDATE (nutrition_enabled, hide_calories, hide_macros, updated_at) ON public.nutrition_preferences TO authenticated;--> statement-breakpoint

-- 10. Policies. Single owner everywhere. NO coach policy, NO admin policy, nothing for anon
CREATE POLICY food_logs_select ON public.food_logs FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));--> statement-breakpoint
CREATE POLICY food_logs_insert ON public.food_logs FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND app.in_check_in_window(user_id, logged_on));--> statement-breakpoint
CREATE POLICY food_logs_update ON public.food_logs FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()) AND app.in_check_in_window(user_id, logged_on))
WITH CHECK (user_id = (SELECT auth.uid()) AND app.in_check_in_window(user_id, logged_on));--> statement-breakpoint

CREATE POLICY nutrition_targets_select ON public.nutrition_targets FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));--> statement-breakpoint
CREATE POLICY nutrition_targets_insert ON public.nutrition_targets FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND valid_from BETWEEN app.profile_today(user_id) AND app.profile_today(user_id) + 366);--> statement-breakpoint
CREATE POLICY nutrition_targets_update ON public.nutrition_targets FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()) AND valid_from >= app.profile_today(user_id))
WITH CHECK (user_id = (SELECT auth.uid()) AND valid_from >= app.profile_today(user_id));--> statement-breakpoint
-- Provenance: with the new enum only manual and import exist, and nobody writes a coach target any more
CREATE POLICY nutrition_targets_provenance_insert ON public.nutrition_targets AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (source IN ('manual', 'import'));--> statement-breakpoint
CREATE POLICY nutrition_targets_provenance_update ON public.nutrition_targets AS RESTRICTIVE FOR UPDATE TO authenticated
WITH CHECK (source IN ('manual', 'import'));--> statement-breakpoint

CREATE POLICY foods_select ON public.foods FOR SELECT TO authenticated
USING (created_by = (SELECT auth.uid()));--> statement-breakpoint
CREATE POLICY foods_insert ON public.foods FOR INSERT TO authenticated
WITH CHECK (created_by = (SELECT auth.uid()) AND source = 'custom');--> statement-breakpoint
CREATE POLICY foods_update ON public.foods FOR UPDATE TO authenticated
USING (created_by = (SELECT auth.uid()) AND source = 'custom')
WITH CHECK (created_by = (SELECT auth.uid()) AND source = 'custom');--> statement-breakpoint
CREATE POLICY foods_delete ON public.foods FOR DELETE TO authenticated
USING (created_by = (SELECT auth.uid()));--> statement-breakpoint

-- A portion has no owner column, the owner is the creator of the food. The subquery runs under the policies of foods
CREATE POLICY food_portions_select ON public.food_portions FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.foods f WHERE f.id = food_portions.food_id AND f.created_by = (SELECT auth.uid())));--> statement-breakpoint
CREATE POLICY food_portions_insert ON public.food_portions FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.foods f WHERE f.id = food_portions.food_id AND f.created_by = (SELECT auth.uid())));--> statement-breakpoint
CREATE POLICY food_portions_update ON public.food_portions FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.foods f WHERE f.id = food_portions.food_id AND f.created_by = (SELECT auth.uid())))
WITH CHECK (EXISTS (SELECT 1 FROM public.foods f WHERE f.id = food_portions.food_id AND f.created_by = (SELECT auth.uid())));--> statement-breakpoint
CREATE POLICY food_portions_delete ON public.food_portions FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.foods f WHERE f.id = food_portions.food_id AND f.created_by = (SELECT auth.uid())));--> statement-breakpoint
-- The same reference policy as food_logs (0001 section 14): the food must be one the caller can see
CREATE POLICY food_portions_refs_insert ON public.food_portions AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (app.food_visible(food_id));--> statement-breakpoint
CREATE POLICY food_portions_refs_update ON public.food_portions AS RESTRICTIVE FOR UPDATE TO authenticated
WITH CHECK (app.food_visible(food_id));--> statement-breakpoint

CREATE POLICY water_logs_select ON public.water_logs FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));--> statement-breakpoint
CREATE POLICY water_logs_insert ON public.water_logs FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND app.in_check_in_window(user_id, logged_on));--> statement-breakpoint
CREATE POLICY water_logs_update ON public.water_logs FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()) AND app.in_check_in_window(user_id, logged_on))
WITH CHECK (user_id = (SELECT auth.uid()) AND app.in_check_in_window(user_id, logged_on));--> statement-breakpoint
CREATE POLICY water_logs_delete ON public.water_logs FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));--> statement-breakpoint

CREATE POLICY nutrition_preferences_select ON public.nutrition_preferences FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));--> statement-breakpoint
CREATE POLICY nutrition_preferences_insert ON public.nutrition_preferences FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()));--> statement-breakpoint
CREATE POLICY nutrition_preferences_update ON public.nutrition_preferences FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));--> statement-breakpoint
CREATE POLICY nutrition_preferences_delete ON public.nutrition_preferences FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));--> statement-breakpoint

-- 11. export_my_data(): the body of 0024 with the new tables. The key custom_foods stays, food_portions, water_logs and
-- nutrition_preferences are added. Same signature, SECURITY INVOKER, empty search_path, same grants
CREATE OR REPLACE FUNCTION public.export_my_data() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  c_max_rows constant bigint := 50000;
  c_max_bytes constant bigint := 8388608;
  c_max_revisions constant bigint := 500;
  v_user uuid := auth.uid();
  v_gate record;
  v_rows bigint;
  v_bytes bigint;
  v_revisions bigint;
  v_doc jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF NOT app.signed_in_within(60) THEN
    RAISE EXCEPTION 'recent sign in required' USING ERRCODE = '28000';
  END IF;

  SELECT g.allowed, g.retry_after_seconds INTO v_gate FROM public.begin_export_attempt() g;
  IF NOT v_gate.allowed THEN
    RAISE EXCEPTION 'export limit reached' USING ERRCODE = '53400', DETAIL = 'retry_after_seconds=' || v_gate.retry_after_seconds;
  END IF;

  -- The big json first, by count only: a flood of revisions never reaches the measuring of their text
  SELECT count(*) INTO v_revisions
  FROM public.plan_revisions rv JOIN public.programs rp ON rp.id = rv.program_id WHERE rp.user_id = v_user;
  IF v_revisions > c_max_revisions THEN
    RETURN jsonb_build_object('format', 'gym-account-export-error', 'error', 'export_too_large', 'reason', 'plan_revisions',
                              'rows', v_revisions, 'max_rows', c_max_revisions);
  END IF;

  -- The biggest tables first, by count only: an account far over the cap never reaches the sizing of everything else
  SELECT (SELECT count(*) FROM public.health_samples t WHERE t.user_id = v_user)
       + (SELECT count(*) FROM public.set_logs t JOIN public.workout_logs l ON l.id = t.workout_log_id WHERE l.user_id = v_user)
       + (SELECT count(*) FROM public.food_logs t WHERE t.user_id = v_user)
       + (SELECT count(*) FROM public.water_logs t WHERE t.user_id = v_user)
       + (SELECT count(*) FROM public.body_metrics t WHERE t.user_id = v_user)
       + (SELECT count(*) FROM public.run_logs t WHERE t.user_id = v_user)
  INTO v_rows;
  IF v_rows > c_max_rows THEN
    RETURN jsonb_build_object('format', 'gym-account-export-error', 'error', 'export_too_large', 'reason', 'counted',
                              'rows', v_rows, 'max_rows', c_max_rows);
  END IF;

  -- Every table of the document, with the filters of the document. Nested tables go through their parents
  WITH sizes AS (
    SELECT count(*) AS n, 2 * coalesce(sum(pg_column_size(t.*)), 0) AS b FROM public.profiles t WHERE t.id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.coach_clients t WHERE t.client_id = v_user OR t.coach_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.bars t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.exercises t WHERE t.created_by = v_user AND NOT t.is_public
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.exercise_translations t
      JOIN public.exercises e ON e.id = t.exercise_id WHERE e.created_by = v_user AND NOT e.is_public
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.programs t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.program_phases t
      JOIN public.programs p ON p.id = t.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.program_weeks t
      JOIN public.programs p ON p.id = t.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.workouts t
      JOIN public.program_weeks k ON k.id = t.program_week_id JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.workout_sections t
      JOIN public.workouts w ON w.id = t.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id
      JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.workout_exercises t
      JOIN public.workout_sections s ON s.id = t.section_id JOIN public.workouts w ON w.id = s.workout_id
      JOIN public.program_weeks k ON k.id = w.program_week_id JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.run_plans t
      JOIN public.workouts w ON w.id = t.workout_id JOIN public.program_weeks k ON k.id = w.program_week_id
      JOIN public.programs p ON p.id = k.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), coalesce(sum(coalesce(octet_length(t.input_summary::text), 0) + coalesce(octet_length(t.proposal::text), 0) + 200), 0) FROM public.plan_revisions t
      JOIN public.programs p ON p.id = t.program_id WHERE p.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.one_rep_maxes t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.goals t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.test_results t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.workout_logs t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.set_logs t
      JOIN public.workout_logs l ON l.id = t.workout_log_id WHERE l.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.workout_log_prescriptions t
      JOIN public.workout_logs l ON l.id = t.workout_log_id WHERE l.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.run_logs t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.body_metrics t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.daily_check_ins t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.check_in_discomforts t
      JOIN public.daily_check_ins c ON c.id = t.check_in_id WHERE c.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.foods t WHERE t.created_by = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.food_logs t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.nutrition_targets t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.food_portions t
      JOIN public.foods f ON f.id = t.food_id WHERE f.created_by = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.water_logs t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.nutrition_preferences t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.health_samples t WHERE t.user_id = v_user
  )
  SELECT sum(n), sum(b) INTO v_rows, v_bytes FROM sizes;
  IF v_rows > c_max_rows OR v_bytes > c_max_bytes THEN
    RETURN jsonb_build_object('format', 'gym-account-export-error', 'error', 'export_too_large', 'reason', 'measured',
                              'rows', v_rows, 'estimated_bytes', v_bytes, 'max_rows', c_max_rows, 'max_bytes', c_max_bytes);
  END IF;

  v_doc := jsonb_build_object(
    'format', 'gym-account-export',
    'format_version', 1,
    'exported_at', to_jsonb(now()),
    'user_id', v_user,
    'profile', (SELECT to_jsonb(p) FROM public.profiles p WHERE p.id = v_user),
    'programs', (
      SELECT coalesce(jsonb_agg(
        (to_jsonb(pr) - 'created_by') || jsonb_build_object(
          'created_by', CASE WHEN pr.created_by IS NULL THEN NULL WHEN pr.created_by = v_user THEN 'self' ELSE 'other' END,
          'phases', (SELECT coalesce(jsonb_agg(to_jsonb(ph) ORDER BY ph.first_week, ph.id), '[]'::jsonb) FROM public.program_phases ph WHERE ph.program_id = pr.id),
          'weeks', (
            SELECT coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object('workouts', (
              SELECT coalesce(jsonb_agg(to_jsonb(wo) || jsonb_build_object(
                'run_plan', (SELECT to_jsonb(rp) FROM public.run_plans rp WHERE rp.workout_id = wo.id),
                'sections', (
                  SELECT coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('lines', (
                    SELECT coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object(
                      'exercise_slug', (SELECT e.slug FROM public.exercises e WHERE e.id = l.exercise_id AND (e.is_public OR e.created_by = v_user))
                    ) ORDER BY l.position, l.id), '[]'::jsonb)
                    FROM public.workout_exercises l WHERE l.section_id = s.id
                  )) ORDER BY s.position, s.id), '[]'::jsonb)
                  FROM public.workout_sections s WHERE s.workout_id = wo.id
                )
              ) ORDER BY wo.weekday, wo.id), '[]'::jsonb)
              FROM public.workouts wo WHERE wo.program_week_id = w.id
            )) ORDER BY w.week_number, w.id), '[]'::jsonb)
            FROM public.program_weeks w WHERE w.program_id = pr.id
          ),
          'plan_revisions', (SELECT coalesce(jsonb_agg(to_jsonb(rv) ORDER BY rv.created_at, rv.id), '[]'::jsonb) FROM public.plan_revisions rv WHERE rv.program_id = pr.id)
        ) ORDER BY pr.created_at, pr.id), '[]'::jsonb)
      FROM public.programs pr WHERE pr.user_id = v_user
    ),
    'workout_logs', (
      SELECT coalesce(jsonb_agg(to_jsonb(wl) || jsonb_build_object(
        'sets', (
          SELECT coalesce(jsonb_agg(to_jsonb(sl) || jsonb_build_object(
            'exercise_slug', (SELECT e.slug FROM public.exercises e WHERE e.id = sl.exercise_id AND (e.is_public OR e.created_by = v_user))
          ) ORDER BY sl.set_number, sl.id), '[]'::jsonb)
          FROM public.set_logs sl WHERE sl.workout_log_id = wl.id
        ),
        'prescriptions', (
          SELECT coalesce(jsonb_agg(to_jsonb(lp) ORDER BY lp.line_order, lp.workout_exercise_id), '[]'::jsonb)
          FROM public.workout_log_prescriptions lp WHERE lp.workout_log_id = wl.id
        )
      ) ORDER BY wl.performed_on, wl.id), '[]'::jsonb)
      FROM public.workout_logs wl WHERE wl.user_id = v_user
    ),
    'one_rep_maxes', (
      SELECT coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object(
        'exercise_slug', (SELECT e.slug FROM public.exercises e WHERE e.id = m.exercise_id AND (e.is_public OR e.created_by = v_user))
      ) ORDER BY m.measured_on, m.created_at, m.id), '[]'::jsonb)
      FROM public.one_rep_maxes m WHERE m.user_id = v_user
    ),
    'daily_check_ins', (
      SELECT coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'discomforts', (SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.zone), '[]'::jsonb) FROM public.check_in_discomforts d WHERE d.check_in_id = c.id)
      ) ORDER BY c.checked_on, c.id), '[]'::jsonb)
      FROM public.daily_check_ins c WHERE c.user_id = v_user
    ),
    'body_metrics', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.measured_on, t.id), '[]'::jsonb) FROM public.body_metrics t WHERE t.user_id = v_user),
    'goals', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id), '[]'::jsonb) FROM public.goals t WHERE t.user_id = v_user),
    'test_results', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.measured_on, t.id), '[]'::jsonb) FROM public.test_results t WHERE t.user_id = v_user),
    'run_logs', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.performed_on, t.id), '[]'::jsonb) FROM public.run_logs t WHERE t.user_id = v_user),
    'food_logs', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.logged_on, t.id), '[]'::jsonb) FROM public.food_logs t WHERE t.user_id = v_user),
    'nutrition_targets', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.valid_from, t.id), '[]'::jsonb) FROM public.nutrition_targets t WHERE t.user_id = v_user),
    'food_portions', (
      SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY f.name, t.label, t.id), '[]'::jsonb)
      FROM public.food_portions t JOIN public.foods f ON f.id = t.food_id WHERE f.created_by = v_user
    ),
    'water_logs', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.logged_on, t.created_at, t.id), '[]'::jsonb) FROM public.water_logs t WHERE t.user_id = v_user),
    'nutrition_preferences', (SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM public.nutrition_preferences t WHERE t.user_id = v_user),
    'health_samples', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.start_at, t.id), '[]'::jsonb) FROM public.health_samples t WHERE t.user_id = v_user),
    'bars', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at, t.id), '[]'::jsonb) FROM public.bars t WHERE t.user_id = v_user),
    'private_exercises', (
      SELECT coalesce(jsonb_agg(to_jsonb(x) || jsonb_build_object(
        'translations', (SELECT coalesce(jsonb_agg(to_jsonb(tr) ORDER BY tr.locale), '[]'::jsonb) FROM public.exercise_translations tr WHERE tr.exercise_id = x.id)
      ) ORDER BY x.created_at, x.id), '[]'::jsonb)
      FROM public.exercises x WHERE x.created_by = v_user AND NOT x.is_public
    ),
    'custom_foods', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.name, t.id), '[]'::jsonb) FROM public.foods t WHERE t.created_by = v_user),
    'coach_links', (
      SELECT coalesce(jsonb_agg(
        (to_jsonb(k) - 'coach_id' - 'client_id') || jsonb_build_object('my_side', CASE WHEN k.client_id = v_user THEN 'client' ELSE 'coach' END)
        ORDER BY k.requested_at, k.id), '[]'::jsonb)
      FROM public.coach_clients k WHERE k.client_id = v_user OR k.coach_id = v_user
    )
  );

  -- The estimate is not exact: the real size has the last word, with the same answer and the same charge
  IF octet_length(v_doc::text) > c_max_bytes THEN
    RETURN jsonb_build_object('format', 'gym-account-export-error', 'error', 'export_too_large', 'reason', 'built',
                              'rows', v_rows, 'estimated_bytes', octet_length(v_doc::text), 'max_rows', c_max_rows, 'max_bytes', c_max_bytes);
  END IF;
  RETURN v_doc;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.export_my_data() FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.export_my_data() TO authenticated;
