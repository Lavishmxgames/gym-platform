-- Preference to hide the weight (issues 132 and 136, ADR 0017). ADDITIVE: one column with a default, one column grant.
-- Nothing is dropped, renamed or rewritten, and no existing value is read or changed.
--
-- What it adds:
--   1. profiles.hide_weight (boolean, NOT NULL, DEFAULT false). When true, the app does not show the weight of the person on
--      the dashboard (value, 90 day chart, weekly reminder card) and does not remind them of it in the check-in. It is a
--      DISPLAY preference only: the weights already stored stay in body_metrics, are exported and are erased with the
--      account like before. Existing rows get false, so nothing changes for anybody until they choose it.
--   2. GRANT UPDATE (hide_weight) ON public.profiles TO authenticated, the same column level pattern as 0001 (display_name,
--      locale, weight_unit, ...). The policy profiles_update already limits the update to the own row (id = auth.uid()), so a
--      person can change only their own value and nobody can change the value of somebody else, a coach included. The
--      other columns (role, id, created_at, the privacy consent) keep having no grant.
--
-- Account export: export_my_data builds the profile with to_jsonb(p), so the new column is part of the document without
-- changing the function. Account erasure: the row goes with the profile through the cascade, nothing to change.
-- A coach with an accepted link and a scope can already read the profile row (policy profiles_select, 0001), so it can read this
-- flag too. It is a screen preference and holds no measure.
--
-- AUDIT AFTER APPLYING (counts and flags only, no value of anybody):
--   SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'hide_weight'; -- boolean, NO, false
--   SELECT count(*) FILTER (WHERE hide_weight) AS hidden, count(*) AS people FROM public.profiles; -- hidden 0 right after
--   SELECT has_column_privilege('authenticated', 'public.profiles', 'hide_weight', 'UPDATE') AS can_update,
--          has_column_privilege('anon', 'public.profiles', 'hide_weight', 'UPDATE') AS anon_can,
--          has_column_privilege('anon', 'public.profiles', 'hide_weight', 'SELECT') AS anon_reads; -- true, false, false
--
-- ROLLBACK (the column holds only a screen preference, nothing reads it but the new app). Roll the app back first:
--   REVOKE UPDATE (hide_weight) ON public.profiles FROM authenticated;
--   ALTER TABLE public.profiles DROP COLUMN hide_weight;
--
-- COMPATIBILITY: apply the migration first, then deploy the app. The previous app never selects or writes the column, so it
-- works on the new schema (its update lists columns by name and the default covers every new row). The new app against the
-- old schema fails the dashboard and the settings with an error, so apply 0028 first.

ALTER TABLE "profiles" ADD COLUMN "hide_weight" boolean DEFAULT false NOT NULL;--> statement-breakpoint

GRANT UPDATE (hide_weight) ON public.profiles TO authenticated;
