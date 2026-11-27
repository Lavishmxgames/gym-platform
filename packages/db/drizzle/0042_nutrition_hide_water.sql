-- Nutrition: an owner only flag to hide the water (health reviewer decision 2, ADR 0029 addendum, docs/nutrition-design-note.md). ADDITIVE: one column
-- with a default and two column grants. Nothing is dropped, renamed or rewritten, and no existing row or value is read or changed.
--
-- WHAT.
--   1. public.nutrition_preferences.hide_water (boolean, NOT NULL, DEFAULT false). false means the water is visible, so nothing changes for anybody until
--      they choose it. When true, the app does not query, send or draw the water of a person on any screen (log, Today, targets, the import preview).
--      It is a DISPLAY preference only: the water already saved stays in water_logs and nutrition_targets.water_ml, is exported and is erased with the
--      account like before.
--   2. GRANT INSERT (hide_water) and GRANT UPDATE (hide_water), the column level pattern of 0038 (user_id and the flags, never another owner). The four
--      policies of nutrition_preferences stay as 0038 left them: owner only, no coach policy, no admin policy, nothing for anon.
--   Account export: export_my_data builds the row with to_jsonb(t) (0039), so the new column is part of the document without changing the function.
--   Account erasure: the row goes with the profile through the cascade, nothing to change.
--
-- FAIL CLOSED. For a hide flag a read that fails must HIDE. The app selects hide_water together with the other flags in ONE read. Any error, a row
--   that does not parse or a person that cannot be confirmed gives the state `error`, in which calories, macros and water are all hidden.
--   An old row that predates the column gets false from the default, and false is visible by the choice of the reviewer.
--
-- AGENTS DO NOT APPLY THIS FILE (docs/migrations.md). The owner rehearses it on gym-QAE and then applies it to gym-dev before the PR is merged.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no value of anybody):
--   SELECT count(*) AS people_with_a_row, count(*) FILTER (WHERE nutrition_enabled) AS nutrition_on FROM public.nutrition_preferences;
--   SELECT count(*) AS columns_named_hide_water FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'nutrition_preferences' AND column_name = 'hide_water'; -- 0
--   SELECT count(*) AS policies FROM pg_policies WHERE schemaname = 'public' AND tablename = 'nutrition_preferences'; -- 4
--
-- AUDIT AFTER APPLYING (compare with the numbers above):
--   SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'nutrition_preferences' AND column_name = 'hide_water'; -- boolean, NO, false
--   SELECT count(*) FILTER (WHERE hide_water) AS hidden, count(*) AS people_with_a_row FROM public.nutrition_preferences; -- hidden 0, the same people as before
--   SELECT count(*) AS policies FROM pg_policies WHERE schemaname = 'public' AND tablename = 'nutrition_preferences'; -- still 4
--   SELECT has_column_privilege('authenticated', 'public.nutrition_preferences', 'hide_water', 'INSERT') AS can_insert,
--          has_column_privilege('authenticated', 'public.nutrition_preferences', 'hide_water', 'UPDATE') AS can_update,
--          has_column_privilege('anon', 'public.nutrition_preferences', 'hide_water', 'SELECT') AS anon_reads,
--          has_column_privilege('anon', 'public.nutrition_preferences', 'hide_water', 'UPDATE') AS anon_updates; -- true, true, false, false
--
-- REHEARSAL on gym-QAE (owner flow, docs/migrations.md): from packages/db run pnpm db:migrate:qae, then the audit before and after above with
--   disposable synthetic accounts only. Check with two synthetic accounts that each can set only their own hide_water and that a third one reads nothing.
--
-- ROLLBACK (the column holds only a screen preference). Roll the app back first, because the new app selects the column and fails closed without it.
--   Then run in one transaction:
--   REVOKE INSERT (hide_water), UPDATE (hide_water) ON public.nutrition_preferences FROM authenticated;
--   ALTER TABLE public.nutrition_preferences DROP COLUMN hide_water;
--
-- COMPATIBILITY: apply the migration first, then deploy the app. The previous app never selects or writes the column and works on the new schema.
--   The new app against the old schema cannot read its preferences, so every nutrition screen shows the unreadable state until 0042 is applied.

ALTER TABLE "nutrition_preferences" ADD COLUMN IF NOT EXISTS "hide_water" boolean DEFAULT false NOT NULL;--> statement-breakpoint

GRANT INSERT (hide_water) ON public.nutrition_preferences TO authenticated;--> statement-breakpoint
GRANT UPDATE (hide_water) ON public.nutrition_preferences TO authenticated;
