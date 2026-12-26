Español: [account-export-erasure.es.md](account-export-erasure.es.md)

# Account export, erasure and role audit

* Decision: [ADR 0011](adr/0011-account-export-and-erasure-without-a-service-key.md)
* Migration: `packages/db/drizzle/0022_account_export_erasure.sql`

## Summary

* A person can download all their data as a JSON file (up to 3 times per hour) and delete their account for good. The web app uses no service key
* Both steps ask for the current password and a recent sign in that the database verifies. Erasing also asks the person to type a phrase
* Role changes go to an append only log that only admins read. Admins have a support list with basic fields
* We do not control the backups of the hosting provider

## Export

* Screen: `/{locale}/app/account`, section "Your data"
  * The form posts the current password with `fetch` to `POST /{locale}/app/account/export` and saves the answer as a file in the browser
* Route: `apps/web/src/app/[locale]/app/account/export/route.ts`. Order of checks:
  * The Origin matches the host
  * The body is a small urlencoded form
  * The CAPTCHA token, when the CAPTCHA is on
  * The person is confirmed with `getUser()`
  * The current password is proven behind the counter of 5 per 30 minutes, with a sign in on a client that keeps nothing
  * Then `rpc("export_my_data")` on that client
* Answer: `200` with `Content-Disposition: attachment; filename="gym-export-YYYY-MM-DD.json"`, `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`
* A failure answers only `{ "error": "<code>" }` with a status:
  * `400 invalid_input`, `400 captcha_required`, `400 captcha_failed`
  * `401 unauthenticated`
  * `403 bad_origin`, `403 wrong_password`, `403 recent_sign_in`
  * `413 too_large`, and `413 invalid_input` when the body is over 4 KiB
  * `429 locked`, `429 rate_limited`, `429 export_limited`. `Retry-After` is sent with `locked` and `export_limited`
  * `503 timeout`: the database cut the function at its statement timeout (`57014`). Nothing is exported or counted
  * `503 unavailable` and `500 failed`
  * When the CAPTCHA is refused and the site key is not set, the answer is `503 unavailable` and not `400 captcha_failed` (`captchaRefusalAnswer`)
* Nothing from the document is logged. A failure logs only the Postgres error code
* The temporary session of the proof is closed right after the call (`signOut({ scope: "local" })`)
  * The session of the person in the browser is not touched, and the other sessions are not closed
* The file is sent in pieces of 64 KiB with its length. The route allows 30 seconds (`maxDuration`)
  * The database still builds one document in memory, hence the 8 MiB cap
* Database function: `public.export_my_data()`, SECURITY INVOKER, no parameter. The header of the migration lists the guards and the audit queries

### Document, format version 1

* Top level: `format`, `format_version`, `exported_at`, `user_id`, `profile`
* The `profile` row includes the privacy consent (`privacy_consent_at`, `privacy_notice_version`, migration 0023). It is null for accounts created before the notice
* Lists:
  * `programs`, each with `phases`, `weeks` > `workouts` > `sections` > `lines`, `run_plan` and `plan_revisions`
  * `workout_logs`, each with `sets` and `prescriptions`
  * `one_rep_maxes`, where the correction chain is kept through `corrects_id`
  * `daily_check_ins`, each with `discomforts`. Rows are exported with `to_jsonb`, so a new column needs no change in the function
  * `body_metrics`, `goals`, `test_results`, `run_logs`, `health_samples`, `bars`
  * `private_exercises` (with `translations`) and `custom_foods`
  * `coach_links`, with `my_side` and no id of the other person
  * Nutrition (migrations 0038 and 0039):
    * `food_logs`, `nutrition_targets`, `food_portions` and `water_logs`
    * `nutrition_preferences` (a list of at most one row)
    * `meal_plans`, each with its `items`
* Lines and sets carry `exercise_slug`, so the file is readable without the library
* The slug is only given for public exercises and the private ones of the person (migration 0024). Any other exercise gives `null`
* Not in it: `auth_attempts`, `role_audit`, `erasure_tombstones`, the public exercise library, system bars, and anything owned by another person
* Rows keep their database columns. Numbers and dates are as PostgreSQL writes them in JSON. Units are as stored (kilograms), not as shown on screen
* When you add a table with personal data, do all three, or the test fails:
  * Add it to `export_my_data` in a new migration
  * Add it to `packages/db/src/testing/person-data.ts`
  * Add it to the map in `packages/db/src/account-export.test.ts`
* Raise `format_version` only when an existing key changes shape

### Limits

* 3 exports per account per hour. The counter is `auth_attempts` with the action `export_data`. Nothing resets it except the end of the window
* The size is measured before anything is built:
  * At most 50000 rows and at most 500 plan revisions
  * An estimate and a final document of at most 8 MiB
  * The estimate is the stored size of the rows doubled, and the length of the text for plan revisions
* Too large is an answer and not an error. The database returns the key `export_too_large` and the route answers HTTP 413 with the code `too_large` and no file
  * It counts as one of the three exports
  * An exception would roll the counter back and make the measuring free to repeat
  * Errors before any work (no recent sign in, limit reached) charge nothing
* 50000 rows is conservative, because under SECURITY INVOKER row level security runs per row and the policies of the larger tables call helper functions
  * It comes from reading the policies, not from timing a large account. Time a generated account on gym-dev before raising it
* The Supabase API has a statement timeout for signed in roles. A very large export could hit it before the cap
  * The route then answers `503 timeout` with a translated message
  * A retry after a timeout still spends one attempt of the password proof (5 per 30 minutes), even though the export is not counted

## Erasure

* Screen: `/{locale}/app/account`, section "Delete my account". It shows what is and is not erased, asks for a typed phrase and the current password
* Action: `eraseAccountAction` in `apps/web/src/app/actions/account.ts`. Order:
  * Shape of the form
  * Phrase of the language of the screen (spends nothing)
  * `getUser()`
  * CAPTCHA token, when the CAPTCHA is on
  * Current password behind the counter
  * `rpc("erase_my_account")`
  * Sign out, then redirect to `/{locale}/account-deleted`
* Database function: `public.erase_my_account()`, SECURITY DEFINER, no parameter, only `auth.uid()`
  * One transaction: recent sign in, advisory lock, row lock, last admin check, `role_audit` anonymised, the id and date written to `erasure_tombstones`, `DELETE FROM auth.users`
* Errors:
  * `55000`: last admin. The person must make another admin first
  * `28000`: no password sign in in the last 60 seconds
  * `P0002`: account not found. The action takes it as done, because the account is gone (for example a second click)
  * An error with no code (timeout, connection reset): the action cannot know whether it committed, so the person sees a neutral message
* Tests in `packages/db/src/account-erasure.test.ts`
  * They create data in every table for two people, erase one and compare a picture of every table of schema `public` before and after
  * No row and no id of the erased person remains, and nothing of the other person changed
  * They also cover stolen token cases, anonymous callers, the last admin, ten calls at once, a failure in the middle, a coach with clients and the ghost token of an erased account

### What is and is not erased

* Erased, all by `ON DELETE CASCADE`:
  * The account, the profile and every row that depends on them
  * Both sides of coach links, bars, private exercises, custom foods and their portions
  * Food log, water log, nutrition targets and preferences (migration 0038), and menus with their lines (migration 0039)
* Stays with the other person: the programs a coach made for a client. The creator becomes empty
  * Lines of those programs that use a private exercise of the erased coach disappear
* Anonymised: rows of `role_audit`. The person id becomes NULL and roles and dates stay
  * Only an erasure of that person may do it. The table guard checks the setting `app.erasing_user`
* Kept on purpose, the only row that holds the id: `erasure_tombstones` has the opaque id and the date of the erasure (migration 0048, [ADR 0042](adr/0042-erasure-log-for-restores.md))
  * Why: to erase the account again after a restore of an older backup, see [backups.md](backups.md). Nothing else, no email, no name
  * Administrators of the service read it, nobody writes it through the API, and it is purged by hand at about 180 days. A copy `erasures.log` sits next to the backups, outside the database. The one retention rule is in [backups.md](backups.md)
  * LEGAL: the legal basis, the period and the wording of the notice wait for the legal review (issues 21 and 70)
* Best effort: the rows of the person in `auth.audit_log_entries` and `auth.flow_state` are deleted too, each in a subtransaction
  * A missing privilege never blocks the erasure. It raises a NOTICE with no personal data and those rows stay
* Not in the export on purpose: the `role_audit` rows about the person
  * A line of a client's program that uses a private exercise of a coach has `exercise_slug: null` in the client's export
* Outside our control:
  * Backups and point in time recovery of the hosting provider
  * Logs of the hosting provider and of the CDN
  * The email provider, with messages already sent and its logs
  * Files the person downloaded
  * The privacy notice must say this, with the retention of the real project

### Check on the real project, once, with a throwaway account

* Run the last audit query in the header of the migration. It checks that the migration role can delete from `auth.users`, and it must say `true`
* Create an account, add a workout, a max and a check-in, export it and read the file
* Erase the account. In the SQL editor, confirm that no row with that id is left in `public`
  * Confirm that `auth.users`, `auth.identities`, `auth.sessions` and `auth.refresh_tokens` have none either
* Open the file on a phone and on a laptop. Confirm that the claims of the sign in carry `amr` with the method `password`
  * If not, the export and the erasure answer "recent sign in required"

## Role audit and the support list

* `public.role_audit` is append only and read only for admins
  * A trigger on `profiles` writes it for every change of role, from the app or from SQL
  * The actor is empty when the change is made outside the API
* No insert, update or delete grant or policy exists for anyone
  * A trigger refuses deletes, truncates and every update except anonymisation, even for the owner of the database
  * Dropping the table or disabling the trigger is still possible for the owner and shows in the migration history
* An actor can change at most 100 roles per hour
* `public.admin_support_profiles(limit, offset)` returns id, role, created_at, display_name and locale
  * Admins only, and an error for anybody else. At most 100 rows per call
  * There is no screen yet. When one exists it must show the name as untrusted text
* `app.set_role` takes an advisory lock, checks the admin again after it and refuses to leave the database without an admin
* A restore or a reset that runs `TRUNCATE` on the public tables fails on `role_audit` on purpose, because its trigger refuses it
  * Restore the table with the rest, or disable its triggers for that step and enable them again, and write it in the runbook
* To read the log as an admin, run `SELECT * FROM public.role_audit ORDER BY changed_at DESC` through the API with the admin session

## Known limits

* No service key means no work on behalf of someone who cannot sign in. A person who lost the password uses the reset flow first
* A person who signs in only with a magic link cannot export or erase until they set a password
* The reason of a role change is always empty, because `app.set_role` has no parameter for it
* If the answer of the erasure is lost, the action cannot know whether it committed
  * The person sees a neutral message: we could not confirm it, try to sign in, and if you cannot, the account was deleted
* PGlite cannot exercise the locks of two admins at once, so the unit tests check that the lock is there and the sequential outcomes
  * `packages/db/scripts/admin-concurrency.mjs` rehearses the overlap on a local PostgreSQL 17, see ADR 0011
  * Try it on gym-dev with two sessions before the pilot
* The access token of an erased account stays valid until it expires, but it has nothing to read and cannot write
