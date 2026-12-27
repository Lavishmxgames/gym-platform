Español: [programs.es.md](programs.es.md)

# Training programs

A program is a plan of weeks, sessions and exercise lines. The interface calls it a routine.

## What a person can do

* Create a program from a template or empty
* Import a program from a JSON or markdown file, see [Import from a file](#import-from-a-file)
* See a program week by week, day by day, with the prescription of each exercise
* Activate a draft with a start date. A person has one active program at a time
* Move the start date of the active program, finish it, or remove any program
* Start a workout from a gym session, see [workout-log.md](workout-log.md)

## Prescribed and performed

* A program holds what is prescribed. What the person did lives in the workout log, never in the program tables
* Percent loads are stored as a percent of the one rep max. The kilograms are computed when shown, from the current max, in the unit of the person, rounded to the plates. See
  [one-rep-max.md](one-rep-max.md)
* Without a recorded max a percent line shows the percent and asks for the max
* Tables: see [Prescribed](data-model.md#prescribed) in the data model

## Screens and routes

* `/app/programs`: the own programs. The active one, the drafts and the finished ones. Links to create and to import
* `/app/programs/new`: create form with name, goal and template
* `/app/programs/[id]`: one program. A week picker, a strip of seven days, the sessions of the chosen day with their blocks, and the context of the week (phase, label, notes, run km, core level)
* `/app/programs/[id]/sessions/[workoutId]`: one session with its blocks and lines, and the panel to start a workout. A past session asks which day it was done, see [workout-log.md](workout-log.md#logging-a-past-session)
* `/app/programs/import`: import from a file
* `/app/programs/exercises`: the exercise library, see [exercise-library.md](exercise-library.md)
* `/app/programs/history`: finished workouts, see [workout-log.md](workout-log.md)
* The program page shows no exercise lines. The lines are on the session page
* A line reads like `4 sets of 5`, then the load (`75% of 1RM, 112.5 kg`), the rest, the equipment and the cue
* Measures show as `30 s` or `20 m`. `each side` shows when the target is per side. A load rule shows when it is not the plain total, for example `24 kg (per dumbbell)`
* A line stored as `bodyweight` on an externally loaded exercise has no weight given, so it shows no load, see [Lines with no weight given](#lines-with-no-weight-given)
* The home panel follows the active program, or the newest draft when none is active. A finished program is never followed
* Every query that starts from a program names the owner. A coach with consent can read a client program through row level security, and it is never listed as the coach's own
* Someone else's program id answers 404. A failed query shows an error and never an empty list

## Activation

* The activation panel is on the program page. A draft shows the date field and the activate button. An active program shows "change start date" and "finish"
* The start date is today by default, in the time zone of the profile. It may be up to 90 days ahead
* It may go back 14 days, or further while today is still inside the program: 7 days per week of the program, minus 1. The larger of the two counts (`programStartWindow`)
* A program with no weeks, 1 week or 2 weeks goes back 14 days, so 1 or 2 weeks can be over already. A program of 4 weeks goes back 27 days
* If another program is active, the page says that activating this one finishes it
* Activating finishes the other active program in the same transaction. Its `ends_on` is the day before the new start, or today when the new start is later, never before its own start
* Activating the active program again only moves its start date, inside the same window
* Moving or choosing a start date never changes a logged workout
* A finished program cannot be activated again
* Finishing sets `status` to `finished` and fills `ends_on` when empty with the greater of today and `starts_on`. Finishing twice changes nothing
* Finishing asks for a confirmation. Only an active program offers it
* Status shows with an icon and a word: draft, active, finished
* The week of the active program is counted from `starts_on`. A future start shows when it begins
* Today is the date in `profiles.timezone`, and UTC when the zone is missing or not valid. The app and the database use the same rule
* Decision records: [ADR 0015](adr/0015-one-active-program-per-person.md) and [ADR 0034](adr/0034-program-start-window-follows-weeks.md) for the window

## Removing a program

* Remove sits behind a confirmation that names the program
* It deletes the program and its prescription. Logged workouts stay, and their link to the session becomes null
* A failed removal shows an error on the list

## Creating a program

* The form sends a name (up to 120 characters), an optional goal (up to 500) and a template. `programInputSchema` validates them
* `buildProgramPlan` returns the plan of the template in the language of the person. The text is stored in the language of the moment and does not change later
* Templates are starting points, not a prescription for a person:
  * `full_body_3`: four weeks, three gym sessions a week (Monday, Wednesday, Friday). Weeks 1 to 3 are a build phase and week 4 is a deload phase
  * `conditioning_2`: two weeks, two sessions a week. It uses seconds, meters, per side and load rules, with effort based loads and no weights
  * `blank`: no weeks. The app has no screen to add weeks, sessions or lines to a program
* The action looks up the template exercises in the public library by slug. If one is missing, nothing is created
* `public.create_program(p_name, p_goal, p_plan)` builds the whole program in one transaction. It runs as the caller (`SECURITY INVOKER`), so row level security and the caps apply to every row
* The owner is always the caller, the origin is always `manual` and the creator is the same person. Nothing in the form or the plan can change that
* If an answer never arrives, the list shows what exists. The person does not retry blindly

## Import from a file

* `/app/programs/import` takes a `.json`, `.md` or `.markdown` file, or pasted text. The button reviews the file first
* The preview shows weeks, sessions, lines and phases, one week at a time, with loads computed from the 1RM. It shows errors with their line and notices such as a missing 1RM
* Exercises that are not in the library are listed. The person picks a library exercise or creates an own one. Nothing is guessed, and saving waits until all are answered
* Save as draft creates the program with one call to `create_program`. An import is always a draft
* The screen has a sample text to give to an assistant, with the format rules
* Fictional samples: `docs/examples/routine-import.example.json` and `docs/examples/routine-import.example.md`
* Real routines, 1RMs and body weights never go into the repository. The folder `programs-private/` is ignored by git
* The text of a file is data and is never run or sent to an assistant. Attack text is tested, see [prompt-injection.md](prompt-injection.md)

### Reading the file

* `parseRoutineText(text, locale)` in `packages/shared/src/program-import-parse.ts` runs in the browser and again on the server
* Limits: 200000 bytes of text, nesting depth 14, a `__proto__` key is refused, up to 30 problems reported with their line
* A text that does not start with `{` or `[` is read as markdown by `readRoutineMarkdown` into the same object as the JSON.
  The same schema `programImportSchema` validates both. See [ADR 0018](adr/0018-markdown-routine-format.md)

### The format, version 1

* Top level: `version`, `name`, `goal`, `weeks`, `phases`, `weekLabels`, `weekNotes`, `weekRunKm`, `coreLevels`, `sessions`, `progressions`
* `weeks` is 1 to 60. `phases` is optional and, when present, covers every week in order with no gap or overlap
* Lists with one entry per week must have exactly `weeks` entries
* `sessions[]`: `weekday` (1 Monday to 7 Sunday, one session per weekday), `title`, `kind` (`gym`, `run`, `rest`, `mobility`), optional `weeks`, and `sections[]`
* `sections[]`: `label`, `kind`, optional `durationMinutes` and `weeks`, and `exercises[]`
* `exercises[]`: `exercise` (slug) or `name`, `loadType` (`percent_1rm`, `fixed_kg`, `bodyweight`, `rpe`; `bodyweight` by default), `measure`, `perSide`, `loadRule`, `unit`, `cue`,
  `equipment`, `barKg`
* Each exercise has exactly one of `fixed` (one step for every week) or `progression` (the name of a table)
* A step has `sets` and `reps` together (reps is a number or `[min, max]`), or `text` for what is not sets and reps. It can add `percent1rm`, `fixedKg`, `rpe` and `restSeconds`
* A `null` step in a progression table means the exercise is not done that week
* On a bodyweight exercise `fixedKg` is the load added to the body
* If `measure` or `loadRule` is missing, the matched library exercise supplies its default, then reps and total ([ADR 0028](adr/0028-exercise-default-measure-and-load-rule.md)). The preview
  notes each line that took a default
* A timed exercise should say `measure: seconds`. A plank with `reps: 300` and no measure is refused by the reps ceiling of 200
* The format has no field for a 1RM or a body weight

### Matching and saving

* Matching is in `program-import-match.ts`. Slug first, then name ignoring case and accents in either language. An own exercise wins over a public one
* Unknown names get up to three suggestions that are never chosen for the person. A decision is `use` or `create`
* `buildImportPreview` and `analyzeImport` build the preview. A preview line is read by the same `prescriptionText` as the program page
* `importProgramAction` reads the library with the session, calls `prepareImport` and then `create_program`
* `create_program` also reads `new_exercises` (up to 200 private exercises created in the same transaction), line text fields, week labels and run km
* Errors: `consent_required`, `invalid_input`, `catalog_too_large`, `invalid_file`, `unresolved`, `too_large`, `conflict` (a slug taken at the same time),
  `invalid_group`, `limit_reached`, `value_out_of_range`, `save_failed`, `unavailable`
* The plan sent to the database is limited to 600000 bytes
* `importProgram(db, file)` in `packages/shared/src/program-import.ts` is a function for scripts. The connection must act as the owner. There is no command line to run it
* The load is stored as a percent. The 1RM is never read from the file, the person records it in the app

## Exercise groups

* A superset, triset or circuit is a group of lines in one block. See [ADR 0022](adr/0022-exercise-groups-supersets.md)
* Columns on `workout_exercises` and `workout_log_prescriptions`: `group_label`, `group_position`, `group_rounds`, `group_rest_seconds`
* A group has 2 to 10 lines (a database rule) and 1 to 100 rounds. A section has at most 30 lines, so the import schema allows at most 15 groups per block. The label biserie, triserie or circuit comes from the number of lines and is not stored
* In a group, the sets of a line are the rounds, and a line has no rest of its own. The one rest comes after each round
* In markdown: `* group: A | rounds: 3 | rest: 90 s`, then each exercise with `| group: A`
* `create_program` errors for groups start with `invalid_group:` or `limit_reached:`
* `GroupCard` shows a group in the session page, the open workout, the finished detail and the import preview. The open workout logs by rounds with `planRounds`

## Measures, sides and load rules

* Each line has a measure (`reps`, `seconds`, `meters`), `per_side`, and a load rule (`total`, `per_dumbbell`, `combined`, `added_to_bodyweight`, `sled`)
* Ceilings: 200 reps, 3600 seconds, 2000 meters (`MEASURE_CEILING`). This is the app limit, the database allows more, see [ADR 0050](adr/0050-long-aerobic-sets.md)
* `programPlanSchema` checks the plan before it is sent: sets 1 to 100, the amount up to the ceiling of its measure, minimum not above maximum, effort 1 to 10, rest up to 7200, core level 1 to 10
* A week can carry a core level (1 to 10), shown on the program page
* A plan that fails this check is not sent and the action answers `save_failed`

## Lines with no weight given

* A line the file gives no load type for is stored as `bodyweight`. When the exercise is loaded externally the screens read it as no weight given and show no load, never "bodyweight"
* The load rule stays when it is not the plain total, for example `4 sets of 10 · per dumbbell`
* The rule is `usesExternalLoad` in `packages/shared/src/exercise-load.ts`. It is applied when the screen is drawn, nothing stored changes and saved programs read the same way
* In order: a line read as added to body weight is bodyweight. A line read per dumbbell, combined or sled is external
* Then the exercise: a default of added to body weight or the equipment `bodyweight` is bodyweight. The equipment `barbell`, `dumbbell`, `machine`, `cable`, `trap_bar`, `sled`,
  `kettlebell`, `ez_bar`, `landmine`, `sandbag` or `medicine_ball`, a usual bar, or a default of per dumbbell, combined or sled is external
* A bike or a rope (`bike`, `jump_rope`, `battle_rope`) with no usual bar and no other load rule shows no load and never "bodyweight" (`takesNoLoad`)
* A line with a free text prints no "bodyweight", and still prints its load rule when it is not the plain total
* Any other exercise reads "bodyweight" as before. That includes a band, a box or a pull-up bar, and an own exercise with no equipment, bar or default rule, such as one created by an import
* A file that says `bodyweight` on an externally loaded exercise shows no load too, because the stored line cannot tell it apart
* To keep "bodyweight" on a line with no weight, write the rule added to body weight (`loadRule: added_to_bodyweight` in JSON, `rule: added to bodyweight` in markdown).
  It reads `bodyweight (added to body weight)`
* It applies to the import preview, Today, the session page, the open and finished workout and the exercise history
* The set form does not change: the weight of these lines can be typed or left blank

## Limits in the database

* Per person: 20 programs, counting manual and coach programs
* Per program: 60 weeks, 60 phases, 3000 lines
* Per week: 14 sessions. Per session: 12 sections. Per section: 30 lines
* Percent above 0 and up to 120, sets 1 to 100, reps 1 to 200 (3600 seconds, 2000 meters), effort 1 to 10, rest up to 7200 seconds, weekday 1 to 7
* A reached cap and a value out of range both raise code 23514. A cap message starts with `limit_reached:`. The app shows "limit reached" or "value out of range"
* A plan above 600000 bytes is refused with `limit_reached: plan too large`
* The caps run under advisory locks, so two requests at once cannot both pass
* The parent of a row cannot change, so a cap cannot be skipped by moving rows
* Text limits follow [ADR 0009](adr/0009-training-scope-and-database-limits.md)
* `failure()` in `apps/web/src/app/actions/programs.ts` maps errors: 23514 with the prefix to `limit_reached`, other 23514 to `value_out_of_range`, no code or a 5xx to `unavailable`,
  anything else to `save_failed`
* Raising a cap needs a migration

## Server actions

* `apps/web/src/app/actions/programs.ts`: `createProgramAction`, `deleteProgramAction`, `activateProgramAction`, `finishProgramAction`
* `apps/web/src/app/actions/program-import.ts`: `importProgramAction`
* `apps/web/src/app/actions/workouts.ts`: `startPlannedWorkoutAction`
* Forms send ids and values, never an owner. Inputs are validated with zod schemas from `packages/shared`, for example `activateProgramInputSchema`
* Activation errors have es and en messages under `Programs.activation.errors`

## Database objects

* Tables: `programs`, `program_phases`, `program_weeks`, `workouts`, `workout_sections`, `workout_exercises`. See [Prescribed](data-model.md#prescribed)
* Functions: `public.create_program`, `public.activate_program(p_program, p_starts_on)`, `public.finish_program(p_program)`. All have an empty search path and no owner argument,
  and only `authenticated` can run them
* `create_program` is `SECURITY INVOKER`. The other two are `SECURITY DEFINER` and act on the programs of `auth.uid()` only (migration 0045, [ADR 0036](adr/0036-program-status-only-through-functions.md))
* A direct call cannot update `status`, `starts_on` or `ends_on`, and can only insert a draft with no dates. `name` and `goal` stay updatable
* Index: `programs_one_active_per_user`, a partial unique index on `user_id` where `status = 'active'`
* `activate_program` refuses a finished program (`program_finished`), a program that is not the caller's (`program_not_found`) and a date outside the window (`start_out_of_window`)
* `activate_program` returns the id of the program it finished, or null

## Manual checks

* No agent can reach a real database. The call through the Data API is checked by hand after migrations, on a test database with a test account
* `public.create_program(p_name text, p_goal text, p_plan jsonb)` returns a uuid, is `VOLATILE`, and is callable with named arguments
* Check 1: sign in to get an access token. Call `POST $SUPABASE_URL/rest/v1/rpc/create_program` with the `apikey` header and `Authorization: Bearer <token>`. With the plan
  `{"phases":[],"weeks":[]}` it answers 200 with a uuid
* Check 2: the same call with the anon key as `Authorization` answers 401 or 403, never a uuid
* Check 3: a plan with a `padding` text above 600000 bytes answers 400 with code 23514 and a message that starts with `limit_reached:`
* Check 4: a line with `target_rpe` 11 answers 400 with code 23514 and a message about a check constraint. Use any public exercise id as `<EXERCISE_ID>`:

```json
{
  "p_name": "check",
  "p_goal": null,
  "p_plan": {
    "phases": [{ "name": "Block", "kind": "strength", "first_week": 1, "last_week": 1 }],
    "weeks": [
      {
        "week_number": 1,
        "phase_index": 0,
        "workouts": [
          {
            "weekday": 1,
            "title": "Day 1",
            "kind": "gym",
            "sections": [
              {
                "position": 1,
                "label": "Main",
                "kind": "strength",
                "duration_minutes": 40,
                "exercises": [{ "exercise_id": "<EXERCISE_ID>", "position": 1, "sets": 3, "reps_min": 5, "reps_max": 5, "load_type": "rpe", "target_rpe": 11 }]
              }
            ]
          }
        ]
      }
    ]
  }
}
```

* If the function is not found (404, PGRST202), reload the schema cache with `NOTIFY pgrst, 'reload schema';`
* Delete the test program afterwards from the app
* Deadlock check with two SQL sessions on one program with sections S1 and S2: A inserts a line in S1, B inserts a line in S2, then A inserts in S2 and B in S1, without committing. One waits
  for the other and neither fails with 40P01
* Cap check with two SQL sessions on a section with 29 lines: both insert a line without committing the first.
  The second waits and, after the first commits, fails with `limit_reached: too many rows in workout_exercises`

## Tests

* `packages/shared/src/program.test.ts`: templates and the load calculation. `program-measures.test.ts`: measures and ceilings
* `packages/shared/src/exercise-load.test.ts`: which lines read as no weight given
* `packages/shared/src/program-import.test.ts`, `routine-import.test.ts`, `exercise-groups.test.ts`: schema, limits, markdown, matching, preview and payload
* `packages/db/src/program-contract.test.ts`, `program-limits.test.ts`, `program-activation.test.ts`: the real functions and policies on PostgreSQL
* `packages/db/src/program-activation-window.test.ts`: both limits of the start date, the app and the database side by side, and migration 0043
* `packages/db/src/program-import.test.ts`, `routine-import.test.ts`, `exercise-groups.test.ts`, `exercise-groups-import.test.ts`: import and groups
* `packages/db/src/program-caps-followup.test.ts` runs on pglite, one connection. It proves each insert takes and releases the advisory locks and that the program lock comes before the
  section lock in the function source. It cannot prove a second writer waits, so the manual checks above cover that
* `apps/web/src/app/actions/programs.test.ts`, `program-activation.test.ts`, `program-import.test.ts`: the actions
* `apps/web/src/app/[locale]/app/programs/programs-pages.test.ts`: the pages, including 404 for someone else's program
* `apps/web/src/components/program-activation.test.ts`, `program-import.test.ts`, `apps/web/src/lib/import-analysis.test.ts`, `prescription-wording.test.ts`: components and wording
* End to end: `apps/web/e2e/20-routine-and-workout.spec.ts`, see [e2e.md](e2e.md)

## Not done yet

* A program cannot be edited after it is created. There is no action that changes its weeks, sessions or lines. Activation, start date, finish and remove are the only changes
* A finished program cannot be activated again. A new one has to be created or imported
* The app offers finish only for an active program. A draft is removed, not finished
* There is no choice of days, level or equipment in the templates
* A percent line shows its weight with the current max, not the max of the day the program was made
* There is no command line to run the importer, and recording the 1RM from a file is not supported
* A coach screen for programs does not exist yet
