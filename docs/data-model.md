# Data model v1

* Status: proposed, becomes accepted after the first migration lands
* Derived from the reference training block (phases, weeks, sessions with sections, percent of 1RM, RPE, runs, tests)
* Database: Supabase PostgreSQL, ORM: Drizzle (ADR 0004 and 0005), access rules: ADR 0006

## Resumen

* El modelo separa lo prescrito (programas y sesiones planificadas) de lo realizado (registros)
* Las cargas prescritas se guardan como porcentaje del 1RM y se calculan al leer, asi cambiar un 1RM recalcula todo el plan
* Toda tabla con datos personales tiene `user_id` y politicas de seguridad por fila

## Principles

* Prescribed data and performed data never share a table
* Prescribed load is stored as a percent of 1RM, the kilograms are computed on read
* Performed data stores the real kilograms, so history never changes when a 1RM changes
* Weights are stored in kilograms as the total load, the bar included, with three decimals
* Each person chooses kg or lb in their profile, switching converts every weight on screen
* When a weight is typed, the typed value and unit are stored too, so 135 lb is shown as 135 lb and never as 135.01 lb
* Distances are stored in kilometers, conversion happens in the interface
* Bars are data, not constants: the person can set the real weight of their own bar, for example a trap bar
* Dates that belong to a day are `date` columns in the time zone of the person, instants are `timestamptz`
* Every table with personal data has `user_id` and row level security
* Deleting an account deletes all its data
* Translations of exercise content live in their own table, one row per locale

## Diagram

```mermaid
erDiagram
  profiles ||--o{ coach_clients : "coach or client"
  profiles ||--o{ programs : owns
  profiles ||--o{ one_rep_maxes : has
  profiles ||--o{ workout_logs : performs
  profiles ||--o{ run_logs : performs
  profiles ||--o{ body_metrics : measures
  profiles ||--o{ daily_check_ins : reports
  daily_check_ins ||--o{ check_in_discomforts : lists
  profiles ||--o{ food_logs : eats
  profiles ||--o{ nutrition_targets : has
  profiles ||--o{ health_samples : syncs
  profiles ||--o{ goals : sets
  exercises ||--o{ exercise_translations : "named in"
  exercises ||--o{ workout_exercises : prescribed
  exercises ||--o{ one_rep_maxes : measured
  exercises ||--o{ set_logs : performed
  bars ||--o{ exercises : "default for"
  bars ||--o{ set_logs : "used in"
  profiles ||--o{ bars : "customizes"
  programs ||--o{ program_phases : has
  programs ||--o{ program_weeks : has
  programs ||--o{ goals : targets
  programs ||--o{ test_results : tests
  programs ||--o{ plan_revisions : adapts
  program_phases ||--o{ program_weeks : groups
  program_weeks ||--o{ workouts : plans
  workouts ||--o{ workout_sections : "split in"
  workouts ||--o| run_plans : "may be"
  workout_sections ||--o{ workout_exercises : contains
  workouts ||--o{ workout_logs : "performed as"
  workout_logs ||--o{ set_logs : records
  workout_logs ||--o{ workout_log_prescriptions : "saves at finish"
  workout_exercises ||--o{ set_logs : "compared with"
  foods ||--o{ food_logs : used
```

## Tables

### Identity and access

* `profiles`: id (same as auth user), role (`user`, `coach`, `admin`), display_name, locale (`es`, `en`), weight_unit (`kg`, `lb`), distance_unit (`km`, `mi`), height_cm, birth_date, sex, timezone, created_at
* `coach_clients`: id, coach_id, client_id, status (`pending`, `accepted`, `revoked`), scopes (`training`, `body_metrics`, `health_samples`; the enum keeps the value `nutrition` but a CHECK since migration 0038 refuses it in `scopes`), requested_at, responded_at

### Exercise library

* `exercises`: id, slug, category (`strength`, `plyometric`, `sprint`, `core`, `mobility`, `neck`, `conditioning`), primary_muscles, equipment, default_bar_id (nullable), animation_path, is_public, created_by (empty for public exercises, private ones are unique per owner and slug)
* An own exercise is deleted with `public.delete_own_exercise(id)` and merged into a public one with `public.merge_own_exercise(own, public)` (migration 0033, ADR 0023). Both run in one transaction with the policies of the caller; the merge changes only `exercise_id` in the rows of the caller (`workout_exercises`, `one_rep_maxes`, `set_logs`, `workout_log_prescriptions`)
* `bars`: id, user_id (null for system bars), name, weight_kg, notes, system bars include the olympic bar of 20 kg, the women olympic bar of 15 kg, the EZ bar and the trap bar, a person can create or override their own because real weights vary, for example a trap bar between 20 and 30 kg
* `exercise_translations`: exercise_id, locale, name, description, cues, unique on exercise_id and locale

### Prescribed

* `programs`: id, user_id (the athlete), created_by (self or coach, empty if that coach deleted their account), name, goal, starts_on, ends_on, status (`draft`, `active`, `finished`), origin (`manual`, `coach`, `ai`). A partial unique index allows one `active` program per person (migration 0026, ADR 0015). `starts_on` is set when the program is activated, and `ends_on` when it is finished
* `program_phases`: id, program_id, name, kind (`strength`, `deload`, `power`, `peak`, `test`, `holiday`, `custom`), first_week, last_week
* `program_weeks`: id, program_id, phase_id, week_number, starts_on, target_run_km (0 to 500), core_level (1 to 10, optional), notes, label (free text of up to 60 characters, for example the dates, written by a file import)
* `workouts`: id, program_week_id, weekday, title, kind (`gym`, `run`, `rest`, `mobility`)
* `workout_sections`: id, workout_id, position, label (`A`, `B`, `C`), kind (`warmup`, `plyometric`, `strength`, `core`, `sprint`, `neck`, `mobility`), duration_minutes
* `workout_exercises`: id, section_id, exercise_id, position, sets, reps_min, reps_max (the amount, counted in `measure`), measure (`reps`, `seconds`, `meters`), per_side, load_rule (`total`, `per_dumbbell`, `combined`, `added_to_bodyweight`, `sled`), load_type (`percent_1rm`, `fixed_kg`, `bodyweight`, `rpe`), percent_1rm, fixed_kg (total, bar included), target_rpe, rest_seconds, tempo, notes (the cue), prescription_text (free text instead of sets of reps), unit_text, equipment, bar_kg (the weight of the bar when the load is the total with the bar), the four last ones written by a file import
* `run_plans`: workout_id, distance_km, zone (`z1`, `z2`, `z3`), kind (`walk`, `easy`, `long`, `intervals`)
* `one_rep_maxes`: id, user_id, exercise_id, value_kg (total, bar included), entered_value, entered_unit, bar_id, measured_on, source (`test`, `estimated`, `manual`), created_at, corrects_id (the row this one replaces, same person and exercise, a row is corrected once). The current one per exercise is the newest row that no correction replaces: latest measured_on, then created_at, then id, see `docs/one-rep-max.md`
* `goals`: id, user_id, program_id, metric, baseline, target, unit
* `test_results`: id, user_id, program_id, metric, value, unit, measured_on, stage (`start`, `end`, `other`)

### Performed

* `workout_logs`: id, user_id, workout_id (nullable for free sessions), performed_on, started_at, ended_at, perceived_effort, notes
* `set_logs`: id, workout_log_id, workout_exercise_id (nullable), exercise_id, set_number, reps, load_kg (total, bar included), bar_id (nullable), bar_kg (snapshot, zero for dumbbells and machines), entered_value, entered_unit (`kg`, `lb`), measure (`reps`, `seconds`, `meters`, what `reps` counts, the same as the line it answers), load_rule and per_side (how the load was read when the set was logged, copied by a trigger from the line it answers, `total` and both sides for a free set, both null only on a legacy set that could not be backfilled), planned_line_id (copy of the line id with no foreign key, written by the trigger, survives a deleted line or program), rpe, completed, the plates per side are computed as (load_kg minus bar_kg) divided by two
* `workout_log_prescriptions`: workout_log_id, workout_exercise_id (no foreign key, it must survive an edit of the program), exercise_id, line_order, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, one_rep_max_kg (the 1RM of the day performed_on), prescribed_load_kg (computed and rounded to plates, null when it cannot be told), created_at. One row per line of the session, written only by `public.finish_workout` when the workout ends, owner only through the log, see `docs/workout-log.md`
* The history of an exercise reads `set_logs` joined to `workout_logs`. It only reads performed data and needs no program table, see `docs/exercise-history.md`
* `run_logs`: id, user_id, workout_id (nullable), performed_on, distance_km, duration_seconds, avg_heart_rate, source (`manual`, `health`)
* `body_metrics`: id, user_id, measured_on, weight_kg (20 to 500 kg), body_fat_percent, source. The weekly weight of the check-in screen is stored here in kg, see ADR 0013
* `auth_attempts`: user_id, action (`current_password`), failures, window_started_at, primary key on user_id and action. Counter of password checks (failures counts every check). No policy and no grant for the API roles, only `begin_password_attempt` touches it, nothing resets it, see `docs/auth.md`
* `daily_check_ins`: id, user_id, checked_on, sleep_hours, sleep_quality (1 to 5), session_effort (1 to 10), digestive_tolerance (1 to 5, nullable), notes, created_at, unique on user_id and checked_on. Subjective data entered by the person, owner only, no coach scope, the day is today or up to 14 days back in the time zone of the profile (`profiles.timezone` must be a name of the IANA database, checked by a trigger), see ADR 0010, ADR 0013, ADR 0025 and `docs/check-in.md`
* `check_in_discomforts`: check_in_id, zone, intensity (1 to 10), primary key on check_in_id and zone, the owner is the one of the check-in

### Nutrition

Migration 0038 (issue 207) reshaped these tables and added the others below, all owner only. Read `docs/nutrition.md` first. Prescribed data (`nutrition_targets`, `meal_plans`) and performed data (`food_logs`, `water_logs`) never share a table.

* `foods`: id, source (`custom` only, the old values stay in the type), external_id (always empty), name (up to 120), brand, kcal_per_100g, protein_g, carbs_g, fat_g (per 100 g, all optional, tight ranges, macros at most 105 per 100 g), created_by. Unique per person on the lower case name, up to 500 per person
* `food_portions`: id, food_id (cascade), label (up to 60), grams (above 0, up to 5000), created_at. Unique per food on the lower case label, up to 20 per food, the owner is the creator of the food
* `food_logs`: id, user_id, logged_on, meal (`breakfast`, `lunch`, `dinner`, `snack`), name (required for new rows, up to 120), food_id (ON DELETE SET NULL), entered_value, entered_unit, portion_label, grams or ml (never both), kcal, protein_g, carbs_g, fat_g (all optional), plan_item_id (copy, no foreign key), notes (up to 500), created_at. Values are a copy made at log time so history stays stable. Up to 100 entries per person and day
* `water_logs`: id, user_id, logged_on, entered_value, entered_unit (`ml`, `fl_oz`, `cup_liquid`), ml (above 0, up to 5000), created_at. One row per addition, up to 50 per person and day
* `nutrition_targets`: id, user_id, valid_from, weekday (1 to 7 or empty), kcal, protein_g, carbs_g, fat_g, water_ml (all optional, at least one), source (`manual`, `import`, enum `nutrition_target_source`), created_at. Up to 500 rows per person
* `nutrition_preferences`: user_id (primary key), `nutrition_enabled`, `hide_calories`, `hide_macros` (all false), updated_at
* `meal_plans` (0039): id, user_id, name (up to 120), notes (up to 500), starts_on, ends_on (not before starts_on), source (`manual`, `import`, enum `meal_plan_source`), status (`draft`, `active`, `finished`, default `draft`), created_at. One active plan per person (partial unique index), up to 20 per person
* `meal_plan_items` (0039): id, meal_plan_id (cascade), weekday (1 to 7 or empty for every day), meal, position, food_id (ON DELETE SET NULL), name (up to 120), entered_value, entered_unit, portion_label (only with `portion`), grams or ml (never both), kcal, protein_g, carbs_g, fat_g (as written in the plan, all optional), notes (up to 200). Up to 600 per plan, the owner is the one of the plan. No column is shared with `food_logs`

#### Design notes (ADR 0029 and ADR 0030, migrations 0038 and 0039 applied)

* The tables were reshaped additively and none has a screen yet (issue 209 and later)
* `foods`: only `custom` per person for new rows, creator only access (the shared and admin reads of 0001 go), values per 100 g all optional, plus `food_portions` (food, label, grams, for a cup of a food, a piece or a spoon). Unique per person on the lower case name
* `food_logs`: `kcal`, `grams` and the three macros become nullable (a row can be only a name), new `name`, `entered_value`, `entered_unit` (`g`, `ml`, `oz`, `fl_oz`, `cup_liquid`, `portion`), `portion_label` (only with `portion`), `ml`, `plan_item_id` (copy with no foreign key), `notes`. Values are copied at log time. The day is limited to the check-in window
* `nutrition_targets`: `kcal` becomes nullable, new `water_ml` and `weekday`, independent of any menu, at least one value per row, history by `valid_from` that past rows never change, two partial unique indexes so a NULL weekday does not escape, `source` moves to a new enum `nutrition_target_source` (`manual`, `import`), old `coach` and `ai` rows map to `manual`, no `ALTER TYPE ... ADD VALUE`. Rows are edited only from today on and the person can delete old ones, up to 500 rows
* `meal_plans` and `meal_plan_items` (new, 0039): the prescribed menu, apart from `food_logs`, one active plan per person, single owner policies with no coach and no admin, a restrictive reference policy so an item can name only a food the person can see, caps by trigger (`limit_reached:`) and the same unit CHECKs as the log. `public.create_meal_plan(p_plan jsonb)` (SECURITY INVOKER, empty search path, no owner argument, authenticated only) creates only the draft menu with its lines and the own foods the person chose to create, all or nothing, with the error prefixes `invalid_plan:` and `limit_reached:`. It writes no targets (a separate explicit step, issue 211). Activate, finish and remove belong to issue 212
* `nutrition_preferences` (0038): user_id, `nutrition_enabled`, `hide_calories`, `hide_macros`, all false by default, owner only with column level grants like `hide_weight`. They are not in `profiles` because a coach with an accepted link reads that row. No row means off
* Units: g, ml and kcal are canonical. The typed value and unit are stored with the canonical value, like weights. A cup with no food is 240 ml, a cup of a food is a portion with grams
* Access: single owner row level security on all of it. The policies of migrations 0001 and 0003 that let a coach with the `nutrition` scope read the log and write targets are closed by 0038, which also strips `nutrition` from every `coach_clients.scopes`
* Dates: inserts and edits of `food_logs` and `water_logs` only inside the check-in window (`app.in_check_in_window`, today and 14 days back, in the time zone of the profile). A target can be inserted or edited only with `valid_from` today or later (`app.profile_today`), the owner may delete old rows. The columns `user_id`, `logged_on`, `valid_from`, `weekday`, `source` and `created_at` have no UPDATE grant
* `public.update_food_with_portions(jsonb)` (0041): edits an own food and all its portions in one transaction, SECURITY INVOKER, no owner argument. No table, column, policy or grant changed. Portion ids are kept, `food_logs` and `meal_plan_items` keep a copy of the label and the grams and are not touched
* Export keeps the key `custom_foods` and adds `food_portions`, `water_logs` and `nutrition_preferences` and `meal_plans` with their `items` (0039). Erasure covers every new table through the foreign keys, no change in `erase_my_account`

### Adaptation and health integration

* `plan_revisions`: id, program_id, created_at, input_summary (jsonb), proposal (jsonb), model, status (`proposed`, `accepted`, `rejected`), the history lets us audit and improve the adaptation
* `health_samples`: id, user_id, type, value, unit, start_at, end_at, source (`apple_health`, `health_connect`), external_id, unique on user_id, source and external_id, used from phase 5

## How the reference plan maps

* Block with dates and 13 weeks: `programs` and `program_weeks`
* Phases (strength, deload, power, peak, test): `program_phases`
* Day with sections A to F: `workouts` and `workout_sections`
* 5x5 at 85 percent: `workout_exercises` with `load_type = percent_1rm`
* 1RM table that recalculates the plan: `one_rep_maxes`
* All kg are total weight with the bar included, and the trap bar weight must be checked: `bars` and `set_logs.bar_kg`
* Weekly kilometers and zone 2 runs: `program_weeks.target_run_km` and `run_plans`
* Timed or distance work (60 s holds, 6x40 m), each side, and the load rule (per dumbbell, farmer walk as a sum, added to body weight, loaded sled): `measure`, `per_side` and `load_rule` on `workout_exercises`
* Core level of the week: `program_weeks.core_level`
* The whole path carries these fields: the plan type and `programPlanSchema` in `packages/shared` (same ceilings as the database), the payload of `create_program` (`measure`, `per_side`, `load_rule` per line, `core_level` per week), the programs action and the program screen. A missing key keeps the column default (reps, both sides, total load, no core level)
* Objectives such as a strength target for a lift: `goals`
* Baseline and final test battery: `test_results`
* Excel log with automatic reads: `workout_logs`, `set_logs`, `run_logs`, `food_logs`

## Open questions

* The ceiling of `reps_min` and `reps_max` depends on `measure`: 200 reps, 3600 seconds or 2000 meters
* Supersets and circuits may need a `group_key` on `workout_exercises`
* Whether coach templates are `programs` with a flag or their own table, decide in the coach phase
