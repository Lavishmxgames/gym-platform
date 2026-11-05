# Training programs

## Resumen

* Una persona crea un programa desde una plantilla o vacio y lo ve semana por semana, con la prescripcion de cada ejercicio
* Lo prescrito vive aqui y lo realizado en el registro de entrenamientos, nunca se mezclan
* Las cargas por porcentaje salen del 1RM actual de la persona y se muestran en su unidad, redondeadas a los discos

## Screens

* `/app/programs` lists the own programs, creates one and removes one
* `/app/programs/[id]` shows the phases, a link per week and the selected week: each session with its sections and lines
* A line reads like `4 sets of 5 · 75% of 1RM, 112.5 kg · rest 180 s`. Without a recorded max it shows only the percent and asks for the max. Effort lines show the target effort, bodyweight lines say so

## How a program is created

* The form sends a name, an optional goal and a template. `programInputSchema` in `packages/shared` validates them, an unknown template or a long name is rejected
* `buildProgramPlan` in `packages/shared` returns the structure of the template in the language of the person. The templates are a generic four week, three session program with a deload in week 4 (`full_body_3`) and a two week one that exercises seconds, meters, per side and load rules (`conditioning_2`). They are starting points, not a prescription for a person
* The action looks up the exercises of the template in the public library by slug. If one is missing nothing is created
* The whole program is built by the database function `public.create_program(name, goal, plan)` in one transaction: either all of it exists or none of it. The plan carries the library id of every exercise
* The function runs as the person (SECURITY INVOKER), so row level security, the checks and the caps apply to every row. The owner is always the caller, the origin is always manual and the creator the same person. Nothing in the form or in the plan can change that
* An answer that never arrives leaves the question of whether the program exists, the list shows the truth, the person does not have to retry blindly

## Importing a program from a file

### Resumen

* Un archivo JSON describe un programa de varias semanas: la estructura de cada sesion se escribe una vez y la progresion es una tabla con una fila por semana
* El importador valida el archivo con zod, lo expande a fases, semanas, sesiones, secciones y prescripciones, y lo carga con `create_program` en la cuenta de quien lo ejecuta
* La carga queda como porcentaje del 1RM, nunca se calcula un peso en kilos al importar
* El repositorio solo lleva el formato, el importador y un ejemplo ficticio. Los archivos reales viven en `programs-private/`, ignorada por git

### Summary

* The format is `programImportSchema` in `packages/shared/src/program-import.ts`, strict (unknown keys are refused) and versioned (`version: 1`)
* `weeks` is the length of the program (1 to 60, the example has 13). `phases` is optional, and when present it covers every week in order with no gap or overlap
* `sessions` is one list of sessions (weekday 1 to 7, one session per weekday), each with sections and exercises. The exercise is a slug of the library, a `loadType`, and optionally `measure` (reps, seconds, meters), `perSide` and `loadRule`
* `progressions` holds the tables (names without spaces at the edges). Each exercise names one with `progression`. A table has one step per week: `sets`, `reps` (a number or `[min, max]`), the load for its type (`percent1rm`, `fixedKg` or `rpe`) and optional `restSeconds`. A `null` step means the exercise is not done that week
* `coreLevels` (1 to 10) and `weekNotes` have one entry per week and are optional
* The values follow the database ranges and caps (percent above 0 up to 120, sets 1 to 100, reps up to 200, 3600 seconds or 2000 meters, 14 sessions per week, 12 sections per session, 30 lines per section), so a file that passes the schema does not hit a cap by surprise
* `expandProgramImport(file)` returns the plan that `programPlanPayload` turns into the payload of `create_program`
* `importProgram(db, file)` validates, looks up the exercises of the library visible to the person (an unknown one stops everything; when a private slug equals a public one, the own exercise of the person always wins), checks the 200000 byte limit of the plan (counted in bytes as an early estimate, the database check is the authoritative one) and calls `create_program`. The connection must act as the owner: the function uses the signed in person, so the owner, the origin and row level security are not decided by the file

### Where personal data lives

* Weights, 1RM, body weight and the real plan of a person go only in a local file inside `programs-private/`, which `.gitignore` excludes. The format has no field for a body weight or a 1RM, and `docs/examples/program-import.example.json` is fictional
* Never commit a real file, never paste its numbers in an issue, a PR or a log. The test `program-import.test.ts` fails if the ignore entry disappears
* The load is stored as a percent. The kilograms come from the one rep max that the person records in the app, as for any other program

### Migration 0013

* `create_program` reads the optional keys `measure`, `per_side` and `load_rule` on each line and `core_level` on each week. Without them the column defaults apply, so the plans the app sends today build the same. Same signature and grants, still SECURITY INVOKER
* Applied to gym-dev on 2026-11-05. Rollback: create the function again with the body of migration 0011

### Using it

```ts
// db is a connection that already acts as the owner (request.jwt.claims with its id, role authenticated)
const result = await importProgram(db, JSON.parse(readFileSync("programs-private/my-plan.json", "utf8")));
```

* Tests: `packages/shared/src/program-import.test.ts` (schema, expansion, example) and `packages/db/src/program-import.test.ts` (real function on PostgreSQL: owner, measures, caps, all or nothing, other people's exercises)

## Measures, sides, load rules and core level in the app (issue 74)

### Resumen

* Un plank de 60 s, un sprint de 6x40 m, un paseo del granjero con la carga sumada o una sentadilla dividida por lado se crean, se guardan y se muestran con su unidad y su texto en espanol e ingles
* El plan se valida con zod antes de llamar a `create_program`, con los mismos techos que la base de datos: 200 repeticiones, 3600 segundos, 2000 metros
* No hace falta una migracion, la funcion ya acepta las claves desde la 0013

### Summary

* `PlannedExercise` has optional `measure`, `perSide` and `loadRule`, `PlannedWeek` has optional `coreLevel`. `programPlanPayload` sends them as `measure`, `per_side`, `load_rule` and `core_level`
* `programPlanSchema` and `plannedExerciseSchema` (`packages/shared/src/program.ts`) check the plan before it is sent: sets 1 to 100, the amount up to the ceiling of its measure (`MEASURE_CEILING`: 200 reps, 3600 seconds, 2000 meters), the minimum not above the maximum, effort 1 to 10, rest up to 7200, core level 1 to 10. `programPlanPayload` throws with the path of the first problem and builds the payload from the parsed data. It also checks that a phase does not end before it starts and that a week points to an existing phase. The action maps that throw to `save_failed`, not to an outage. The importer and the action both go through it
* The owner never comes from the plan or the form, only from the session, as before
* Template `conditioning_2`: two weeks, two sessions a week, with 30 m sprints (meters, RPE 7), a plank and a side plank (seconds, the last one per side), a farmer walk (meters, total load) and a Bulgarian split squat (per side, `per_dumbbell`), plus a core level per week. Sprints and carries carry a low effort cue (RPE 7) and week 2 adds at most one set. It is effort based with no weights, a neutral starting point and not a prescription
* The program screen reads `core_level` and shows `Core level 4 of 10` under the notes of the week. A line shows `3 sets of 60 s`, `6 sets of 40 m`, `3 sets of 8-10 each side` and the load rule in brackets, for example `(both dumbbells added)`, in es and en
* Tests: `packages/shared/src/program-measures.test.ts`, `apps/web/src/lib/prescription-wording.test.ts` (real es and en messages), the action and page tests, and `packages/db/src/program-contract.test.ts` (the template built through `create_program` on PostgreSQL)

## Starting a workout from a session

* Each gym session with lines on `/app/programs/[id]` has a button "Start this workout". It calls `startPlannedWorkoutAction`, see `docs/workout-log.md`
* A line shows its measure (`30 s`, `20 m`), `each side` when it is per side, and how the load is read when it is not the plain total, for example `24 kg (per dumbbell)`
* On failure the person comes back to the program with a message

## Rules this code follows

* Queries that start from a program name the owner (`user_id`): a coach with consent can read the programs of a client, and those must not be listed as the coach's own. Queries below a program use its already checked id and row level security
* The detail page asks for the program first, someone else's id gives 404 and nothing else is read
* Removing a program asks for confirmation, it deletes the prescription and the logged workouts keep existing but lose the link to it
* A failed query shows an error page and never an empty list, which would invite creating the program twice
* Access is decided by the database, see ADR 0007

## Limits in the database

* At most 20 programs per person, 60 weeks per program, 14 sessions per week, 12 sections per session and 30 lines per section. The check runs under a lock, so two requests at once cannot both pass. The error code is 23514, the app shows it as "limit reached"
* Ranges on every line: percent above 0 and up to 120, sets 1 to 100, reps 1 to 200 with the minimum not above the maximum, effort 1 to 10, rest up to 7200 seconds, weekday 1 to 7
* Text keeps the limits of ADR 0009

## Tests

* `packages/shared/src/program.test.ts` covers the template and the load calculation
* `apps/web/src/app/actions/programs.test.ts` covers the action: invalid input, forged owner, the plan sent to the function, limits, outages and a call that throws
* `apps/web/src/app/[locale]/app/programs/programs-pages.test.ts` covers the pages: the owner in every query, 404 for someone else's program, an error and not an empty list, a stored percent that cannot become a load
* `packages/db/src/program-contract.test.ts` and `program-limits.test.ts` build the template with the real function on PostgreSQL and prove that others cannot read, extend, change or create in the name of the owner, that a wrong line leaves nothing behind, and the caps and ranges

## Known limits

* A program cannot be edited yet, only created and removed. Editing and activating a program come later
* The template has one list of exercises and no choice of days, level or equipment
* A percent line shows its weight with the current max of the exercise, not the max of the day the program was made
* The template text is stored in the language of the moment it was created and stays fixed if the person changes language
* Not covered by tests on a running app: the pages read from Supabase, they need a real session to be checked by eye
* Migrations 0010 to 0015 are applied to gym-dev (2026-11-05, 16 migrations in total, row level security verified)
* Migration 0016 is not applied to gym-dev yet, it is applied from a clean main right before its PR is merged
* There is no command line yet to run the importer, it is a function. Recording the 1RM from the file is not done, the person enters it in the app
