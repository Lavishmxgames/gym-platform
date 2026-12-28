Español: [data-model.es.md](data-model.es.md)

# Data model and row level security

* Reference for the database in `packages/db`: tables, access rules, functions, limits and how to extend them
* Sources of truth: `packages/db/src/schema.ts`, the SQL files in `packages/db/drizzle` (migrations 0000 to 0047) and the tests in `packages/db/src`
* The database is PostgreSQL on Supabase, accessed with Drizzle for the schema. See ADR 0004, ADR 0005 and ADR 0006
* Package guide: [packages/db/README.md](../packages/db/README.md)

## Principles

* Prescribed data and performed data never share a table
* Prescribed load is stored as a percent of 1RM. The kilograms are computed when the plan is read
* Performed data stores the real kilograms, so history does not change when a 1RM changes
* Weights are stored in kilograms as the total load, bar included, with three decimals
* When a weight is typed, the typed value and unit are stored too, so 135 lb is shown as 135 lb
* Distances are stored in kilometers. Conversion happens in the interface
* Bars are data: a person can set the real weight of their own bar
* A date that belongs to a day is a `date` column in the time zone of the person. An instant is a `timestamptz`
* Every table with personal data has row level security (RLS). Access is enforced in the database, never only in middleware
* Deleting an account deletes all its data
* Translations of exercise content live in their own table, one row per locale

## Schemas

* `public` holds the 35 tables and the functions the app can call
* `app` holds helper functions used by policies and triggers. It is never exposed through the API
* `app` has `USAGE` for `authenticated` only (migration 0001). `anon` has no privilege on any table or function
* Rule for a new function: if the app calls it, create it in `public`. If only a policy or a trigger calls it, create it in `app`

## Tables by area

### Identity and roles

* `profiles`: one row per account, same id as the auth user. Role, display name, locale, units, height, birth date, sex, time zone, privacy consent
* `coach_clients`: the link between a coach and a client, with a status and the scopes the client allows

### Programs and prescribed data

* `programs`: a training program of a person. `created_by` is the person or the coach who made it. One active program per person
* `program_phases`: phases of a program (strength, deload, power, peak, test, holiday, custom)
* `program_weeks`: weeks of a program, with target run kilometers, core level and a free label
* `workouts`: a planned day inside a week
* `workout_sections`: sections of a workout (warmup, plyometric, strength, core, sprint, neck, mobility)
* `workout_exercises`: the prescription lines. Sets, reps, measure, load rule, load type, rest, and the exercise group columns
* `run_plans`: the run prescribed for a workout
* `one_rep_maxes`: maximums entered by the person. They are not a prescription, but the prescribed percent loads are computed from them
* `goals`: targets of a person, optionally tied to a program
* `test_results`: results of tests, optionally tied to a program
* `plan_revisions`: proposals to adapt a program, stored as json with a status

### Performed data

* `workout_logs`: a workout done by the person. One open workout per person at a time
* `set_logs`: the sets done, with real load, bar, reps and effort
* `workout_log_prescriptions`: a copy of the prescription lines, saved when the workout is finished, so later edits do not change the comparison
* `run_logs`: runs done by the person

### Check-in and body

* `daily_check_ins`: subjective data of a day: sleep, session effort, digestive tolerance, notes
* `check_in_discomforts`: zones with discomfort and an intensity, per check-in
* `body_metrics`: weight and body fat of a day. The weight of the check-in is stored here in kilograms
* `health_samples`: samples from a health platform (Apple Health or Health Connect), unique per person, source and external id

### Exercise library

* `exercises`: public exercises have no owner. Private ones belong to a person. `default_measure` and `default_load_rule` give starting values for a line or a set (migration 0037)
* `exercise_translations`: name, description and cues, one row per exercise and locale
* `bars`: system bars (no owner) and the bars of a person

### Nutrition

* Read [nutrition.md](nutrition.md) first. All nutrition tables are owner only
* `foods`: own foods of a person, with values per 100 g, all optional
* `food_portions`: named portions of a food with their grams
* `food_logs`: foods eaten (performed). The values are a copy made at log time
* `water_logs`: one row per water addition (performed)
* `nutrition_targets`: targets by start date and optional weekday (prescribed)
* `nutrition_preferences`: nutrition on or off, hide calories, hide macros. A missing row means off
* `meal_plans`: a prescribed menu, with a status. One active menu per person
* `meal_plan_items`: the lines of a menu

### Audit and attempts

* `role_audit`: append only record of every role change
* `auth_attempts`: counters for password checks and exports. No policy and no grant for the API roles
* `erasure_tombstones`: the opaque `user_id` and `erased_at` of every erased account, nothing else. No foreign key. Written only by `erase_my_account()`, purged by `purge_erasure_tombstones()` (migration 0048, [ADR 0042](adr/0042-erasure-log-for-restores.md))
* `auth_throttle`: keyed hashes of an email or an address with counters of failed sign ins and recovery requests, migration 0049. No link to a person, no policy, no grant
* `write_throttle`: one row per person and bucket with a count of writes, the start of a 10 minute window and the last transaction that counted, migration 0050 ([ADR 0046](adr/0046-write-rate-limit-in-the-database.md)). `user_id` with cascade, so an erasure removes it. No policy, no grant, not part of the export
* `known_devices` and `device_secrets`: the browser families a person signed in from, for the new device notice, migration 0053 ([ADR 0040](adr/0040-new-device-notice.md)). `known_devices` holds a salted SHA-256 hash and the first date, never the user agent, an IP or a place, at most 20 per person. `device_secrets` holds the random salt and the time of the last notice, in a table of its own so the salt is never beside the hashes. `user_id` with cascade, so an erasure removes both. Left out of the export on purpose: a hash and a salt tell the person nothing

### Enums

* `schema.ts` defines 29 enums, for example `role`, `coach_scope`, `program_status`, `load_rule` and `meal`
* An enum cannot lose a value. `nutrition_source` and the `nutrition` value of `coach_scope` remain in the types but nothing may use them
* Migrations are applied in one transaction, so a migration cannot add an enum value and use it in the same run. Create a new type instead

## Diagram

* Dotted lines are copies with no foreign key, kept on purpose so history survives edits and deletes
* Exercise groups (supersets) are columns of `workout_exercises` and `workout_log_prescriptions`, not a table

```mermaid
erDiagram
  profiles ||--o{ coach_clients : "coach"
  profiles ||--o{ coach_clients : "client"
  profiles ||--o{ bars : owns
  profiles ||--o{ exercises : "created by"
  bars |o--o{ exercises : "default bar"
  exercises ||--o{ exercise_translations : "named in"
  profiles ||--o{ programs : owns
  profiles ||--o{ programs : "created by"
  programs ||--o{ program_phases : has
  programs ||--o{ program_weeks : has
  program_phases |o--o{ program_weeks : groups
  program_weeks ||--o{ workouts : plans
  workouts ||--o{ workout_sections : "split in"
  workout_sections ||--o{ workout_exercises : contains
  exercises ||--o{ workout_exercises : prescribed
  workouts ||--o| run_plans : "may be"
  programs ||--o{ plan_revisions : adapts
  programs ||--o{ goals : targets
  programs ||--o{ test_results : tests
  profiles ||--o{ goals : sets
  profiles ||--o{ test_results : records
  profiles ||--o{ one_rep_maxes : has
  exercises ||--o{ one_rep_maxes : measured
  bars |o--o{ one_rep_maxes : "bar used"
  one_rep_maxes ||--o| one_rep_maxes : corrects
  profiles ||--o{ workout_logs : performs
  workouts |o--o{ workout_logs : "performed as"
  workout_logs ||--o{ set_logs : records
  exercises ||--o{ set_logs : performed
  bars |o--o{ set_logs : "bar used"
  workout_exercises |o--o{ set_logs : "answered by"
  workout_logs ||--o{ workout_log_prescriptions : "saved at finish"
  workout_exercises ||..o{ workout_log_prescriptions : "copy, no key"
  profiles ||--o{ run_logs : performs
  workouts |o--o{ run_logs : "performed as"
  profiles ||--o{ body_metrics : measures
  profiles ||--o{ daily_check_ins : reports
  daily_check_ins ||--o{ check_in_discomforts : has
  profiles ||--o{ health_samples : syncs
  profiles ||--o{ foods : creates
  foods ||--o{ food_portions : has
  profiles ||--o{ food_logs : eats
  foods |o--o{ food_logs : "used in"
  meal_plan_items ||..o{ food_logs : "copy, no key"
  profiles ||--o{ water_logs : drinks
  profiles ||--o{ nutrition_targets : has
  profiles ||--o| nutrition_preferences : sets
  profiles ||--o{ meal_plans : owns
  meal_plans ||--o{ meal_plan_items : has
  foods |o--o{ meal_plan_items : "used in"
  profiles ||--o{ auth_attempts : counts
  profiles ||..o{ role_audit : "target or actor, no key"
```

## Prescribed and performed

* Prescribed: `programs` and their children, `plan_revisions`, `nutrition_targets`, `meal_plans`, `meal_plan_items`
* Performed: `workout_logs`, `set_logs`, `run_logs`, `food_logs`, `water_logs`, `body_metrics`, `daily_check_ins`
* A performed row never needs the prescription to stay valid. `set_logs.planned_line_id` and `food_logs.plan_item_id` are plain uuid copies with no foreign key
* A trigger fills the load rule and the side of a set from the line it answers, or `total` and not per side for a free set
* `workout_log_prescriptions` stores the line, the 1RM of the day and the prescribed load in kilograms
* The content is filled only by the trigger `fill_log_prescription`. The owner can only name the line, and only while the log is open. `public.finish_workout` deletes and recreates the rows
* In a finished workout a set cannot be inserted, moved or deleted, and the workout cannot be reopened (migrations 0034 and 0036, ADR 0024)
* A finished workout also keeps its times and its `id` (migrations 0046 and 0047)
* The day of a log is limited from the start of its routine to today, and a finished log keeps it (migration 0044, ADR 0035, see [workout-log.md](workout-log.md#logging-a-past-session))
* Reps, load and RPE of existing sets, and the notes and effort of the log, can still be edited. ADR 0024 accepts this limit
* Only an open workout can be deleted by its owner
* Food values are copied into `food_logs` at log time. Editing or deleting a food changes no log row

## Roles and who can read what

* `user`: the role of every new account. `handle_new_user` creates the profile on sign up
* `coach`: set by an admin. A coach reads a client only through an `accepted` link that includes the scope, and only while still a coach
* `admin`: manages roles, the public exercise library and system bars. An admin cannot read profiles, training or health data of other people
* Anonymous visitors have no access to anything
* The role is never taken from user editable metadata. `profiles.role` has no `UPDATE` grant. Only `app.set_role` changes it

### Coach links

* Only a person with the coach role can create a link, for another person, and it starts as `pending`
* The client updates `status`, `scopes` and `responded_at`. The coach cannot accept a link or widen its scopes
* The client can delete any link. The coach can delete a `pending` or `accepted` link
* Allowed scopes: `training`, `body_metrics`, `health_samples`. The `nutrition` value stays in the enum, but a CHECK refuses it in `scopes` (migration 0038)
* A client can have at most 5 pending requests, and a coach at most 50 pending requests
* Leaving the coach role deletes all the links of that coach. Revoking a link takes effect on the next query

### Matrix

* Notation: owner = the person whose data it is. Coach = a coach with an accepted link that includes the scope. Admin = a person with the admin role
* `profiles`
  * Owner reads the row and updates settings columns: birth date, display name, distance unit, height, hide weight, locale, sex, time zone, weight unit
  * Coach reads the row when the link is accepted and has at least one scope. Admin reads only the own row
  * Admin lists profiles through `public.admin_support_profiles`, which returns id, role, created_at, display_name and locale only
* `coach_clients`: coach and client read their links. Admin reads all links
* `programs`, `program_phases`, `program_weeks`, `workouts`, `workout_sections`, `workout_exercises`, `run_plans`
  * Owner reads and writes
  * Coach with scope `training` reads. A coach writes only programs the coach created for that client, with origin `coach`
  * On `programs` only `name` and `goal` can be updated, and a new program is a draft with no dates (migration 0045)
  * Admin: no access
* `plan_revisions`: owner of the program writes. Owner and coach with `training` read
* `goals`, `test_results`, `one_rep_maxes`, `workout_logs`, `set_logs`, `run_logs`
  * Owner reads and writes
  * Coach with scope `training` reads only. A coach cannot write logs
* `workout_log_prescriptions`: owner reads. Insert and delete only while the log is open. A coach has no access
* `body_metrics`: owner writes. Coach with scope `body_metrics` reads
* `health_samples`: owner writes. Coach with scope `health_samples` reads
* `daily_check_ins`, `check_in_discomforts`: owner only. No scope covers them (ADR 0010)
* Nutrition tables (`foods`, `food_portions`, `food_logs`, `water_logs`, `nutrition_targets`, `nutrition_preferences`, `meal_plans`, `meal_plan_items`)
  * Owner only. No coach policy and no admin policy
  * The `nutrition` scope is not allowed for coaches (ADR 0029 and ADR 0030)
* `exercises`, `exercise_translations`: everyone signed in reads public rows and the own private rows. Owner writes private rows. Admin writes public rows
* `bars`: everyone signed in reads system bars and the own bars. Owner writes own bars. Admin writes system bars
* `role_audit`: admin reads. Nobody writes through the API
* `auth_attempts`: no policy and no grant. Only the functions below touch it
* `erasure_tombstones`: row level security enabled, not forced. Admin reads. Nobody writes through the API. Anon has nothing
* `auth_throttle`: no policy and no grant. Only `check_auth_throttle` and `record_auth_failure` touch it
* `write_throttle`: no policy and no grant. Only the trigger function `app.limit_write_rate` touches it
* `known_devices` and `device_secrets`: no policy and no grant. Only the function `public.register_device` touches them, for the session person

### Policy rules

* Migration 0051 (issue 130, ADR 0041) changes no table and adds no column, policy or function. It replaces `app.coach_can`, `app.set_role`, `admin_support_profiles` and the policies `coach_clients_select`, `profiles_select` and `role_audit_select` so that they also require the claim `aal2` of the token. The counts of policies are the same. The second factor itself lives in Supabase Auth, nothing of it is in our schema
* At migration 0041 the database has 155 policies: 126 permissive and 29 restrictive. Write policies are one per action, never `FOR ALL`
* Restrictive `*_refs_*` policies check that a referenced exercise, bar, food, program or phase is visible to the caller. A foreign key alone accepts any id
* Grants are by column where a column must stay read only, for example `user_id` and `logged_on` cannot be updated in `food_logs`
* Default privileges for `anon` and `authenticated` are revoked (migration 0001). A table without grants is closed
* An event trigger (`app.enforce_rls`) enables RLS on every table created in `public` with `CREATE TABLE`, `CREATE TABLE AS` or `SELECT INTO`
* The event trigger does not cover views, so do not create views in `public`
* Lookup helpers return nothing unless the caller may read the program, so they cannot be used to find out who owns an id

## Functions

* At migration 0047 there are 71 functions: 52 in `app` and 19 in `public`. 44 are callable and 27 are trigger functions
* Every function has an empty `search_path`. `anon` and `PUBLIC` can run none (migration 0020, checked by `function-grants.test.ts`)
* `authenticated` can run the 44 callable functions. It can run none of the 27 trigger functions
* Functions in `public` take no owner argument. The person is always `auth.uid()`

### Public functions (the app calls these)

* `create_program(p_name, p_goal, p_plan)`: invoker. Creates a program with its tree in one transaction. Caps in the limits section
* `activate_program(p_program, p_starts_on)`: definer. Makes a program active and finishes the previous one (migration 0045, ADR 0036)
* `finish_program(p_program)`: definer. These two are the only way an API role writes `status`, `starts_on` and `ends_on` of a program
* `finish_workout(p_log)`: invoker. Finishes an open workout and saves the prescription copy
* `save_check_in(...)`: invoker. Saves a check-in with its discomforts, for a day inside the window
* `delete_own_exercise(p_exercise)` and `merge_own_exercise(p_own, p_public)`: invoker. Atomic, with the policies of the caller (ADR 0023)
* `create_meal_plan(p_plan)`: invoker. Creates only a draft menu
* `remove_meal_plan(p_plan)`: invoker
* `update_food_with_portions(p_food)`: invoker. Edits an own food and its portions in one transaction
* `export_my_data()`: invoker. See the export section
* `activate_meal_plan(p_plan, p_starts_on)` and `finish_meal_plan(p_plan)`: definer. They write `status`, `starts_on` and `ends_on`, which the API roles cannot update (migration 0040)
* `begin_password_attempt(p_action)` and `begin_export_attempt()`: definer. They count attempts in `auth_attempts`
* `check_auth_throttle(p_action, p_account_key, p_client_key)` and `record_auth_failure(...)`: definer, open to anon on purpose, see ADR 0044
* `app.limit_write_rate(bucket)`: trigger function, definer, closed to every API role. Statement level trigger on the tables a person writes. Counts one write per transaction for `auth.uid()` and refuses over the limit with SQLSTATE `GY429`, see [write-limits.md](write-limits.md)
* `erase_my_account()`: definer. See the erase section
* `purge_erasure_tombstones(p_older_than_days)`: definer, admin only. Deletes rows of the erasure log at least 180 days old and returns how many
* `record_privacy_consent(p_version)`: definer. Writes the consent only when the profile has none (ADR 0021)
* `pending_coach_requests()`: definer. Lists the pending requests of the caller as a client
* `admin_support_profiles(p_limit, p_offset)`: definer. Admin only, at most 100 rows per call

### Helper functions in app (callable by policies and by functions)

* Invoker: `bar_visible`, `exercise_visible`, `food_visible`, `canonical_time_zone`, `profile_today`, `in_check_in_window`, `signed_in_within`, `percent_load_kg`, `phase_in_program` (migration 0054)
* Definer, so they read tables without recursion: `is_admin`, `is_coach`, `coach_can`, `can_read_program`, `can_write_program`, `program_user`
* Definer, lookups of a parent: `program_of_week`, `program_of_workout`, `program_of_section`, `program_of_workout_exercise`, `user_of_workout_log`
* Definer, checks of a log: `line_fits_log`, `log_links_ok`
* Definer, used by delete and merge of exercises: `own_exercise_use`, `repoint_log_prescriptions` (ADR 0023)
* Definer: `set_role(target, new_role)`. It checks `is_admin()` itself, so only an admin changes a role
* All of them are granted to `authenticated` only

### Trigger functions

* Definer: `handle_new_user`, `erase_user_data`, `audit_role_change`, `limit_program_rows`, `limit_pending_coach_requests`, `enforce_rls`
* Invoker: `check_exercise_group`, `fill_log_prescription`, `keep_program_parent`, `no_reopen_log`, `check_finished_workout_times`, `check_finished_workout_id`, `check_workout_log_day`, `normalize_profile_time_zone`, `one_rep_max_corrects_frozen`
* Invoker: `refuse_finished_set_delete`, `refuse_finished_set_insert`, `role_audit_guard`, `set_log_snapshot`, `touch_nutrition_preferences`
* Invoker: `limit_foods`, `limit_food_portions`, `limit_food_logs`, `limit_water_logs`, `limit_nutrition_targets`, `limit_meal_plans`, `limit_meal_plan_items`

### Definer or invoker

* The default is `SECURITY INVOKER`, so the policies of the caller apply
* A function is `SECURITY DEFINER` only when it must do something the caller cannot: read a table without recursion, write a column the API roles cannot update, or touch `auth.users`
* Every definer function sets an empty `search_path` and qualifies every name
* A definer function in `public` takes no owner argument and filters by `auth.uid()` in each statement, because it bypasses RLS

## Limits and caps

* The limits live in the database, because the API can be called without our app
* Counts are checked by triggers that take an advisory lock, so two requests at once cannot both pass. The error code is 23514, and most messages start with `limit_reached:`

### Row counts

* Programs: 20 per person
* Phases: 60 per program. Weeks: 60 per program. Workouts: 14 per week. Sections: 12 per workout. Lines: 30 per section and 3000 per program
* A group of exercises has at most 10 lines
* Pending coach requests: 5 per client and 50 per coach. Scopes: at most 10 values per link
* Own foods: 500 per person. Portions: 20 per food
* Food entries: 100 per person and day. Water additions: 50 per person and day
* Nutrition target rows: 500 per person
* Menus: 20 per person. Items: 600 per menu

### Payloads

* `create_program`: the plan json is at most 600000 bytes, with at most 200 new exercises
* `create_meal_plan`: the plan json is at most 600000 bytes, with at most 200 foods, 600 items and 20 portions per food
* `update_food_with_portions`: at most 50000 bytes and 20 portions
* `save_check_in`: at most 11 discomforts
* `plan_revisions`: `input_summary` at most 65536 bytes and `proposal` at most 262144 bytes

### Text length (CHECK constraints)

* Profile: display name 80, sex 20, time zone 64
* Bars: name 80, notes 500
* Exercises: slug 80, equipment 80, animation path 200, at most 10 muscles and 400 characters in total
* Translations: name 120, description 2000, cues 2000
* Programs: name 120, goal 500. Phases: name 120. Weeks: notes 1000, label 60. Workouts: title 120. Sections: label 120
* Lines: tempo 20, notes 500, prescription text 120, unit text 120, equipment 80
* Goals and test results: metric 60, unit 20. Workout log notes 1000. Check-in notes 500
* Foods: name 120, brand 120, external id 100. Portion label 60. Food log: name 120, notes 500
* Menus: name 120, notes 500. Menu items: name 120, notes 200
* Health samples: type 60, unit 20, external id 100. Role audit reason 200. Plan revision model 80

### Value ranges

* Examples: weight 20 to 500 kg in `body_metrics` (the CHECK was added `NOT VALID`, so only new rows are checked)
* More examples: load 0 to 2000 kg in `set_logs`
* Bars: above 0 and up to 100 kg in `bars` and `workout_exercises.bar_kg`, 0 to 100 kg in `set_logs.bar_kg`, percent of 1RM above 0 and up to 120
* Prescribed amount: up to 200 for `reps`, 28800 for `seconds` and 30000 for `meters`. Performed amount: up to 200, 86400 and 500000 ([ADR 0050](adr/0050-long-aerobic-sets.md)). Sets up to 100. RPE 1 to 10. Rest 0 to 7200 seconds
* The full list of CHECK constraints is in `schema.ts`

### Rate limits in the database

* Password check: 5 per 30 minutes per person (`begin_password_attempt`, action `current_password`)
* Export: 3 per hour per person (`begin_export_attempt`, action `export_data`)

## Time zone and check-in window

* `profiles.timezone` defaults to `UTC` and must be a name of the IANA database. A trigger stores it with the canonical capitalization
* An unknown zone is refused with code 23514 and the prefix `invalid_time_zone:`. Offsets and the `posix/` and `right/` copies are not accepted
* `app.profile_today(p_user)`: today in the zone of the person, or the UTC date when the zone is missing or invalid. It reads the profile as the caller
* `app.in_check_in_window(p_user, p_day)`: true when the day is from today minus 14 days up to today
* The window applies to inserts of `daily_check_ins`, inserts and updates of `food_logs` and `water_logs`, and `save_check_in` (error prefix `day_out_of_window:`)
* `nutrition_targets`: an insert needs `valid_from` from today up to 366 days ahead. An update needs `valid_from` of today or later. The owner can delete old rows
* Start date, error prefix `start_out_of_window:`, at most 90 days ahead for both:
  * `activate_program`: from 14 days back, or further while today is inside the program, 7 days per week minus 1 (ADR 0034)
  * `activate_meal_plan`: from 14 days back
* Finishing a program or a menu fills the end date from `profile_today` when it is empty
* See [check-in.md](check-in.md), ADR 0013 and ADR 0025

## Export and erase

* Details are in [account-export-erasure.md](account-export-erasure.md) and ADR 0011. Neither needs a service key

### export_my_data

* Invoker, so row level security applies to each row. Takes no argument
* Needs a password sign in within the last 60 seconds (error code 28000)
* Limited to 3 exports per hour (error code 53400)
* At most 50000 rows in the whole document, with an early count over the six biggest tables: `health_samples`, `set_logs`, `food_logs`, `water_logs`, `body_metrics` and `run_logs`
* At most 500 plan revisions
* A maximum of 8 MiB, checked on the estimate and on the built document
* Over a cap it returns a json with `format` equal to `gym-account-export-error` and `error` equal to `export_too_large`
* The document has the profile, programs with their tree, logs with sets and prescription copies, maximums, check-ins, body metrics, goals, test results, runs
* It also has food logs, targets, portions, water logs, preferences, menus with items and health samples
* It also has own bars, private exercises with translations, custom foods and the coach links of the person

### erase_my_account

* Definer, no argument, acts on `auth.uid()` only. Needs a password sign in within the last 60 seconds
* Refuses to erase the last admin (code 55000)
* Sets the person ids in `role_audit` to NULL, so the audit rows stay but are anonymous
* Writes the opaque id and the date to `erasure_tombstones`, in the same transaction, right before the delete. It is the only thing that keeps the id (ADR 0042)
* Cleans `auth.audit_log_entries` and `auth.flow_state` for the person on a best effort basis
* Deletes the row in `auth.users`. A trigger first deletes the workout logs, so the finished workout guard does not block the cascades
* Every other table is removed by its foreign key cascade
* A new table with personal data must be added to `export_my_data`, and must cascade from `profiles` or from a parent that does

## Roles in the database

* Only `app.set_role(target, new_role)` changes a role. It is `SECURITY DEFINER`, lives in `app`, and is not exposed through the API
* It requires the caller to be an admin (`app.is_admin()`). An admin cannot change their own role
* It takes an advisory lock, so the database never ends with zero admins (error code 55000)
* An actor can change at most 100 roles per hour (error code 53400)
* So the first admin cannot be created through `set_role`. It must be done outside the API, by someone with direct database access
* Leaving the coach role removes every client link of that coach
* A trigger on `profiles` writes every role change to `role_audit`. A trigger on `role_audit` refuses any delete, truncate or update, except the anonymising done by `erase_my_account`

## Seed data

* Migration 0005 loads the public exercise library and the system bars. Migration 0030 adds the public exercise catalog of November 2026. See [exercise-library.md](exercise-library.md)
* System bars: Olympic bar 20 kg, Women olympic bar 15 kg, EZ curl bar 10 kg, Technique bar 7 kg, Trap bar 25 kg
* The seed can run again without duplicates. `src/seed.test.ts` checks that
* Test data must use names of its own, because the seed owns names such as `Olympic bar` and slugs such as `deadlift`

## Tests that pin the rules

* `policies.test.ts`: new accounts, anonymous visitors, owners, coaches, admins, the library and the safety net
* `coverage.test.ts`: every coach scope, link states, column grants, anonymous writes, schema isolation
* `function-grants.test.ts`: no function open to `anon` or `PUBLIC`, trigger functions closed to `authenticated`, definer flags
* `performance.test.ts`: at most one permissive policy per table and action, an index for every foreign key, RLS on every table
* `app-contract.test.ts`: what the app writes is what the policies allow
* `role-audit.test.ts`, `account-export.test.ts`, `account-erasure.test.ts`, `auth-attempts.test.ts`: roles, export, erase and the counters
* `nutrition-schema.test.ts`, `meal-plans.test.ts`, `meal-plan-status.test.ts`: the nutrition tables and menus
* `src/testing/pglite.ts`: builds an in memory PostgreSQL with a small Supabase stand in and applies every migration

## Add a table safely

* 1. Open an issue. Write an ADR if the decision matters. Decide who owns the rows, and whether they are prescribed or performed
* 2. Add the table to `schema.ts`. Use `user_id` with a cascade to `profiles`, or a parent that has it. Add CHECK limits for text, numbers and json
* 3. Add an index that starts with the columns of every foreign key. `performance.test.ts` fails without it
* 4. Run `pnpm db:generate` in `packages/db` for the table. Add a custom migration for policies and functions with `pnpm exec drizzle-kit generate --custom --name=my_change`
* 5. Start the migration with a header comment: the issue, the ADR, why, what changes, security notes and the error codes. See migration 0040 as an example
* 6. In the migration, run `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`. The event trigger does it too, but the migration states it
* 7. Grant only what is needed to `authenticated`, by column where a column must stay read only. Never grant to `anon`
* 8. Write one policy per action. Add restrictive policies for every referenced id the caller must be able to see
* 9. For every new function: `REVOKE ALL ... FROM PUBLIC, anon` and `GRANT EXECUTE ... TO authenticated` in the same migration. Trigger functions are revoked from everyone
* 10. Set `SET search_path = ''` and qualify every name. Use definer only with a written reason
* 11. Add caps with a trigger when the table can grow without bound
* 12. Add the table to `export_my_data`. Check that erasing an account removes its rows
* 13. Write tests that try to break access: another person, a coach with and without the scope, an admin and `anon`. Run `pnpm test` in `packages/db`
* 14. Never edit a migration that already ran. Fix forward with a new one

## Known limits

* The training scope also exposes goals, test results, run heart rate and plan revisions. Review what they may hold before adding free text fields
* A coach can send a pending request to any known id, within the caps above. The API layer should add rate limiting
* Existing sets and the log of a finished workout can still be edited in their values and notes (ADR 0024)
* Views and materialized views are not covered by the event trigger. Do not create them in `public` without policies
* Whether coach templates are `programs` with a flag or their own table is not decided
