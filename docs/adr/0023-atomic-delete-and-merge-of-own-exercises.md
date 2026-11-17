# ADR 0023: Atomic delete and merge of an own exercise

Español: [0023-atomic-delete-and-merge-of-own-exercises.es.md](0023-atomic-delete-and-merge-of-own-exercises.es.md)

* Status: accepted, merged on 2026-11-14 (PR #187)
* Date: 2026-11-14
* Number: 0022 is the supersets ADR, so this one is 0023

## Resumen

* Issues 162 y 163, seguimiento de #143. Borrar un ejercicio propio contaba el uso y luego borraba, en dos pasos: una linea agregada en otra pestana entre los dos se iba con el ejercicio porque las llaves foraneas de lineas y maximos son `ON DELETE CASCADE`. Y dos ejercicios que son el mismo movimiento (uno propio y uno publico) no se podian unir sin perder historial
* Migracion 0033, aditiva: cuatro funciones y nada mas. `public.delete_own_exercise(id)` y `public.merge_own_exercise(propio, publico)` son SECURITY INVOKER con `search_path` vacio, asi que mandan las politicas de la persona. Dos ayudantes en `app` son SECURITY DEFINER con justificacion
* Borrar: bloquea la fila del ejercicio (`SELECT ... FOR UPDATE`), cuenta el uso de CUALQUIER persona (lineas, series, maximos y copias de prescripcion) y borra, todo en una transaccion. Si algo lo usa responde 23503 `exercise_in_use` y no cambia nada
* Unir: mueve a MIS filas las referencias del ejercicio propio al publico (solo cambia `exercise_id`), y al final llama al borrado atomico. Si algo que no es mio sigue usandolo, todo se revierte
* Decision sobre las series: apuntan al ejercicio publico, el propio NO queda como alias. Lo realizado no se reescribe: reps, cargas, numero de serie y fechas quedan igual, solo cambia el nombre al que responden
* Conflictos: dos series con el mismo numero en un entrenamiento (una de cada ejercicio) rechazan la union completa con 23505 `merge_conflict`, nunca se renumera una serie realizada. Los maximos no tienen llave unica por dia, no hay conflicto y se conserva todo el historial. Los nombres y descripciones propios se pierden, los publicos mandan. No hay deshacer
* Terminar un entrenamiento a la vez que una union: la copia de prescripcion no tiene llave foranea y podia quedar con el id del ejercicio propio ya borrado. La migracion reemplaza `app.fill_log_prescription` para que tome `FOR KEY SHARE` sobre el ejercicio y vuelva a leer la linea. Hay una consulta de auditoria de copias huerfanas
* La carrera se prueba con PostgreSQL real y dos conexiones (`packages/db/scripts/exercise-concurrency.mjs`, ocho escenarios incluidos terminar contra unir en los dos ordenes), con un control negativo que pierde datos y deja una copia huerfana sin los candados. PGlite prueba todos los demas casos
* Orden de despliegue: primero la migracion, luego la app

## Context

* The foreign keys of `workout_exercises` and `one_rep_maxes` to `exercises` are `ON DELETE CASCADE` (a coach can erase their account), `set_logs` is `NO ACTION`, and `workout_log_prescriptions.exercise_id` has no foreign key at all (the copy of a workout must survive a program edit, 0016)
* The old action counted four tables and then deleted, in two requests. The window between them is small, but the cost is a lost routine line or max, silently, and health data is sensitive
* CLAUDE.md: access is enforced in the database, never only in the app. Prescribed data and performed data stay apart, and nothing performed may be lost or silently rewritten
* A coach may write a program for a client (policy `can_write_program`) using the coach's own private exercise (the reference policy only asks that the writer can see the exercise). The cascade of a foreign key runs as the table owner, so deleting that exercise removes the client's line even when the coach can no longer read it. A count made with the rights of the caller says zero in that case
* `workout_log_prescriptions` has no UPDATE grant and no UPDATE policy on purpose (0016): a finished workout cannot change, the browser only names the line. A merge has to repoint those copies or the comparison between what was prescribed and what was performed would split in two exercises

## Options

Delete
* A. Keep the count then delete in the app, accept the window. Rejected, the follow up exists to close it
* B. A function with SECURITY INVOKER that locks, counts and deletes. The count runs with the policies of the caller. Rejected alone, because of the coach case above
* C. B plus a narrow SECURITY DEFINER helper that only counts. Chosen
* D. A `BEFORE DELETE` trigger on `exercises` that refuses when anything uses the row. Not chosen: it would also fire for the erasure of an account and for the admin tools, where deleting must always work (ADR 0011), and the lock still has to be taken by the caller

Merge, what happens to the performed sets
* A. Sets keep pointing to the own exercise and it stays as an alias of the public one. Needs a new column or table (`merged_into`), keeps a private row alive that the person asked to remove, and every query that joins prescription and performance by exercise would need to know the alias
* B. Sets point to the public exercise, the own exercise is deleted. Chosen. Only the name a set answers to changes, which is what the person is asking for. The prescription copies and the lines move with them, so prescribed and performed data keep matching by `exercise_id`
* C. Copy the sets under the public exercise and keep the originals. Rejected: duplicates performed data

Conflicts of B
* Set number: `set_logs_number_unique (workout_log_id, exercise_id, set_number)`. Renumbering would rewrite performed data, so the merge is refused as a whole and the person fixes the workout by hand or keeps both exercises
* Maxes: no unique key on (person, exercise, day), so nothing collides. Both chains of corrections live under the public exercise, each correction still points to its own row (the composite foreign key `(corrects_id, user_id, exercise_id)` moves in the same statement). The current max stays the usual rule: the latest day, then the latest saved, among rows no correction replaced
* Translations: the own names and descriptions are not performed data and the public ones are better reviewed. They are dropped with the exercise, and the screen says so before the merge

## Decision

* `public.delete_own_exercise(p_exercise uuid) RETURNS boolean`, SECURITY INVOKER, `SET search_path = ''`
  * Reads what the caller can see. Missing and somebody else's private exercise look the same: `exercise_not_found` (P0002). A public one: `exercise_public` (42501), even for an admin. No session: `not signed in` (42501). A null id: `invalid_exercise` (22023)
  * `SELECT ... FOR UPDATE` on the row (private, created by the caller), then `app.own_exercise_use`, then the delete through the policy `exercises_delete`. The lock conflicts with the `FOR KEY SHARE` that every insert of a line, max or set takes through its foreign key: a writer that came first makes the lock wait and the count sees its row, a writer that comes after fails with a foreign key error once the exercise is gone. Written for READ COMMITTED, the PostgREST default
  * In use: `exercise_in_use` (23503). Returns true when deleted. A second call answers `exercise_not_found`
* `public.merge_own_exercise(p_own uuid, p_public uuid) RETURNS jsonb`, SECURITY INVOKER, `SET search_path = ''`
  * Same checks on the first id, plus: the second id must be public and visible (`target_not_found` P0002, `target_not_public` 22023), and the two must differ (`invalid_exercise`)
  * Refuses with `merge_conflict` (23505) before any change when a set number would collide
  * Updates, each naming the caller as owner and going through the policies and the restrictive reference policies: the lines of the programs whose `user_id` is the caller, their maxes, then their sets (after the lines, because a linked set must name the exercise of its line), then the prescription copies of their workout logs
  * Finishes with `public.delete_own_exercise`. If it refuses (a line of somebody else's program, for example) the exception is turned into `merge_blocked` (23503) and the whole transaction rolls back
  * Returns `{lines, sets, maxes, prescriptions}`: how many rows moved. A second call answers `exercise_not_found`
* `app.fill_log_prescription()` (trigger of `workout_log_prescriptions`, replaced with the body of 0032 plus two changes): after reading the line it takes `FOR KEY SHARE` on the exercise row, then reads the line AGAIN and uses the fresh `exercise_id`. The copy has no foreign key, so without this a `finish_workout` that runs at the same time as a merge could insert a copy naming the own exercise after the merge repointed the copies and before it committed, and the id would dangle. With the lock the finish waits for a merge that holds `FOR UPDATE`, and when the merge commits the line has been repointed, so the re-read gives the public exercise. A finish that got the key share first makes the merge wait, and the merge then repoints the committed copy. A public exercise, or one the caller cannot lock, gives no row and needs no protection. Same checks, grants and SECURITY INVOKER as before
* `app.own_exercise_use(p_exercise uuid) RETURNS jsonb`, SECURITY DEFINER, empty `search_path`. Counts the four uses of an own private exercise with no row level security, so it also sees rows of other people's programs. Acts on `auth.uid()`, takes no user id, answers `exercise_not_found` for anything that is not an own private exercise, returns counts only
* `app.repoint_log_prescriptions(p_own uuid, p_public uuid) RETURNS integer`, SECURITY DEFINER, empty `search_path`. The only way to change `workout_log_prescriptions`, which has no UPDATE grant. Sets `exercise_id` and nothing else, only for the workout logs of `auth.uid()`, only from an own private exercise to a public one
* All four: `REVOKE ALL FROM PUBLIC, anon`, `GRANT EXECUTE TO authenticated`, fully qualified names. `function-grants.test.ts` pins their definer flags, so a change of that decision fails the build. The `app` schema is not exposed through the API
* The app: `deleteExerciseAction` makes one `rpc` call and maps the answer by the fixed prefix of the message (`exercise_in_use` is `in_use`, the rest `delete_failed`). `mergeExerciseAction` validates `{exerciseId, targetId, confirm}` with the shared zod schema, makes one `rpc` call and maps `merge_conflict`, `merge_blocked`, `target_invalid` and `merge_failed`. Both start with `requireConsentForAction()` (ADR 0021) and never read an owner from the form
* The screen: on the detail of an own exercise, "Merge into a public exercise" next to Edit and Delete. A native `details` and a POST form with no client JavaScript, outlined controls only (one filled button per screen, ADR 0014). It says what moves, that nothing logged changes, that the own names are lost and that a conflict stops the merge. The public exercises are read with the session, a failed read only hides the merge

## Consequences

* Easier: no window between the count and the delete, one place for the rule, and the same rule for the delete and for the end of a merge
* A merge cannot be undone. The audit queries in the header of the migration are the only trace, and the person is told before
* A person who calls the RPC directly can do anything the screen does, on their own rows only. The functions add no power the policies did not already give
* A coach who put their private exercise in a client's program cannot delete or merge it until those lines are gone. They get a clear refusal and nothing changes. This is deliberate: it is better to be blocked than to remove a line from somebody else's program
* The two DEFINER helpers are a small, tested surface: counts for one, a single column on a table the API cannot update for the other
* Not covered by PGlite (one connection): the locks. `exercise-concurrency.mjs` covers them on a real PostgreSQL (delete, merge and finish against each other) and its negative control loses data and leaves an orphan copy without the `FOR UPDATE` and the `FOR KEY SHARE`. The audit query for orphan copies is in the header of the migration and is part of the post merge check on QAE
* The catalog is read with a limit of 1000 rows (`EXERCISE_LIBRARY.readLimit`) to fill the list of public exercises to merge into. The public catalog has about 200 exercises today. If it ever reaches the limit the list would be partial, so the page logs the block and hides the merge instead of offering a partial list
* Lock order, pre-existing and not changed here: editing a routine line so that its `exercise_id` changes takes a key share on the new exercise row and then locks the line, while a merge locks the exercise row first and then updates the lines. Two people doing those at the same moment on the same exercise (a person editing a line while the same person merges, in two tabs) can deadlock, and PostgreSQL aborts one of them with 40P01. Nothing is lost, the aborted call changes nothing and the person retries. It is rare with five people, and the app already answers a failure of either call with a neutral message
* A REPEATABLE READ or SERIALIZABLE caller would keep an old snapshot after the lock and could miss a row added just before it. The app never uses them
* An admin who deletes a public exercise through the library tools still cascades every line that uses it. Out of scope here, and the reason a merge into a public exercise takes a key share lock on it by moving rows to it
* Rollback: roll the app back first (its delete would answer `delete_failed`), then drop the four functions. A merge that already ran stays done
* Deploy order: apply 0033 to QAE and rehearse with the audit queries of the header, then to the real project, then deploy the app. The old app never calls the functions
