# ADR 0016: Canonical JSON format to import a routine, saved as a draft after a preview

Español: [0016-canonical-routine-import-format.es.md](0016-canonical-routine-import-format.es.md)

* Status: accepted, merged on 2026-11-08 (PR #141)
* Date: 2026-11-08

## Resumen

* Una rutina se importa desde un archivo JSON con un formato canonico, validado con zod en `packages/shared`. Es la parte A del issue 140. El lector de markdown (parte B) y el PDF (parte C) llegaran despues y convertiran al mismo modelo
* Se amplia el formato version 1 que ya existia (`program-import`) solo con campos opcionales: todo archivo que era valido sigue siendo valido
* La pantalla Rutinas muestra una vista previa de lo que se va a crear, con errores por linea y avisos (por ejemplo falta el 1RM), y no guarda nada hasta que la persona confirma. Siempre entra como borrador
* Los ejercicios se cruzan con el catalogo por nombre o slug. Los que no existen se listan para elegir uno o crearlo como ejercicio propio. Nunca se inventan en silencio
* Una migracion aditiva (0027) agrega cinco columnas de texto y extiende `create_program` sin cambiar su firma. La app anterior sigue funcionando
* El archivo se lee en el navegador, solo como datos. El servidor lo vuelve a leer y valida al confirmar, y escribe con la sesion de la persona y las politicas RLS que ya existen

## Context

* Issue 140, decisions of the owner in the comments: JSON canonical first, markdown as a comfortable way to write it later, PDF in a second version, coach import out of the first version, and the real use case of the first user first: a long block with percentages of the 1RM by week, days with blocks of exercises, runs and notes by week
* The repository already had `programImportSchema` (version 1, ADR none, `docs/programs.md`): a script oriented format with exercises by library slug and one progression table per exercise, expanded into `create_program`. It had no catalog matching by name, no free text prescriptions, no cues, units, equipment or week labels, and no screen
* Prescribed data stays apart from performed data: the import only writes the prescription tables (`program_*`, `workouts`, `workout_*`). Nothing touches `workout_logs` or `set_logs`
* The shape the format has to hold, in general terms (the real routine is personal data and stays out of the repository): weeks with a number, a phase, a label and a note, each with sets x reps and a percent of the 1RM for the main lifts; a few weekly values such as a load, running kilometers and a core level; days made of titled blocks, with exercises that carry a prescription, a unit text, a coaching cue and the equipment. Some lines are not barbell work (a bike, a run, mobility) and need free text. The weight of a lift may be the total with the bar, plates only, a reading of a machine or a load added to the body

## Options

* A. One new format next to the old one
* B. Extend the existing version 1 with optional fields, keep the progression tables, and add what is missing to the model
* C. A format that is only text lines per exercise, parsed with rules

## Decision

* Option B. Two formats for the same thing would double the tests and confuse the person. The progression table is exactly the shape of "percent by week", so it stays. A line may now use `fixed` (one step for every week) instead of a table, which keeps a 13 week file short
* The file is text, JSON only. It is parsed with `JSON.parse` after three cheap checks (size, nesting depth, no `__proto__` key) and validated with a strict zod schema. Nothing from the file is evaluated, executed, fetched or used as a code, a path or a query. Every string is data and the screens render it as escaped text through React
* Hard limits: 200 KB of file (counted in bytes before parsing), 14 levels of nesting, 60 weeks, 60 phases, 14 sessions per week, 12 blocks per session, 30 lines per block, 3000 lines per program after the weeks are expanded (the database cap), 200 new exercises per import, strings from 60 to 1000 characters by field, numbers in the ranges of the database. Strings refuse NUL and other control characters, line separators and the bidirectional controls that hide what a line says (only tab and line breaks are allowed)

### How the format maps onto the model

| In the file | In the database | Change |
| --- | --- | --- |
| `name`, `goal` | `programs.name`, `programs.goal` | none |
| `phases` (name, kind, weeks) | `program_phases` | none |
| week number, phase | `program_weeks.week_number`, `phase_id` | none |
| `weekNotes` | `program_weeks.notes` | none |
| `coreLevels` | `program_weeks.core_level` | none |
| `weekRunKm` | `program_weeks.target_run_km` | none, the column existed and nobody filled it |
| `weekLabels` (the date label) | `program_weeks.label` | new column, 60 characters |
| `sessions` (weekday, title, kind) | `workouts` | none. `weeks` filters the weeks a day applies to |
| blocks (title, kind, minutes) | `workout_sections.label`, `kind`, `duration_minutes` | none. `weeks` filters the weeks a block applies to |
| exercise by name or slug | `workout_exercises.exercise_id` | none, see "Exercises" |
| sets x reps, a number or a range | `sets`, `reps_min`, `reps_max`, `measure` | none |
| percent by week | `load_type = percent_1rm`, `percent_1rm` | none, never kilograms |
| sled, carries, added load | `load_type = fixed_kg`, `fixed_kg`, `load_rule` (`sled`, `combined`, `added_to_bodyweight`) | none |
| effort | `load_type = rpe`, `target_rpe` | none |
| `cue` | `workout_exercises.notes` (500 characters) | none, the column existed and `create_program` now fills it |
| free text prescription ("10 min", "5 km easy") | `workout_exercises.prescription_text` | new column, 120 characters, `sets` and `reps` stay null |
| `unit` ("per leg", "rest 2-3 min") | `workout_exercises.unit_text` | new column, 120 characters |
| `equipment` | `workout_exercises.equipment` | new column, 80 characters |
| `barKg` | `workout_exercises.bar_kg` | new column, above 0 and up to 100 |

* Equipment and the bar. The load of a lift is the total weight with the bar, which is what `load_rule = total` and `fixed_kg` ("total, bar included") already meant. The file may say the equipment as written and the weight of the bar (`barKg`: 20 for an olympic bar, usually 25 to 30 for a hex bar, configurable per line). `barKg` is only stored and shown ("bar 27.5 kg, the load is the total with the bar"), it never changes a computed load, so a wrong bar weight cannot make a prescription heavier. It is only allowed with `loadRule: total`. Plate math per side can use it later
* Bodyweight with an optional added load. The line is `loadType: bodyweight`. In the weeks where the step has `fixedKg` above 0 it is stored as `load_type = fixed_kg` with `load_rule = added_to_bodyweight`, which the program page already shows as "5 kg (added to body weight)". In the other weeks it stays bodyweight
* No invented values. A rest that the file does not give stays empty (the old expansion filled 60 seconds, which was a prescription nobody wrote). A step with only a text has no sets, reps or rest
* Free text prescriptions. Runs, sprints and mobility are lines with a `text` step. The program page and the log show the text in place of "sets of reps". Starting a workout from a session with such lines works, because `sets`, `reps_min` and `reps_max` were already nullable. They have nothing to be compared with, and the preview says how many lines are like that
* Exercises. A line gives `exercise` (a slug of the library) or `name`. A slug matches by slug. A name matches when it is the same name ignoring case and accents as the name of a visible exercise in either language, or its slug written with spaces. If the own exercise of the person and a public one answer to the same name, the own one wins. Anything else is "unknown": the preview lists it, suggests up to three library exercises that share words (the person has to choose one, nothing is pre selected) and offers "create as my own exercise". The save is disabled while any has no answer. There is also one button to create all that are missing, an explicit choice. `workout_exercises.exercise_id` stays NOT NULL: making it nullable would break the previous app on any program with a text only line
* Slug rule. The database allows a private slug equal to a public one (unique per owner, and unique among public exercises). The importer never makes one, because it avoids every slug the person can see, and when one exists the own exercise wins on lookup. The tests state and check this rule. A line with neither `exercise_id` nor a known `new_exercise_key` is now `invalid plan` (23514), where the old function gave a NOT NULL violation (23502)
* The library read is ordered by slug and limited to 1000 rows. If it reaches the limit the import is turned off with an explicit message, because an exercise that exists could look new
* A step may have sets and reps and also a text ("heavy single at the end"). Both are stored and shown, the text after the sets
* `barKg` is refused on a bodyweight line, and a name without letters or numbers is refused. Invisible characters (zero width, direction marks, word joiner, lone surrogates) are refused in text and removed from what is shown in a message
* Created exercises are private (`is_public = false`, `created_by` the caller), with the name of the file in both languages, a slug made from the name that no visible exercise has, and a category taken from the first block that uses it. They are made inside `create_program`, in the same transaction as the program, so a failure leaves neither
* Block kinds. The database enum `section_kind` has no "conditioning" value, so a run block uses `sprint` or `mobility`. Adding a value is additive but is left for a later change, see open questions
* Origin. The program is created with `origin = manual` and `status = draft` by `create_program`, as today. The enum has `ai`, but a file the person pastes is their own action and a coach import is out of scope, so no new origin yet

### Writing

* One path only: the server action `importProgramAction` calls `create_program(p_name, p_goal, p_plan)` with the session of the person. It is `SECURITY INVOKER` with an empty search path, `EXECUTE` for `authenticated` and none for `PUBLIC` or `anon`, so `function-grants.test.ts` keeps covering it. The owner, the status and the origin are not parameters and no key of the plan can change them. Every row goes through the policies of RLS and the cap triggers
* The server never trusts the screen. It reads the library with the session of the person, parses the file again, and applies the decisions again: an answer that points to an exercise the person cannot see is "unresolved". The decisions are a zod validated record and keys such as `__proto__` are ignored
* Atomic: either the whole block and its new exercises exist or none of it. A failed insert (a value out of range, a duplicate slug, a cap) rolls back the transaction. Errors map to es and en messages, a reached cap is told apart from a value out of range by the `limit_reached:` prefix as before
* Migration 0027 raises the plan limit of `create_program` from 200000 to 600000 bytes. A realistic 13 week block is about 900 lines and the plan repeats each line in each week, so it does not fit in 200000. The caps by level and the 3000 lines per program stay and are what protects the database. It is measured on a synthetic 13 week block in `routine-import.test.ts`

### What the preview shows

* Name, goal, number of weeks, sessions and lines, the phases, and a week by week view with the sessions, blocks and lines exactly as the program page will show them (same functions), with the loads computed from the recorded 1RM of the person. Warnings: no recorded 1RM for the exercises that use a percent, lines that are text only, exercises that will be created, a load above 100 percent, weeks without sessions. Errors come with the line of the file and the place of the value, in Spanish or English
* The example prompt on the screen gives Claude, or another assistant, the rules of the format and a small valid example, in the language of the person. A test keeps the example valid

## Consequences

* Easier: the first user can bring a long block with the progressions of the week, and the same format is the target of the markdown reader and later of the PDF
* Easier: the old script path (`importProgram`) keeps working for slug only files
* Harder: the format has many optional fields. The prompt and the errors in two languages are the answer to that
* Harder: a free text line has no sets to log against. That is how such routines are usually written, and it can be revisited
* Risk, accepted: a person can create up to 200 private exercises per import and 20 programs. Private exercises have no cap per person in the database today. A cap per person is a later issue
* Not covered by tests: the browser file picker and the clipboard, which need a real browser, and the time of the call on a real Supabase project (statement timeout). The 900 line block runs in a few seconds on PGlite. Rehearse on gym-QAE with the fixture before applying to gym-dev

## Rollback

* See the header of migration 0027. Restore the body of `create_program` of migration 0021 and drop the five columns. Roll the app back first
