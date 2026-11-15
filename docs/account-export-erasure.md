# Account export, erasure and role audit

Issue: [#32](https://github.com/Lavishmxgames/gimnasio-rutina-alimentacion/issues/32). Decision: [ADR 0011](adr/0011-account-export-and-erasure-without-a-service-key.md). Migration: `packages/db/drizzle/0022_account_export_erasure.sql`.

## Resumen

* La persona puede descargar todos sus datos en un archivo JSON (hasta 3 veces por hora) y eliminar su cuenta de forma permanente, sin llave de servicio en la web
* Los dos pasos piden la contrasena actual y un inicio de sesion reciente que verifica la base de datos. Borrar pide ademas escribir una frase
* Los cambios de rol quedan en un registro que solo se agrega y que solo leen admins. Los admins tienen una lista de soporte con campos basicos
* Las copias de seguridad del proveedor de alojamiento no las controlamos

## Export

* Screen: `/{locale}/app/account`, section "Your data". The form posts the current password with `fetch` to `POST /{locale}/app/account/export` and saves the answer as a file in the browser
* Route: `apps/web/src/app/[locale]/app/account/export/route.ts`. Order of checks: Origin matches the host, body is a small urlencoded form, the person is confirmed with `getUser()`, the current password is proven behind the counter of 5 per 30 minutes with a sign in on a client that keeps nothing, then `rpc("export_my_data")` on that client
* Answer: `200` with `Content-Disposition: attachment; filename="gym-export-YYYY-MM-DD.json"`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`. On a failure only `{ "error": "<code>" }` with the status (`400 invalid_input`, `401 unauthenticated`, `403 bad_origin`, `wrong_password`, `recent_sign_in`, `413 too_large`, `429 locked`, `rate_limited`, `export_limited` with `Retry-After`, `503 timeout` (the database cut the function at its statement timeout, `57014`, nothing is exported or counted), `503 unavailable`, `500 failed`)
* Nothing from the document is logged. A failure logs only the Postgres error code
* The temporary session of the proof is closed right after the call (`signOut({ scope: "local" })`), the session of the person in the browser is not touched, and the other sessions are not closed, unlike the email change
* The file is sent in pieces of 64 KiB with its length, and the route allows 30 seconds (`maxDuration`). The database still builds one document in memory, hence the 8 MiB cap
* Database function: `public.export_my_data()`, SECURITY INVOKER, no parameter. See the header of the migration for the guards and the audit queries

### Document, format version 1

* Top level: `format`, `format_version`, `exported_at`, `user_id`, `profile`
* The `profile` row includes the privacy consent (`privacy_consent_at`, `privacy_notice_version`, migration 0023), null for accounts created before the notice
* Lists: `programs` (each with `phases`, `weeks` > `workouts` > `sections` > `lines`, `run_plan`, `plan_revisions`), `workout_logs` (each with `sets` and `prescriptions`), `one_rep_maxes` (the correction chain is kept through `corrects_id`), `daily_check_ins` (each with `discomforts`, and the column `digestive_tolerance` since migration 0025: rows are exported with `to_jsonb`, so a new column needs no change in the function), `body_metrics`, `goals`, `test_results`, `run_logs`, `food_logs`, `nutrition_targets`, `food_portions`, `water_logs`, `nutrition_preferences` (those three added by migration 0038; `food_logs` and `nutrition_targets` keep their keys with the new columns, `nutrition_preferences` is a list of at most one row), `meal_plans` (each with its `items`, added by migration 0039), `health_samples`, `bars`, `private_exercises` (with `translations`), `custom_foods`, `coach_links` (with `my_side`, no id of the other person)
* Lines and sets carry `exercise_slug` so the file is readable without the library
* The slug is only given for public exercises and the person's own private ones (migration 0024). Any other exercise gives `null`, even if a policy let the caller read it
* Not in it: `auth_attempts`, `role_audit`, the public exercise library, system bars, anything owned by another person
* Rows keep their database columns. Numbers and dates are as PostgreSQL writes them in JSON. Units are as stored (kilograms), not as shown on screen
* Adding a table with personal data: add it to `export_my_data` in a new migration, to `src/testing/person-data.ts` and to the map in `src/account-export.test.ts`. The test fails until all three are done. Bump `format_version` only when an existing key changes shape

### Limits

* 3 exports per account per hour, the counter is `auth_attempts` with the action `export_data`, nothing resets it except the end of the window
* The size is measured before anything is built: at most 50000 rows, at most 500 plan revisions, an estimate and a final document of at most 8 MiB. The estimate is the stored size of the rows doubled, and the length of the text for plan revisions (compressed size would hide repetitive json)
* Too large is an answer, not an error (`export_too_large`, a 413 with no file) and it COUNTS as one of the three exports: an exception would roll the counter back and make the measuring free to repeat. Errors before any work (no recent sign in, limit reached) charge nothing
* 50000 rows is conservative: under SECURITY INVOKER row level security runs per row and the policies of the larger tables call helper functions. It comes from reading the policies, not from a timing on a large account. Time a generated account on gym-dev before raising it
* The API of Supabase has a statement timeout for signed in roles, a very large export could hit it before the cap. Not a concern for the pilot. If it happens the route answers `503 timeout` with a translated message. A retry after a timeout still spends one attempt of the password proof (5 per 30 minutes), even though the export itself is not counted

## Erasure

* Screen: `/{locale}/app/account`, section "Delete my account", a danger zone with what is and is not erased, a typed phrase and the current password
* Action: `eraseAccountAction` in `apps/web/src/app/actions/account.ts`. Order: shape of the form, phrase of the language of the screen (spends nothing), `getUser()`, current password behind the counter, `rpc("erase_my_account")`, sign out, redirect to `/{locale}/account-deleted`
* Database function: `public.erase_my_account()`, SECURITY DEFINER, no parameter, only `auth.uid()`. One transaction: recent sign in, advisory lock, row lock, last admin check, `role_audit` anonymised, `DELETE FROM auth.users`
* Errors: `55000` last admin (the person must make another admin first), `28000` no recent password sign in, `P0002` account not found, which the action takes as done because the account is gone (a second click, taken as done)
* The tests (`packages/db/src/account-erasure.test.ts`) create data in every table for two people, erase one and compare a picture of every table of schema `public` before and after: no row, no id of the erased person remains, nothing of the other changed. They also cover the stolen token cases, anonymous callers, the last admin, ten calls at once, a failure in the middle, a coach with clients and the ghost token of an erased account

### What is and is not erased

* Erased: the account, the profile and every row that depends on them, both sides of coach links, private exercises, custom foods and their portions, food log, water log, nutrition targets and preferences (migration 0038) and menus with their lines (migration 0039), all by ON DELETE CASCADE, bars
* Stays with the other person: the programs a coach made for a client (the creator becomes empty). Lines of those programs that use a private exercise of the erased coach disappear
* Anonymised: rows of `role_audit` (the person id becomes NULL, roles and dates stay). Only an erasure of that person may do it: the table guard checks the setting `app.erasing_user`
* Best effort: the rows of the person in `auth.audit_log_entries` and `auth.flow_state` are deleted too, each in a subtransaction. A missing privilege never blocks the erasure, it raises a NOTICE with no personal data and those rows stay. These two tables are the ones that can remain in our own database; the migration role has DELETE on both on gym-dev
* Not in the export on purpose: the `role_audit` rows about the person. A line of a client's program that uses a private exercise of a coach has `exercise_slug: null` in the client's export
* Outside our control: backups and point in time recovery of the hosting provider, logs of the hosting provider and of the CDN, the email provider (messages already sent and its logs), files the person downloaded. Say it in the privacy notice, with the retention of the real project

### Checking on the real project, once, with a throwaway account

* The migration role can delete from `auth.users`: the last audit query in the header of the migration says `true`
* Create an account, add a workout, a max and a check-in, export it and read the file, erase it, and confirm with the SQL editor that no row with that id is left in `public` and that `auth.users`, `auth.identities`, `auth.sessions` and `auth.refresh_tokens` have none either
* Open the file on a phone and on a laptop, and confirm the sign in claims carry `amr` with the method `password` (the export and the erasure answer "recent sign in required" if not)

## Role audit and the support list

* `public.role_audit`: append only, admin read only. Written by a trigger on `profiles` for every change of role, from the app or from SQL. The actor is empty when the change is made outside the API
* No insert, update or delete grant or policy for anyone. A trigger refuses deletes, truncates and every update but anonymisation, even for the owner of the database. Dropping the table or disabling the trigger is still possible for the owner and shows in the migration history
* `public.admin_support_profiles(limit, offset)`: id, role, created_at, display_name, locale. Admins only, an error for anybody else, 100 rows at most per call. There is no screen yet; when one exists it must show the name as untrusted text
* `app.set_role` takes an advisory lock, checks the admin again after it and refuses to leave the database without an admin
* A restore or a reset that `TRUNCATE`s the public tables fails on `role_audit` on purpose (its trigger refuses it). Restore the table with the rest, or disable its triggers for that step and enable them again, and write it in the runbook
* Reading the log as an admin: `SELECT * FROM public.role_audit ORDER BY changed_at DESC` through the API with the admin session

## Known limits

* No service key means no work on behalf of someone who cannot sign in. A person who lost the password uses the reset flow first
* A person who signs in only with a magic link cannot export or erase until they set a password
* The reason of a role change is always empty, `app.set_role` has no parameter for it
* If the answer of the erasure is lost (no error code: timeout, connection reset) the action cannot know whether it committed. The person sees a neutral message: we could not confirm, try to sign in, if you cannot the account was deleted
* Concurrency (two admins at once) is protected by locks that PGlite cannot exercise, the tests check the lock is there and the sequential outcomes. Try it on gym-dev with two sessions before the pilot
* The access token of an erased account stays valid until it expires but has nothing to read and cannot write
