-- Default measure and load rule per exercise (issue 143, ADR 0028). ADDITIVE: two nullable columns on public.exercises and a data step
-- for the 195 public catalog exercises. No policy, grant, function or constraint is created, changed or dropped, and no private exercise,
-- program, line, set, max or workout log is read or changed.
--
-- WHY. The exercise library has equipment per exercise (a text identifier, 0001 and 0005) but the default measure (reps, seconds, meters)
-- and the load rule (total, per dumbbell, combined, added to body weight, sled) only live on workout_exercises, so every line starts from
-- "reps / total" and the person or the importer has to say it again. The values below are STARTING POINTS only. A value a person typed or
-- a prescription states always wins, and a stored line or set is never changed from here (prescribed and performed data stay apart).
--
-- WHAT.
--   1. public.exercises.default_measure public.prescription_measure NULL and public.exercises.default_load_rule public.load_rule NULL.
--      The existing enums are the CHECK: no new type. NULL means "no opinion", every existing row (public and private) gets NULL, so the
--      behavior of every existing screen is the same until a value is set. No default, no NOT NULL, no rewrite of the table.
--      Equipment is NOT changed: it stays text up to 80 characters (exercises_equipment_len). A CHECK against the identifier list would
--      reject old private exercises whose text a person wrote by hand, and the list grows with the catalog. The app only writes identifiers
--      from the shared list and a test keeps every public row inside it (see the audit query 4).
--   2. One UPDATE sets the defaults of the 195 public exercises (the 44 of 0005 and the 151 of 0030), keyed by slug. The values are
--      generated from packages/db/src/catalog/exercise-defaults.ts, and a test compares both.
--
-- RULES.
--   * IDEMPOTENT and never overwriting: each column is COALESCE(current, catalog value), so a value an admin already set is kept and a second
--     run changes nothing (the WHERE skips the rows that are complete).
--   * PUBLIC rows only (is_public AND created_by IS NULL). A private exercise with the same slug is never touched: it is a different row.
--   * RLS is unchanged. The table already grants SELECT, INSERT, UPDATE and DELETE to authenticated with the policies of 0001: a person
--     writes the new columns of their OWN private exercises only, public exercises stay read only for everybody except the admin tools.
--     The two columns are in the export of the account (to_jsonb of the private exercises) with no change to that function.
--   * Merging an own exercise into a public one (0033, ADR 0023): the public exercise keeps ITS defaults, the own ones go with the removed row,
--     like the own names. The merge function is not changed and the lines it moves keep their stored measure and load rule.
--   * Runs as the migration owner, like 0005 and 0030. Nothing here can lock for long: two ADD COLUMN without default are catalog only.
--
-- AUDIT BEFORE APPLYING (counts only, no personal data):
--   SELECT count(*) FROM public.exercises WHERE is_public AND created_by IS NULL;  -- 195 on a database with 0005 and 0030
--   SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'exercises' AND column_name IN ('default_measure', 'default_load_rule'); -- 0
--   SELECT count(*) FROM public.exercises WHERE NOT is_public;  -- own exercises, must be the same after
--   SELECT e.equipment, count(*) FROM public.exercises e WHERE e.equipment IS NOT NULL AND e.equipment !~ '^[a-z][a-z0-9_]*$' GROUP BY 1; -- own exercises with hand written equipment, info only
--
-- AUDIT AFTER APPLYING:
--   1. SELECT count(*) FROM public.exercises WHERE is_public AND created_by IS NULL AND default_measure IS NOT NULL AND default_load_rule IS NOT NULL; -- 195
--   2. SELECT count(*) FROM public.exercises WHERE NOT is_public AND (default_measure IS NOT NULL OR default_load_rule IS NOT NULL); -- 0 (private rows are untouched)
--   3. SELECT default_measure, default_load_rule, count(*) FROM public.exercises WHERE is_public GROUP BY 1, 2 ORDER BY 1, 2;
--        -- reps/total 111, reps/per_dumbbell 17, reps/added_to_bodyweight 6, seconds/total 30, meters/total 27, meters/combined 2, meters/sled 2 (195 in all)
--   4. SELECT slug, equipment FROM public.exercises WHERE is_public AND (equipment IS NULL OR equipment !~ '^[a-z][a-z0-9_]*$'); -- 0 rows
--   5. SELECT slug FROM public.exercises WHERE is_public AND default_load_rule = 'sled' AND default_measure <> 'meters'; -- 0 rows
--   6. SELECT count(*) FROM public.exercises WHERE NOT is_public;  -- the same number as before
--   7. SELECT count(*) FROM public.workout_exercises; SELECT count(*) FROM public.set_logs; -- the same numbers as before (nothing stored moved)
--
-- ROLLBACK (the columns hold only defaults, nothing else reads them in the database):
--   ALTER TABLE public.exercises DROP COLUMN IF EXISTS default_measure, DROP COLUMN IF EXISTS default_load_rule;
--   Deploy order: apply this migration first, then the app. The new app reads the columns, the old app ignores them. To go back, deploy the old
--   app first and then run the rollback (the new app selects the columns and would fail without them).

ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "default_measure" "prescription_measure";--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "default_load_rule" "load_rule";--> statement-breakpoint
UPDATE public.exercises AS e
   SET default_measure = COALESCE(e.default_measure, v.measure::public.prescription_measure),
       default_load_rule = COALESCE(e.default_load_rule, v.load_rule::public.load_rule)
  FROM (VALUES
    ('a-skip', 'meters', 'total'),
    ('ab-wheel-rollout', 'reps', 'total'),
    ('adductor-rock-back', 'reps', 'total'),
    ('agility-ladder-drill', 'reps', 'total'),
    ('ankle-mobility', 'reps', 'total'),
    ('assault-bike', 'seconds', 'total'),
    ('assisted-pull-up', 'reps', 'total'),
    ('back-extension', 'reps', 'added_to_bodyweight'),
    ('back-squat', 'reps', 'total'),
    ('backpedal', 'meters', 'total'),
    ('band-external-rotation', 'reps', 'total'),
    ('band-neck-resistance', 'reps', 'total'),
    ('band-pull-apart', 'reps', 'total'),
    ('band-shoulder-dislocate', 'reps', 'total'),
    ('banded-lateral-walk', 'meters', 'total'),
    ('barbell-row', 'reps', 'total'),
    ('battle-rope-waves', 'seconds', 'total'),
    ('bear-crawl', 'meters', 'total'),
    ('bear-hold', 'seconds', 'total'),
    ('bench-press', 'reps', 'total'),
    ('bird-dog', 'reps', 'total'),
    ('bodyweight-squat', 'reps', 'total'),
    ('bounding', 'meters', 'total'),
    ('box-jump', 'reps', 'total'),
    ('broad-jump', 'reps', 'total'),
    ('bronco-run', 'reps', 'total'),
    ('bulgarian-split-squat', 'reps', 'per_dumbbell'),
    ('burpee', 'reps', 'total'),
    ('butt-kicks', 'meters', 'total'),
    ('cable-crossover', 'reps', 'total'),
    ('cable-crunch', 'reps', 'total'),
    ('cable-curl', 'reps', 'total'),
    ('cable-lateral-raise', 'reps', 'total'),
    ('cable-woodchop', 'reps', 'total'),
    ('calf-stretch', 'seconds', 'total'),
    ('cat-cow', 'reps', 'total'),
    ('chest-press-machine', 'reps', 'total'),
    ('chest-supported-row', 'reps', 'per_dumbbell'),
    ('chin-tuck', 'reps', 'total'),
    ('chin-up', 'reps', 'added_to_bodyweight'),
    ('clap-push-up', 'reps', 'total'),
    ('close-grip-bench-press', 'reps', 'total'),
    ('copenhagen-plank', 'seconds', 'total'),
    ('cossack-squat', 'reps', 'total'),
    ('couch-stretch', 'seconds', 'total'),
    ('countermovement-jump', 'reps', 'total'),
    ('crunch', 'reps', 'total'),
    ('dead-bug', 'reps', 'total'),
    ('dead-hang', 'seconds', 'total'),
    ('deadlift', 'reps', 'total'),
    ('deep-squat-hold', 'seconds', 'total'),
    ('depth-jump', 'reps', 'total'),
    ('diaphragmatic-breathing', 'seconds', 'total'),
    ('dip', 'reps', 'added_to_bodyweight'),
    ('doorway-pec-stretch', 'seconds', 'total'),
    ('dowel-hip-hinge', 'reps', 'total'),
    ('dumbbell-bench-press', 'reps', 'per_dumbbell'),
    ('dumbbell-curl', 'reps', 'per_dumbbell'),
    ('dumbbell-fly', 'reps', 'per_dumbbell'),
    ('dumbbell-shoulder-press', 'reps', 'per_dumbbell'),
    ('dumbbell-shrug', 'reps', 'per_dumbbell'),
    ('easy-run-zone-2', 'seconds', 'total'),
    ('ez-bar-curl', 'reps', 'total'),
    ('face-pull', 'reps', 'total'),
    ('farmer-walk', 'meters', 'combined'),
    ('fartlek', 'seconds', 'total'),
    ('figure-four-stretch', 'seconds', 'total'),
    ('five-ten-five-drill', 'reps', 'total'),
    ('flying-sprint-20m', 'meters', 'total'),
    ('foam-rolling', 'seconds', 'total'),
    ('front-rack-carry', 'meters', 'combined'),
    ('front-raise', 'reps', 'per_dumbbell'),
    ('front-squat', 'reps', 'total'),
    ('glute-bridge', 'reps', 'total'),
    ('goblet-squat', 'reps', 'total'),
    ('good-morning', 'reps', 'total'),
    ('hack-squat', 'reps', 'total'),
    ('hammer-curl', 'reps', 'per_dumbbell'),
    ('hamstring-stretch', 'seconds', 'total'),
    ('hang-power-clean', 'reps', 'total'),
    ('hanging-knee-raise', 'reps', 'total'),
    ('hanging-leg-raise', 'reps', 'total'),
    ('high-knees', 'meters', 'total'),
    ('hill-repeats', 'seconds', 'total'),
    ('hill-sprint', 'meters', 'total'),
    ('hip-90-90', 'reps', 'total'),
    ('hip-abduction-machine', 'reps', 'total'),
    ('hip-adduction-machine', 'reps', 'total'),
    ('hip-circle', 'reps', 'total'),
    ('hip-flexor-stretch', 'seconds', 'total'),
    ('hip-thrust', 'reps', 'total'),
    ('hollow-hold', 'seconds', 'total'),
    ('hurdle-hop', 'reps', 'total'),
    ('inchworm', 'reps', 'total'),
    ('incline-bench-press', 'reps', 'total'),
    ('incline-dumbbell-curl', 'reps', 'per_dumbbell'),
    ('incline-dumbbell-press', 'reps', 'per_dumbbell'),
    ('interval-run-400m', 'meters', 'total'),
    ('inverted-row', 'reps', 'total'),
    ('isometric-neck-hold', 'seconds', 'total'),
    ('jump-rope', 'seconds', 'total'),
    ('kettlebell-swing', 'reps', 'total'),
    ('landmine-press', 'reps', 'total'),
    ('landmine-rotation', 'reps', 'total'),
    ('lat-pulldown', 'reps', 'total'),
    ('lateral-lunge', 'reps', 'total'),
    ('lateral-raise', 'reps', 'per_dumbbell'),
    ('lateral-shuffle', 'meters', 'total'),
    ('leg-curl', 'reps', 'total'),
    ('leg-extension', 'reps', 'total'),
    ('leg-press', 'reps', 'total'),
    ('leg-swings', 'reps', 'total'),
    ('lineout-throw', 'reps', 'total'),
    ('long-run', 'meters', 'total'),
    ('lying-leg-raise', 'reps', 'total'),
    ('medicine-ball-chest-pass', 'reps', 'total'),
    ('medicine-ball-overhead-throw', 'reps', 'total'),
    ('medicine-ball-rotational-throw', 'reps', 'total'),
    ('medicine-ball-scoop-toss', 'reps', 'total'),
    ('medicine-ball-slam', 'reps', 'total'),
    ('mountain-climber', 'seconds', 'total'),
    ('neck-flexion-extension', 'reps', 'total'),
    ('neck-lateral-flexion', 'reps', 'total'),
    ('neck-rotation', 'reps', 'total'),
    ('negative-pull-up', 'reps', 'total'),
    ('neutral-grip-pull-up', 'reps', 'added_to_bodyweight'),
    ('nordic-hamstring-curl', 'reps', 'total'),
    ('one-arm-dumbbell-row', 'reps', 'total'),
    ('overhead-carry', 'meters', 'total'),
    ('overhead-press', 'reps', 'total'),
    ('overhead-triceps-extension', 'reps', 'total'),
    ('pallof-press', 'reps', 'total'),
    ('partner-neck-resistance', 'seconds', 'total'),
    ('pec-deck', 'reps', 'total'),
    ('plank', 'seconds', 'total'),
    ('pogo-jump', 'reps', 'total'),
    ('power-clean', 'reps', 'total'),
    ('preacher-curl', 'reps', 'total'),
    ('progressive-acceleration-run', 'meters', 'total'),
    ('prone-start-sprint', 'meters', 'total'),
    ('prone-ytw-raise', 'reps', 'total'),
    ('pull-up', 'reps', 'added_to_bodyweight'),
    ('push-press', 'reps', 'total'),
    ('push-up', 'reps', 'total'),
    ('rear-delt-fly', 'reps', 'per_dumbbell'),
    ('recovery-run', 'meters', 'total'),
    ('repeated-sprint-20m', 'meters', 'total'),
    ('reverse-lunge', 'reps', 'per_dumbbell'),
    ('romanian-deadlift', 'reps', 'total'),
    ('rowing-machine', 'meters', 'total'),
    ('run-100m-repeats', 'meters', 'total'),
    ('running-technique-drills', 'meters', 'total'),
    ('russian-twist', 'reps', 'total'),
    ('sandbag-carry', 'meters', 'total'),
    ('scrum-position-hold', 'seconds', 'total'),
    ('seated-cable-row', 'reps', 'total'),
    ('seated-calf-raise', 'reps', 'total'),
    ('shoulder-cars', 'reps', 'total'),
    ('shuttle-run', 'reps', 'total'),
    ('side-plank', 'seconds', 'total'),
    ('single-leg-calf-raise', 'reps', 'added_to_bodyweight'),
    ('single-leg-hop', 'reps', 'total'),
    ('single-leg-romanian-deadlift', 'reps', 'total'),
    ('skater-jump', 'reps', 'total'),
    ('skull-crusher', 'reps', 'total'),
    ('sled-drag', 'meters', 'sled'),
    ('sled-push', 'meters', 'sled'),
    ('soleus-stretch', 'seconds', 'total'),
    ('split-jump', 'reps', 'total'),
    ('split-squat', 'reps', 'per_dumbbell'),
    ('sprint-10m', 'meters', 'total'),
    ('sprint-20m', 'meters', 'total'),
    ('sprint-30m', 'meters', 'total'),
    ('sprint-40m', 'meters', 'total'),
    ('squat-jump', 'reps', 'total'),
    ('standing-calf-raise', 'reps', 'total'),
    ('stationary-bike', 'seconds', 'total'),
    ('step-up', 'reps', 'per_dumbbell'),
    ('straight-arm-pulldown', 'reps', 'total'),
    ('suitcase-carry', 'meters', 'total'),
    ('sumo-deadlift', 'reps', 'total'),
    ('swim-easy', 'seconds', 'total'),
    ('t-bar-row', 'reps', 'total'),
    ('t-drill', 'reps', 'total'),
    ('tempo-run', 'seconds', 'total'),
    ('thoracic-extension-foam-roller', 'reps', 'total'),
    ('thoracic-rotation', 'reps', 'total'),
    ('trap-bar-carry', 'meters', 'total'),
    ('trap-bar-deadlift', 'reps', 'total'),
    ('triceps-pushdown', 'reps', 'total'),
    ('tuck-jump', 'reps', 'total'),
    ('walk', 'seconds', 'total'),
    ('walking-lunge', 'reps', 'per_dumbbell'),
    ('wall-slide', 'reps', 'total'),
    ('world-greatest-stretch', 'reps', 'total')
  ) AS v(slug, measure, load_rule)
 WHERE e.slug = v.slug
   AND e.is_public
   AND e.created_by IS NULL
   AND (e.default_measure IS NULL OR e.default_load_rule IS NULL);
