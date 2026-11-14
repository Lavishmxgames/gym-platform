-- Delete an own exercise atomically and merge an own exercise into a public one (issues 162 and 163, ADR 0023, follows #143 and PR #161).
--
-- WHY. Today the app counts the use of an own exercise and then deletes it, in two requests. The foreign keys of
-- workout_exercises and one_rep_maxes are ON DELETE CASCADE, so a line added in another tab between the count and the delete
-- would go with the exercise. And two exercises that are the same movement (an own "Back squat" and the public one) cannot be
-- joined without losing the history of one of them. Both are closed here, in the database, in one transaction each.
--
-- WHAT. Four functions, nothing else: no table, no column, no policy, no row read or changed by the migration itself.
--
--   1. public.delete_own_exercise(p_exercise uuid) RETURNS boolean   SECURITY INVOKER, search_path = ''
--      * locks the exercise row with SELECT ... FOR UPDATE, counts the use, deletes. The lock conflicts with the FOR KEY SHARE
--        that every insert of a line, a max or a set takes on the exercise through its foreign key. A writer that already got
--        the key share makes the lock wait, and the count (a new statement in READ COMMITTED) sees its row. A writer that comes
--        after waits until we finish and then fails with a foreign key error (23503) because the exercise is gone
--      * the use is: routine lines, logged sets, saved maxes and the prescriptions kept by workouts (they have no foreign key)
--        of ANY owner. Any of them above zero refuses with 23503 "exercise_in_use". Nothing cascades, nothing is lost
--      * errors, fixed messages (the app maps the prefix): not signed in 42501, invalid_exercise 22023 (null id),
--        exercise_not_found P0002 (missing, or somebody else's private exercise: the two look the same, nothing is leaked),
--        exercise_public 42501 (a public exercise is never deleted here, not even by an admin: admins use the library tools),
--        exercise_in_use 23503
--      * returns true. A second call answers exercise_not_found and changes nothing
--
--   2. public.merge_own_exercise(p_own uuid, p_public uuid) RETURNS jsonb   SECURITY INVOKER, search_path = ''
--      One transaction. Locks the own exercise, repoints the references of THE CALLER'S OWN rows from the own exercise to the
--      public one, then removes the own exercise through public.delete_own_exercise (so the same count runs a last time and
--      anything left behind refuses the whole merge). Returns {"lines","sets","maxes","prescriptions"}: how many rows moved.
--      WHAT MOVES (only exercise_id changes, no other column of any row):
--        * workout_exercises, the lines of the programs whose user_id is the caller (prescribed data)
--        * one_rep_maxes of the caller (all their rows, corrections included: the chain stays inside the same exercise)
--        * workout_log_prescriptions of the caller's workout logs (the frozen copy of what was prescribed that day)
--        * set_logs of the caller's workout logs (performed data). DECISION: sets point to the public exercise, the own
--          exercise does NOT stay as an alias. Reps, load, bar, rpe, set number, planned_line_id and created_at are not touched,
--          so nothing performed is rewritten, only the name it answers to. See ADR 0023
--      CONFLICTS, decided here:
--        * set_logs_number_unique (workout_log_id, exercise_id, set_number): when a workout holds a set of the own exercise and
--          a set of the public one with the same number, the merge is refused as a whole with 23505 "merge_conflict". We never
--          renumber a performed set. The person resolves it by hand (edit or remove one of the two sets) or keeps both exercises
--        * one_rep_maxes: no unique key on (user, exercise, day), so no conflict. Both chains live under the public exercise and
--          the current max is the usual rule (latest day, then latest saved, among rows no correction replaced). The composite
--          foreign key of corrections moves with the rows in ONE statement, so it holds. If the own chain had the newest max it
--          wins; if the public one did, it stays current. Every row is kept
--        * exercise_translations: the own names and descriptions are dropped with the exercise (the public ones win). They are
--          not performed data. The app tells the person before the merge
--        * programs written by a coach for somebody else that use the caller's private exercise are NOT rows of the caller: they
--          are not moved and, as they still use the exercise, the final delete refuses and the whole merge is rolled back with
--          23503 "merge_blocked". Nothing of another person changes, ever
--      Errors: not signed in 42501, invalid_exercise 22023 (null, or the same id twice), exercise_not_found P0002,
--      exercise_public 42501 (the first id is public), target_not_found P0002 (missing or private of somebody else),
--      target_not_public 22023 (the second id is an own private exercise), merge_conflict 23505, merge_blocked 23503.
--      Repeatable in the sense that a second call answers exercise_not_found and changes nothing, because the first one removed it.
--
--   3. app.own_exercise_use(p_exercise uuid) RETURNS jsonb   SECURITY DEFINER, search_path = ''   (helper of 1 and 2)
--   4. app.repoint_log_prescriptions(p_own uuid, p_public uuid) RETURNS integer   SECURITY DEFINER, search_path = ''   (helper of 2)
--
--   5. app.fill_log_prescription() is REPLACED (CREATE OR REPLACE, the body of 0032 plus one lock and one re-read; same checks, same
--      SECURITY INVOKER, empty search_path and grants). The prescription copy has NO foreign key to exercises, so a workout finished
--      at the same moment as a merge could insert a copy that names the own exercise after the merge repointed everything and before it
--      committed, leaving a dangling id. Now the trigger, after reading the line, takes FOR KEY SHARE on the exercise row (what an
--      insert with a foreign key would take). If a merge holds FOR UPDATE it waits; when the merge commits the row is gone, the line
--      was repointed, and the line is READ AGAIN so the copy names the public exercise. If the trigger got the key share first, the merge
--      waits for the finish and then repoints the committed copy. Proven on a real PostgreSQL by scripts/exercise-concurrency.mjs
--      (scenarios g and h, and the negative control that shows the orphan copy without the lock)
--
-- WHY THE TWO DEFINER HELPERS (a proven need, not a habit; function-grants.test.ts pins the definer flags of all four):
--   * app.own_exercise_use counts the use WITHOUT row level security. The cascade of a foreign key runs as the table owner, so it
--     also deletes rows the caller cannot see. Example (tested): a coach writes a program for a client with the coach's private
--     exercise, the link is then revoked. The coach no longer reads that program, an INVOKER count says zero, and the delete
--     would cascade the line out of the client's program. Counting with the caller's rights is not enough to be safe
--   * app.repoint_log_prescriptions updates workout_log_prescriptions, which has NO update grant and NO update policy on purpose
--     (0016: the copy of a finished workout cannot change, the browser may only name the line). Giving authenticated an UPDATE on
--     it would let anyone rewrite their history, so only a function can do this single, narrow change
--   Both act on auth.uid() only, take no user id, check that the first exercise is private and created by the caller, and the
--   second one is public, filter every row by the owner of the workout log, read and write nothing else, return counts only.
--   Both have an empty search_path and fully qualified names, REVOKE ALL FROM PUBLIC and anon, EXECUTE only for authenticated
--   (the policies and the INVOKER functions call them as the caller). The app schema is never exposed through the API. A person
--   who calls repoint_log_prescriptions by hand can only change the exercise of their own snapshots between their own private
--   exercise and a public one, which is what the merge does anyway.
--   The two public functions are INVOKER: the deletes and updates of exercises, lines, maxes and sets go through the policies
--   (exercises_delete, workout_exercises_write, one_rep_maxes_write, set_logs_write and the restrictive reference policies), so
--   they are enforced by the database even if the app is wrong. Every statement also names the owner explicitly.
--
-- ISOLATION. Written for READ COMMITTED, the default of PostgREST. A REPEATABLE READ transaction would keep an old snapshot
-- after the lock and could miss a row added just before it; the app never uses it.
--
-- ADDITIVE and COMPATIBILITY. Four new functions. The previous app never calls them and keeps its count then delete. The new app
-- calls them: against the old schema it fails with "function does not exist" (the action answers delete_failed, nothing is deleted).
-- Order: apply the migration first, then deploy the app.
--
-- AUDIT BEFORE APPLYING (counts only, no personal data). Rehearse on QAE:
--   -- A. Private exercises and what uses them (rows of ANY owner): a column "foreign_lines" above zero is the coach case above
--   SELECT x.id, (SELECT count(*) FROM public.workout_exercises w WHERE w.exercise_id = x.id) AS lines,
--          (SELECT count(*) FROM public.workout_exercises w JOIN public.workout_sections s ON s.id = w.section_id
--             JOIN public.workouts wo ON wo.id = s.workout_id JOIN public.program_weeks pw ON pw.id = wo.program_week_id
--             JOIN public.programs pr ON pr.id = pw.program_id WHERE w.exercise_id = x.id AND pr.user_id <> x.created_by) AS foreign_lines,
--          (SELECT count(*) FROM public.set_logs s WHERE s.exercise_id = x.id) AS sets,
--          (SELECT count(*) FROM public.one_rep_maxes m WHERE m.exercise_id = x.id) AS maxes,
--          (SELECT count(*) FROM public.workout_log_prescriptions p WHERE p.exercise_id = x.id) AS prescriptions
--   FROM public.exercises x WHERE NOT x.is_public ORDER BY 1;
--   -- B. Workouts that already hold sets of two exercises with the same set number (a merge of those two is refused). Pairs of
--   --    an own exercise and ANY other exercise, a superset of what a merge can meet
--   SELECT count(*) FROM public.set_logs a JOIN public.set_logs b ON b.workout_log_id = a.workout_log_id AND b.set_number = a.set_number AND b.exercise_id <> a.exercise_id
--   JOIN public.exercises x ON x.id = a.exercise_id WHERE NOT x.is_public;
--   -- C. Prescriptions whose exercise no longer exists (no foreign key): expected 0 before, and the merge adds none
--   SELECT count(*) FROM public.workout_log_prescriptions p WHERE NOT EXISTS (SELECT 1 FROM public.exercises e WHERE e.id = p.exercise_id);
--
-- AUDIT AFTER APPLYING (flags only):
--   -- 1. Four functions: definer true only for the two app helpers, empty search_path, closed to anon and PUBLIC, open to authenticated
--   --    (expected 4 rows: anon_can false, public_can false, authenticated_can true; definer false for the two public ones)
--   SELECT p.oid::regprocedure AS fn, p.prosecdef AS definer, p.proconfig,
--          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can,
--          EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS public_can
--   FROM pg_proc p WHERE p.oid IN ('public.delete_own_exercise(uuid)'::regprocedure, 'public.merge_own_exercise(uuid, uuid)'::regprocedure,
--          'app.own_exercise_use(uuid)'::regprocedure, 'app.repoint_log_prescriptions(uuid, uuid)'::regprocedure) ORDER BY 1;
--   -- 2. Nothing else changed: the same policies on the exercise tables, and still no UPDATE for the API on the prescription copy
--   SELECT tablename, count(*) FROM pg_policies WHERE tablename IN ('exercises', 'exercise_translations', 'workout_exercises', 'one_rep_maxes', 'set_logs', 'workout_log_prescriptions') GROUP BY 1 ORDER BY 1;
--   SELECT has_table_privilege('authenticated', 'public.workout_log_prescriptions', 'UPDATE') AS can_update; -- false
--   -- 3. After a rehearsal merge on QAE with a synthetic person: no reference to a missing exercise, no row lost
--   SELECT (SELECT count(*) FROM public.workout_exercises w WHERE NOT EXISTS (SELECT 1 FROM public.exercises e WHERE e.id = w.exercise_id)) AS orphan_lines,
--          (SELECT count(*) FROM public.workout_log_prescriptions p WHERE NOT EXISTS (SELECT 1 FROM public.exercises e WHERE e.id = p.exercise_id)) AS orphan_prescriptions; -- 0, 0
--
--   -- 4. Post merge check, the orphan copy audit (expected 0; run it after every rehearsal merge and after a finish that raced with one):
--   SELECT count(*) AS orphan_copies FROM public.workout_log_prescriptions c WHERE NOT EXISTS (SELECT 1 FROM public.exercises e WHERE e.id = c.exercise_id);
--   SELECT p.prosecdef, p.proconfig, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--   FROM pg_proc p WHERE p.oid = 'app.fill_log_prescription()'::regprocedure; -- false, {search_path=""}, false (a trigger function, closed to everybody)
--
-- REHEARSAL ON QAE (beyond the audit), with two synthetic accounts: delete an unused own exercise; try one used by a line, a set, a max
-- and a prescription; try the exercise of the other account and a public one; merge an own exercise that has all four into a public
-- one and compare the counts before and after; repeat the call; run packages/db/scripts/exercise-concurrency.mjs on a local PostgreSQL
-- (PGlite has one connection, it cannot prove the lock).
--
-- ROLLBACK (the functions hold no data; roll the app back first or its delete answers delete_failed). Also put back app.fill_log_prescription() with the body of 0032. A merge that already ran is not undone
-- by this: the own exercise is gone and its history now points to the public one, which is the intended result:
--   DROP FUNCTION public.merge_own_exercise(uuid, uuid);
--   DROP FUNCTION public.delete_own_exercise(uuid);
--   DROP FUNCTION app.repoint_log_prescriptions(uuid, uuid);
--   DROP FUNCTION app.own_exercise_use(uuid);

CREATE FUNCTION app.own_exercise_use(p_exercise uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  -- Only an own private exercise: nothing is counted for a public one or for somebody else's
  IF p_exercise IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.exercises e WHERE e.id = p_exercise AND e.created_by = v_user AND NOT e.is_public
  ) THEN
    RAISE EXCEPTION 'exercise_not_found' USING ERRCODE = 'P0002';
  END IF;
  -- Rows of ANY owner: the foreign keys of lines and maxes cascade whatever the policies let the caller read
  RETURN jsonb_build_object(
    'lines', (SELECT count(*) FROM public.workout_exercises w WHERE w.exercise_id = p_exercise),
    'sets', (SELECT count(*) FROM public.set_logs s WHERE s.exercise_id = p_exercise),
    'maxes', (SELECT count(*) FROM public.one_rep_maxes m WHERE m.exercise_id = p_exercise),
    'prescriptions', (SELECT count(*) FROM public.workout_log_prescriptions p WHERE p.exercise_id = p_exercise)
  );
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.own_exercise_use(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app.own_exercise_use(uuid) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION app.repoint_log_prescriptions(p_own uuid, p_public uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_rows integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_own IS NULL OR p_public IS NULL OR p_own = p_public
     OR NOT EXISTS (SELECT 1 FROM public.exercises e WHERE e.id = p_own AND e.created_by = v_user AND NOT e.is_public)
     OR NOT EXISTS (SELECT 1 FROM public.exercises e WHERE e.id = p_public AND e.is_public) THEN
    RAISE EXCEPTION 'invalid_exercise' USING ERRCODE = '22023';
  END IF;
  -- Only the exercise_id of the copies that belong to the workout logs of the caller. No other column, no other person
  UPDATE public.workout_log_prescriptions p
  SET exercise_id = p_public
  FROM public.workout_logs l
  WHERE l.id = p.workout_log_id AND l.user_id = v_user AND p.exercise_id = p_own;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.repoint_log_prescriptions(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app.repoint_log_prescriptions(uuid, uuid) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION public.delete_own_exercise(p_exercise uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_public boolean;
  v_use jsonb;
  v_rows integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_exercise IS NULL THEN
    RAISE EXCEPTION 'invalid_exercise' USING ERRCODE = '22023';
  END IF;

  -- What the caller can see (policy exercises_select): somebody else's private exercise is as missing as a missing one
  SELECT e.is_public INTO v_public FROM public.exercises e WHERE e.id = p_exercise;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'exercise_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_public THEN
    RAISE EXCEPTION 'exercise_public: a public exercise is not deleted here' USING ERRCODE = '42501';
  END IF;

  -- The lock: from here no line, max or set can start to use the exercise until we finish (see the header)
  PERFORM e.id FROM public.exercises e WHERE e.id = p_exercise AND e.created_by = v_user AND NOT e.is_public FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'exercise_not_found' USING ERRCODE = 'P0002';
  END IF;

  v_use := app.own_exercise_use(p_exercise);
  IF (v_use ->> 'lines')::integer > 0 OR (v_use ->> 'sets')::integer > 0
     OR (v_use ->> 'maxes')::integer > 0 OR (v_use ->> 'prescriptions')::integer > 0 THEN
    RAISE EXCEPTION 'exercise_in_use: routine lines, sets, maxes or workout prescriptions still use this exercise' USING ERRCODE = '23503';
  END IF;

  -- exercises_delete lets the owner delete a private row only; the names go with it (ON DELETE CASCADE)
  DELETE FROM public.exercises e WHERE e.id = p_exercise AND e.created_by = v_user AND NOT e.is_public;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'exercise_not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN true;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.delete_own_exercise(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_own_exercise(uuid) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION public.merge_own_exercise(p_own uuid, p_public uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_public boolean;
  v_lines integer;
  v_maxes integer;
  v_sets integer;
  v_prescriptions integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_own IS NULL OR p_public IS NULL OR p_own = p_public THEN
    RAISE EXCEPTION 'invalid_exercise' USING ERRCODE = '22023';
  END IF;

  -- The exercise to remove: visible, private, the caller's. Missing and somebody else's look the same
  SELECT e.is_public INTO v_public FROM public.exercises e WHERE e.id = p_own;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'exercise_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_public THEN
    RAISE EXCEPTION 'exercise_public: a public exercise is not merged' USING ERRCODE = '42501';
  END IF;
  PERFORM e.id FROM public.exercises e WHERE e.id = p_own AND e.created_by = v_user AND NOT e.is_public FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'exercise_not_found' USING ERRCODE = 'P0002';
  END IF;

  -- The exercise to keep: it must be public. A private one of somebody else is invisible, so it is as missing as a missing one.
  -- The rows we move take a key share lock on it through their foreign key, so it cannot be deleted under us
  SELECT e.is_public INTO v_public FROM public.exercises e WHERE e.id = p_public;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'target_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT v_public THEN
    RAISE EXCEPTION 'target_not_public: the exercise to keep must be a public one' USING ERRCODE = '22023';
  END IF;

  -- A set number can only be used once per workout and exercise. We never renumber a performed set: refuse, change nothing
  IF EXISTS (
    SELECT 1
    FROM public.set_logs a
    JOIN public.workout_logs l ON l.id = a.workout_log_id AND l.user_id = v_user
    JOIN public.set_logs b ON b.workout_log_id = a.workout_log_id AND b.set_number = a.set_number AND b.exercise_id = p_public
    WHERE a.exercise_id = p_own
  ) THEN
    RAISE EXCEPTION 'merge_conflict: a workout has sets of both exercises with the same number' USING ERRCODE = '23505';
  END IF;

  -- Prescribed: the lines of the caller's own programs (workout_exercises_write and the reference policies still apply)
  UPDATE public.workout_exercises w
  SET exercise_id = p_public
  FROM public.workout_sections s
  JOIN public.workouts wo ON wo.id = s.workout_id
  JOIN public.program_weeks pw ON pw.id = wo.program_week_id
  JOIN public.programs pr ON pr.id = pw.program_id
  WHERE s.id = w.section_id AND pr.user_id = v_user AND w.exercise_id = p_own;
  GET DIAGNOSTICS v_lines = ROW_COUNT;

  -- Maxes: one statement, so the composite foreign key of the corrections (corrects_id, user_id, exercise_id) moves together
  UPDATE public.one_rep_maxes m SET exercise_id = p_public WHERE m.user_id = v_user AND m.exercise_id = p_own;
  GET DIAGNOSTICS v_maxes = ROW_COUNT;

  -- Performed: only exercise_id, after the lines (a set linked to a line must name the exercise of its line)
  UPDATE public.set_logs s
  SET exercise_id = p_public
  FROM public.workout_logs l
  WHERE l.id = s.workout_log_id AND l.user_id = v_user AND s.exercise_id = p_own;
  GET DIAGNOSTICS v_sets = ROW_COUNT;

  -- The frozen copy of what was prescribed in the finished and open workouts of the caller (definer helper, see the header)
  v_prescriptions := app.repoint_log_prescriptions(p_own, p_public);

  -- The last step: the same count and delete as the public function. Anything that still uses the exercise (a line of somebody
  -- else's program, say) refuses, and the exception rolls back every update above with the rest of the transaction
  BEGIN
    PERFORM public.delete_own_exercise(p_own);
  EXCEPTION WHEN SQLSTATE '23503' THEN
    RAISE EXCEPTION 'merge_blocked: something that is not yours still uses the exercise, nothing was merged' USING ERRCODE = '23503';
  END;

  RETURN jsonb_build_object('lines', v_lines, 'sets', v_sets, 'maxes', v_maxes, 'prescriptions', v_prescriptions);
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.merge_own_exercise(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_own_exercise(uuid, uuid) TO authenticated;

--> statement-breakpoint

-- Same function as 0032 (the latest body: text lines, bar, groups, only the current max) with ONE change: the lock and the second read
-- of the line described below. Same checks, same load rules, same SECURITY INVOKER, empty search_path, trigger function closed to everybody.
CREATE OR REPLACE FUNCTION app.fill_log_prescription() RETURNS trigger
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
         e.percent_1rm, e.fixed_kg, e.target_rpe, e.prescription_text, e.unit_text, e.equipment, e.bar_kg,
         e.group_label, e.group_position, e.group_rounds, e.group_rest_seconds,
         e.position AS line_position, s.position AS section_position
  INTO v_line
  FROM public.workout_exercises e
  JOIN public.workout_sections s ON s.id = e.section_id
  WHERE e.id = NEW.workout_exercise_id AND s.workout_id = v_log.workout_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the line is not part of the session of this workout' USING ERRCODE = '23514';
  END IF;

  -- 0033 (issue 163): this copy has NO foreign key to exercises, so nothing else stops it from naming an exercise that
  -- public.merge_own_exercise is removing. FOR KEY SHARE is what an insert with a foreign key would take: it waits for a merge
  -- that holds FOR UPDATE on the exercise. When the wait ends the exercise may be gone because the line was repointed, so the line
  -- is READ AGAIN and its fresh exercise_id is used. A merge that comes after us waits for us and then repoints this copy
  -- (app.repoint_log_prescriptions sees it, it is committed by then). A public exercise or one the caller cannot lock gives no row:
  -- nothing to protect there. The lock is held to the end of the transaction.
  PERFORM x.id FROM public.exercises x WHERE x.id = v_line.exercise_id FOR KEY SHARE;

  SELECT e.id, e.exercise_id, e.sets, e.reps_min, e.reps_max, e.measure, e.per_side, e.load_rule, e.load_type,
         e.percent_1rm, e.fixed_kg, e.target_rpe, e.prescription_text, e.unit_text, e.equipment, e.bar_kg,
         e.group_label, e.group_position, e.group_rounds, e.group_rest_seconds,
         e.position AS line_position, s.position AS section_position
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
  NEW.prescription_text := v_line.prescription_text;
  NEW.unit_text := v_line.unit_text;
  NEW.equipment := v_line.equipment;
  NEW.bar_kg := v_line.bar_kg;
  NEW.group_label := v_line.group_label;
  NEW.group_position := v_line.group_position;
  NEW.group_rounds := v_line.group_rounds;
  NEW.group_rest_seconds := v_line.group_rest_seconds;
  NEW.one_rep_max_kg := NULL;
  NEW.prescribed_load_kg := NULL;
  NEW.created_at := now();

  IF v_line.load_type = 'fixed_kg' THEN
    NEW.prescribed_load_kg := v_line.fixed_kg;
  ELSIF v_line.load_type = 'percent_1rm' THEN
    SELECT m.value_kg INTO v_max
    FROM public.one_rep_maxes m
    WHERE m.user_id = v_log.user_id AND m.exercise_id = v_line.exercise_id AND m.measured_on <= v_log.performed_on
      AND NOT EXISTS (SELECT 1 FROM public.one_rep_maxes c WHERE c.corrects_id = m.id)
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
