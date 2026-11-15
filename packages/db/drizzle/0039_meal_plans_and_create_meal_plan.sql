-- Nutrition: the prescribed menu and the function that imports it (issue 208, ADR 0030, ADR 0029, ADR 0015).
--
-- WHY. Phase 2 needs a menu (what a professional or the person wrote down to eat) kept APART from what was eaten (food_logs, migration 0038).
-- It must be owned by the person alone (not even a coach with an accepted link, nor an admin, sees it, ADR 0029), it must enter all or nothing
-- from an imported file, and there must be one active menu per person, like programs (ADR 0015).
--
-- WHAT. Everything is in this one file, because drizzle migrate() runs ALL pending migrations in ONE transaction (also on a fresh database and
-- in the PGlite helper): the new enum is created here and used here, and NO ALTER TYPE ... ADD VALUE exists anywhere.
--   1. New enum meal_plan_source (manual, import).
--   2. meal_plans: id, user_id (FK profiles, ON DELETE CASCADE), name (1 to 120), notes (up to 500), starts_on, ends_on (not before starts_on),
--      source (meal_plan_source, default manual), status (the existing program_status type: draft, active, finished; default draft), created_at.
--      A partial unique index allows ONE active plan per person (the database enforces it, not only the app, ADR 0015).
--   3. meal_plan_items: id, meal_plan_id (FK meal_plans, ON DELETE CASCADE), weekday (1 to 7 or null for every day), meal (the existing meal
--      type), position, food_id (FK foods, ON DELETE SET NULL), name (1 to 120), entered_value, entered_unit (food_entered_unit),
--      portion_label, grams, ml, kcal, protein_g, carbs_g, fat_g (as written in the plan, all optional) and notes (up to 200). The same unit and
--      range CHECKs as food_logs: portion_label is not null if and only if the unit is portion, a value and a unit come together, one canonical
--      amount (grams or ml), the canonical value matches the entered one, a food needs g, oz or portion. No column is shared with food_logs.
--   4. Caps per person (ADR 0030), the pattern of 0038: 20 plans per person and 600 items per plan, by BEFORE INSERT triggers that are
--      SECURITY INVOKER (counts under row level security), with an empty search_path, that return early when the row is not the caller's (no
--      lock and no count for somebody else), take an advisory lock so two requests at once cannot both pass, and raise 23514 with the prefix
--      limit_reached:. Closed to PUBLIC, anon and authenticated. NOTE for the app: INSERT ... ON CONFLICT DO UPDATE still fires them.
--   5. Row level security, SINGLE OWNER. meal_plans: select, insert, update, delete for user_id = auth.uid(). meal_plan_items: the same through
--      the plan (the subquery runs under the policies of meal_plans). NO coach policy, NO admin policy, nothing for anon. Restrictive
--      reference policies meal_plan_items_refs_insert and _update use app.food_visible(food_id) (0001 section 14): the food of ANOTHER person is
--      refused. Column grants: INSERT of meal_plans does not include status (a plan always starts as a draft); UPDATE never includes user_id,
--      source or created_at; UPDATE of an item never includes meal_plan_id.
--   6. public.create_meal_plan(p_plan jsonb) RETURNS uuid, modelled on create_program: SECURITY INVOKER, SET search_path = '', no owner
--      argument (the owner is auth.uid()), REVOKE from PUBLIC and anon, GRANT to authenticated. It creates ONLY the menu, as a draft, with its
--      items and the own foods (and their portions) that the person chose to create in the preview, in the same transaction, so a failure leaves
--      nothing. It does NOT write targets: targets are independent of any menu and are loaded in a separate explicit step (issue 211, an
--      ordinary insert under the policies of nutrition_targets). The payload shape is validated in SQL (see below) with fixed messages that
--      never echo the input.
--   7. export_my_data() is replaced (CREATE OR REPLACE, same signature and grants): every key it had stays, and meal_plans (each with items)
--      is ADDED, in the document and in the size estimate. Erasure: both tables cascade from profiles, so erase_my_account needs no change.
--
-- WHAT IS NOT HERE (on purpose). activate_meal_plan, finish_meal_plan and the removal of a plan belong to issue 212 (the screen of the menu of
--   the day, "Activar, terminar y quitar un menu con las reglas del ADR 0015"): ADR 0030 lists them neither for 0038 nor for 0039. The database
--   already enforces the one active plan per person with the index, and the owner can update status, starts_on and ends_on (like programs), so
--   212 can add its functions with the date window without touching these tables. 212 may tighten the grant when it adds them.
--
-- PAYLOAD of create_meal_plan (jsonb object, strict: a key not listed is an error). Errors have fixed texts, never the text of the input:
--   name (required text), notes, starts_on, ends_on (YYYY-MM-DD), source ('manual' default, or 'import'),
--   foods: up to 200 of { key (text, unique in the call), name, kcal_per_100g, protein_g, carbs_g, fat_g, portions: up to 20 of { label, grams } }
--   items: up to 600 of { weekday (1 to 7), meal, position, food_id (an own food) or food_key (a food of foods), name (required), entered_value,
--          entered_unit, portion_label, grams, ml, kcal, protein_g, carbs_g, fat_g, notes }
--   Fixed prefixes: invalid_plan: (23514) for the shape, a value out of range, a duplicate food or an unknown food; limit_reached: (23514) for
--   the caps and the size (600000 bytes); 42501 'not signed in' without a person. A portion needs a food (write time only, as ADR 0030 says),
--   its label must be one of the portions of that food (sent in foods of the same call, or the person's own food_portions) and grams must be
--   entered_value times the grams of that portion (0.01 tolerance). Text is checked too: no control characters (tab and line breaks only in
--   notes), no U+2028, U+2029 or bidi controls, and no name empty after removing whitespace and invisible characters. There is no brand in the payload.
--   The canonical grams or ml are sent by the app (a cup of a food is its own portion with its grams) and the CHECKs verify they match the unit.
--
-- BEHAVIOUR NOTES.
--   * Prescribed (meal_plans, nutrition_targets) and performed (food_logs, water_logs) data never share a table. Copying a line to the log is a
--     user action that inserts a food_logs row with plan_item_id (a plain uuid) and leaves the menu line as it was.
--   * Deleting a food keeps the menu line: food_id is ON DELETE SET NULL and name, amount and values live in the line itself.
--   * A weekday item REPLACES the every-day items of the same meal only (ADR 0030): that is a display rule of the app, nothing here depends on it.
--   * The ranges are sanity ranges against typing mistakes and hostile input. They are not health limits (ADR 0029).
--   * A plan with no items is allowed (an empty draft the person fills later).
--   * KNOWN, documented on purpose: the owner can update status directly, so a finished plan can be set back to active when none is active
--     (programs behave the same). Issue 212 closes it with its functions. The grant is not changed here.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no personal data; run on QAE and gym-dev, every "expected" must hold or something is not at 0038):
--   -- A. 0038 is applied and 0039 is not (expected: the three 0038 flags true, then false, false, false, false)
--   SELECT to_regclass('public.food_portions') IS NOT NULL AS has_food_portions, to_regclass('public.nutrition_preferences') IS NOT NULL AS has_preferences,
--          to_regprocedure('app.limit_water_logs()') IS NOT NULL AS has_0038_caps,
--          to_regclass('public.meal_plans') IS NOT NULL AS has_meal_plans, to_regclass('public.meal_plan_items') IS NOT NULL AS has_meal_plan_items,
--          EXISTS (SELECT 1 FROM pg_type WHERE typname = 'meal_plan_source') AS has_enum,
--          to_regprocedure('public.create_meal_plan(jsonb)') IS NOT NULL AS has_function;
--   -- B. The row counts that must be the same after (nothing is rewritten)
--   SELECT (SELECT count(*) FROM public.profiles) AS profiles, (SELECT count(*) FROM public.foods) AS foods, (SELECT count(*) FROM public.food_portions) AS food_portions,
--          (SELECT count(*) FROM public.food_logs) AS food_logs, (SELECT count(*) FROM public.nutrition_targets) AS nutrition_targets, (SELECT count(*) FROM public.programs) AS programs;
--   -- C. export_my_data() does not name meal_plans yet (expected: false)
--   SELECT position('''meal_plans''' IN pg_get_functiondef('public.export_my_data()'::regprocedure)) > 0 AS exports_meal_plans;
--   -- D. The names this file creates are free (expected: 0 rows each)
--   SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('meal_plans', 'meal_plan_items', 'meal_plans_one_active_per_user', 'meal_plans_user', 'meal_plan_items_plan', 'meal_plan_items_food_id_idx');
--   SELECT proname FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname IN ('limit_meal_plans', 'limit_meal_plan_items');
--
-- AUDIT AFTER APPLYING (counts and flags only):
--   -- 1. The enum exists with its labels (expected: manual,import) and the tables are empty (expected: 0)
--   SELECT t.typname, string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid WHERE t.typname = 'meal_plan_source' GROUP BY 1;
--   SELECT (SELECT count(*) FROM public.meal_plans) + (SELECT count(*) FROM public.meal_plan_items) AS new_rows;
--   -- 2. Policies (expected: meal_plans 4, meal_plan_items 6 of which 2 restrictive) and NONE mentions coach_can, is_coach, is_admin or 'coach' (expected 0 rows)
--   SELECT tablename, count(*), count(*) FILTER (WHERE NOT permissive) AS restrictive FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('meal_plans', 'meal_plan_items') GROUP BY 1 ORDER BY 1;
--   SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('meal_plans', 'meal_plan_items')
--     AND (coalesce(qual, '') || coalesce(with_check, '')) ~ '(coach_can|is_coach|is_admin|''coach'')';
--   -- 3. Row level security is on, and anon has nothing on the new tables (expected: 2 rows with true, then 0 rows)
--   SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('meal_plans', 'meal_plan_items') ORDER BY 1;
--   SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee = 'anon' AND table_name IN ('meal_plans', 'meal_plan_items');
--   -- 4. Column grants for authenticated (expected: INSERT of meal_plans has no status; UPDATE has neither user_id, source, created_at nor meal_plan_id)
--   SELECT table_name, privilege_type, string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.column_privileges
--     WHERE table_schema = 'public' AND grantee = 'authenticated' AND privilege_type IN ('INSERT', 'UPDATE') AND table_name IN ('meal_plans', 'meal_plan_items') GROUP BY 1, 2 ORDER BY 1, 2;
--   -- 5. The one active plan index exists (expected: 1 row, partial on status = 'active')
--   SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'meal_plans_one_active_per_user';
--   -- 6. The two cap functions: invoker, empty search_path, closed to PUBLIC, anon and authenticated (expected: false, {search_path=""}, false, false, false)
--   SELECT p.proname, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--     FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('limit_meal_plans', 'limit_meal_plan_items');
--   -- 7. create_meal_plan: one argument of type jsonb, invoker, empty search_path, anon no, authenticated yes, PUBLIC no (expected: jsonb, false, {search_path=""}, false, true, false)
--   SELECT p.oid::regprocedure AS fn, p.proargtypes::regtype[] AS args, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--     FROM pg_proc p WHERE p.oid = 'public.create_meal_plan(jsonb)'::regprocedure;
--   -- 8. export_my_data keeps the same shape and names the new key and the old ones (expected: false, {search_path=""}, false, true, then true for all four)
--   SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          position('''meal_plans''' IN pg_get_functiondef(p.oid)) > 0 AS has_meal_plans, position('''custom_foods''' IN pg_get_functiondef(p.oid)) > 0 AS keeps_custom_foods,
--          position('''food_portions''' IN pg_get_functiondef(p.oid)) > 0 AS keeps_portions, position('''water_logs''' IN pg_get_functiondef(p.oid)) > 0 AS keeps_water
--     FROM pg_proc p WHERE p.oid = 'public.export_my_data()'::regprocedure;
--   -- 9. The counts of audit B are the same (nothing was rewritten)
--
-- REHEARSAL (QAE first, then gym-dev, owner decision of 2026-11-15; this file is never applied by an agent):
--   1. On QAE run the BEFORE audit and keep the numbers. Expected: A as written, C false, D no rows.
--   2. Apply the migration in ONE transaction (pnpm db:migrate:qae). It must finish without error. It reads no row and changes no row, so it
--      cannot stop on data. If it fails nothing is changed (the whole migration is one transaction).
--   3. Run the AFTER audit. Then, signed in as a TEST user of QAE (never a real person), by hand:
--        select public.create_meal_plan('{"name":"Rehearsal","items":[{"meal":"lunch","name":"Test item","entered_value":100,"entered_unit":"g","grams":100}]}'::jsonb);
--      returns an id; the plan is a draft with one item; a second call with a bad item (for example "meal":"brunch") fails with invalid_plan: and leaves no
--      second plan; as anon the call is refused; an accepted coach link reads no meal_plans row. Delete the rehearsal plan afterwards (delete on meal_plans).
--   4. Run the tests: pnpm --filter @gym/db test (they apply every migration on PGlite in one transaction and on a database upgraded from 0038 with rows).
--   5. Only then gym-dev. Log the rehearsal in the Notion log.
--
-- ROLLBACK (additive: no old row, column, policy or type is changed, only export_my_data is replaced). Roll the app back first (it does not
-- use these tables before issue 211), then in ONE transaction:
--   CREATE OR REPLACE public.export_my_data() with the body of 0038 (it differs from this one only in the meal_plans lines);
--   DROP FUNCTION public.create_meal_plan(jsonb);
--   DROP TABLE public.meal_plan_items, public.meal_plans;   -- their policies, grants, indexes and cap triggers go with them
--   DROP FUNCTION app.limit_meal_plan_items(), app.limit_meal_plans();
--   DROP TYPE public.meal_plan_source;
--   No enum value was added, so there is no enum change to undo. DATA LOST on rollback: every menu and its lines (the log, targets and foods stay).
--
-- COMPATIBILITY and ORDER. APPLY THE MIGRATION FIRST, THEN DEPLOY THE APP. The previous app does not use these tables or the function: apps/web
--   and packages have no query, type or call for meal_plans, meal_plan_items or create_meal_plan (searched with grep before this migration).
--   Its export route and the account export read export_my_data(), which keeps every key it had and adds meal_plans, so it works on the new
--   schema (the key is new, nothing reads it). The new app (issue 211 and later) against the old schema would fail on the missing tables and
--   function, so the migration goes first. Nothing already stored is touched.

CREATE TYPE "public"."meal_plan_source" AS ENUM('manual', 'import');--> statement-breakpoint
CREATE TABLE "meal_plan_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meal_plan_id" uuid NOT NULL,
	"weekday" smallint,
	"meal" "meal" NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	"food_id" uuid,
	"name" text NOT NULL,
	"entered_value" numeric(9, 3),
	"entered_unit" "food_entered_unit",
	"portion_label" text,
	"grams" numeric(8, 2),
	"ml" numeric(8, 2),
	"kcal" numeric(8, 2),
	"protein_g" numeric(8, 2),
	"carbs_g" numeric(8, 2),
	"fat_g" numeric(8, 2),
	"notes" text,
	CONSTRAINT "meal_plan_items_weekday_range" CHECK ("meal_plan_items"."weekday" IS NULL OR "meal_plan_items"."weekday" BETWEEN 1 AND 7),
	CONSTRAINT "meal_plan_items_position_range" CHECK ("meal_plan_items"."position" BETWEEN 0 AND 9999),
	CONSTRAINT "meal_plan_items_name_len" CHECK (char_length(btrim("meal_plan_items"."name")) BETWEEN 1 AND 120),
	CONSTRAINT "meal_plan_items_notes_len" CHECK ("meal_plan_items"."notes" IS NULL OR char_length("meal_plan_items"."notes") <= 200),
	CONSTRAINT "meal_plan_items_portion_label_len" CHECK ("meal_plan_items"."portion_label" IS NULL OR char_length(btrim("meal_plan_items"."portion_label")) BETWEEN 1 AND 60),
	CONSTRAINT "meal_plan_items_portion_label_iff_portion" CHECK (("meal_plan_items"."entered_unit" IS NOT NULL AND "meal_plan_items"."entered_unit" = 'portion' AND "meal_plan_items"."portion_label" IS NOT NULL) OR (("meal_plan_items"."entered_unit" IS NULL OR "meal_plan_items"."entered_unit" <> 'portion') AND "meal_plan_items"."portion_label" IS NULL)),
	CONSTRAINT "meal_plan_items_value_with_unit" CHECK (("meal_plan_items"."entered_value" IS NULL) = ("meal_plan_items"."entered_unit" IS NULL)),
	CONSTRAINT "meal_plan_items_entered_value_range" CHECK ("meal_plan_items"."entered_value" IS NULL OR ("meal_plan_items"."entered_value" > 0 AND "meal_plan_items"."entered_value" <= 100000)),
	CONSTRAINT "meal_plan_items_grams_range" CHECK ("meal_plan_items"."grams" IS NULL OR ("meal_plan_items"."grams" > 0 AND "meal_plan_items"."grams" <= 5000)),
	CONSTRAINT "meal_plan_items_ml_range" CHECK ("meal_plan_items"."ml" IS NULL OR ("meal_plan_items"."ml" > 0 AND "meal_plan_items"."ml" <= 5000)),
	CONSTRAINT "meal_plan_items_kcal_range" CHECK ("meal_plan_items"."kcal" IS NULL OR ("meal_plan_items"."kcal" >= 0 AND "meal_plan_items"."kcal" <= 8000)),
	CONSTRAINT "meal_plan_items_protein_range" CHECK ("meal_plan_items"."protein_g" IS NULL OR ("meal_plan_items"."protein_g" >= 0 AND "meal_plan_items"."protein_g" <= 1000)),
	CONSTRAINT "meal_plan_items_carbs_range" CHECK ("meal_plan_items"."carbs_g" IS NULL OR ("meal_plan_items"."carbs_g" >= 0 AND "meal_plan_items"."carbs_g" <= 1000)),
	CONSTRAINT "meal_plan_items_fat_range" CHECK ("meal_plan_items"."fat_g" IS NULL OR ("meal_plan_items"."fat_g" >= 0 AND "meal_plan_items"."fat_g" <= 1000)),
	CONSTRAINT "meal_plan_items_one_canonical_amount" CHECK ("meal_plan_items"."grams" IS NULL OR "meal_plan_items"."ml" IS NULL),
	CONSTRAINT "meal_plan_items_amount_matches_unit" CHECK ("meal_plan_items"."entered_unit" IS NULL OR CASE "meal_plan_items"."entered_unit"
    WHEN 'g' THEN "meal_plan_items"."grams" IS NOT NULL AND "meal_plan_items"."ml" IS NULL AND abs("meal_plan_items"."grams" - "meal_plan_items"."entered_value") <= 0.01
    WHEN 'oz' THEN "meal_plan_items"."grams" IS NOT NULL AND "meal_plan_items"."ml" IS NULL AND abs("meal_plan_items"."grams" - "meal_plan_items"."entered_value" * 28.349523125) <= 0.01
    WHEN 'portion' THEN "meal_plan_items"."grams" IS NOT NULL AND "meal_plan_items"."ml" IS NULL
    WHEN 'ml' THEN "meal_plan_items"."ml" IS NOT NULL AND "meal_plan_items"."grams" IS NULL AND abs("meal_plan_items"."ml" - "meal_plan_items"."entered_value") <= 0.01
    WHEN 'fl_oz' THEN "meal_plan_items"."ml" IS NOT NULL AND "meal_plan_items"."grams" IS NULL AND abs("meal_plan_items"."ml" - "meal_plan_items"."entered_value" * 29.5735295625) <= 0.01
    WHEN 'cup_liquid' THEN "meal_plan_items"."ml" IS NOT NULL AND "meal_plan_items"."grams" IS NULL AND abs("meal_plan_items"."ml" - "meal_plan_items"."entered_value" * 240) <= 0.01
  END),
	CONSTRAINT "meal_plan_items_food_needs_mass_unit" CHECK ("meal_plan_items"."food_id" IS NULL OR "meal_plan_items"."entered_unit" IS NULL OR "meal_plan_items"."entered_unit" IN ('g', 'oz', 'portion'))
);
--> statement-breakpoint
CREATE TABLE "meal_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"notes" text,
	"starts_on" date,
	"ends_on" date,
	"source" "meal_plan_source" DEFAULT 'manual' NOT NULL,
	"status" "program_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meal_plans_name_len" CHECK (char_length(btrim("meal_plans"."name")) BETWEEN 1 AND 120),
	CONSTRAINT "meal_plans_notes_len" CHECK ("meal_plans"."notes" IS NULL OR char_length("meal_plans"."notes") <= 500),
	CONSTRAINT "meal_plans_dates_order" CHECK ("meal_plans"."starts_on" IS NULL OR "meal_plans"."ends_on" IS NULL OR "meal_plans"."ends_on" >= "meal_plans"."starts_on")
);
--> statement-breakpoint
ALTER TABLE "meal_plan_items" ADD CONSTRAINT "meal_plan_items_meal_plan_id_meal_plans_id_fk" FOREIGN KEY ("meal_plan_id") REFERENCES "public"."meal_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plan_items" ADD CONSTRAINT "meal_plan_items_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meal_plan_items_plan" ON "meal_plan_items" USING btree ("meal_plan_id");--> statement-breakpoint
CREATE INDEX "meal_plan_items_food_id_idx" ON "meal_plan_items" USING btree ("food_id");--> statement-breakpoint
CREATE INDEX "meal_plans_user" ON "meal_plans" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "meal_plans_one_active_per_user" ON "meal_plans" USING btree ("user_id") WHERE "meal_plans"."status" = 'active';

--> statement-breakpoint
ALTER TABLE public.meal_plans ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.meal_plan_items ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

-- 2. Caps per person (ADR 0030), the pattern of 0038 (read the comment of section 8 there). SECURITY INVOKER: the counts run under row level
-- security. Each function returns early when the row is not the caller's, so no lock is taken and no count leaks for somebody else
CREATE FUNCTION app.limit_meal_plans() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  -- Another person's id: no lock, no count. The row level security policy of the insert refuses it with its usual error.
  -- Without a signed in person (the owner of the database, a migration) the cap still applies
  IF (SELECT auth.uid()) IS NOT NULL AND NEW.user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
    RETURN NEW;
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('meal_plans:' || NEW.user_id::text, 0));
  IF (SELECT pg_catalog.count(*) FROM public.meal_plans m WHERE m.user_id = NEW.user_id) >= 20 THEN
    RAISE EXCEPTION 'limit_reached: at most 20 menus per person' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION app.limit_meal_plan_items() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  -- A plan the caller cannot see (somebody else's) is invisible under row level security: no lock, no count, the policy refuses the row
  IF NOT EXISTS (SELECT 1 FROM public.meal_plans m WHERE m.id = NEW.meal_plan_id) THEN
    RETURN NEW;
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('meal_plan_items:' || NEW.meal_plan_id::text, 0));
  IF (SELECT pg_catalog.count(*) FROM public.meal_plan_items i WHERE i.meal_plan_id = NEW.meal_plan_id) >= 600 THEN
    RAISE EXCEPTION 'limit_reached: at most 600 items per menu' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.limit_meal_plans(), app.limit_meal_plan_items() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER meal_plans_limit BEFORE INSERT ON public.meal_plans FOR EACH ROW EXECUTE FUNCTION app.limit_meal_plans();--> statement-breakpoint
CREATE TRIGGER meal_plan_items_limit BEFORE INSERT ON public.meal_plan_items FOR EACH ROW EXECUTE FUNCTION app.limit_meal_plan_items();--> statement-breakpoint

-- 3. Grants, by column. Nothing for anon (the default privileges of 0001 give it nothing). A new plan is always a draft: status is not insertable.
-- The owner, the origin and the creation time never change after the insert. An item never moves to another plan
GRANT SELECT, DELETE ON public.meal_plans TO authenticated;--> statement-breakpoint
GRANT INSERT (user_id, name, notes, starts_on, ends_on, source) ON public.meal_plans TO authenticated;--> statement-breakpoint
GRANT UPDATE (name, notes, starts_on, ends_on, status) ON public.meal_plans TO authenticated;--> statement-breakpoint
GRANT SELECT, DELETE ON public.meal_plan_items TO authenticated;--> statement-breakpoint
GRANT INSERT (meal_plan_id, weekday, meal, position, food_id, name, entered_value, entered_unit, portion_label, grams, ml, kcal, protein_g, carbs_g, fat_g, notes) ON public.meal_plan_items TO authenticated;--> statement-breakpoint
GRANT UPDATE (weekday, meal, position, food_id, name, entered_value, entered_unit, portion_label, grams, ml, kcal, protein_g, carbs_g, fat_g, notes) ON public.meal_plan_items TO authenticated;--> statement-breakpoint

-- 4. Policies. Single owner. NO coach policy, NO admin policy, nothing for anon
CREATE POLICY meal_plans_select ON public.meal_plans FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));--> statement-breakpoint
CREATE POLICY meal_plans_insert ON public.meal_plans FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()));--> statement-breakpoint
CREATE POLICY meal_plans_update ON public.meal_plans FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));--> statement-breakpoint
CREATE POLICY meal_plans_delete ON public.meal_plans FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));--> statement-breakpoint

-- An item has no owner column, the owner is the one of the plan. The subquery runs under the policies of meal_plans
CREATE POLICY meal_plan_items_select ON public.meal_plan_items FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.meal_plans m WHERE m.id = meal_plan_items.meal_plan_id AND m.user_id = (SELECT auth.uid())));--> statement-breakpoint
CREATE POLICY meal_plan_items_insert ON public.meal_plan_items FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.meal_plans m WHERE m.id = meal_plan_items.meal_plan_id AND m.user_id = (SELECT auth.uid())));--> statement-breakpoint
CREATE POLICY meal_plan_items_update ON public.meal_plan_items FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.meal_plans m WHERE m.id = meal_plan_items.meal_plan_id AND m.user_id = (SELECT auth.uid())))
WITH CHECK (EXISTS (SELECT 1 FROM public.meal_plans m WHERE m.id = meal_plan_items.meal_plan_id AND m.user_id = (SELECT auth.uid())));--> statement-breakpoint
CREATE POLICY meal_plan_items_delete ON public.meal_plan_items FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.meal_plans m WHERE m.id = meal_plan_items.meal_plan_id AND m.user_id = (SELECT auth.uid())));--> statement-breakpoint
-- The same reference policy as food_logs (0001 section 14) and food_portions (0038): the food must be one the caller can see, so the food of
-- another person is refused. app.food_visible asks public.foods under its creator only policies
CREATE POLICY meal_plan_items_refs_insert ON public.meal_plan_items AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (app.food_visible(food_id));--> statement-breakpoint
CREATE POLICY meal_plan_items_refs_update ON public.meal_plan_items AS RESTRICTIVE FOR UPDATE TO authenticated
WITH CHECK (app.food_visible(food_id));--> statement-breakpoint

-- 5. public.create_meal_plan(jsonb), modelled on create_program (0027): INVOKER, empty search_path, the owner is auth.uid() and cannot be passed.
-- Every write goes through the policies, the grants and the CHECKs above, like any insert of the person. The messages are fixed texts: they never
-- repeat what the person sent (health data does not travel in an error). A constraint violation is re-raised as invalid_plan: with the NAME of
-- the constraint only (the original error would carry the failing row in its DETAIL)
CREATE FUNCTION public.create_meal_plan(p_plan jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  c_plan_keys constant text[] := ARRAY['name', 'notes', 'starts_on', 'ends_on', 'source', 'foods', 'items'];
  c_food_keys constant text[] := ARRAY['key', 'name', 'kcal_per_100g', 'protein_g', 'carbs_g', 'fat_g', 'portions'];
  c_portion_keys constant text[] := ARRAY['label', 'grams'];
  c_item_keys constant text[] := ARRAY['weekday', 'meal', 'position', 'food_id', 'food_key', 'name', 'entered_value', 'entered_unit', 'portion_label',
                                       'grams', 'ml', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'notes'];
  c_item_numbers constant text[] := ARRAY['entered_value', 'grams', 'ml', 'kcal', 'protein_g', 'carbs_g', 'fat_g'];
  c_food_numbers constant text[] := ARRAY['kcal_per_100g', 'protein_g', 'carbs_g', 'fat_g'];
  -- Text hygiene backstop (the app validates too): no control characters (tab and line breaks only in notes), no line or paragraph
  -- separators, no bidi controls, and a name is not empty once whitespace and invisible characters (nbsp, zero width, soft hyphen) are removed
  c_bad_text constant text := '[--  ‪-‮⁦-⁩]';
  c_bad_note constant text := '[---  ‪-‮⁦-⁩]';
  c_blank constant text := '^[[:space:] ­͏؜ᅟᅠ ᠎ -‏ -  -⁯⠀　ㅤ﻿]*$';
  v_plan uuid;
  v_weekday smallint;
  v_pgrams numeric;
  v_foods jsonb;
  v_items jsonb;
  v_portions jsonb;
  v_new jsonb := '{}'::jsonb;
  v_new_id uuid;
  v_food uuid;
  v_key text;
  v_text text;
  v_num numeric;
  v_position integer;
  v_ordinal bigint;
  v_constraint text;
  v_message text;
  food jsonb;
  portion jsonb;
  item jsonb;
  k text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_plan IS NULL OR jsonb_typeof(p_plan) <> 'object' THEN
    RAISE EXCEPTION 'invalid_plan: the plan must be a JSON object' USING ERRCODE = '23514';
  END IF;
  -- pg_column_size measures the stored datum (as in create_program): a second guard, the caps by count are the real protection
  IF pg_column_size(p_plan) > 600000 THEN
    RAISE EXCEPTION 'limit_reached: plan too large' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_plan) AS t(key) WHERE t.key <> ALL (c_plan_keys)) THEN
    RAISE EXCEPTION 'invalid_plan: the plan has a key that is not part of the format' USING ERRCODE = '23514';
  END IF;

  -- The plan itself
  IF jsonb_typeof(p_plan -> 'name') IS DISTINCT FROM 'string' OR char_length(btrim(p_plan ->> 'name')) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'invalid_plan: name must be text of 1 to 120 characters' USING ERRCODE = '23514';
  END IF;
  IF p_plan ->> 'name' ~ c_bad_text OR p_plan ->> 'name' ~ c_blank OR p_plan ->> 'notes' ~ c_bad_note THEN
    RAISE EXCEPTION 'invalid_plan: text has characters that are not allowed or a name is empty' USING ERRCODE = '23514';
  END IF;
  FOREACH k IN ARRAY ARRAY['notes', 'starts_on', 'ends_on', 'source'] LOOP
    IF p_plan ? k AND jsonb_typeof(p_plan -> k) NOT IN ('string', 'null') THEN
      RAISE EXCEPTION 'invalid_plan: notes, starts_on, ends_on and source must be text' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  FOREACH k IN ARRAY ARRAY['starts_on', 'ends_on'] LOOP
    IF p_plan ->> k IS NOT NULL AND p_plan ->> k !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      RAISE EXCEPTION 'invalid_plan: starts_on and ends_on must be dates written YYYY-MM-DD' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  IF p_plan ->> 'source' IS NOT NULL AND p_plan ->> 'source' NOT IN ('manual', 'import') THEN
    RAISE EXCEPTION 'invalid_plan: source must be manual or import' USING ERRCODE = '23514';
  END IF;

  v_foods := coalesce(nullif(p_plan -> 'foods', 'null'::jsonb), '[]'::jsonb);
  v_items := coalesce(nullif(p_plan -> 'items', 'null'::jsonb), '[]'::jsonb);
  IF jsonb_typeof(v_foods) <> 'array' OR jsonb_typeof(v_items) <> 'array' THEN
    RAISE EXCEPTION 'invalid_plan: foods and items must be lists' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(v_foods) > 200 THEN
    RAISE EXCEPTION 'limit_reached: too many foods' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(v_items) > 600 THEN
    RAISE EXCEPTION 'limit_reached: too many items' USING ERRCODE = '23514';
  END IF;

  -- Own foods the person chose to create in the preview. Before the plan, in the same transaction. They go through the policies of foods
  -- and food_portions like any insert of the person: the creator is the caller, the source is custom, the caps and the unique names apply
  FOR food IN SELECT value FROM jsonb_array_elements(v_foods) LOOP
    IF jsonb_typeof(food) <> 'object' THEN
      RAISE EXCEPTION 'invalid_plan: each food must be an object' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(food) AS t(key) WHERE t.key <> ALL (c_food_keys)) THEN
      RAISE EXCEPTION 'invalid_plan: a food has a key that is not part of the format' USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(food -> 'key') IS DISTINCT FROM 'string' OR char_length(food ->> 'key') NOT BETWEEN 1 AND 60 OR v_new ? (food ->> 'key') THEN
      RAISE EXCEPTION 'invalid_plan: each food needs a key of 1 to 60 characters, different from the others' USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(food -> 'name') IS DISTINCT FROM 'string' OR char_length(btrim(food ->> 'name')) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'invalid_plan: a food name must be text of 1 to 120 characters' USING ERRCODE = '23514';
    END IF;
    IF food ->> 'name' ~ c_bad_text OR food ->> 'name' ~ c_blank THEN
      RAISE EXCEPTION 'invalid_plan: text has characters that are not allowed or a name is empty' USING ERRCODE = '23514';
    END IF;
    FOREACH k IN ARRAY c_food_numbers LOOP
      IF food ? k AND jsonb_typeof(food -> k) NOT IN ('number', 'null') THEN
        RAISE EXCEPTION 'invalid_plan: the values of a food must be numbers' USING ERRCODE = '23514';
      END IF;
    END LOOP;
    v_portions := coalesce(nullif(food -> 'portions', 'null'::jsonb), '[]'::jsonb);
    IF jsonb_typeof(v_portions) <> 'array' THEN
      RAISE EXCEPTION 'invalid_plan: the portions of a food must be a list' USING ERRCODE = '23514';
    END IF;
    IF jsonb_array_length(v_portions) > 20 THEN
      RAISE EXCEPTION 'limit_reached: too many portions in a food' USING ERRCODE = '23514';
    END IF;
    FOR portion IN SELECT value FROM jsonb_array_elements(v_portions) LOOP
      IF jsonb_typeof(portion) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(portion) AS t(key) WHERE t.key <> ALL (c_portion_keys))
         OR jsonb_typeof(portion -> 'label') IS DISTINCT FROM 'string' OR jsonb_typeof(portion -> 'grams') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'invalid_plan: a portion needs a text label and a number of grams' USING ERRCODE = '23514';
      END IF;
      IF portion ->> 'label' ~ c_bad_text OR portion ->> 'label' ~ c_blank THEN
        RAISE EXCEPTION 'invalid_plan: text has characters that are not allowed or a name is empty' USING ERRCODE = '23514';
      END IF;
    END LOOP;

    INSERT INTO public.foods (name, kcal_per_100g, protein_g, carbs_g, fat_g, created_by)
    VALUES (food ->> 'name', (food ->> 'kcal_per_100g')::numeric, (food ->> 'protein_g')::numeric,
            (food ->> 'carbs_g')::numeric, (food ->> 'fat_g')::numeric, v_user)
    RETURNING id INTO v_new_id;
    FOR portion IN SELECT value FROM jsonb_array_elements(v_portions) LOOP
      INSERT INTO public.food_portions (food_id, label, grams)
      VALUES (v_new_id, portion ->> 'label', (portion ->> 'grams')::numeric);
    END LOOP;
    v_new := v_new || jsonb_build_object(food ->> 'key', v_new_id);
  END LOOP;

  -- Always a draft, always the caller's, always manual or import: the column grant does not even allow status on insert
  INSERT INTO public.meal_plans (user_id, name, notes, starts_on, ends_on, source)
  VALUES (v_user, p_plan ->> 'name', p_plan ->> 'notes', (p_plan ->> 'starts_on')::date, (p_plan ->> 'ends_on')::date,
          coalesce((p_plan ->> 'source')::public.meal_plan_source, 'manual'))
  RETURNING id INTO v_plan;

  FOR item, v_ordinal IN SELECT value, ordinality FROM jsonb_array_elements(v_items) WITH ORDINALITY LOOP
    IF jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'invalid_plan: each item must be an object' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(item) AS t(key) WHERE t.key <> ALL (c_item_keys)) THEN
      RAISE EXCEPTION 'invalid_plan: an item has a key that is not part of the format' USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(item -> 'meal') IS DISTINCT FROM 'string' OR item ->> 'meal' NOT IN ('breakfast', 'lunch', 'dinner', 'snack') THEN
      RAISE EXCEPTION 'invalid_plan: an item meal must be breakfast, lunch, dinner or snack' USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(item -> 'name') IS DISTINCT FROM 'string' OR char_length(btrim(item ->> 'name')) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'invalid_plan: an item name must be text of 1 to 120 characters' USING ERRCODE = '23514';
    END IF;
    IF item ->> 'name' ~ c_bad_text OR item ->> 'name' ~ c_blank OR item ->> 'portion_label' ~ c_bad_text OR item ->> 'notes' ~ c_bad_note THEN
      RAISE EXCEPTION 'invalid_plan: text has characters that are not allowed or a name is empty' USING ERRCODE = '23514';
    END IF;
    FOREACH k IN ARRAY ARRAY['weekday', 'position'] LOOP
      IF item ? k AND jsonb_typeof(item -> k) NOT IN ('number', 'null') THEN
        RAISE EXCEPTION 'invalid_plan: weekday and position must be numbers' USING ERRCODE = '23514';
      END IF;
    END LOOP;
    -- weekday and position share one integer check: 1.0 and 5.0 are whole numbers, 1.5 is not
    v_weekday := NULL;
    IF item ->> 'weekday' IS NOT NULL THEN
      v_num := (item ->> 'weekday')::numeric;
      IF v_num <> trunc(v_num) OR v_num NOT BETWEEN 1 AND 7 THEN
        RAISE EXCEPTION 'invalid_plan: weekday must be a whole number from 1 to 7' USING ERRCODE = '23514';
      END IF;
      v_weekday := v_num::smallint;
    END IF;
    -- Without a position the line keeps the order of the list
    IF item ->> 'position' IS NOT NULL THEN
      v_num := (item ->> 'position')::numeric;
      IF v_num <> trunc(v_num) OR v_num NOT BETWEEN 0 AND 9999 THEN
        RAISE EXCEPTION 'invalid_plan: position must be a whole number from 0 to 9999' USING ERRCODE = '23514';
      END IF;
      v_position := v_num::integer;
    ELSE
      v_position := least(v_ordinal - 1, 9999);
    END IF;
    FOREACH k IN ARRAY c_item_numbers LOOP
      IF item ? k AND jsonb_typeof(item -> k) NOT IN ('number', 'null') THEN
        RAISE EXCEPTION 'invalid_plan: amounts and values of an item must be numbers' USING ERRCODE = '23514';
      END IF;
    END LOOP;
    FOREACH k IN ARRAY ARRAY['entered_unit', 'portion_label', 'notes', 'food_id', 'food_key'] LOOP
      IF item ? k AND jsonb_typeof(item -> k) NOT IN ('string', 'null') THEN
        RAISE EXCEPTION 'invalid_plan: entered_unit, portion_label, notes, food_id and food_key must be text' USING ERRCODE = '23514';
      END IF;
    END LOOP;
    IF item ->> 'entered_unit' IS NOT NULL AND item ->> 'entered_unit' NOT IN ('g', 'ml', 'oz', 'fl_oz', 'cup_liquid', 'portion') THEN
      RAISE EXCEPTION 'invalid_plan: entered_unit must be g, ml, oz, fl_oz, cup_liquid or portion' USING ERRCODE = '23514';
    END IF;
    IF (item ->> 'entered_value' IS NULL) <> (item ->> 'entered_unit' IS NULL) THEN
      RAISE EXCEPTION 'invalid_plan: entered_value and entered_unit come together' USING ERRCODE = '23514';
    END IF;
    IF coalesce(item ->> 'entered_unit' = 'portion', false) <> (item ->> 'portion_label' IS NOT NULL) THEN
      RAISE EXCEPTION 'invalid_plan: portion_label is needed with the unit portion and only with it' USING ERRCODE = '23514';
    END IF;

    -- The food of the line: an own food by id, or one created above by its key. Never both
    v_food := NULL;
    IF item ->> 'food_id' IS NOT NULL AND item ->> 'food_key' IS NOT NULL THEN
      RAISE EXCEPTION 'invalid_plan: an item has food_id or food_key, not both' USING ERRCODE = '23514';
    ELSIF item ->> 'food_id' IS NOT NULL THEN
      IF item ->> 'food_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'invalid_plan: food_id must be an id' USING ERRCODE = '23514';
      END IF;
      v_food := (item ->> 'food_id')::uuid;
      -- Under row level security only the own foods exist for the caller: the food of somebody else is the same as an unknown one
      IF NOT EXISTS (SELECT 1 FROM public.foods f WHERE f.id = v_food) THEN
        RAISE EXCEPTION 'invalid_plan: unknown food' USING ERRCODE = '23514';
      END IF;
    ELSIF item ->> 'food_key' IS NOT NULL THEN
      IF NOT v_new ? (item ->> 'food_key') THEN
        RAISE EXCEPTION 'invalid_plan: unknown food' USING ERRCODE = '23514';
      END IF;
      v_food := (v_new ->> (item ->> 'food_key'))::uuid;
    END IF;
    -- "A portion needs a food" is checked here, at write time, because a CHECK cannot see the food (food_id may become NULL later)
    IF item ->> 'entered_unit' = 'portion' AND v_food IS NULL THEN
      RAISE EXCEPTION 'invalid_plan: a portion needs a food' USING ERRCODE = '23514';
    END IF;
    -- The label must be a portion of that food (the ones created above are already inserted, the others are read under row level
    -- security) and the grams must be the amount times the grams of that portion, within the rounding of the column
    IF item ->> 'entered_unit' = 'portion' THEN
      SELECT p.grams INTO v_pgrams FROM public.food_portions p WHERE p.food_id = v_food AND pg_catalog.lower(p.label) = pg_catalog.lower(item ->> 'portion_label');
      IF NOT FOUND THEN
        RAISE EXCEPTION 'invalid_plan: the portion label is not a portion of that food' USING ERRCODE = '23514';
      END IF;
      IF item ->> 'grams' IS NULL OR abs((item ->> 'grams')::numeric - (item ->> 'entered_value')::numeric * v_pgrams) > 0.01 THEN
        RAISE EXCEPTION 'invalid_plan: portion grams must be the amount times the grams of the portion' USING ERRCODE = '23514';
      END IF;
    END IF;

    INSERT INTO public.meal_plan_items
      (meal_plan_id, weekday, meal, position, food_id, name, entered_value, entered_unit, portion_label,
       grams, ml, kcal, protein_g, carbs_g, fat_g, notes)
    VALUES (v_plan, v_weekday, (item ->> 'meal')::public.meal, v_position::smallint, v_food, item ->> 'name',
            (item ->> 'entered_value')::numeric, (item ->> 'entered_unit')::public.food_entered_unit, item ->> 'portion_label',
            (item ->> 'grams')::numeric, (item ->> 'ml')::numeric, (item ->> 'kcal')::numeric, (item ->> 'protein_g')::numeric,
            (item ->> 'carbs_g')::numeric, (item ->> 'fat_g')::numeric, item ->> 'notes');
  END LOOP;

  RETURN v_plan;
EXCEPTION
  -- Our own errors and the caps (limit_reached: comes from the cap triggers) keep their text. A CHECK violation is told by its constraint name
  WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_constraint = CONSTRAINT_NAME;
    IF v_message LIKE 'invalid_plan:%' OR v_message LIKE 'limit_reached:%' THEN
      RAISE EXCEPTION '%', v_message USING ERRCODE = '23514';
    END IF;
    RAISE EXCEPTION 'invalid_plan: a value is out of range or not allowed (%)', coalesce(v_constraint, 'unknown') USING ERRCODE = '23514';
  -- The DETAIL of these carries the failing row or key, so it is never passed on
  WHEN not_null_violation OR foreign_key_violation THEN
    RAISE EXCEPTION 'invalid_plan: a required value is missing or a reference is not valid' USING ERRCODE = '23514';
  WHEN unique_violation THEN
    RAISE EXCEPTION 'invalid_plan: a food name or a portion label is repeated' USING ERRCODE = '23514';
  WHEN invalid_text_representation OR numeric_value_out_of_range OR invalid_datetime_format OR datetime_field_overflow THEN
    RAISE EXCEPTION 'invalid_plan: a value has the wrong format' USING ERRCODE = '23514';
END;
$$;--> statement-breakpoint

-- CREATE FUNCTION gives EXECUTE to PUBLIC: closed to PUBLIC and anon, open to authenticated only (pattern of 0011, 0021 and 0027)
REVOKE ALL ON FUNCTION public.create_meal_plan(jsonb) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_meal_plan(jsonb) TO authenticated;--> statement-breakpoint

-- 6. export_my_data(): the body of 0038 with meal_plans (each with items) added. Same signature, SECURITY INVOKER, empty search_path, same grants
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
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.meal_plans t WHERE t.user_id = v_user
    UNION ALL SELECT count(*), 2 * coalesce(sum(pg_column_size(t.*)), 0) FROM public.meal_plan_items t
      JOIN public.meal_plans m ON m.id = t.meal_plan_id WHERE m.user_id = v_user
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
    'meal_plans', (
      SELECT coalesce(jsonb_agg(to_jsonb(mp) || jsonb_build_object(
        'items', (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.weekday NULLS FIRST, i.meal, i.position, i.id), '[]'::jsonb) FROM public.meal_plan_items i WHERE i.meal_plan_id = mp.id)
      ) ORDER BY mp.created_at, mp.id), '[]'::jsonb)
      FROM public.meal_plans mp WHERE mp.user_id = v_user
    ),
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
