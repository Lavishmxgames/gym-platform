# Workout log

## Resumen

* Una persona empieza un entrenamiento, anade series con ejercicio, repeticiones, peso total y esfuerzo, y lo termina
* El peso se guarda siempre en kilogramos como peso total con la barra incluida, junto al valor y la unidad que la persona escribio, asi 135 lb se ve como 135 lb y nunca como 135.01 lb
* La barra se elige de la lista, su peso lo lee la base de datos y nunca el navegador. La pantalla muestra los discos por lado

## Screens

* `/app/log` lists the last 20 workouts and starts a new one for today, in the time zone of the person
* `/app/log/[id]` shows the sets grouped by exercise, a form to add a set, a button to remove a set and a button to finish. That is the page of an OPEN workout. A finished workout is read only (no form, no remove button, no comparison words per set, see ADR 0014)
* A finished workout at `/app/log/[id]` is the History detail (issue 152, ADR 0014): the saved copy of what was prescribed beside the sets as recorded, read only. The list is `/app/programs/history`
* Styling (issue 202): both pages use the shared tokens and pieces (`Page`, `PageHeader`, `Section`, `Card`, `Button`, `BackLink`, `FormMessage`, `textButtonClass`, `summaryLinkClass`). Finish and discard are outlined, the remove set control is a danger text button, targets are 44 px and text is 14 px or more. The only filled button of the page is the one of the set form. Behaviour, confirmations and messages did not change
* Estilos (issue 202): las dos paginas usan los tokens y piezas compartidas. Terminar y descartar son de contorno, quitar serie es un boton de texto en color de peligro, objetivos de 44 px y texto de 14 px o mas. Sin cambios de comportamiento, confirmaciones ni mensajes
* Weights are shown in the unit of the profile. A set typed in that same unit shows the exact value typed, in the other unit it is converted and rounded to plate friendly steps

## Logging against a planned session

### Resumen

* Desde un programa, el boton "Empezar este entrenamiento" abre un registro ligado a esa sesion. La pantalla del registro muestra cada ejercicio con lo prescrito y lo realizado lado a lado
* Lo prescrito se lee del programa mientras el entrenamiento esta abierto y nunca se copia a las filas realizadas. En `set_logs` solo se guarda el vinculo (`workout_logs.workout_id`, `set_logs.workout_exercise_id`), la regla de carga y lo que la persona confirma: repeticiones, carga y esfuerzo. Al terminar, una copia de lo prescrito se guarda aparte, ver mas abajo
* El formulario de cada ejercicio parte de la prescripcion (repeticiones, y la carga de un porcentaje del 1RM actual en la unidad de la persona, redondeada a los discos) y la persona la confirma o la cambia

### Summary

* `startPlannedWorkoutAction` takes the id of a session, checks that it is a gym session of a program of the signed in person, and inserts a log with `workout_id`. An open workout of the same session is resumed. Another open workout asks the person to finish it first, so two are never open at once
* `discardWorkoutAction` deletes an open log of the signed in person (filters `id`, `user_id` and `ended_at IS NULL`, plus row level security: policy `workout_logs_delete`, migration 0001, which migration 0034 limits to open logs). The sets go with it by `ON DELETE CASCADE` (migration 0000). A log with sets is deleted only when the form carries `confirm=yes`. A finished, missing or foreign log is not touched and the person is sent to Today with no hint of which one it was
* `/app/log/[id]` reads the session through `workout_id` and the current 1RM of the exercises of the own person. If the program was removed (`workout_id` became null) or the session is not visible, the workout is shown as a free one and its sets keep their data
* Each line shows `Prescribed` and `Performed`: sets done out of sets prescribed, and for every set whether the reps (or seconds, or meters) and the load are below, met or above the target (`compareLine` in `packages/shared/src/planned.ts`). The words carry the meaning, not only a color
* Sets without a line, or an exercise added by hand, are listed below as in a free workout
* Measures: `workout_exercises.measure` is reps, seconds or meters, `per_side` says the target is for each side and `load_rule` says how the load is read (total, per dumbbell, both dumbbells added, added to body weight, sled). The prescription text shows them (`apps/web/src/lib/prescription.ts`) and the set form labels the field with the measure
* `set_logs.measure` (migration 0014) records what `reps` counts, so 45 means 45 seconds and not 45 repetitions. The ceiling follows the measure: 200 reps, 3600 seconds, 2000 meters. A linked set takes the measure of its line
* A bodyweight line, or a line whose load rule is added to body weight, can be saved with the weight blank or zero: the set stores no load, no bar and no typed value. Any other line, and a free set, still needs a weight above zero
* The measure is always written, also for a free set, so a set counted in seconds is never read as repetitions and never fails the database ceiling by surprise
* The form preloads the load with the same rounding as the prescribed text (`prescribedLoadInUnit`, two decimals in the unit of the person), so the number that was shown is the number that is confirmed
* A load counts as met when it is within the smaller of half a plate step (1.25 kg, or 2.5 lb) and 2.5 percent of the prescribed load, with a floor of 50 g (`loadToleranceKg` in `packages/shared/src/planned.ts`). 100 kg tolerates 1.25 kg, a 20 kg dumbbell 0.5 kg, a 2 kg dumbbell 0.05 kg, and a zero or tiny load 0.05 kg. Without a unit `compareLine` keeps the exact comparison (0.001 kg). 62.5 kg against a prescribed 62.6 kg is met, 60 kg logged as 132.5 lb is met, a missing plate step is below. The reps are not compared when the set and the line count different measures
* Starting a workout while another is open: the screen says so and links to the open one. If two taps arrive at the same moment, the database lets one win (unique index) and the other continues with it, or links to it when it belongs to another session
* A plan that is read but does not fit the expected shape stops the page with an error. Only a missing row (a removed program, or a session this person cannot see) is shown as a free workout
* The weight typed is the number the person lifted under that rule, for example per dumbbell. The rule itself is stored on the set when it is logged (`set_logs.load_rule` and `per_side`, filled by the database), see the section on the stable comparison below

### Rules in the database (migration 0014)

* A log can only point to a session of a program of its owner (already enforced by `workout_logs_refs_insert`). A coach with consent can read the program of a client but cannot start a log of their own on it, and cannot log in the name of the client
* A set linked to a line (`set_logs_line_insert` and `set_logs_line_update`, restrictive) must belong to a log of the same session, repeat the exercise of the line and use its measure. The check function `app.line_fits_log` also requires the log to belong to the caller. A line of another session of the same program, of the program of someone else, or a line that does not exist is refused, and so is a link on a free log
* `workout_logs_one_open`: a unique index on `user_id` where `ended_at IS NULL`, so a person has at most one open workout and two simultaneous starts cannot leave two
* `workout_logs_links_update` (restrictive): the session of a log cannot be changed or cleared while linked sets point to lines of the old one (`app.log_links_ok`)
* Removing a program still keeps the logs and the sets, the links become null
* Rollback: drop the index `workout_logs_one_open`, the two policies on `set_logs`, the policy on `workout_logs`, the two functions, the column `set_logs.measure`, and restore `set_logs_reps_range` as 1 to 200

### Audit queries for migration 0014

Run both queries on the target database, each must return no rows (they are also in the header of the migration, and a test runs them):

```sql
-- A person with more than one open workout: the unique index would fail to build
SELECT user_id, count(*) FROM public.workout_logs WHERE ended_at IS NULL GROUP BY user_id HAVING count(*) > 1;

-- Legacy sets linked to a line outside the workout of their log
SELECT s.id, s.workout_log_id, s.workout_exercise_id
FROM public.set_logs s
JOIN public.workout_logs l ON l.id = s.workout_log_id
WHERE s.workout_exercise_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.workout_exercises e
    JOIN public.workout_sections ws ON ws.id = e.section_id
    WHERE e.id = s.workout_exercise_id AND ws.workout_id = l.workout_id
  );
```

* Fix a row found by finishing the older open workouts (set `ended_at`) or clearing the link (set `workout_exercise_id` to null)

## Stable comparison of a finished workout

Issue #78, migration 0016.

### Resumen

* Al terminar un entrenamiento, la base de datos guarda una copia de lo prescrito que se uso para compararlo: series, repeticiones, tipo de carga, porcentaje o kilos fijos, y la carga en kg calculada con el 1RM del dia en que se hizo. Despues, editar el programa o registrar un 1RM nuevo no mueve la comparacion
* Cada serie guarda la regla de carga y si es por lado en el momento de registrarla. El historial ya no lee el programa
* Lo prescrito y lo realizado siguen en tablas y columnas distintas. La copia vive en `workout_log_prescriptions`, nunca en `set_logs`
* Los entrenamientos terminados antes de esta migracion no tienen copia: se comparan con el programa actual y la pantalla lo avisa

### Summary

* `public.finish_workout(p_log uuid)` is a SECURITY INVOKER function. In one transaction it checks that the workout is the caller's and still open, replaces any snapshot rows of the log, inserts one row per line of the session and sets `ended_at` to the time of the database. The only argument is the id, the lines, the percents and the 1RM are read by the database, no number comes from the browser
* `finishWorkoutAction` calls it with `supabase.rpc("finish_workout", { p_log })`. A second finish is refused by the function (code 55000, the first end and the first snapshot stay) and the action treats that as done and goes back to the list. Since migration 0018, "could not be finished" is code 55006, so 55000 only means already finished and 55006 is an error for the action. A workout of someone else does not exist for the caller (P0002), no session is refused (42501), anonymous visitors have no execute grant
* `workout_log_prescriptions` has one row per `(workout_log_id, workout_exercise_id)`. There is no owner column, the owner is the one of the log. Row level security: select, insert and delete only for the owner of the log, a coach with the training scope reads nothing here even though they can read the log. Insert and delete only while the log is open, there is no update grant, so a finished workout cannot change
* The browser may name a line and nothing else: `INSERT` is granted only on `(workout_log_id, workout_exercise_id)`, and the trigger `app.fill_log_prescription` fills every other column from the program, the profile unit and the 1RM, whatever was sent. The line must belong to the session of the log, a line of another session, of the program of someone else, or a free workout, is refused
* The prescribed load is computed by `app.percent_load_kg(max, percent, unit)`, and a test compares it with `loadAtPercent` of packages/shared over a grid of percents and maxes in kg and lb. `fixed_kg` as it is. `percent_1rm`: the percent of the 1RM of the day `performed_on` (the latest `measured_on` on or before that day, the one saved last on a tie, then the larger id, a later 1RM never counts), rounded to plates of the unit of the person at the time of the finish (2.5 kg, or 5 lb, a tie goes up, three decimals), the same rule as `loadAtPercent`. No 1RM that day, a percent outside 0 to 120, or a result above 2000 kg leave the load null, so finishing never fails for it. Bodyweight and effort lines have no load
* CHECK ranges follow ADR 0009 and the program lines: sets 1 to 100, reps by measure (200, 3600 or 2000) with min not above max, percent above 0 up to 120, fixed kg and prescribed kg 0 to 2000, 1RM above 0 up to 2000, effort 1 to 10, line order 1 to 1000
* Since migration 0029 (issue 142) the copy also keeps `prescription_text`, `unit_text`, `equipment` and `bar_kg` of the line, so a free text line ("10 min easy bike") still shows its prescription in a finished workout. They are filled by the same trigger (`app.fill_log_prescription`), nobody can write them by hand, and copies saved before stay null (no backfill, see ADR 0017)
* Since migration 0032 (issue 146, ADR 0022) the copy also keeps the group of the line: `group_label`, `group_position`, `group_rounds` and `group_rest_seconds` (the one rest after each round). Same trigger, same rules: nobody can write them by hand and old copies stay null. A round of a group is the set number of each of its exercises in `set_logs`, which does not change. The open workout logs a group by rounds (A1, A2, A1, A2 and one rest), see ADR 0022
* Since migration 0034 (issue 182, ADR 0024) the copy also keeps `rest_seconds`, the rest of the line in seconds (0 to 7200). Same trigger, same rules: nobody can write it (no INSERT grant on the column, no UPDATE), and copies saved before stay null with no backfill. The finished detail shows it in the Prescribed box only from the copy (`Rest 90 s`), never from today's routine, and shows nothing when it is null. A workout with no copy at all still reads today's routine, as before
* `workout_exercise_id` and `exercise_id` of the snapshot have no foreign key on purpose, the copy must survive an edit or a delete of the program
* `set_logs.planned_line_id` is a copy of the line id with no foreign key. Only the trigger writes it, when a set is linked, and `ON DELETE SET NULL` of `workout_exercise_id` never clears it. The log page matches the sets of a finished workout to the snapshot rows through it, so deleting a line or the whole program keeps the comparison. It is backfilled for linked sets
* A finished workout cannot be reopened: a BEFORE UPDATE trigger on `workout_logs` refuses `ended_at` going from a value to null (55000). Ending an open workout with a direct update is still possible, it is the legacy path without a snapshot

### The load rule on each set

* `set_logs.load_rule` and `set_logs.per_side`, null only on legacy sets. The trigger `set_logs_snapshot` copies them from the line a set answers, whatever the browser sends, and gives a free set `total` and both sides unless it says otherwise. When the link is null, an update keeps the stored rule and side whatever the client sends (a free set keeps the default of the insert). A CHECK keeps the two together or both null
* The app does not send them. The history reads the columns and keeps the unknown variant only for legacy sets
* Backfill: sets linked to a line got the rule, the side and the line id the line has at the time of the migration (`WHERE load_rule IS NULL`, it never overwrites a stored rule), sets without a line stay null

### Which comparison the log page shows (`comparisonSource` in `packages/shared/src/snapshot.ts`)

* Open workout: the program as it is now, the form starts from the live prescription. The snapshot table is not read
* Finished with a snapshot: only the snapshot is read. The program and the 1RM of today are not, so a removed program still shows what was prescribed. The tolerance of the load comparison still depends on the unit of the person
* Finished with a snapshot that does not match the session now, compared by the SET of line ids and not by the count (`partial` in `comparisonSource`): the snapshot holds a line the program no longer has (also when the counts are equal), or a set was logged against a line the snapshot does not have (a missing row). The snapshot is still shown, with a visible partial note. A line added to the program after the workout ended is not partial. A removed program has no lines to read and is not partial by itself
* Deleting a line of the program, before or after the workout ended, also shows the partial note: the snapshot keeps the line, the session no longer has it
* Known limit: a row missing from the snapshot is only seen when a set answered that line, a line with no sets that was never saved looks like a line added later
* Finished without a snapshot (older, or ended by a direct update of `ended_at`): the live program with a visible note that it may not match what was prescribed that day
* A free workout, or a session without lines: no comparison and no note

### Before applying migration 0016

The migration is additive and blocks nothing. These queries show what it will do (they are also in the header of the migration and a test runs them):

```sql
-- Sets that stay unknown (no line to copy the rule from)
SELECT count(*) AS sets_without_line FROM public.set_logs WHERE workout_exercise_id IS NULL;

-- Linked sets backfilled from the line as it is now: review those whose rule is not the plain total on both sides
SELECT s.id, s.workout_log_id, e.load_rule, e.per_side
FROM public.set_logs s
JOIN public.workout_exercises e ON e.id = s.workout_exercise_id
WHERE e.load_rule <> 'total' OR e.per_side;

-- Finished workouts of a program that get no snapshot
SELECT count(*) AS finished_without_snapshot FROM public.workout_logs
WHERE workout_id IS NOT NULL AND ended_at IS NOT NULL;
```

* The previous app keeps working on the new schema (it ends a workout with a plain update and reads the program for the rule), the reverse is not true. Migration 0016 is applied from a clean main right before the PR that needs it is merged, and a rollback starts with the app, then the schema
* Rollback, in this order: drop `public.finish_workout(uuid)`, the table `workout_log_prescriptions`, the function `app.fill_log_prescription()`, the trigger `set_logs_snapshot` and `app.set_log_snapshot()`, the trigger `workout_logs_no_reopen` with `app.no_reopen_log()`, the function `app.percent_load_kg`, then the constraint `set_logs_rule_pair` and the columns `load_rule`, `per_side` and `planned_line_id` of `set_logs`. The previous version of the app keeps working after it

## Finished workouts stay read only

Issues 181 and 158, migration 0034, ADR 0024.

### Resumen

* El historial es de solo lectura tambien en la base de datos. Un disparador (`set_logs_no_delete_finished`) rechaza borrar una serie de un entrenamiento terminado con el codigo 55000 y el prefijo fijo `set_of_finished_workout`. La app lo traduce a un mensaje seguro en es y en
* La politica `workout_logs_delete` ahora solo deja a la persona duena borrar un registro ABIERTO (`ended_at IS NULL`). Un registro terminado no se puede descartar ni con una llamada directa a la API
* Tampoco se puede MOVER una serie fuera de un registro terminado ni hacia uno terminado (`UPDATE set_logs SET workout_log_id`), el mismo disparador lo rechaza con el mismo prefijo
* Agregar una serie NUEVA a un registro terminado tambien se rechaza en la base desde la migracion 0036 (issue 194): un disparador `BEFORE INSERT` (`set_logs_no_insert_finished`) responde 55000 con el mismo prefijo `set_of_finished_workout`, y `addSetAction` lo traduce al mensaje seguro `workout_finished` (es y en), con el consentimiento revisado primero
* Limites conocidos: editar repeticiones o carga de una serie de un registro terminado queda fuera de alcance. Un entrenamiento terminado suelto no se puede borrar desde la app (decision para el piloto): borrar uno a peticion es borrar la cuenta completa o una accion del operador como duena de la base
* Siguen funcionando: borrar una serie de un registro abierto, descartar un registro abierto (las series caen en cascada) y borrar la cuenta (los registros terminados tambien se van)
* El descarte se prueba contra las politicas reales en PGlite (issue 158): la persona duena descarta un registro abierto, y un registro terminado, el de otra persona y anon se rechazan

### Summary

* `app.refuse_finished_set_delete()` serves two triggers, BEFORE DELETE (`set_logs_no_delete_finished`) and BEFORE UPDATE OF `workout_log_id` (`set_logs_no_move_finished`). A move out of a finished log, or into one, is refused like a delete, because `set_logs_write` lets the owner change `workout_log_id`. An update that keeps the log is not touched. It locks the log rows it reads with `FOR SHARE` in id order, so `finish_workout` and a delete or move do not run side by side. Cascades never update `workout_log_id` and the log row is already gone in them
* Since migration 0036 (issue 194) a NEW set cannot be inserted into a finished workout either: the `BEFORE INSERT` trigger `set_logs_no_insert_finished` (function `app.refuse_finished_set_insert`, a sibling of the delete function) raises 55000 with the same `set_of_finished_workout` prefix and takes `FOR SHARE` on the log row, so `finish_workout` and an insert do not run side by side. `addSetAction` maps the prefix to the safe `workout_finished` message (es and en), after the consent check. A coach or another person never reaches it: the policy `set_logs_write` still decides who may insert, and the trigger finds no log to lock for them
* Known limits, plainly: reps and load of a set in a finished log can still be updated (out of scope, a possible later issue); a single finished workout cannot be deleted from the app, and a delete on request is a whole account erasure or an operator action as the owner of the database (decision of the owner for the pilot)
* `app.refuse_finished_set_delete()` is a SECURITY INVOKER trigger function with an empty `search_path`, closed to PUBLIC, anon and authenticated like `app.no_reopen_log`. It raises 55000 with a message that starts with `set_of_finished_workout` when the set belongs to a log that still exists and has `ended_at`. `set_logs_write` still decides who may delete (the owner), the trigger decides when (only while the workout is open). A row that policy hides never reaches the trigger, so a set of someone else is a silent 0 rows
* The cascade of a delete of the log (discard, account erasure) removes the log first, so when the foreign key deletes the sets the trigger finds no log and lets them go. That is why the discard of an open log and the erasure of an account keep working, also for finished logs in an erasure
* `workout_logs_delete` is now `user_id = auth.uid() AND ended_at IS NULL` (`ALTER POLICY`). A delete of a finished log changes 0 rows and raises no error, the same as a log of someone else. The account erasure runs inside a SECURITY DEFINER function and is not subject to the policy
* `deleteSetAction` keeps the consent check first. It maps an error whose message starts with `set_of_finished_workout` to `?error=set_finished`, and the finished detail shows `Finished.setFinished` in a polite status region. Any other error is still the generic `delete_failed`, nothing of the database message reaches the page. The interface has no delete button on a finished workout, this covers a stale tab and a direct call
* The discard window between counting the sets and deleting (issue 158 note) is not closed by this: it still needs a Postgres function that counts and deletes in one statement

### Audit queries for migration 0034

Counts only. They are also in the header of the migration (before and after, with the expected result of each):

```sql
-- Sets in finished workouts: after the migration none can be deleted through the API
SELECT count(*) AS sets_in_finished_workouts FROM public.set_logs s JOIN public.workout_logs l ON l.id = s.workout_log_id WHERE l.ended_at IS NOT NULL;
-- The new column, the policy and the trigger
SELECT data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'workout_log_prescriptions' AND column_name = 'rest_seconds';
SELECT policyname, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'workout_logs' AND cmd = 'DELETE';
SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'public.set_logs'::regclass AND tgname = 'set_logs_no_delete_finished';
```

* Order: apply the migration first, then deploy the app. The previous app keeps working on the new schema (its delete of a set of a finished workout is now refused and shows its generic message). The new app reads `rest_seconds`, so it needs the column
* Rollback: the app first. Then drop the trigger and `app.refuse_finished_set_delete()`, restore `workout_logs_delete` as `user_id = (SELECT auth.uid())`, drop the check and the column `rest_seconds`, and put back `app.fill_log_prescription()` with the body of 0033

## How a set is saved

* The form sends the exercise, the bar, the reps, the total weight with its unit and the effort. Nothing else counts, extra fields are ignored
* `setInputSchema` in `packages/shared` validates ranges: reps from 1 to 200, weight above 0 up to 2000, effort from 1 to 10 in half points, ids as UUIDs
* The server reads the weight of the bar from the database. A bar the person cannot see does not exist for them
* `buildSetRecord` turns the input into the row: total in kilograms with three decimals, bar weight snapshot, typed value and unit. A total lighter than the bar is rejected
* The row has no owner. Row level security derives it from the workout, and restrictive policies check that the exercise and the bar are visible to the person
* The number of the set is the largest number of that exercise in the workout plus one. Counting would repeat a number after a set in the middle is removed. The database also refuses a repeated number, and when two sets arrive at the same moment the loser looks again and tries once more
* The workout must be of the own person and still open, a set cannot be added to a finished one
* The database has its own limits, so they hold even if someone calls the API with their own token and skips the app: reps from 1 to 200, load from 0 to 2000 kg and never lighter than the bar, bar from 0 to 100 kg, effort from 1 to 10, typed value above zero, and bars heavier than zero up to 100 kg
* A weight so small that it rounds to zero kilograms is rejected

## Rules this code follows

* All access goes through supabase-js with the session of the person, see ADR 0007. There is no secret key and no direct database connection in the web app
* Writes confirm the person with `getUser()`, which asks Supabase
* Rows that come back are checked with zod, a change in a table shows up as an error and not as a wrong number
* A workout that belongs to someone else is simply not there, the address answers 404. Both screens ask for the own workouts explicitly: row level security also lets a coach with consent read the workouts of a client, and those must never show up in the personal list
* Errors tell apart wrong data, a rejected write and an unavailable service. A query that fails shows a page that says so and offers to try again, it never shows "not found" or "no sets", which would hide an outage and invite entering the same sets twice
* Tapping Start while a workout is still open resumes it instead of creating another
* Removing a set or finishing a workout says so when it did not work. Finishing goes through `public.finish_workout` and never overwrites the first end of a workout nor its first snapshot
* Sets are shown in the order they were done, with the exercises in the order they were first used
* The preview of the plates per side is not rounded, it shows what is stored

## Tests

* `packages/shared/src/workout.test.ts` covers the validation, the conversion and the day in a time zone
* `packages/db/src/workout-contract.test.ts` stores the exact rows the app builds and proves that someone else cannot add, read or remove them, and cannot use a private bar of another person
* `apps/web/src/app/actions/workouts.test.ts` covers the actions: invalid input, the bar weight coming from the database, a forged owner, pounds, outages, starting a planned workout (own session, forged id, resume, another open workout) and sets linked to a line (other workout, other exercise, other measure, seconds above 200, bodyweight)
* `apps/web/src/app/[locale]/app/log/log-pages.test.ts` covers the screen: the queries name the own person, prescribed against performed, free sets, a removed program and an outage
* `apps/web/src/lib/prescription.test.ts` covers the text of a line: range, measure, each side, load rule and the load rounded to plates
* `packages/shared/src/planned.test.ts` covers the comparison of sets against a line
* `packages/db/src/planned-log.test.ts` proves in PostgreSQL that a forged `workout_id` or `workout_exercise_id`, a line of another session, exercise or measure, and a coach logging on a client program are refused
* `packages/db/src/stable-comparison.test.ts` proves in PostgreSQL the stored rule (forged rule, edited or deleted line, update), the snapshot (values and rounding, the 1RM of the day, units, survives program edits), finishing (another person, a coach, anonymous visitors, no session, twice, rows written by hand), direct writes (forged numbers, a line of another session or person, after the end), who reads it, the ranges, the backfill and the audit queries
* `packages/db/src/finished-sets-and-rest.test.ts` proves migration 0034 in PostgreSQL with the real policies and roles: the rest copied from the line (zero, null, the top of the range) and frozen, no way to write it, a set of an open workout deleted and of a finished one refused (also for another person and anon), a PATCH of `workout_log_id` out of or into a finished log refused (own logs, real roles), the discard of an open log with its sets and copy, a finished log, another person's log, a coach and anon refused, account erasure and cascades still working, the journal and snapshot chain, and the grants of both trigger functions
* `apps/web/src/lib/finished-rest.test.ts` covers the screen: the saved rest in the Prescribed box in es and en, nothing for an old copy, and the message of a refused delete
* `packages/shared/src/snapshot.test.ts` covers the shape of a snapshot row, the saved load in the unit of the person, the comparison against it and which source the page uses

## Progress

* The history of each exercise, with records and charts, is in `docs/exercise-history.md`

## Known limits

* A workout cannot be reopened after it is finished, and there is no way to edit a set, only to remove and add it again
* The database does not stop a set from being added to a finished workout, only the app does. A trigger can enforce it if it becomes a problem. Deleting is different: since migration 0034 the database refuses to delete a set of a finished workout or a finished workout itself
* `workout_logs.ended_at` can still be set by a direct update, which skips the snapshot. That workout is read as an older one (live comparison with a note). Revoking the column and ending only through `finish_workout` is a decision for the owner, it also needs the older tests to change
* A free workout is still possible and stays allowed by the data model. Only a workout started from a program has a link
* The comparison is per set in order, there is no weekly view or trend yet, that belongs to the adaptation of phase 3
* A set counts as "met" for the reps only inside the range of the line, and for the load only within the tolerance above (half a plate step, capped at 2.5 percent of the prescribed load). The tolerance is a judgement call and the percentage and the 50 g floor are constants that can be tuned
* While a workout is open the prescription shown is the one in the program now, if the program changes during the workout the comparison moves. Once it is finished the saved snapshot is used. Workouts finished before migration 0016 have no snapshot and keep the live comparison with a note
* If a line or the program is deleted after a workout, its sets lose `workout_exercise_id` but keep `planned_line_id`, so the finished comparison still shows them. A set logged before migration 0016 whose line was already deleted has no copy and is listed as a free set
* The snapshot rounds a percent load with the unit of the person at the moment of the finish. Changing the unit later does not change the saved kilograms
* A coach with the training scope can read a finished log but not its snapshot, there is no coach screen for it yet
* The form starts from `reps_min` of the line. A line in a range of 5 to 8 starts at 5
* Migration 0014 is applied to gym-dev (2026-11-05), the audit queries below were the pre check
* Migration 0016 is not applied to gym-dev yet, it is applied from a clean main right before its PR is merged, run the audit queries first
* The exercise list is not searchable and is limited to 1000 rows, it is grouped by category and sorted by name
* The form shows one generic message for invalid data and does not point to the field, an accessibility gap tracked in issue 55
* The set form has no component test yet, issue 56
* The screens were not tried by a person in a browser yet, they are covered by tests and by probing the running server

## Follow up of the stable comparison

Issue #93, migration 0018. Only functions change (CREATE OR REPLACE), no table, with one grant change: `app.percent_load_kg` is revoked from PUBLIC and anon (it had the default PUBLIC execute in 0016), `authenticated` keeps EXECUTE so the triggers of a signed in person work.

* `app.set_log_snapshot` copies the rule and the side from the line only on INSERT or when `workout_exercise_id` really changes (IS DISTINCT FROM OLD). An update to the same link, or one that touches `load_rule` or `per_side`, keeps what is stored
* If the line is not visible to the caller, an UPDATE keeps the stored values instead of writing NULL. An INSERT of a link that cannot be read stores the rule as unknown, as before
* `public.finish_workout`: "could not be finished" is SQLSTATE 55006, 55000 stays "already finished". The previous app reads 55000 as done and any other code as a failure, so 55006 is a failure for it, which is right. Apply 0018 before the new app is deployed
* `app.percent_load_kg` is PARALLEL SAFE. It is not STRICT on purpose: a NULL unit still answers in kilograms in the 0016 body, STRICT would return NULL
* Rollback: CREATE OR REPLACE with the 0016 bodies, no data changes. Do not roll `finish_workout` back while the new app is deployed (it would read "could not be finished" as done, roll the app back first). Rolling `set_log_snapshot` back reintroduces the rewrite of the historical rule on any update. Migration 0018 is applied to gym-dev by the owner right before the PR is merged

## Bar selector (issue 195, ADR 0026)

* The set form and the max form ask what the number includes: "Total on the bar" or "Plates only", and the bar as buttons. A live line shows "Total = plates + bar"
* The form sends `weightMode` (total or plates, missing means total) with `barId`, the weight and the unit. The server reads the bar weight from the database and `resolveBarLoad` does the math
* In pounds the Olympic bar is 45 lb and the women bar 35 lb, stored as the exact kilograms of those values. Nothing stored is rewritten
* Plates only adds the bar in the unit typed and keeps the total typed next to the kilograms
