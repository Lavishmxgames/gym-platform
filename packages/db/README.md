# @gym/db

Database schema, migrations and access policies. PostgreSQL on Supabase, Drizzle ORM.

## Resumen

* El esquema vive en `src/schema.ts` y las migraciones SQL en `drizzle/`
* Las politicas de seguridad por fila estan en `drizzle/0001_rls_policies.sql` y se prueban con PostgreSQL real en memoria (PGlite)
* Ninguna tabla es accesible desde la API hasta que se concede de forma explicita

## Commands

* `pnpm test` runs the policy tests, no database or Docker needed
* `pnpm db:generate` creates a migration from changes in `src/schema.ts`
* `pnpm exec drizzle-kit generate --custom --name=my_change` creates an empty SQL migration for policies and functions
* `pnpm db:migrate:qae` applies the migrations to gym-QAE, the test database, with the connection in `packages/db/.env.qae.local`
* `pnpm db:migrate:dev` applies them to gym-dev, the database of the published app, with `packages/db/.env.dev.local`. Rehearse on QAE and audit first
* `pnpm db:migrate` applies them to the database in the `DATABASE_URL` of the environment, for CI and servers. It reads no file on purpose

## Concurrency check on real PostgreSQL

* Resumen: PGlite tiene una sola conexion, asi que dos admins a la vez se prueban con un PostgreSQL 17 local de verdad (ADR 0011)
* Crea un cluster desechable (`initdb -U postgres --auth=trust -E UTF8`), arrancalo en localhost, por ejemplo en el puerto 54329, y corre `CONCURRENCY_DATABASE_URL=postgres://postgres@localhost:54329/postgres node packages/db/scripts/admin-concurrency.mjs`
* Control negativo: `--without-lock` quita el candado de copias locales de las dos funciones (se restauran al final) y debe llegar a cero admins, imprime `CONTROL OK`. Resultado: 10 de 10 repeticiones de los escenarios a y b
* El script se niega a correr si el host no es `localhost` o `127.0.0.1`, porque borra usuarios entre escenarios. Nunca lo apuntes a un proyecto de Supabase
* Si la base esta vacia, aplica un reemplazo minimo de Supabase y todas las migraciones. `CONCURRENCY_REPETITIONS` cambia las repeticiones (5 por defecto). Sale con codigo distinto de cero si algun escenario falla
* Summary: PGlite has one connection, so two admins acting at once is checked on a real local PostgreSQL 17 (ADR 0011)
* Create a throwaway cluster (`initdb -U postgres --auth=trust -E UTF8`), start it on localhost, for example on port 54329, and run `CONCURRENCY_DATABASE_URL=postgres://postgres@localhost:54329/postgres node packages/db/scripts/admin-concurrency.mjs`
* Negative control: `--without-lock` removes the lock from local copies of both functions (restored at the end) and must reach zero admins, it prints `CONTROL OK`. Result: 10 of 10 runs of scenarios a and b
* The script refuses to run when the host is not `localhost` or `127.0.0.1`, because it deletes users between scenarios. Never point it at a Supabase project
* On an empty database it applies a minimal Supabase stand in and every migration. `CONCURRENCY_REPETITIONS` changes the runs (5 by default). It exits non zero when a scenario fails

## Concurrency check of the exercise functions

* Resumen: `public.delete_own_exercise` y `public.merge_own_exercise` (migracion 0033, ADR 0023) bloquean la fila del ejercicio con `FOR UPDATE`, y `app.fill_log_prescription` toma `FOR KEY SHARE` sobre ella al terminar un entrenamiento. PGlite no puede probar el candado, asi que el script usa dos conexiones reales a un PostgreSQL local desechable
* Con el mismo cluster desechable de arriba: `CONCURRENCY_DATABASE_URL=postgres://postgres@localhost:54331/postgres node packages/db/scripts/exercise-concurrency.mjs`. Ocho escenarios (una linea o un maximo llega mientras se borra o se une, terminar un entrenamiento contra una union en los dos ordenes, doble clic) y sale con codigo distinto de cero si alguno falla
* Control negativo: `--without-lock` quita el `FOR UPDATE` de la funcion de borrado y el `FOR KEY SHARE` de `fill_log_prescription` (copias locales, se restauran al final) y debe perder datos y dejar una copia huerfana, imprime `CONTROL OK`
* Seguridad: los dos scripts de concurrencia se niegan a correr (codigo 2) si la URL trae cualquier query string o fragmento (`?host=` cambiaba el destino despues de la comprobacion), si el host que el driver va a usar no es `localhost` o `127.0.0.1`, o si `auth.users` ya tiene filas, salvo con `CONFIRM_THROWAWAY_DB=yes`. Nunca un proyecto de Supabase. La prueba es `src/local-guard.test.ts`
* Summary: `public.delete_own_exercise` and `public.merge_own_exercise` (migration 0033, ADR 0023) lock the exercise row with `FOR UPDATE`, and `app.fill_log_prescription` takes `FOR KEY SHARE` on it when a workout is finished. PGlite cannot prove the lock, so the script uses two real connections to a throwaway local PostgreSQL
* With the same throwaway cluster as above: `CONCURRENCY_DATABASE_URL=postgres://postgres@localhost:54331/postgres node packages/db/scripts/exercise-concurrency.mjs`. Eight scenarios (a line or a max arrives while the exercise is deleted or merged, finishing a workout against a merge in both orders, double click), it exits non zero when one fails
* Negative control: `--without-lock` removes the `FOR UPDATE` from the delete function and the `FOR KEY SHARE` from `fill_log_prescription` (local copies, restored at the end) and must lose data and leave an orphan copy, it prints `CONTROL OK`
* Safety: both concurrency scripts refuse to run (exit code 2) when the URL has any query string or fragment (`?host=` changed the target after the check), when the host the driver will really use is not `localhost` or `127.0.0.1`, or when `auth.users` already has rows, unless `CONFIRM_THROWAWAY_DB=yes` is set. Never a Supabase project. The test is `src/local-guard.test.ts`

## Export timing on real PostgreSQL

* Resumen: mide `public.export_my_data()` con cuentas sinteticas grandes y un `statement_timeout` fijo (issue 106, ADR 0011)
* Con el mismo cluster desechable de arriba (puerto 54330 en el ejemplo): `EXPORT_TIMING_DATABASE_URL=postgres://postgres@localhost:54330/postgres node packages/db/scripts/export-timing.mjs`
* Crea una persona sintetica por tamano (1k, 10k, 25k, 45k, 50.5k filas y otras formas), llama a la funcion como `authenticated` con un inicio de sesion reciente y anota milisegundos, respuesta, tamano, si salio 57014 y si se cobro el contador. Luego fuerza el corte con 50 ms
* `EXPORT_TIMING_TIMEOUT` cambia el limite (8s por defecto, un valor supuesto de Supabase que hay que confirmar en el panel) y `EXPORT_TIMING_REPEATS` las repeticiones (3 por defecto)
* Se niega a correr si el host no es `localhost` o `127.0.0.1`, y borra a las personas que crea. Nunca lo apuntes a un proyecto de Supabase. Los resultados estan en el ADR 0011
* Summary: it times `public.export_my_data()` with large synthetic accounts and a fixed `statement_timeout` (issue 106, ADR 0011)
* With the same throwaway cluster as above (port 54330 in the example): `EXPORT_TIMING_DATABASE_URL=postgres://postgres@localhost:54330/postgres node packages/db/scripts/export-timing.mjs`
* It creates one synthetic person per size (1k, 10k, 25k, 45k, 50.5k rows and other shapes), calls the function as `authenticated` with a recent sign in and records milliseconds, answer, size, whether 57014 came out and whether the counter was charged. Then it forces the cut with 50 ms
* `EXPORT_TIMING_TIMEOUT` changes the limit (8s by default, an assumed Supabase value to confirm in the dashboard) and `EXPORT_TIMING_REPEATS` the runs (3 by default)
* It refuses to run when the host is not `localhost` or `127.0.0.1`, and it deletes the people it creates. Never point it at a Supabase project. The results are in ADR 0011
## Applying migrations

* Use the Supabase Session pooler connection string, it works on IPv4 networks
* The password never goes in the chat, in an issue or in a commit, only in `.env.dev.local` and `.env.qae.local`, with no spaces in the file name
* Run the tests first, then migrate, then check the result against the real project
* A migration that already ran is never edited, fix forward with a new one

## Rules

* Every table with personal data ships with row level security and tests in the same pull request
* A table created without policies is closed to everyone, an event trigger enables row level security on it
* Default privileges for `anon` and `authenticated` are revoked, grant only what is needed, by column when a column must stay read only
* Roles are never taken from user editable metadata
* Every new function in `app` or `public` must `REVOKE EXECUTE ON FUNCTION ... FROM PUBLIC, anon` and `GRANT EXECUTE ... TO authenticated` explicitly, in the same migration. PostgreSQL gives EXECUTE to PUBLIC on every new function, and the default privileges of migration 0001 do not revoke that implicit grant for PUBLIC and do not apply to the `app` schema. Policies and triggers call the helpers as the caller, so `authenticated` needs its own grant. Trigger functions need neither. `src/function-grants.test.ts` fails the build when a function is left open, see migration 0020
* Policy tests must try to break access, not only check that the owner can read

## How access works

* Owner: full access to own rows
* Coach: reads a client only through an `accepted` link that includes the scope, while still having the coach role. Writes only programs they created for a client who allows training. Revoking a link or removing the coach role takes effect on the next query
* Admin: manages roles, the public exercise library and system bars, and can see coach links. Cannot read profiles, private exercises, training, nutrition or health data of other people
* Anonymous: no access
* Daily check-ins (`daily_check_ins`, `check_in_discomforts`): owner only. No coach scope covers them, a coach with every scope reads nothing, see ADR 0010. Since migration 0025 the day of an insert is limited to today and the 14 days before it in the time zone of the profile, and `digestive_tolerance` is a column of `daily_check_ins` (ADR 0013)
* References: a foreign key accepts any id, so restrictive policies check that every referenced exercise, bar, food, program or phase is visible to the caller

## Decisions worth knowing

* A coach reads a client profile only when the accepted link has at least one scope. The profile includes birth date and sex, so the client should know that when accepting
* Admins cannot read other profiles at all, which is stricter than the ADR matrix. Support uses `public.admin_support_profiles()`, a function that checks `app.is_admin()` and returns id, role, created_at, display_name and locale only (migration 0022)
* The first admin is created by hand with the service role. `app.set_role` handles later changes: an admin cannot change their own role, so there is always at least one admin, and leaving the coach role removes every client link
* Public exercises have no owner. Private exercises belong to a person and are deleted with the account. Deleting a coach never deletes the programs of their clients, `created_by` becomes empty
* Nutrition targets made by a coach and programs made by a coach cannot be forged by the person, provenance is enforced by policies
* Helper functions are not callable by `anon`, lookups return nothing unless the caller may read the program, and the `app` schema must never be exposed through the API
* Account erasure is `DELETE FROM auth.users`, done by `public.erase_my_account()` (SECURITY DEFINER, no parameter, only `auth.uid()`), no service key. A trigger clears the workout logs first so the cascades never block the deletion. The function refuses the last admin and anonymises `role_audit`. Export is `public.export_my_data()`, SECURITY INVOKER. See ADR 0011
* Privacy consent of an account that has none is recorded by `public.record_privacy_consent(p_version)` (migration 0031, SECURITY DEFINER, `auth.uid()` only, only where `privacy_consent_at IS NULL`, database clock, never overwrites). It is the only way to write the two consent columns after sign up. See ADR 0021
* Every change of a role is recorded in `public.role_audit` by a trigger on `profiles`: append only, admin read only. `app.set_role` takes an advisory lock so the database never ends with zero admins

## Validated on a real Supabase project

* On 2026-11-04 the three migrations were applied to the development project and checked from the inside and from the outside
* 24 tables, all with row level security, and `anon` holds no privilege on any table
* `authenticated` holds only the grants in the migration, with column level updates on `profiles`, `programs` and `coach_clients`
* The `app` schema is not exposed through the Data API, only `public` and `graphql_public` are
* A behaviour test ran in a transaction that was rolled back: signup trigger, owner reads, privilege escalation, writes for others, coach consent and anonymous access
* A table created later gets row level security from both our trigger and the Supabase one, and no table privilege for the API roles
* Found on the real project and fixed in migration 0002: `public.rls_auto_enable()`, added by Supabase for automatic RLS, was callable by `anon`. Any function Supabase or an extension adds to `public` must be checked for `EXECUTE` grants

## Seed data

* Migration 0005 loads the public exercise library and the system bars, see `docs/exercise-library.md`
* It can run again without creating duplicates, and `src/seed.test.ts` checks that, the coverage of the reference plan, the translations and who can change what
* Test data must use names of its own, the seed already owns names such as `Olympic bar` and slugs such as `deadlift`

## Advisor results

* Security Advisor on the development project: 0 errors, 0 warnings, 0 suggestions
* Performance Advisor reported 12 warnings for multiple permissive policies and 25 foreign keys without an index, fixed in migration 0003 and verified again on the real project
* `src/performance.test.ts` repeats both lints in CI, so a new table with an overlapping policy or an unindexed foreign key fails the build
* The remaining suggestions are about indexes that were never used, which is expected on a database without traffic and is reviewed once there is real use
* Write policies are one per action, never `FOR ALL`, because a `FOR ALL` policy also applies to reads and doubles the work next to the `SELECT` policy

## Known limits

* Training scope also exposes goals, test results, run heart rate and plan revisions, review what they may contain before adding free text fields
* There are no size limits on free text and json columns yet
* Coaches can send pending requests to any known id, rate limiting belongs to the API layer
* Views and materialized views are not covered by the event trigger, do not create them in `public` without policies

## Test harness

* `src/testing/pglite.ts` builds an in memory PostgreSQL, adds a small stand in for Supabase (`anon`, `authenticated`, `auth.users`, `auth.uid()`) and applies every migration in order
* `asUser(db, userId, fn)` runs a query the way Supabase would for that person
* Deleting and merging an own exercise are the functions `public.delete_own_exercise(id)` and `public.merge_own_exercise(own, public)` (migration 0033, SECURITY INVOKER, so the policies apply). Two helpers in `app` are SECURITY DEFINER on purpose, see ADR 0023
* Finished workouts are read only (migration 0034, ADR 0024): a trigger on `set_logs` refuses to delete a set of a finished workout (55000, prefix `set_of_finished_workout`), `workout_logs_delete` only lets the owner delete an open log, and `workout_log_prescriptions.rest_seconds` is copied from the line by `app.fill_log_prescription`
