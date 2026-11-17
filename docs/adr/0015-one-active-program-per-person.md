# ADR 0015: One active program per person, enforced by the database

Español: [0015-one-active-program-per-person.es.md](0015-one-active-program-per-person.es.md)

* Status: accepted, merged on 2026-11-08 (PR #138)
* Date: 2026-11-08

## Resumen

* Una persona tiene como maximo un programa activo. La regla la hace cumplir la base de datos con un indice unico parcial, no solo la app
* Activar un programa fija su fecha de inicio y, si habia otro activo, lo termina en la misma transaccion. Cambiar de programa nunca da error
* La fecha de inicio va de 14 dias atras a 90 dias adelante de hoy, en la zona horaria del perfil, y la base de datos lo exige
* El panel ya seguia al programa activo y calculaba la semana desde `starts_on`: no cambia

## Context

* Issue 128. ADR 0014 (step 2a) dejo dicho que la app no podia marcar un programa como activo ni fijar `starts_on`, y que el panel sigue al activo o, si no hay, al borrador mas nuevo
* The `programs` table already had `status` (`draft`, `active`, `finished`), `starts_on` and `ends_on`, and the update grant already covers those three columns, so no column is needed
* A person who follows two programs at once makes the dashboard guess which one is today's. The owner decided: only one active program per person
* Health data is sensitive and a coach can write the programs of a client with consent, so the rule must hold for every path, not only for the app

## Options

* A. A partial unique index `ON programs (user_id) WHERE status = 'active'` plus one database function that switches the active program
* B. Only the function: a second path (a coach, a manual query) could still leave two active programs
* C. Only the app: rejected, CLAUDE.md says never rely only on the app layer

## Decision

* Option A. Migration 0026 adds `programs_one_active_per_user` and the functions `public.activate_program(p_program uuid, p_starts_on date) RETURNS uuid` and `public.finish_program(p_program uuid) RETURNS void`
* Both are `SECURITY INVOKER` with an empty search path, `REVOKE ALL FROM PUBLIC, anon` and `GRANT EXECUTE TO authenticated`, so `function-grants.test.ts` covers them. They read `auth.uid()` and take no owner argument. A program of another person is "not found" for the caller. The writes go through the policies of `programs` and the column grants that already exist, so a person can never touch the program of another
* What happens to the program that was active: it is finished, `status = 'finished'`, and its `ends_on` is the day before the new start, or today when the new start is later than today, never before its own `starts_on` and never after an `ends_on` it already had. The function returns its id (null when there was none) so the app can say what happened. It is a status change, no row or child data is deleted, and the person never sees an error for switching
* The date window: from today minus 14 days to today plus 90 days, today being the date in `profiles.timezone` (UTC when PostgreSQL does not know the zone), the same expression as the check-in window of ADR 0013. The function refuses a date outside it with error 23514 and a message that starts with `start_out_of_window`. The app repeats the check only to answer without a round trip. Why 14 days back: it matches the check-in window and covers a person who starts a plan and registers it late. Why 90 days ahead: about a quarter, enough for a planned block, short enough to catch a typo in the year
* A finished program cannot be activated again (`program_finished`). Reusing a plan is a new program. An active program can be activated again to move its start date, which finishes nothing. Finishing a finished program changes nothing, so a second click is harmless. Only an active program shows "Terminar programa" in the app, a draft is removed with the existing delete
* Two clicks at once: both calls take `pg_advisory_xact_lock` on the person, so they run one after the other, and the unique index is the second guard. The tests with PGlite cover two calls one after the other and the index, not real concurrency, because PGlite runs one query at a time and never contends the lock. Real concurrency is rehearsed on a test database with two connections. The old active program is finished before the new one is activated because a unique index is checked at the end of each statement
* Existing data: the migration first counts the people with more than one active program. If there is any it STOPS with a message and changes nothing, the whole migration being one transaction. It does not finish "all but the newest": that would guess, for a person who never chose it, which program they train from. The app before this change cannot set `status`, so only a coach or a manual edit could have caused it. gym-dev has no programs. The audit query is in the header of the migration and runs before it on gym-QAE
* Compatibility: the migration is additive and the previous app keeps working. `create_program` inserts drafts, and the index only looks at active rows. The new app calls functions that exist only after the migration, so until then activating fails with a clear message and nothing is lost. The order is migration first, then the app
* Web: `activateProgramAction` and `finishProgramAction` validate with zod (`activateProgramInputSchema` in `packages/shared`), map the database messages to es and en errors, send nothing through the address (the forms are POST, sent from a handler after hydration) and revalidate the list, the program and the dashboard. The program page has the section "Activar programa" (date field with the window, today by default, help text, the line "Esto termina el programa activo X") and "Terminar programa" behind a confirmation. The status shows with an icon and a word in the list and in the detail
* Dashboard: no change in behavior. Its tests now cover an activated program: start today is week 1, a past start gives the week that corresponds, a future start says "Empieza el". The note "este programa no tiene fecha de inicio" stays, because a draft with no date is still followed when the person has not activated any

## Consequences

* Easier: the dashboard follows a program the person chose, with a real start date, and the rule holds for every path
* Harder: a coach with write access who sets `status = 'active'` on a client program while the client has another active one gets a unique violation. That is the rule working. The coach screen is a later issue
* Harder: an active program cannot be started again after finishing. A person who finishes by mistake creates the program again (or an owner updates the row by hand)
* Open for the owner: whether a finished program should be reactivable, and whether a draft should also offer "Terminar programa". Both were left out on purpose
* Reverse this: drop the index and the two functions (rollback in the header of migration 0026), no data is lost

## Rollback

* See the header of migration 0026: drop `finish_program`, drop `activate_program`, drop the index. Statuses and dates stay as they are


## Addendum 2026-11-16: the menus follow the same rules (issue 212)

* ES: los menus de nutricion (`meal_plans`) siguen estas reglas con `public.activate_meal_plan`, `finish_meal_plan` y `remove_meal_plan` (migracion 0040): un solo menu activo, activar termina al anterior en la misma transaccion, la misma ventana de fecha, un terminado no se reactiva. Diferencias a proposito: un borrador SIN lineas no se activa, un borrador no se termina, las dos funciones que escriben `status` son SECURITY DEFINER (el permiso de columna se quito para la persona) y se quito del permiso UPDATE `status`, `starts_on` y `ends_on`. Los programas no cambian. Detalle en el ADR 0030
* EN: the nutrition menus (`meal_plans`) follow these rules with `public.activate_meal_plan`, `finish_meal_plan` and `remove_meal_plan` (migration 0040): one active menu, activating finishes the previous one in the same transaction, the same date window, a finished one is never reactivated. Differences on purpose: a draft with NO lines is not activated, a draft is not finished, the two functions that write `status` are SECURITY DEFINER (the column grant was removed for the person) and `status`, `starts_on` and `ends_on` were removed from the UPDATE grant. Programs do not change. Detail in ADR 0030
