# Training programs

## Resumen

* Una persona crea un programa desde una plantilla o vacio y lo ve semana por semana, con la prescripcion de cada ejercicio
* Lo prescrito vive aqui y lo realizado en el registro de entrenamientos, nunca se mezclan
* Las cargas por porcentaje salen del 1RM actual de la persona y se muestran en su unidad, redondeadas a los discos

## Screens

* `/app/programs` lists the own programs, creates one and removes one
* `/app/programs/[id]` shows the phases, a link per week and the selected week: each session with its sections and lines
* A line reads like `4 sets of 5 · 75% of 1RM, 112.5 kg · rest 180 s`. Without a recorded max it shows only the percent and asks for the max. Effort lines show the target effort, bodyweight lines say so

## Activating a program and its start date (issue 128, ADR 0015)

### Resumen

* Una persona tiene un solo programa activo. En la pagina del programa elige la fecha de inicio (hoy por defecto, de 14 dias atras a 90 dias adelante) y lo activa. Si ya tenia otro activo, ese pasa a terminado y la pagina lo dice antes: "Esto termina el programa activo X"
* El panel de inicio sigue al programa activo y cuenta la semana desde su fecha de inicio. Con fecha futura dice "Empieza el..."
* "Terminar programa" pide confirmacion. Un programa terminado no se puede volver a activar
* El estado de cada programa se ve con icono y palabra (borrador, activo, terminado) en la lista y en el detalle

### Summary

* Migration 0026: the partial unique index `programs_one_active_per_user`, `public.activate_program(p_program, p_starts_on)` and `public.finish_program(p_program)`. Both functions are SECURITY INVOKER with an empty search path, no anon grant, no owner argument
* `activate_program` takes a lock per person, finishes the other active program (`ends_on` is the day before the new start, or today when the new start is later, never before its own start), sets `status = 'active'` and `starts_on`, clears `ends_on`, and returns the id of the program it finished, or null. It refuses a finished program (`program_finished`), a program that is not the caller's (`program_not_found`) and a date outside the window (`start_out_of_window`, 23514). Activating the active program again only moves its start date
* `finish_program` sets `status = 'finished'` and fills `ends_on` with today when empty (never before the start). Finishing twice changes nothing
* Today is the date in the time zone of the profile, UTC when it has none that works, in the database and in the app
* Actions: `activateProgramAction` and `finishProgramAction` in `apps/web/src/app/actions/programs.ts`. The form sends a program id and a day (`activateProgramInputSchema` in `packages/shared`), never an owner. Errors have es and en messages under `Programs.activation.errors`
* If two active programs already existed, the migration stops with a message and changes nothing, see the audit query in its header
* Tests: `packages/db/src/program-activation.test.ts` (index, functions, window edges and time zones, other people's programs, grants, export, erasure, `create_program`, the migration on existing data), `apps/web/src/app/actions/program-activation.test.ts`, `apps/web/src/components/program-activation.test.ts` and the dashboard tests in `apps/web/src/lib/dashboard-data.test.ts`

## How a program is created

* The form sends a name, an optional goal and a template. `programInputSchema` in `packages/shared` validates them, an unknown template or a long name is rejected
* `buildProgramPlan` in `packages/shared` returns the structure of the template in the language of the person. The templates are a generic four week, three session program with a deload in week 4 (`full_body_3`) and a two week one that exercises seconds, meters, per side and load rules (`conditioning_2`). They are starting points, not a prescription for a person
* The action looks up the exercises of the template in the public library by slug. If one is missing nothing is created
* The whole program is built by the database function `public.create_program(name, goal, plan)` in one transaction: either all of it exists or none of it. The plan carries the library id of every exercise
* The function runs as the person (SECURITY INVOKER), so row level security, the checks and the caps apply to every row. The owner is always the caller, the origin is always manual and the creator the same person. Nothing in the form or in the plan can change that
* An answer that never arrives leaves the question of whether the program exists, the list shows the truth, the person does not have to retry blindly

## Importing a routine from the app (issue 140, ADR 0016)

### Resumen

* En Rutinas, "Importar una rutina desde un archivo" abre `/app/programs/import`: se elige un archivo JSON o markdown (`.json`, `.md`, `.markdown`) o se pega su texto y se pulsa "Revisar el archivo"
* La vista previa muestra lo que se va a crear (semanas, sesiones, lineas, fases, una semana a la vez con las cargas calculadas desde el 1RM), los errores con su linea y los avisos, por ejemplo que falta el 1RM
* Los ejercicios que no estan en la biblioteca se listan para elegir uno o crearlo como ejercicio propio. Nada se adivina y no se puede guardar hasta responder todos
* "Guardar como borrador" crea el programa en una sola llamada a `create_program` con la sesion de la persona. Siempre es un borrador, luego se activa como cualquier otro
* La pantalla trae un texto de ejemplo para dar a Claude, con las reglas del formato y un ejemplo pequeno
* El ejemplo ficticio de 13 semanas esta en `docs/examples/routine-import.example.json` y, igual, en `docs/examples/routine-import.example.md`. Los archivos reales nunca van al repositorio
* El markdown (parte B, ADR 0018) se convierte al mismo modelo que el JSON. Una linea que no es un titulo, una clave, un ejercicio o una fila de tabla es un error con su linea. Las superseries (issue 146, ADR 0022, migracion 0032) se declaran con `* group: A | rounds: 3 | rest: 90 s` y cada ejercicio del grupo lleva `group: A`. Las pantallas lo muestran en la sesion, el registro por rondas, el detalle terminado y la vista previa

### Summary

* Reading: `parseRoutineText(text, locale)` in `packages/shared/src/program-import-parse.ts` checks the size (200 KB in bytes), the nesting depth (14), a `__proto__` key and the strict schema `programImportSchema`, and answers with up to 30 problems, each with the line of the file, the place of the value and a message in es or en. The browser runs it, so the text leaves the device only when the person confirms. The server runs it again
* Markdown: a text that does not start with `{` (or `[`) is read by `readRoutineMarkdown` (`program-import-markdown.ts`) into the same plain object as the JSON, and the same schema validates it; its problems carry the markdown line. The format, the limits and the note on supersets are in `docs/adr/0018-markdown-routine-format.md`
* Matching: `exerciseRefs`, `matchExercises` and `resolveExercises` (`program-import-match.ts`). Slug first, then name ignoring case and accents in either language, own exercise over public. Unknown names come with up to three suggestions that are never selected for the person. A decision is `use` (an exercise the person can see) or `create`
* Preview: `buildImportPreview` (`program-import-preview.ts`) and `analyzeImport` (`apps/web/src/lib/import-analysis.ts`). A line of the preview is a stored line (`previewLineRow`) read by the same `prescriptionText` as the program page
* Saving: `importProgramAction` (`apps/web/src/app/actions/program-import.ts`) reads the library with the session, calls `prepareImport` (`program-import-prepare.ts`) and then `create_program`. Errors: `invalid_file`, `unresolved`, `too_large`, `conflict` (a slug taken at the same time), `limit_reached`, `value_out_of_range`, `save_failed`, `unavailable`
* Migration 0027 (additive): `program_weeks.label`, `workout_exercises.prescription_text`, `unit_text`, `equipment`, `bar_kg`, and `create_program` reads them plus `run_km`, `notes` and `new_exercises` (private exercises created in the same transaction). Same signature and grants, plan limit 600000 bytes. The previous app keeps working, see the header of the migration

### The format (version 1, additions of issue 140 are optional)

* Top level: `version`, `name`, `goal`, `weeks`, `phases`, `weekLabels`, `weekNotes`, `weekRunKm`, `coreLevels`, `sessions`, `progressions`. Lists with one entry per week must have exactly `weeks` entries
* `sessions[]`: `weekday` (1 Monday to 7 Sunday, one session per weekday), `title`, `kind` (`gym`, `run`, `rest`, `mobility`), optional `weeks` (the weeks it applies to), `sections[]`
* `sections[]` (the titled blocks): `label`, `kind`, optional `durationMinutes` and `weeks`, `exercises[]`
* A timed or distance exercise should state `measure` in the file. If `measure` or `loadRule` is missing, the matched library exercise supplies its default (ADR 0028), then reps and total. A plank with `reps: 300` and no `measure` is refused by the reps ceiling (200), so write `measure: seconds`. The preview notes every line whose measure or load rule came from the exercise
* `exercises[]`: `exercise` (slug) or `name`, `loadType` (`percent_1rm`, `fixed_kg`, `bodyweight`, `rpe`; `bodyweight` by default), `measure`, `perSide`, `loadRule`, `unit`, `cue`, `equipment`, `barKg`, and exactly one of `fixed` (one step for every week) or `progression` (the name of a table)
* Groups of exercises done back to back (issue 146, ADR 0022, optional): a block may have `groups[]` (`label` one capital letter, `rounds` 1 to 100, optional `restSeconds`, the one rest after each round, at most 15 per block) and a line may say `group: "A"`. A group has 2 to 10 lines that are one after another, the number (A1, A2) is their order, the sets of a line are the rounds (or a free text line), and a line in a group has no rest of its own. The label biserie, triserie or circuit is derived from the number of lines and never stored. In markdown: `* group: A | rounds: 3 | rest: 90 s`, then the exercises with `| group: A`
* A step: `sets` and `reps` (a number or `[min, max]`) together, or `text` for what is not sets and reps, plus `percent1rm`, `fixedKg`, `rpe` and `restSeconds`. On a bodyweight exercise `fixedKg` is the load added to the body
* Loads of lifts that depend on the 1RM are a percent, never kilograms. The format has no field for a 1RM or a body weight
* Never in the repository: the real routine of a person, their 1RM and any health data. The tests use the made up fixture

### Groups of exercises (issue 146, ADR 0022, migration 0032)

* Resumen: una biserie, triserie o circuito es un grupo de lineas de un bloque. Cuatro columnas opcionales en `workout_exercises` (`group_label`, `group_position`, `group_rounds`, `group_rest_seconds`), las mismas en `workout_log_prescriptions`, CHECK por fila y un trigger diferido que revisa al hacer commit las reglas entre lineas. `create_program` lee los cuatro campos y devuelve errores con el prefijo `invalid_group:` o `limit_reached:`. Las lineas de un grupo se escriben en una sola sentencia o transaccion. Las pantallas muestran el grupo (ADR 0022, fase 2)
* Summary: the database rules, the error prefixes and the options that were rejected are in `docs/adr/0022-exercise-groups-supersets.md`. Tests: `packages/db/src/exercise-groups.test.ts` (migration on existing data, every CHECK and the trigger, the copy at finish, `create_program`, policies, export), `packages/db/src/exercise-groups-import.test.ts` (from the file to the database) and `packages/shared/src/exercise-groups.test.ts` (JSON, markdown, errors with lines, hostile input)
* Screens (phase 2): `GroupCard` and `PositionTag` (`apps/web/src/components/group-card.tsx`) draw a group with its name, letter, rounds and rest and its exercises numbered A1, A2, in the session page, the finished detail, the open workout and the import preview. The program page adds the number of groups to the summary of a block. The open workout logs by rounds with `planRounds` (`packages/shared/src/program-group-rounds.ts`). Tests: `apps/web/src/components/programs/session-groups.test.ts`, `apps/web/src/lib/finished-groups.test.ts`, `apps/web/src/app/[locale]/app/log/log-groups.test.ts`, `packages/shared/src/program-group-rounds.test.ts` and the preview tests in `program-import.test.ts`

### Tests

* `packages/shared/src/routine-import.test.ts` (schema, limits, hostile input, expansion, matching, preview, payload), `packages/db/src/routine-import.test.ts` (the real function and policies: draft, owner, other people untouched, atomic, free text, new private exercises, a full import of the fixture, the migration on existing data), `apps/web/src/app/actions/program-import.test.ts`, `apps/web/src/components/program-import.test.ts` (es and en, escaped text), `apps/web/src/lib/import-analysis.test.ts`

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
* `importProgram(db, file)` validates, looks up the exercises of the library visible to the person (an unknown one stops everything; when a private slug equals a public one, the own exercise of the person always wins), checks the 600000 byte limit (200000 before migration 0027) of the plan (counted in bytes as an early estimate, the database check is the authoritative one) and calls `create_program`. The connection must act as the owner: the function uses the signed in person, so the owner, the origin and row level security are not decided by the file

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

### Resumen

* Tope por nivel: 20 programas por persona, 60 semanas y 60 fases por programa, 14 sesiones por semana, 12 secciones por sesion y 30 lineas por seccion. Tope total: 3000 lineas por programa (migracion 0021)
* Los 20 programas cuentan todos los que la persona posee, sean manuales o hechos por un entrenador. Es lo mas seguro para la base. El costo: un entrenador con consentimiento puede llenar los 20 lugares de un cliente, que los libera borrando programas
* Un tope alcanzado y un valor fuera de rango dan el mismo codigo 23514, pero el mensaje de un tope empieza con `limit_reached:`. La app muestra "limite alcanzado" o "valor fuera de rango" segun eso
* El padre de una fila no cambia (se rechaza el UPDATE de la llave foranea), asi un tope no se salta moviendo filas

### Ranges and text

* Ranges on every line: percent above 0 and up to 120, sets 1 to 100, reps 1 to 200 with the minimum not above the maximum (3600 seconds or 2000 meters for those measures), effort 1 to 10, rest up to 7200 seconds, weekday 1 to 7
* Text keeps the limits of ADR 0009

### Summary

* Per level: 20 programs per person, 60 weeks and 60 phases per program, 14 sessions per week, 12 sections per session, 30 lines per section. Total: 3000 lines per program (migration 0021). The check runs under an advisory lock taken before the count, so two requests at once cannot both pass
* Why these numbers: the weeks cap is the ceiling of `week_number`, and a phase covers at least one week, so 60 phases is the most a program can use (the importer already requires phases to cover the weeks without overlap). The per level caps alone allow 302400 lines in one program, which is not a program. 3000 is 60 weeks x 5 sessions x 10 lines, above any plan `create_program` can build (the 200000 byte limit stops near 1500 lines), so only direct writes feel it. Raising any of them needs a migration
* The cap of 20 programs counts every program of the person (`user_id`), whatever the origin. Counting only manual ones would let a script or a coach create unlimited rows. A program a coach wrote for a client takes one of the client's 20 slots, the client frees it by deleting it. Revisit before the coach role opens if this becomes a problem (for example a separate, larger cap for coach origin)
* A reached cap raises 23514 with a message that starts with `limit_reached:` (`limit_reached: too many rows in <table>`, `limit_reached: too many lines in the program`, `limit_reached: plan too large`). A value outside its range is a plain CHECK violation, also 23514 and without that prefix, and a plan that is not a json object says `invalid plan`. `failure()` in `apps/web/src/app/actions/programs.ts` maps them to `limit_reached` and `value_out_of_range`; an empty code or a 5xx is `unavailable`, any other code is `save_failed`. The code stays 23514 on purpose: the app deployed before migration 0021 maps every 23514 to "limit reached", so it keeps working
* Cap triggers fire on INSERT. A BEFORE UPDATE OF trigger on the five foreign keys (`program_id` on phases and weeks, `program_week_id`, `workout_id`, `section_id`) refuses any change of parent with 42501. Chosen over removing the columns from the UPDATE grants because the child tables grant UPDATE on every column (a revoke and a column list per table, kept in step with every new column), and because moving a week or a section also moves all its lines, which checking only the target level would not catch. No screen or function moves rows today
* Lock order: a line takes the lock of the lines of its program first and the lock of its section second, always in that order, so two transactions on the same program cannot deadlock (40P01). Looking the program up before locking is safe because a row can no longer change parent. The other levels take one lock each
* Known weak spot, accepted: the cap trigger is SECURITY DEFINER, so a signed in person who inserts a line with the id of a section that is not theirs gets 23514 if that section is full and 42501 otherwise, a weak oracle on whether a random uuid is a full section. It needs a guessed uuid and leaks nothing else. It is the pattern of migration 0011
* Rollback: roll back the app together with the migration. The new app against a schema without 0021 would show "value out of range" for a reached cap, because the old messages have no `limit_reached:` prefix
* The json of a plan is limited to 600000 bytes (200000 before migration 0027) by `pg_column_size`, measured on the value as it arrives (a plan of repeated characters is not smaller for the check)

### What the tests cannot prove

* `packages/db/src/program-caps-followup.test.ts` runs on pglite, a single connection: two transactions cannot overlap. It proves that each insert takes the transaction level advisory locks (section and program total) and releases them at the end, that the function takes each lock before its count, and that in the function source the lock of the program lines comes before the lock of the section. It cannot prove that a second writer waits for the first, nor the real order of acquisition at run time (`pg_locks` does not record it) nor the absence of a deadlock
* Manual deadlock check, two SQL sessions on one program with two sections S1 and S2: session A inserts a line in S1, session B inserts a line in S2, then A inserts in S2 and B in S1, without committing. One waits for the other, neither may fail with 40P01
* Manual check on a real database, two SQL sessions on a section with 29 lines: in both run `BEGIN; SELECT set_config('request.jwt.claim.sub', '<user id>', true); SET LOCAL ROLE authenticated; INSERT INTO public.workout_exercises (section_id, exercise_id, position) VALUES ('<section>', '<exercise>', 30);` and do not commit the first. The second must wait; after `COMMIT` of the first it must fail with `limit_reached: too many rows in workout_exercises`

### Calling create_program through PostgREST (manual procedure)

* No agent can reach a real database, so the call through the Data API is checked by hand after the migrations are applied. The same test file pins what PostgREST needs: one function `public.create_program(p_name text, p_goal text, p_plan jsonb)` returning uuid, VOLATILE, SECURITY INVOKER, empty search path, EXECUTE for `authenticated` and none for `anon` or PUBLIC, callable with named arguments
* Procedure on gym-dev with a test account, never with data of a real person. Sign in to get an access token, then
  1. `curl -s -X POST "$SUPABASE_URL/rest/v1/rpc/create_program" -H "apikey: $ANON_KEY" -H "Authorization: Bearer $ACCESS_TOKEN" -H "Content-Type: application/json" -d '{"p_name":"check","p_goal":null,"p_plan":{"phases":[],"weeks":[]}}'` answers 200 with a uuid
  2. The same call with the anon key as `Authorization` answers 401 or 403, never a uuid
  3. A plan with a `padding` text above 600000 bytes answers 400 with `code` 23514 and a message that starts with `limit_reached:`
  4. A plan with a line of `target_rpe` 11 answers 400 with `code` 23514 and a message about a check constraint. Use the id of any public exercise of the library as `<EXERCISE_ID>` (`GET /rest/v1/exercises?is_public=eq.true&select=id,slug&limit=1`):
     `{"p_name":"check","p_goal":null,"p_plan":{"phases":[{"name":"Block","kind":"strength","first_week":1,"last_week":1}],"weeks":[{"week_number":1,"phase_index":0,"workouts":[{"weekday":1,"title":"Day 1","kind":"gym","sections":[{"position":1,"label":"Main","kind":"strength","duration_minutes":40,"exercises":[{"exercise_id":"<EXERCISE_ID>","position":1,"sets":3,"reps_min":5,"reps_max":5,"load_type":"rpe","target_rpe":11}]}]}]}]}}`
  5. If the function is not found (404, PGRST202) reload the schema cache with `NOTIFY pgrst, 'reload schema';`
  6. Delete the test program afterwards from the app

### Migration 0021

* Phases cap, total lines cap, immutable parents, `limit_reached:` message, plan too large message. Additive, no table changes. The header of the file has the audit queries and the rollback
* Applied to gym-dev by the owner right before the PR is merged and deployed. gym-dev has no programs and the caps only matter for new rows. The previous app keeps working on the new schema: same function signature, same plans, a cap answers 23514 as before and it never changes the parent of a row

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
