# ADR 0024: Finished workouts are read only in the database, and the copy keeps the rest

Español: [0024-finished-workouts-read-only-in-the-database.es.md](0024-finished-workouts-read-only-in-the-database.es.md)

* Status: accepted, merged on 2026-11-14 (PR #192)
* Date: 2026-11-14
* Number: 0023 is the atomic delete and merge ADR, so this one is 0024

## Resumen

* Issues 181, 182 y 158, seguimiento de la historia (issue 152, ADR 0014). Migracion 0034, un solo archivo
* 181: el historial es de solo lectura, pero la base todavia dejaba borrar una serie de un entrenamiento terminado, y el registro terminado mismo (la politica `workout_logs_delete` solo pedia `user_id = auth.uid()`). La interfaz ya no ofrece el boton, una llamada directa a la API si podia
* Decision: un disparador `BEFORE DELETE` en `set_logs` rechaza la serie de un registro terminado con 55000 y el prefijo fijo `set_of_finished_workout`, y `workout_logs_delete` pasa a `user_id = auth.uid() AND ended_at IS NULL`. Descartar un registro abierto, borrar una serie de uno abierto y borrar la cuenta siguen funcionando porque en las cascadas el registro ya no existe cuando se borran las series
* 182: la copia de lo prescrito (`workout_log_prescriptions`) gana `rest_seconds` (0 a 7200). Lo llena `app.fill_log_prescription` desde la linea, nadie puede escribirla. Las copias anteriores quedan en null y no se rellenan. El detalle del entrenamiento terminado la muestra solo desde la copia
* Tambien se rechaza MOVER una serie fuera o hacia un registro terminado (`UPDATE ... SET workout_log_id`), con la misma funcion y el mismo prefijo. La funcion bloquea las filas del registro con `FOR SHARE`, asi un `finish_workout` concurrente espera
* Limites aceptados: congelar repeticiones y carga de las series de un registro terminado queda fuera de alcance (posible issue posterior), y un entrenamiento terminado suelto no se puede borrar desde la app (decision para el piloto): a peticion se borra la cuenta completa o lo hace el operador como duena de la base
* 158: el descarte de un registro se prueba contra las politicas y los roles reales en PGlite: la persona duena descarta un registro abierto, y un registro terminado, el de otra persona, el de un cliente de un coach y anon se rechazan
* Orden de despliegue: primero la migracion, luego la app. Revertir: primero la app, luego el esquema
* Punto abierto cerrado en la migracion 0036 (issue 194): agregar una serie NUEVA a un registro terminado tambien lo rechaza la base. Un disparador `BEFORE INSERT` (`set_logs_no_insert_finished`) con una funcion hermana, `app.refuse_finished_set_insert`, responde 55000 con el mismo prefijo `set_of_finished_workout` y bloquea la fila del registro con `FOR SHARE`. Se eligio una funcion hermana y no ampliar `app.refuse_finished_set_delete` para no tocar el comportamiento de 0034 (DELETE y UPDATE). Una persona que no es la duena no ve el registro, asi que recibe el error de siempre de la politica. `addSetAction` traduce el prefijo al mensaje seguro `workout_finished`, con el consentimiento primero. No hay un ADR 0027: no es una decision nueva, completa esta

## Context

* ADR 0014 (History): a finished workout is read only. The screen removed the delete button of a set, but `deleteSetAction` and the database still allowed it, and a person who owns a finished log could delete it with its sets and its saved prescription by a direct API call
* CLAUDE.md: access is enforced in the database, never only in the app or in a proxy. Prescribed data and performed data stay apart
* `workout_log_prescriptions` is filled by the trigger `app.fill_log_prescription`; the browser may only name the line (INSERT is granted on two columns), and there is no UPDATE. The copy did not store the rest of the line, so the finished detail could not show it, while the board did
* The discard of an open log (issue 155) was tested with a mocked client, which does not prove the policy `workout_logs_delete`
* Account erasure deletes `auth.users`, the trigger `on_auth_user_deleted` deletes the workout logs, and the foreign key cascade removes the sets and copies

## Options

Deleting sets of a finished workout
* A. Only the app refuses (`deleteSetAction` reads `ended_at` first). Rejected: a direct API call skips it, and it adds a read that can race with the finish
* B. A restrictive DELETE policy on `set_logs` that checks the log is open. Works and is simple, but the policy hides the row, so the person gets 0 rows and no fixed error the app can map. Not chosen alone
* C. A `BEFORE DELETE` trigger on `set_logs`. Chosen: a fixed prefix the app maps to a safe message. It runs after the policy `set_logs_write`, which still decides who may delete. It must not block the cascade of a delete of the log, see the decision
* D. Make `set_logs` rows immutable with revoked DELETE and a function for the discard. Rejected here: much larger, and it is the atomic discard that issue 158 notes as a separate follow up

Deleting a finished log
* A. Leave `workout_logs_delete` as it was and rely on the app filter `ended_at IS NULL`. Rejected: the cascade would take the sets and the copy of a finished workout, which is exactly what the trigger on `set_logs` forbids one level down
* B. Tighten the policy to open logs. Chosen. A finished log changes 0 rows and raises no error, like a log of somebody else

The rest in the copy
* A. Keep reading the rest from today's routine. Rejected: prescribed data must be the one saved that day, and an edit of the routine would rewrite history
* B. A new nullable column filled by the existing trigger. Chosen. No backfill: a backfill would copy today's routine into an old copy (ADR 0017)

## Decision

* Migration `0034_finished_sets_and_prescription_rest`
  * `app.refuse_finished_set_delete()` trigger function, SECURITY INVOKER, `SET search_path = ''`, `REVOKE ALL FROM PUBLIC, anon, authenticated` (a trigger function needs no EXECUTE for the caller). It raises 55000 `set_of_finished_workout: ...` when a log with that id exists and has `ended_at`. Trigger `set_logs_no_delete_finished BEFORE DELETE FOR EACH ROW` on `public.set_logs`
  * The same function also serves `set_logs_no_move_finished BEFORE UPDATE OF workout_log_id`: when `workout_log_id` changes and either the old or the new log is finished it raises the same 55000 prefix. Without it the owner could take a set out of the history with `UPDATE set_logs SET workout_log_id = <own open log>`, because `set_logs_write` and `set_logs_line_update` allow that change. It reads the log rows with `FOR SHARE` in id order (no deadlock between two moves), so it waits for a concurrent `finish_workout` instead of racing with it. A cascade never updates `workout_log_id`
  * In a cascade the log row is already deleted when the foreign key removes its sets, so the function finds no finished log and returns. That keeps the discard of an open log and the account erasure working, also for finished logs in an erasure (the SECURITY DEFINER function runs as the owner of the tables)
  * `ALTER POLICY workout_logs_delete ... USING (user_id = (SELECT auth.uid()) AND ended_at IS NULL)`
  * `ALTER TABLE workout_log_prescriptions ADD COLUMN rest_seconds smallint` and a CHECK from 0 to 7200, the same range as the line. No grant on the column for any API role
  * `CREATE OR REPLACE FUNCTION app.fill_log_prescription()`: the body of 0033 plus the copy of `rest_seconds`. Every check, the `FOR KEY SHARE` on the exercise and the second read of the line, the group columns, the load rules, SECURITY INVOKER, the empty `search_path` and the REVOKE are unchanged
* The app
  * `deleteSetAction` keeps `requireConsentForAction` first. An error whose message starts with `set_of_finished_workout` redirects to `?error=set_finished`, and nothing else of the error is shown. Any other failure stays `delete_failed`
  * The finished detail shows `Finished.setFinished` (es and en) in a polite status region, and `rest_seconds` in the Prescribed box only from the copy. `SNAPSHOT_COLUMNS` and the zod schema read the column as optional, so an older row is still valid
* Tests: `packages/db/src/finished-sets-and-rest.test.ts` (PGlite with the real policies and roles), `function-grants.test.ts` (both trigger functions closed to everybody), the older tests that assumed a finished set could be deleted or that 0033 was the last migration, and the screen and the action tests in `apps/web`

## Consequences

* Easier: the history cannot be changed by deleting, in the database, for any caller that uses the API. A finished workout can only disappear with the account
* A person can no longer delete a finished workout. If that is wanted one day it needs a deliberate function with its own policy and an ADR, not a loosened policy
* Closed by migration 0036 (issue 194): an INSERT of a NEW set into a finished workout is refused by the database too, see the addendum below. Before 0036 only the app refused it
* Out of scope, a possible later issue: freezing UPDATE of reps, load and the like of the sets in a finished log. Only the change of `workout_log_id` is refused here
* Accepted for the pilot (decision of the owner): a single finished workout cannot be deleted from the app. A delete on request is a whole account erasure, or an operator action as the owner of the database. Anything softer needs a deliberate function with its own policy and a new ADR
* Not covered: the window between counting the sets and deleting in the discard of an open log (issue 158 note) still needs an atomic function
* The trigger reads `workout_logs` with the rights of the caller. The owner always sees their own log, so a finished log cannot hide from it. Another person's set never reaches the trigger, because `set_logs_write` hides it first
* The previous app keeps working on the new schema (a delete of a set of a finished workout now fails and shows its generic message). The new app needs the column, so the migration goes first
* Audit queries, rehearsal and rollback are in the headers of the migrations only: 0014, 0016, 0034 and 0036
* Rollback: the app first, then drop the trigger and the function, restore `workout_logs_delete` as `user_id = auth.uid()`, drop the check and the column, and put back `app.fill_log_prescription()` with the body of 0033. The saved rests are lost with the column

## Addendum: new sets in a finished workout (issue 194, migration 0036)

* Decision: a sibling trigger function, `app.refuse_finished_set_insert()`, and `set_logs_no_insert_finished BEFORE INSERT FOR EACH ROW` on `public.set_logs`. It reads the log of the new set with `FOR SHARE` and raises 55000 with the same fixed prefix `set_of_finished_workout` when the log has `ended_at`
* Why a sibling and not a change of `app.refuse_finished_set_delete`: that function serves DELETE and UPDATE OF `workout_log_id`, its tests and its audit stay valid, and an insert needs only one log (the new one). One function per rule is easier to read and to roll back
* The lock: `finish_workout` updates the log and waits for the share lock. An insert that read the log as open therefore finishes first and the set is part of the workout, the same as a set saved a moment before the finish. If the finish commits first, the read sees `ended_at` and the insert is refused
* Who: `set_logs_write` still decides who may insert (the owner of the log). A BEFORE trigger runs before the WITH CHECK of the policy, but for a log the caller cannot see or lock the read finds no row, the trigger lets the row go and the policy gives its usual error, so a finished log of someone else is not revealed. A coach with the training scope can read a client log, and still cannot add a set to it
* The app: `addSetAction` keeps the consent check first and the read of `ended_at` (`workout_finished`). When the insert is refused with the prefix, it returns the same `workout_finished` message and never the text of the database, its details or its hint
* What stays working: adding sets to an open workout, finishing, discarding an open workout (cascade, no insert), account erasure, and the delete and move rules of 0034
* Existing sets in finished workouts are not touched or checked by the migration. Audit query C in the header counts sets created after the end of their workout, as information
* Out of scope, unchanged: freezing UPDATE of reps and load of the sets in a finished log
* In the tests, fixtures that created a finished log and then its sets now finish the log after adding the sets
* Theoretical limit: the share lock taken by the insert trigger and the later update of `finish_workout` could deadlock if two transactions of the same log interleave. It is not reachable from the app, because each PostgREST call is its own transaction and takes the lock and releases it by itself
