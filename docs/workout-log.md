# Workout log

## Resumen

* Una persona empieza un entrenamiento, anade series con ejercicio, repeticiones, peso total y esfuerzo, y lo termina
* El peso se guarda siempre en kilogramos como peso total con la barra incluida, junto al valor y la unidad que la persona escribio, asi 135 lb se ve como 135 lb y nunca como 135.01 lb
* La barra se elige de la lista, su peso lo lee la base de datos y nunca el navegador. La pantalla muestra los discos por lado

## Screens

* `/app/log` lists the last 20 workouts and starts a new one for today, in the time zone of the person
* `/app/log/[id]` shows the sets grouped by exercise, a form to add a set, a button to remove a set and a button to finish
* Weights are shown in the unit of the profile. A set typed in that same unit shows the exact value typed, in the other unit it is converted and rounded to plate friendly steps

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
* Removing a set or finishing a workout says so when it did not work. Finishing never overwrites the first end of a workout
* Sets are shown in the order they were done, with the exercises in the order they were first used
* The preview of the plates per side is not rounded, it shows what is stored

## Tests

* `packages/shared/src/workout.test.ts` covers the validation, the conversion and the day in a time zone
* `packages/db/src/workout-contract.test.ts` stores the exact rows the app builds and proves that someone else cannot add, read or remove them, and cannot use a private bar of another person
* `apps/web/src/app/actions/workouts.test.ts` covers the actions: invalid input, the bar weight coming from the database, a forged owner, pounds, outages

## Known limits

* A workout cannot be reopened after it is finished, and there is no way to edit a set, only to remove and add it again
* The database does not stop a set from being added to a finished workout, only the app does. A trigger can enforce it if it becomes a problem
* `workout_exercise_id` and `workout_logs.workout_id` can point to any row of the own program, the policies check ownership and not that the exercise matches. There is no leak, only a possible inconsistency, to be closed when logging against a planned session, issue 53
* There is no link to a planned workout of a program yet, the log is free, which the data model allows
* The exercise list is not searchable and is limited to 1000 rows, it is grouped by category and sorted by name
* The form shows one generic message for invalid data and does not point to the field, an accessibility gap tracked in issue 55
* The set form has no component test yet, issue 56
* The screens were not tried by a person in a browser yet, they are covered by tests and by probing the running server
