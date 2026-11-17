-- Foods: update a food together with its portions in ONE transaction (issue 223, follow up of issue 210 and PR 222, ADR 0030 addendum).
--
-- WHY. Editing an own food with its portions was several statements sent by the app (apps/web nutrition-foods.ts): delete the portions that are gone,
-- move the ones whose label changes to temporary labels, give them their final label, insert the new ones, update the food, and if any step failed,
-- restore the portions from a copy. It was honest (the answer said restored or partial) but it was not atomic: a crash, a timeout or a lost
-- connection between two statements left a half changed food, and the temporary labels were visible to the other requests of the person. The unique
-- index food_portions_food_label_unique on (food_id, lower(label)) is NOT deferrable, so a swap or a chain of renames cannot be written as one UPDATE.
-- One database function does all of it in one transaction and nothing is visible until it ends.
--
-- WHAT. One function and its grants. No table, column, row, policy, index, type or trigger is added or changed. The grants of the tables stay as 0038
-- left them (the owner can still UPDATE name, brand and the four values of foods, and INSERT, UPDATE (label, grams) and DELETE portions with plain
-- statements: the function is the atomic way and the app now uses it, nothing else depends on the old way).
--   public.update_food_with_portions(p_food jsonb) RETURNS uuid (the id of the food), modelled on create_meal_plan (0039):
--   SECURITY INVOKER (every write goes through the policies, the column grants and the CHECKs of the owner, there is nothing to escalate), SET search_path = ''
--   with every table and function of ours schema qualified, no dynamic SQL, NO owner argument (the person is auth.uid(), and a call with no session
--   gets 42501), REVOKE from PUBLIC and anon, GRANT EXECUTE to authenticated. A coach or an admin gets nothing special: they own no food.
--
-- PAYLOAD (jsonb object, strict: a key not listed is an error). Errors have fixed texts, never the text of the input:
--   food_id (required, the id of an own food), name (required text, 1 to 120), portions (required list, up to 20, it is the COMPLETE final list),
--   and kcal_per_100g, protein_g, carbs_g, fat_g (optional). A value key that is PRESENT (a number, or null to clear it) is written. A key that is
--   ABSENT leaves the column as it was. That is how a value hidden by preference is "neither read nor changed" (ADR 0029): the app does not send it.
--   Each portion is { id, label, grams }: id is the id of an existing portion of THIS food (it is kept, only its label and grams change) or absent/null
--   for a new portion. A portion of the food that is not in the list is DELETED. The brand is not part of the payload (no screen edits it).
--
-- LIMITS (the same as ADR 0030 and 0038): name 1 to 120 characters, kcal 0 to 1000, protein, carbs and fat 0 to 100 each with a sum of at most 105
-- (the CHECK of foods, which also counts the values that were not sent), at most 20 portions, a label of 1 to 60 characters, grams above 0 up to 5000,
-- no two labels with the same lower case text, payload up to 50000 bytes. Text hygiene as create_meal_plan: no control characters, no U+2028,
-- U+2029 or bidi controls, and a name or label that is empty once whitespace and invisible characters (nbsp, zero width, soft hyphen) are removed
-- is refused. NUL cannot be part of a jsonb text.
--
-- ERRORS (fixed texts; the app only looks at the code and the prefix):
--   42501 'not signed in'                         no person (anon cannot even call it: permission denied for function)
--   23514 'invalid_food: ...'                     shape, a value out of range, bad text, a repeated portion id, a number with the wrong format, or a
--                                                 constraint (re-raised with the NAME of the constraint only, for example foods_macro_sum)
--   23514 'limit_reached: ...'                    more than 20 portions, or a payload that is too large. The cap trigger of portions also raises
--                                                 limit_reached: and keeps its text
--   23514 'duplicate_food_name: ...'              another food of the person already has that name ignoring case
--   23514 'duplicate_portion_label: ...'          two final portions have the same label ignoring case
--   23514 'portion_unknown: ...'                  a portion id that this food does not have. A portion of ANOTHER person is the same as a made up id
--   P0002 'food_not_found'                        no own food with that id. The food of another person, a missing id and a food that is not custom
--                                                 give the SAME answer (no existence oracle). A person cannot edit a catalog food (none exists:
--                                                 foods_custom_only forbids them, and the function also filters by created_by and source anyway)
--   The shape, the ranges, the text and the repeated labels are checked BEFORE any row is read, so a bad request says nothing about whether the
--   food exists. portion_unknown, duplicate_food_name and the constraints need the rows and come after food_not_found.
--
-- HOW THE LABELS ARE WRITTEN (the point of this migration). The portion ids are STABLE: no portion that stays is deleted and inserted again.
--   0. The final labels are checked for duplicates by the function itself (lower(label), the same expression as the index), before anything is written.
--   1. The person lock, then the lock of the portions of this food (the one the portion cap trigger takes), then the food row FOR UPDATE, then its
--      portion rows, so two calls on one food run one after the other.
--   2. The food is updated (name and the values that were sent). This is first so a duplicate name or an impossible sum stops the call early.
--   3. Portions that are not in the list are deleted. This frees their labels.
--   4. Portions that stay and whose lower(label) changes are moved to a temporary label '~tmp-' plus their own id. Their own id makes it unique, and the
--      label passes the CHECKs. This is what makes a swap (a to b and b to a) and a chain of renames (a to b, b to c) possible with a non deferrable index.
--   5. Every changed portion gets its final label and grams in one UPDATE. The final labels are all different (step 0) and every other row holds either
--      a temporary label or a label that is also final, so the index never sees a duplicate. A change of case only (cup to Cup) or of grams only
--      needs no temporary step.
--   6. New portions are inserted. The cap trigger counts rows that already exist, and the deletes of step 3 have been done.
--   The temporary labels exist only inside this transaction: no other request can see them (READ COMMITTED), and if anything fails, the exception
--   rolls EVERYTHING back (the food, the deletes, the updates), so a failure leaves nothing half done. A label that starts with '~tmp-' is refused
--   (invalid_food:), because a person never needs it and it could collide with a temporary label. Audit D counts the rows that already have one.
--
-- HISTORY IS NOT REWRITTEN. food_logs and meal_plan_items refer to a portion by a COPY of its label and of its grams (portion_label, grams), never by
--   the id of the portion (food_id is a reference to the food, ON DELETE SET NULL). This function never touches food_logs, meal_plans or
--   meal_plan_items. A past log entry keeps the name, the label, the grams and the values it copied. Known consequence, as before this migration:
--   when a portion is renamed or deleted, an old entry that used it keeps its copied label, and editing the AMOUNT of that old entry cannot find the
--   portion by label any more (the app already handles that: ADR 0030).
--
-- CONCURRENCY. Three locks, always in this order: (1) pg_advisory_xact_lock('foods:' || person), the lock app.limit_foods takes (0038), so an edit and
--   the creation of a food of the same person run one after the other; (2) pg_advisory_xact_lock('food_portions:' || food), byte for byte the lock
--   app.limit_food_portions takes (0038) on every INSERT of a portion; (3) the food row and then its portion rows FOR UPDATE. Taking (2) BEFORE (3)
--   gives the same order as a plain INSERT into food_portions (the trigger takes (2) first), so a direct insert and this function wait for each other
--   instead of crossing. create_meal_plan does not lock foods or portions itself: it only inserts, so the cap triggers take (1) and (2) for it. The
--   grant of INSERT, UPDATE and DELETE on food_portions stays, so a direct statement of the owner can still run at the same time as a call. If two
--   sessions of the same person ever crossed on other locks, PostgreSQL would raise 40P01 (deadlock detected) in one of them: it rolls back that
--   transaction whole, nothing is half done, and the app answers save_failed. PGlite runs one query at a time, so the tests cover calls one after
--   the other. Real concurrency with two connections is part of the REHEARSAL below.
--
-- AUDIT BEFORE APPLYING (counts and flags only, no personal data; run on QAE and gym-dev):
--   -- A. 0040 is applied and 0041 is not (expected: false, true, true)
--   SELECT to_regprocedure('public.update_food_with_portions(jsonb)') IS NOT NULL AS has_function, to_regclass('public.food_portions') IS NOT NULL AS has_portions,
--          to_regprocedure('public.finish_meal_plan(uuid)') IS NOT NULL AS has_0040;
--   -- B. The counts that must be the same after (nothing is rewritten)
--   SELECT (SELECT count(*) FROM public.foods) AS foods, (SELECT count(*) FROM public.food_portions) AS food_portions,
--          (SELECT count(*) FROM public.food_logs WHERE entered_unit = 'portion') AS logs_with_portion,
--          (SELECT count(*) FROM public.meal_plan_items WHERE entered_unit = 'portion') AS items_with_portion;
--   -- C. What the function relies on, informational (expected: 0, 0, 0; the CHECKs, the index and the cap trigger guarantee it)
--   SELECT (SELECT count(*) FROM (SELECT 1 FROM public.food_portions GROUP BY food_id, lower(label) HAVING count(*) > 1) d) AS duplicate_labels,
--          (SELECT count(*) FROM (SELECT 1 FROM public.food_portions GROUP BY food_id HAVING count(*) > 20) d) AS foods_over_20_portions,
--          (SELECT count(*) FROM public.foods WHERE created_by IS NULL OR source <> 'custom') AS foods_not_custom;
--   -- D. Labels that look like the temporary label of the function (expected: 0)
--   SELECT count(*) AS tilde_tmp_labels FROM public.food_portions WHERE label LIKE '~tmp-%';
--   -- E. Log lines whose portion label no longer matches a portion of their food, informational (the migration keeps them; the same number after)
--   SELECT count(*) AS orphan_portion_labels FROM public.food_logs l WHERE l.entered_unit = 'portion' AND l.food_id IS NOT NULL
--     AND NOT EXISTS (SELECT 1 FROM public.food_portions p WHERE p.food_id = l.food_id AND lower(p.label) = lower(l.portion_label));
--   -- F. Column grants for authenticated on foods and food_portions BEFORE (the same list after)
--   SELECT table_name, privilege_type, string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.column_privileges
--     WHERE table_schema = 'public' AND table_name IN ('foods', 'food_portions') AND grantee = 'authenticated' AND privilege_type IN ('INSERT', 'UPDATE') GROUP BY 1, 2 ORDER BY 1, 2;
--   -- G. The name this file creates is free (expected: 0 rows)
--   SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'update_food_with_portions';
--
-- AUDIT AFTER APPLYING (counts and flags only):
--   -- 1. One function with one jsonb argument, invoker, empty search_path, anon no, authenticated yes, PUBLIC no
--   --    (expected: {jsonb}, uuid, false, {search_path=""}, false, true, false)
--   SELECT p.oid::regprocedure AS fn, p.proargtypes::regtype[] AS args, p.prorettype::regtype AS returns, p.prosecdef AS definer, p.proconfig,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'update_food_with_portions';
--   -- 2. The same counts as audit B and the same flags as audit C (nothing was rewritten)
--   -- 3. The same column grants as audit F (the migration changes no grant on a table)
--   -- 4. No temporary label stayed behind (expected: 0)
--   SELECT count(*) AS tilde_tmp_labels FROM public.food_portions WHERE label LIKE '~tmp-%';
--   -- 5. The unique index is still there and still not deferrable (expected: 1 row, indisunique true, no DEFERRABLE constraint behind it)
--   SELECT i.indexdef, x.indisunique FROM pg_indexes i JOIN pg_class c ON c.relname = i.indexname AND c.relnamespace = 'public'::regnamespace
--     JOIN pg_index x ON x.indexrelid = c.oid WHERE i.schemaname = 'public' AND i.indexname = 'food_portions_food_label_unique';
--
-- REHEARSAL ON QAE (this file is never applied by an agent), with TWO synthetic accounts A and B, through the API as the owner (RPC):
--   1. Run the BEFORE audit and keep the numbers. Apply in one transaction (pnpm db:migrate:qae). It reads no row and changes no row, so it cannot stop
--      on data. Run the AFTER audit.
--   2. As A, create a food F with portions cup 80 g and jar 150 g (ordinary inserts or the app). Note the two portion ids.
--   3. Swap: select public.update_food_with_portions(jsonb_build_object('food_id', F, 'name', 'F', 'portions', jsonb_build_array(
--        jsonb_build_object('id', id_cup, 'label', 'jar', 'grams', 80), jsonb_build_object('id', id_jar, 'label', 'cup', 'grams', 150)))). The labels are
--      swapped, the ids are the same, no error. Then a chain (cup to jar, jar to spoon), a rename with a new portion, a delete of all portions
--      ('portions', '[]'), a change of case only.
--   4. Failure leaves nothing: send a valid new name with a portion list that has a duplicate label ignoring case, then a list with a bad grams (0), then
--      a name that belongs to another food of A (duplicate_food_name), then protein 90, carbs 90 (foods_macro_sum). After each, the food and portions
--      must be exactly as before.
--   5. As B: call it with the food id of A, then with a random uuid: both answer food_not_found with the same text. A portion id of A with a food of B:
--      food_not_found as well (B has no such food), and with a food of B and a portion id of A: portion_unknown. As anon: permission denied. As a coach
--      with an accepted link: food_not_found.
--   6. Hidden values: send a body without kcal_per_100g, protein_g, carbs_g and fat_g: the four values stay as they were. Send them as null: they clear.
--   7. Log entry with portion of F (food_logs) before and after the rename of step 3: the entry keeps its copied label and grams.
--   8. CONCURRENCY, two real connections (PGlite cannot test this), with the same food F of A and two sessions that set the role and the claims:
--        session 1: BEGIN; select public.update_food_with_portions(<swap payload>);   -- do not commit
--        session 2: select public.update_food_with_portions(<rename payload>);          -- it must WAIT (check pg_stat_activity: wait_event_type Lock)
--        session 1: COMMIT;   session 2 then finishes on top of the result of session 1 (the ids from the payload of session 2 still exist), or fails
--        with portion_unknown if session 1 deleted a portion it names. Never a unique violation on the label index, never a temporary label left,
--        never more than 20 portions. Repeat with session 1 an INSERT of a 21st portion (direct statement, not committed) and session 2 a call that
--        adds a portion: the call waits and then fails limit_reached or succeeds, never leaves 21.
--        Repeat with session 2 a direct INSERT of a portion of F (plain statement) while session 1 is inside a call that adds a portion and has not
--        committed: session 2 waits on the lock of the portions of F, then runs after the commit. No 40P01, and never more than 20 portions. Do it
--        also in the other order (session 2 first, uncommitted, session 1 calls the function).
--        Repeat with session 2 a DELETE of the food: after the commit of session 1 the delete wins and a later call answers food_not_found.
--   9. Run pnpm --filter @gym/db test (every migration in one transaction on a fresh PGlite, and the upgrade from 0040 with rows). Log it in Notion.
--
-- ROLLBACK (no data is restored, nothing was rewritten). Roll the app back FIRST (it calls the function), then in ONE transaction:
--   DROP FUNCTION public.update_food_with_portions(jsonb);
--   Foods and portions stay as they are. The old way (plain statements with temporary labels from the app) keeps working because no grant changed.
--
-- COMPATIBILITY and ORDER. APPLY THE MIGRATION FIRST, THEN DEPLOY THE APP. The app of main before this change edits a food with plain statements on
--   foods and food_portions, whose grants and policies this file does not touch, so it keeps working on the new schema. The new app calls the
--   function, which exists only after the migration: against the old schema an edit fails with a clear message (function not found) and nothing is
--   lost. Creating a food with its portions still uses plain statements (a follow up: a create function with the same technique).

CREATE FUNCTION public.update_food_with_portions(p_food jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  c_keys constant text[] := ARRAY['food_id', 'name', 'kcal_per_100g', 'protein_g', 'carbs_g', 'fat_g', 'portions'];
  c_numbers constant text[] := ARRAY['kcal_per_100g', 'protein_g', 'carbs_g', 'fat_g'];
  c_portion_keys constant text[] := ARRAY['id', 'label', 'grams'];
  -- Text hygiene, the same expressions as create_meal_plan (0039): no control characters, no line or paragraph separators, no bidi controls, and a
  -- name is not empty once whitespace and invisible characters (nbsp, zero width, soft hyphen) are removed
  c_bad_text constant text := '[--  ‪-‮⁦-⁩]';
  c_blank constant text := '^[[:space:] ­͏؜ᅟᅠ ᠎ -‏ -  -⁯⠀　ㅤ﻿]*$';
  v_food uuid;
  v_portions jsonb;
  v_portion jsonb;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_labels text[] := ARRAY[]::text[];
  v_id uuid;
  v_label text;
  v_num numeric;
  v_constraint text;
  v_message text;
  k text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;

  -- 1. The shape and every value, BEFORE any row is read: a bad request says nothing about whether the food exists
  IF p_food IS NULL OR pg_catalog.jsonb_typeof(p_food) <> 'object' THEN
    RAISE EXCEPTION 'invalid_food: the food must be a JSON object' USING ERRCODE = '23514';
  END IF;
  IF pg_catalog.pg_column_size(p_food) > 50000 THEN
    RAISE EXCEPTION 'limit_reached: food too large' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_food) AS t(key) WHERE t.key <> ALL (c_keys)) THEN
    RAISE EXCEPTION 'invalid_food: the food has a key that is not part of the format' USING ERRCODE = '23514';
  END IF;
  IF pg_catalog.jsonb_typeof(p_food -> 'food_id') IS DISTINCT FROM 'string'
     OR p_food ->> 'food_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'invalid_food: food_id must be an id' USING ERRCODE = '23514';
  END IF;
  v_food := (p_food ->> 'food_id')::uuid;

  IF pg_catalog.jsonb_typeof(p_food -> 'name') IS DISTINCT FROM 'string' OR pg_catalog.char_length(pg_catalog.btrim(p_food ->> 'name')) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'invalid_food: name must be text of 1 to 120 characters' USING ERRCODE = '23514';
  END IF;
  IF p_food ->> 'name' ~ c_bad_text OR p_food ->> 'name' ~ c_blank THEN
    RAISE EXCEPTION 'invalid_food: text has characters that are not allowed or a name is empty' USING ERRCODE = '23514';
  END IF;

  -- A key that is present is written (a number, or null to clear it), a key that is absent leaves the column alone (a value hidden by preference)
  FOREACH k IN ARRAY c_numbers LOOP
    IF p_food ? k THEN
      IF pg_catalog.jsonb_typeof(p_food -> k) NOT IN ('number', 'null') THEN
        RAISE EXCEPTION 'invalid_food: the values of a food must be numbers' USING ERRCODE = '23514';
      END IF;
      v_num := (p_food ->> k)::numeric;
      IF v_num IS NOT NULL AND v_num NOT BETWEEN 0 AND (CASE WHEN k = 'kcal_per_100g' THEN 1000 ELSE 100 END) THEN
        RAISE EXCEPTION 'invalid_food: a value per 100 g is out of range' USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;

  v_portions := p_food -> 'portions';
  IF pg_catalog.jsonb_typeof(v_portions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid_food: portions must be the complete list of portions' USING ERRCODE = '23514';
  END IF;
  IF pg_catalog.jsonb_array_length(v_portions) > 20 THEN
    RAISE EXCEPTION 'limit_reached: at most 20 portions per food' USING ERRCODE = '23514';
  END IF;
  FOR v_portion IN SELECT t.value FROM pg_catalog.jsonb_array_elements(v_portions) AS t(value) LOOP
    IF pg_catalog.jsonb_typeof(v_portion) <> 'object' OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(v_portion) AS t(key) WHERE t.key <> ALL (c_portion_keys))
       OR pg_catalog.jsonb_typeof(v_portion -> 'label') IS DISTINCT FROM 'string' OR pg_catalog.jsonb_typeof(v_portion -> 'grams') IS DISTINCT FROM 'number'
       OR (v_portion ? 'id' AND pg_catalog.jsonb_typeof(v_portion -> 'id') NOT IN ('string', 'null')) THEN
      RAISE EXCEPTION 'invalid_food: a portion needs a text label, a number of grams and, if it exists, its id' USING ERRCODE = '23514';
    END IF;
    v_label := v_portion ->> 'label';
    IF pg_catalog.char_length(pg_catalog.btrim(v_label)) NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'invalid_food: a portion label must be text of 1 to 60 characters' USING ERRCODE = '23514';
    END IF;
    -- '~tmp-' is the start of the temporary labels of step 5: a person never needs it
    IF v_label LIKE '~tmp-%' THEN
      RAISE EXCEPTION 'invalid_food: a portion label cannot start with the reserved text ~tmp-' USING ERRCODE = '23514';
    END IF;
    IF v_label ~ c_bad_text OR v_label ~ c_blank THEN
      RAISE EXCEPTION 'invalid_food: text has characters that are not allowed or a name is empty' USING ERRCODE = '23514';
    END IF;
    v_num := (v_portion ->> 'grams')::numeric;
    IF v_num <= 0 OR v_num > 5000 THEN
      RAISE EXCEPTION 'invalid_food: portion grams must be above 0 and at most 5000' USING ERRCODE = '23514';
    END IF;
    IF v_portion ->> 'id' IS NOT NULL THEN
      IF v_portion ->> 'id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'invalid_food: a portion id must be an id' USING ERRCODE = '23514';
      END IF;
      v_id := (v_portion ->> 'id')::uuid;
      IF v_id = ANY (v_ids) THEN
        RAISE EXCEPTION 'invalid_food: a portion id is repeated' USING ERRCODE = '23514';
      END IF;
      v_ids := v_ids || v_id;
    END IF;
    -- The FINAL labels are checked here, on the same expression as the unique index, so a swap is never mistaken for a duplicate
    IF pg_catalog.lower(v_label) = ANY (v_labels) THEN
      RAISE EXCEPTION 'duplicate_portion_label: two portions have the same label' USING ERRCODE = '23514';
    END IF;
    v_labels := v_labels || pg_catalog.lower(v_label);
  END LOOP;

  -- 2. One edit at a time per person (the lock of the cap trigger of foods), then the lock of the portions of this food (the one the cap trigger of
  -- portions takes, same key), then the food row and its portion rows. The same order as a plain INSERT into food_portions, so they cannot cross
  -- The food must be an own custom one: the policy already hides the rest, and the filter says it again. The food of another person is "not found"
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('foods:' || v_user::text, 0));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('food_portions:' || v_food::text, 0));
  PERFORM 1 FROM public.foods f WHERE f.id = v_food AND f.created_by = v_user AND f.source = 'custom' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'food_not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM 1 FROM public.food_portions p WHERE p.food_id = v_food ORDER BY p.id FOR UPDATE;
  -- Under row level security the portions of another person do not exist for the caller, so they are the same as an id that was made up
  IF EXISTS (SELECT 1 FROM pg_catalog.unnest(v_ids) AS u(id) WHERE NOT EXISTS (SELECT 1 FROM public.food_portions p WHERE p.id = u.id AND p.food_id = v_food)) THEN
    RAISE EXCEPTION 'portion_unknown: a portion does not belong to this food' USING ERRCODE = '23514';
  END IF;

  -- 3. The food: the name and the values that were sent. The CHECKs (ranges, sum of macros with the values that were not sent) and the unique name apply
  UPDATE public.foods f
  SET name = p_food ->> 'name',
      kcal_per_100g = CASE WHEN p_food ? 'kcal_per_100g' THEN (p_food ->> 'kcal_per_100g')::numeric ELSE f.kcal_per_100g END,
      protein_g = CASE WHEN p_food ? 'protein_g' THEN (p_food ->> 'protein_g')::numeric ELSE f.protein_g END,
      carbs_g = CASE WHEN p_food ? 'carbs_g' THEN (p_food ->> 'carbs_g')::numeric ELSE f.carbs_g END,
      fat_g = CASE WHEN p_food ? 'fat_g' THEN (p_food ->> 'fat_g')::numeric ELSE f.fat_g END
  WHERE f.id = v_food AND f.created_by = v_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'food_not_found' USING ERRCODE = 'P0002';
  END IF;

  -- 4. The portions that are not in the list go first: their labels are free
  DELETE FROM public.food_portions p WHERE p.food_id = v_food AND NOT (p.id = ANY (v_ids));

  -- 5. Portions that stay and change their label (other than by case) move to a temporary label of their own, so that no final label meets a label
  -- that is still in use. The id of the row makes the temporary label unique. Nobody else can see it: it lives and dies inside this transaction
  UPDATE public.food_portions p
  SET label = '~tmp-' || p.id::text
  FROM pg_catalog.jsonb_to_recordset(v_portions) AS x(id uuid, label text, grams numeric)
  WHERE p.id = x.id AND p.food_id = v_food AND pg_catalog.lower(p.label) <> pg_catalog.lower(x.label);

  -- 6. Every changed portion gets its final label and grams. The final labels are all different (checked above) and every other row holds a
  -- temporary label or a label that is itself final, so the index never sees a duplicate. Rows that did not change are not written
  UPDATE public.food_portions p
  SET label = x.label, grams = x.grams
  FROM pg_catalog.jsonb_to_recordset(v_portions) AS x(id uuid, label text, grams numeric)
  WHERE p.id = x.id AND p.food_id = v_food AND (p.label IS DISTINCT FROM x.label OR p.grams IS DISTINCT FROM pg_catalog.round(x.grams, 2));

  -- 7. The new portions. The cap trigger counts what exists now (the deletes are done), and the list has at most 20
  INSERT INTO public.food_portions (food_id, label, grams)
  SELECT v_food, x.label, x.grams
  FROM pg_catalog.jsonb_to_recordset(v_portions) AS x(id uuid, label text, grams numeric)
  WHERE x.id IS NULL;

  RETURN v_food;
EXCEPTION
  -- Our own errors and the cap (limit_reached: comes from the cap trigger) keep their text. A CHECK violation is told by its constraint name only,
  -- because the original error would carry the failing row in its DETAIL
  WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_constraint = CONSTRAINT_NAME;
    IF v_message LIKE 'invalid_food:%' OR v_message LIKE 'limit_reached:%' OR v_message LIKE 'duplicate_%' OR v_message LIKE 'portion_unknown:%' THEN
      RAISE EXCEPTION '%', v_message USING ERRCODE = '23514';
    END IF;
    RAISE EXCEPTION 'invalid_food: a value is out of range or not allowed (%)', coalesce(v_constraint, 'unknown') USING ERRCODE = '23514';
  -- The DETAIL of these carries the failing row or key, so it is never passed on. A repeated name is told apart from a repeated label by the index
  WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint = 'foods_owner_name_unique' THEN
      RAISE EXCEPTION 'duplicate_food_name: another food already has that name' USING ERRCODE = '23514';
    END IF;
    RAISE EXCEPTION 'duplicate_portion_label: two portions have the same label' USING ERRCODE = '23514';
  WHEN not_null_violation OR foreign_key_violation THEN
    RAISE EXCEPTION 'invalid_food: a required value is missing or a reference is not valid' USING ERRCODE = '23514';
  WHEN invalid_text_representation OR numeric_value_out_of_range THEN
    RAISE EXCEPTION 'invalid_food: a value has the wrong format' USING ERRCODE = '23514';
END;
$$;
--> statement-breakpoint

-- CREATE FUNCTION gives EXECUTE to PUBLIC: closed to PUBLIC and anon, open to authenticated only (pattern of 0011, 0021, 0027 and 0039)
REVOKE ALL ON FUNCTION public.update_food_with_portions(jsonb) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.update_food_with_portions(jsonb) TO authenticated;
