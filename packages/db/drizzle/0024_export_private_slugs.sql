-- export_my_data(): the exercise slug of a line, a set or a max only names a public exercise or one of the caller (issue 107).
--
-- The subqueries (SELECT e.slug FROM public.exercises e WHERE e.id = ...) of 0022 relied on row level security alone. Today
-- exercises_select (0001) lets a person read public exercises and their own, nobody else's, so a coach with consent does NOT
-- see the private exercises of a client and the leak the review of PR 103 feared cannot be reproduced through the policies
-- (a test proves it). But every other query of this function also filters explicitly, and this one is the only one that did
-- not: if a later policy widened who reads exercises, the export of a coach would name a private exercise of somebody else.
-- Now the three subqueries add AND (e.is_public OR e.created_by = v_user). A line that uses an exercise that is neither gives
-- exercise_slug NULL, as before for a private exercise the caller cannot read. Nothing else in the function changes.
--
-- The migration is additive: CREATE OR REPLACE with the same signature, SECURITY INVOKER, search_path = '' and the same body
-- as 0022 apart from those three conditions. No row is read, changed or deleted. CREATE OR REPLACE keeps the grants of 0022
-- (authenticated only), and they are stated again below so the file is complete on its own.
--
-- AUDIT. Queries for after it is applied (flags only, no personal data):
--
--   -- 1. Same shape as before: invoker (prosecdef false), empty search_path, closed to anon, open to authenticated
--   SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can
--   FROM pg_proc p WHERE p.oid = 'public.export_my_data()'::regprocedure;
--
--   -- 2. The new condition is in the body (must be 3)
--   SELECT (length(d) - length(replace(d, 'e.is_public OR e.created_by = v_user', ''))) / length('e.is_public OR e.created_by = v_user') AS conditions
--   FROM (SELECT pg_get_functiondef('public.export_my_data()'::regprocedure) AS d) t;
--
-- Rollback (no data to undo): run CREATE OR REPLACE FUNCTION public.export_my_data() again with the body of migration 0022
-- (section 7, same signature), and the same REVOKE and GRANT. Rolling back reopens only the defence in depth, not a leak
-- that exists today. Compatibility: the previous and the new app behave the same, the document has the same shape.
--> statement-breakpoint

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
