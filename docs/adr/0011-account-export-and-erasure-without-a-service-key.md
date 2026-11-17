# ADR 0011: Account export and erasure without a service key

Español: [0011-account-export-and-erasure-without-a-service-key.es.md](0011-account-export-and-erasure-without-a-service-key.es.md)

* Status: accepted, merged on 2026-11-07 (PR #103). The open questions for a human in the section below are not confirmed in the repo
* Date: 2026-11-06

## Resumen

* La exportacion y el borrado de la cuenta son funciones de la base de datos que actuan solo para `auth.uid()`, la web no usa la llave de servicio (ADR 0007)
* Exportar: `public.export_my_data()` corre como la persona (SECURITY INVOKER), asi las politicas de seguridad por fila filtran, y ademas cada consulta filtra por el propio id. Tres exportaciones por hora, el tamano se mide antes de construir (50000 filas, 8 MiB, y un exceso cuenta como exportacion), contrasena actual y un inicio de sesion con contrasena de los ultimos 60 segundos
* Borrar: `public.erase_my_account()` (SECURITY DEFINER, sin parametros) borra la fila de `auth.users` y todo lo demas cae en cascada. Pide contrasena actual, una frase escrita y un inicio de sesion reciente que comprueba la base de datos. Nunca deja cero admins
* El registro de cambios de rol (`role_audit`) solo se agrega, solo lo leen admins, y al borrar una cuenta sus filas se anonimizan, no se borran
* Las copias de seguridad del proveedor de alojamiento quedan fuera de nuestro control y lo decimos de forma explicita

## Context

* Issue 32 asks for an endpoint with the service role to export and erase an account, an audit log of role changes and a support view for admins
* CLAUDE.md says access is enforced in the database, and ADR 0007 says the service or secret key never serves a request made on behalf of a person
* Erasure is `DELETE FROM auth.users`: a trigger (`app.erase_user_data`, migration 0001) clears the workout logs first, then the foreign keys cascade from `auth.users` to `profiles` and from there to every table with personal data
* The owner role that runs our migrations already owns triggers on `auth.users` (`on_auth_user_created` and `on_auth_user_deleted`), so a function owned by that role can delete from that table, as every Supabase project does with its "delete my account" RPC
* Health data is sensitive: an export is a copy of all of it, and an erasure cannot be undone

## Options

* A. A route with the service role key in the web app: rejected, it breaks ADR 0007, one bug in the route would read or delete any account
* B. Database functions that act for `auth.uid()`: no new secret, the rules live next to the data and are tested with the rest of the policies
* C. A separate trusted job with the database URL: the same power as A with one more thing to deploy and guard, no gain for this scope

## Decision

* Choose B. No service key anywhere in the app. If the privileges of the migration role turn out not to allow `DELETE FROM auth.users` on a real project, stop and write a new ADR instead of using the key (see the open questions)

### Export

* `public.export_my_data()` is SECURITY INVOKER with an empty `search_path`. It returns one jsonb document with `format: "gym-account-export"` and `format_version: 1`. A change of shape raises the version
* It runs as the caller, so row level security applies, and every query also filters by `auth.uid()` explicitly. This second filter is not decoration: a coach with an accepted link reads the rows of the client through the policies, and a plain select would have put them in the coach's file. A test proves that a coach with every scope gets none of the client's rows
* The document holds the profile, programs with phases, weeks, sessions, sections and lines, plan revisions, workout logs with their sets and the prescription snapshots, one rep maxes with the correction chain, daily check-ins with discomforts, body metrics, goals, test results, run logs, food logs, nutrition targets, health samples, bars and private exercises the person created with translations, custom foods and coach links
* Nothing about another person: the programs a coach made for the person show `created_by` as `self` or `other`, never an id, coach links drop the id of the other side, and the public library is not copied (lines and sets carry the exercise slug)
* `auth_attempts` and `role_audit` are not included: they are security bookkeeping, not data of the person. A test lists every table of the schema and fails when one is neither in the document nor in the explicit list of exclusions
* Guards in the database, all before any document is built: a password sign in in the last 60 seconds (`app.signed_in_within`, from the `amr` claim of the verified token, it fails closed), and three exports per hour per account (`public.begin_export_attempt`, the pattern of `begin_password_attempt` with the action `export_data` in `auth_attempts`, a refused call changes nothing)
* Size is measured first, for every table of the document with the same filters: a row count and the stored size of the rows (`pg_column_size` of the whole row, doubled for the keys and quotes of JSON). `plan_revisions`, the one table with big json, is counted first (at most 500) and measured by the length of its text, because `pg_column_size` reports the compressed size and repetitive json would look tiny. More than 50000 rows, an estimate above 8 MiB or a built document above 8 MiB ends the call
* A document that is too large is a returned value, not an exception: `{"format":"gym-account-export-error","error":"export_too_large",...}`. An exception would roll the counter back and let someone repeat the expensive measuring for free, so a too large answer IS charged to the 3 per hour. The web route turns it into a 413 with no file. Every other failure (not signed in, no recent sign in, limit reached) raises and charges nothing, because nothing expensive ran
* The doubling of `pg_column_size` is an estimate, not a guarantee (wide text, many nulls and numbers all change the ratio). What bounds the work is the 50000 row cap (the five biggest tables are counted first, before anything else is sized) and the final `octet_length` check of the built document. NULL columns are coalesced so a row never estimates to zero
* The cap is 50000 rows, conservative on purpose: under SECURITY INVOKER row level security runs for every row read, and the policies of the larger tables call helper functions, so the cost per row is higher than a plain select. The measuring touches each row once and the document again. This is reasoning from the shape of the policies and the plans, not a measurement on a large real account: there is none yet. Raise the cap only after timing a real export on gym-dev with generated data
* The web route `POST /{locale}/app/account/export` adds: the Origin must match the host, the current password is proven behind the counter of 5 per 30 minutes, the file is an `attachment` with `Cache-Control: no-store` and a name that is only the day (`gym-export-2026-11-06.json`), the contents are never logged and a document that is not the one of the asking person is never handed over
* The route streams the file in pieces of 64 KiB and sets `maxDuration = 30`. The database call itself still returns the whole document in memory at once (one jsonb value), so streaming spares the response, not the memory of the function. That is why the cap is 8 MiB
* The password proof for the export is a sign in made with a client that keeps nothing. Its session carries the fresh `amr` the database asks for, serves the single call and is closed with `signOut({ scope: "local" })`. The session of the person in their browser is neither replaced nor closed (closing the one in the cookies would sign them out). Erasure does the proof on the session in the cookies, which does not matter because the account is deleted

### Erasure

* `public.erase_my_account()` is SECURITY DEFINER because deleting from `auth.users` and anonymising `role_audit` need the owner. It takes no parameter, uses only `auth.uid()`, has an empty `search_path`, qualified names, `REVOKE ... FROM PUBLIC, anon` and `GRANT ... TO authenticated`
* One transaction, all or nothing: recent sign in check, advisory lock, lock of the own profile row, last admin check, anonymisation of `role_audit`, `DELETE FROM auth.users`. A failure in the middle restores everything, a test forces one
* A second call (double click, second tab) waits for the lock, finds no account and raises `P0002`. The web action takes `P0002` as done: the person asked for the account to be gone and it is. A `P0002` can also mean the account never existed for that token, which cannot happen after a password proof just passed
* The web action asks for the phrase typed in the language of the screen (`ELIMINAR MI CUENTA` or `DELETE MY ACCOUNT`, checked before it spends a password attempt), proves the current password behind the same counter, calls the function, signs out and redirects to a page that says it is done
* The recent sign in is checked by the database, not only by the web, because the function is reachable by anybody holding a valid access token. What the database guarantees, exactly: an access token whose password sign in is older than 60 seconds, or that was not obtained with the password (magic link, recovery), cannot export or erase through the API directly. The web signs in again right before the call, which is why the window is short. It does not make a fresh token harmless: whoever knows the password can sign in and do both, and a token stolen within 60 seconds of a sign in still works for that long
* If the answer of the erasure is lost (timeout, connection reset, no error code), the result is unknown because the database may have committed. The web shows a neutral message: we could not confirm, try to sign in, if you cannot the account was deleted. An error with a code means the transaction rolled back and nothing was removed

### The last admin

* The database never ends with zero admins. `erase_my_account` refuses the only admin (`55000`, "cannot erase the last admin"), and the person must make someone else an admin first
* `app.set_role` is replaced with the same signature and rules plus the same advisory lock, the admin check again after the lock, and a final check that one admin remains. Without the lock, two admins demoting each other at the same time passed the old check and left zero. PGlite runs one connection, so the unit tests check the lock is taken in both functions and the sequential outcomes. The concurrency itself was verified on a real PostgreSQL 17 on 2026-11-08, see below

#### Concurrency verified on real PostgreSQL / Concurrencia verificada en PostgreSQL real

* Resumen: el 2026-11-08 se probo en un PostgreSQL 17 local y desechable (no un proyecto de Supabase) con `packages/db/scripts/admin-concurrency.mjs`: dos conexiones reales, la primera mantiene el candado con `pg_sleep` dentro de la transaccion y la segunda empieza 300 ms despues y espera. Cinco escenarios, cinco repeticiones cada uno, todos PASS y nunca cero admins
* Dos admins que se degradan entre si: uno lo logra, el otro falla. El error observado fue `42501` "only an admin can change roles", no `55000`: tras el candado la segunda sesion ya no es admin y la segunda comprobacion la frena. El `55000` final queda como red de seguridad
* Dos admins que se borran a la vez: uno lo logra, el otro falla con `55000` "cannot erase the last admin"
* A degrada a B mientras B se borra: en ambos ordenes queda A como admin, el que llega segundo recibe `P0002` o termina bien
* Control con tres admins: las dos acciones funcionan y queda un admin. Doble clic de la misma persona: una funciona, la otra recibe `P0002` y no queda ningun estado a medias
* Summary: on 2026-11-08 this was tested on a local throwaway PostgreSQL 17 (not a Supabase project) with `packages/db/scripts/admin-concurrency.mjs`: two real connections, the first holds the lock with `pg_sleep` inside its transaction, the second starts 300 ms later and waits. Five scenarios, five runs each, all PASS and never zero admins
* Two admins demoting each other: one succeeds, the other fails. The observed error was `42501` "only an admin can change roles", not `55000`: after the lock the second session is no longer an admin and the second check stops it. The final `55000` stays as a safety net
* Two admins erasing at once: one succeeds, the other fails with `55000` "cannot erase the last admin"
* A demotes B while B erases: in both orders A stays admin, the one that arrives second gets `P0002` or ends fine
* Control with three admins: both actions succeed and one admin remains. Double click of the same person: one succeeds, the other gets `P0002` and no half state is left
* Negative control (`--without-lock`): with the lock line removed from local copies of both functions, the same overlap left ZERO admins in 10 of 10 runs of scenarios a and b (the second call no longer waits and both succeed), so those scenarios do prove the lock matters. Scenario c cannot reach zero by design (A is never demoted or erased)
* Control negativo (`--without-lock`): sin la linea del candado en copias locales de ambas funciones, el mismo cruce dejo CERO admins en 10 de 10 repeticiones de los escenarios a y b (la segunda llamada ya no espera y ambas funcionan), asi que esos escenarios si demuestran que el candado importa. El escenario c no puede llegar a cero por diseno (A nunca se degrada ni se borra)
* Not covered: the script uses a stand in for Supabase (not gym-dev), and it forces the overlap on the advisory lock only, it does not fuzz other interleavings

### What is and is not erased

* Erased: the `auth.users` row and with it the profile and every row with a foreign key chain to it, including `auth_attempts`, workout logs, sets, snapshots, maxes, check-ins, programs, goals, bars, private exercises and custom foods, coach links on both sides
* Kept, with the person removed: programs a coach made for a client stay with the client (`created_by` becomes empty). Lines of a client's program that use a private exercise of an erased coach disappear with that exercise, the rest of the program stays
* Anonymised, not deleted: the rows of `role_audit`. `target_user_id` and `actor_user_id` become NULL when they are the erased person, the roles and the dates stay. The table has no foreign key on purpose so the history survives
* Best effort, in the same transaction: the rows of the person in `auth.audit_log_entries` (`payload->>'actor_id'`) and `auth.flow_state` (`user_id`) are deleted, each in its own subtransaction. A missing privilege, table, column or function, or a cancelled query, never blocks the erasure: it raises a NOTICE with only the SQLSTATE and the rows stay. `auth.audit_log_entries` has no index on `payload->>'actor_id'`, so on a very large table the delete scans it and can run into the statement timeout. The handler catches the cancel and the erasure goes on without that cleanup (not verified on a real PostgreSQL, the timer may also fire in a later statement, and then the whole erasure fails closed: one transaction, nothing deleted, the person can try again). Rows where the person is only mentioned in other fields of the payload (for example an admin action on them, in the traits) are not matched by `actor_id` and STAY On gym-dev the migration role has DELETE on both. Rows that cannot be deleted by privilege on another project stay and are therefore listed here: those two tables. The sessions, refresh tokens, identities, factors and one time tokens go by cascade from `auth.users`
* Audit log rows where the person is only named in the payload (an action an admin did on them) stay in `auth.audit_log_entries`, the cleanup matches the actor only. The warning on the account page says that logs of the provider may remain
* Outside our control: backups and point in time recovery of the hosting provider (Supabase), logs of the hosting provider and of the CDN, the email provider (messages already sent and their logs), and copies the person downloaded with an export. The warning on the account page and the page after the erasure say so. The privacy notice must say the same, with the retention window of the real project (to be written, tracked in its own issue)
* The export leaves out the `role_audit` rows about the person, on purpose: they record what an admin did and are kept anonymised after an erasure. A line of a client's program that uses a private exercise of a coach shows `exercise_slug: null` in the client's export, the exercise is the coach's and not visible to the client
* A valid access token of an erased account keeps working until it expires (an hour by default) for calls that only check the signature, but there is nothing left to read and nothing can be written: every table needs a profile, and nobody can create one

### Role audit

* `public.role_audit` (id, changed_at, target_user_id, actor_user_id, old_role, new_role, reason) is filled by a trigger on `profiles`, so changes made through `app.set_role`, the SQL editor or the service role are all recorded. The actor is `auth.uid()` and is empty outside the API. A change that changes nothing is not recorded
* Admin read only by a policy. No insert, update or delete policy and no such grant. A trigger on the table refuses deletes, truncates and every update except a person id going from a value to NULL, and that only while a transaction local setting (`app.erasing_user`, set and cleared by `erase_my_account` around its two updates) names that very person. So nobody can hide who changed a role without erasing that person. Limits: the owner of the database can still set that setting by hand, drop the table or disable triggers, the guard narrows the way and does not stop a key holder. Restores and resets that `TRUNCATE` the public tables fail on `role_audit` by design: disable its triggers for that step or restore the table with the rest, and say so in the runbook
* Caps (ADR 0009): reason up to 200 characters, an actor can make at most 100 role changes per hour, the role must change. The reason is always empty for now, `app.set_role` has no parameter for it

### Support list for admins

* An admin cannot read profiles, which is stricter than ADR 0006 and stays so. `public.admin_support_profiles(limit, offset)` is SECURITY DEFINER with an explicit `app.is_admin()` check and returns five columns picked by name: id, role, created_at, display_name, locale. Never birth date, sex, height, units, time zone, email or health data. A person who is not an admin gets an error, at most 100 rows per call
* Display name is text the person wrote, the screen that shows it must treat it as untrusted text. There is no screen yet

## Rate limits, summary

* Export: 3 per hour per account, in the database
* Current password checks: 5 per 30 minutes per account, shared by the email change, the password change, the export and the erasure
* Role changes: 100 per hour per actor
* A person who is locked out of the password checks cannot export or erase for up to 30 minutes, and whoever holds a stolen session can use up the allowance and lock the owner out. This is the cost already accepted in `docs/auth.md`

## Open questions for a human

* Confirm on gym-dev with a throwaway account that the migration role can `DELETE FROM auth.users` and that every foreign key from Supabase tables (identities, sessions, refresh tokens, MFA) cascades. It cannot be verified without a real project. The audit query in the header of migration 0022 shows the privilege
* Confirm that the `amr` claim of a password sign in has the shape `[{"method":"password","timestamp":<seconds>}]` on the real project, as `src/lib/recovery.ts` already assumes for the recovery method. If it does not, export and erasure answer "recent sign in required" until `app.signed_in_within` learns the real shape
* The 60 second window and the 3 per hour limit are choices, not requirements
* A person who signs in only with a magic link or a provider cannot export or erase until they set a password, because the check needs a password sign in. Fine today (email and password only), decide before adding another sign in method
* The API role has a statement timeout (8 seconds on Supabase by default). An export near the cap may hit it before the answer, and then the person gets a failure that did not count; nothing was built for the caller. Time a generated large account on gym-dev and decide whether to raise the timeout for this function only
* A very large account (above 50000 rows or 8 MiB) cannot be exported through this function, it gets a clear 413 and the attempt counts. The pilot is far from it. Decide before health sample import opens: pages by table, or a background job
* The route streams the file, which should avoid the 4.5 MB limit of a buffered response on Vercel. Not verified on the platform
* Whether a coach should be told when a client erases the account. Today the link just disappears
* Whether support access by admins needs its own audit log before real users exist

## Export timing measured (issue 106)

### Resumen

* Fecha: 2026-11-08. Script: `packages/db/scripts/export-timing.mjs` (como correrlo en `packages/db/README.md`)
* Aviso de la maquina: PostgreSQL 17.11 local en una laptop (Intel Core Ultra 9 285K, 24 hilos, 31 GiB, `shared_buffers` 128MB), datos en cache. No es el hardware de Supabase, los numeros son orientativos. El limite de 8 s para `authenticated` es una suposicion, hay que confirmarlo en el panel de Supabase (no se leyo de ningun proyecto)
* Cada fila es una persona sintetica con 3 llamadas (el contador se reinicia antes de cada una). Mucha salud (70% `health_samples`) salvo donde se indica
* Resultado: lo mas lento fue 332 ms para un documento de 7.70 MiB (25k filas). Es unas 24 veces menos que 8 s. Las respuestas "demasiado grande" tardan entre 12 y 145 ms
* El limite de 8 MiB manda antes que el de 50000 filas: con muestras de salud, una cuenta de unas 26k filas ya no cabe. El tope de filas solo se alcanza con filas pequenas
* Un corte a mitad (57014, forzado con 50 ms) revierte la transaccion: el contador queda en 0 de 3 en las 5 llamadas seguidas, es decir, mediciones gratis repetidas. Al medirlo la ruta respondia 500 `failed`; ahora responde 503 `timeout` (issue 121)
* Con los datos de hoy no hay un problema real: ninguna cuenta que cabe, ni una que se rechaza, se acerca a 8 s. Pero no hay margen medido para un hardware mucho mas lento ni para una cache fria

### Results

| Size | Rows | ms per run | Median ms | Answer | Document MiB | 57014 | Charged |
|---|---|---|---|---|---|---|---|
| 1k | 1012 | 37 / 36 / 37 | 37 | document | 0.31 | no | yes |
| 10k | 10018 | 141 / 142 / 148 | 142 | document | 3.08 | no | yes |
| 25k | 25056 | 330 / 332 / 333 | 332 | document | 7.70 | no | yes |
| 45k | 45088 | 105 / 104 / 105 | 105 | too large (measured) | 9.71 estimated | no | yes |
| 50.5k, count passes, total does not | 50602 | 118 / 120 / 119 | 119 | too large (measured) | 10.90 estimated | no | yes |
| 52k, health samples only | 52094 | 12 / 12 / 12 | 12 | too large (counted) | none | no | yes |
| Sets heavy, 18000 sets | 30986 | 145 / 145 / 145 | 145 | too large (measured) | 8.14 estimated | no | yes |
| Body metrics heavy, 40000 small rows | 40151 | 215 / 218 / 219 | 218 | document | 7.49 | no | yes |

* Statement timeout 8s on every row above. "Charged" is the counter of 3 per hour after the call
* "Rows" counts the tables the function reads, plus the profile. The health samples are 70% of the rows in the first five lines
* Forced cut, 45k account, `statement_timeout = 50ms`, 5 calls in a row: all five end with `57014` after 51 to 66 ms and the counter stays at 0 of 3 after each. A later call with 8s answers "too large" in 109 ms and charges once
* What is not measured: the network, PostgREST, the transfer and parsing of up to 8 MiB of json, a cold cache, a busy server. Supabase small instances are slower than this machine

### Reading it

* The cut in the middle is real and reproducible: it is not charged. When measured the route said `failed`, it now says `timeout` (503, issue 121). Nobody gets the data from it, the cost is a repeated measurement of the size without using one of the 3 per hour, the vague message is fixed
* It is not reachable with today's numbers at 8 s: the ratio is about 24 to 1 in the worst fitting case. It could become reachable on slower hardware, with a cold cache, with a loaded database, or if the cap grows
* The refusals are cheap (12 to 145 ms), the expensive path is a document that fits and gets built

### Options (no change in this branch, the owner decides in a follow up issue)

* Raise the limit for this function only: `ALTER FUNCTION public.export_my_data() SET statement_timeout = '30s'`. One line, it matches `maxDuration = 30` of the route. Check that a function level setting is allowed for the migration role on Supabase
* Charge the attempt even when it fails: today the charge and the work share a transaction. Doing it in another one needs a second call from the route (a function that only charges, then the export) or an extension, and it adds a state to explain
* Export in parts, by table or by date range: no single statement gets near the limit, and it removes the 8 MiB cap as a hard wall. More work, and the route has to join the parts
* Lower the row cap: it does not help, the 8 MiB limit already binds first and the work is bounded by the size, not by the rows
* Done (issue 121): map `57014` in the route to 503 `timeout` with text in es and en, instead of 500 `failed`. The other options above stay open

## Rollback

* There is no reverse migration. Order: roll the app back first, then the schema, the steps are in the header of `packages/db/drizzle/0022_account_export_erasure.sql`. An erasure that already happened cannot be undone

## Consequences

* Easier: the privacy promises are tested with the rest of the policies, and no new secret exists
* Easier: a stolen session cannot export or erase without the password, even through the API
* Harder: the document is built in SQL, a new table with personal data must be added to the function and to the test, the test fails until it is
* Harder: erasure depends on privileges of the migration role on `auth.users` that only a real project can confirm
* Reverse this if the role cannot delete from `auth.users`, then move the last step to a trusted job with a narrower credential and a new ADR
