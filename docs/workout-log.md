Español: [workout-log.es.md](workout-log.es.md)

# Workout log

The workout log records what a person did. It is separate from the program, which records what was prescribed.

## What a person can do

* Start a free workout for today, or start a workout from a gym session of a program
* Log a past session with the day it was done, see [Logging a past session](#logging-a-past-session)
* Add sets with exercise, bar, amount, total weight and effort
* Remove a set from an open workout
* Finish a workout, or discard an open one
* Read finished workouts in the history, newest first, grouped by month
* Read the history of one exercise, see [exercise-history.md](exercise-history.md)

## Prescribed and performed

* The prescription is read from the program while the workout is open. It is never copied into `set_logs`
* A set stores only the link to its line (`set_logs.workout_exercise_id`), the load rule and side, and what the person confirmed
* When the workout is finished, the database saves a copy of what was prescribed in `workout_log_prescriptions`. Later edits to the program or a new 1RM do not move the comparison
* Tables: see [Performed](data-model.md#performed) and [Prescribed](data-model.md#prescribed) in the data model

## Screens and routes

* `/app/log`: the last 20 workouts, newest first, and a button to start a free workout for today in the time zone of the person
* `/app/log/[id]`: an open workout. The planned lines with their forms, other sets grouped by exercise, a remove button for each set, finish (at the top and at the bottom), and discard, see
  [The open workout](#the-open-workout)
* `/app/log/[id]` for a finished workout: the saved prescription beside the sets as recorded. Read only, with no form and no remove button
* `/app/programs/history`: finished workouts, newest first, grouped by month. Filters by month and routine, and pages. Read only
* `/app/programs/[id]/sessions/[workoutId]`: the start panel of a planned workout, see [programs.md](programs.md)
* A workout of another person answers 404. Both lists name the own person, because a coach with consent can read a client through row level security
* A failed query shows an error page and never an empty list
* A read of the sets of one workout that reaches 1000 rows, the cap of the API, shows the error page, open or finished. Part of the sets is never shown as all of them
* Weights show in the unit of the profile. A set typed in that unit shows the exact value typed. In the other unit it is converted and rounded to plate friendly steps

## Starting a workout

* `startWorkoutAction` creates a free workout for today. `startPlannedWorkoutAction` creates one linked to a session
* A planned start checks that the session is a gym session of a program of the signed in person
* An open workout of the same session is resumed. Another open workout asks the person to finish it first and links to it
* A person has at most one open workout. The unique index `workout_logs_one_open` enforces it, so two taps at once leave one
* The day is `performed_on`, in the time zone of the profile, UTC when it has none that works. A start is dated today unless the person chooses another day for a past session

## Logging a past session

* Decision record: [ADR 0035](adr/0035-log-a-past-session-with-its-date.md)
* The session page asks which day it was done when the planned day is before today, the routine is active or finished and has started, and the session can be started
* The choices are the planned day (default), today, and another day with a date field from the start of the routine to today. The button names the chosen day
* A session of today or later, a draft, and the Today tab start as before, dated today
* The form sends `day` (a date, or `other` with `otherDay`). `startPlannedWorkoutAction` reads the start and the status of the routine, and refuses any other day with `invalid_day`. It never replaces a refused day with today
* An open log of the same session is resumed with the day it has. When that is not the day asked for (today for a start with no choice, also for a free start), the log says so with its date (`?notice=resumed_other_day`). To change the day, discard it and start again
* A date typed next to the planned day or today is refused with `day_conflict`. It can happen before the page is interactive or without JavaScript. Until then the button names no day
* Choosing the planned day or today empties the date field. Without JavaScript, text out of range in that field blocks sending until it is cleared
* The panel says that its loads use the current 1RM, and the log the one of the chosen day
* The day cannot be changed once the workout is finished

### The date in the database

* The trigger `workout_logs_day_window` (migration 0044) checks `performed_on` on insert, and on an update that changes it or links the log to another session
* Never after today in the time zone of the profile. Back to the start of the routine of the session, when it is not a draft. Today and yesterday are always accepted, also for a free workout
* "Never in the future" is relative to the time zone of the profile, which the person may change, so a day can be ahead of the date in another zone
* A day outside the limits answers 23514 `performed_on_out_of_window`. A change on a finished log answers 55000 `date_of_finished_workout`
* Finishing, notes and clearing the link are not checked. Rows already stored are not checked, also when the start of a routine moves later
* The limit binds whoever row level security binds. The owner of the database, a role that bypasses row level security (the service role) and a SECURITY DEFINER function of such a role are not bound
* A person can move the start of their own routine through the API and then log older days
* Sets have no day of their own, they follow their log

### What follows the day of the log

* History, the log list, the weeks and the progress pages use `performed_on`
* The [last logged weight](#last-logged-weight) is read up to the day of the open log
* The open log shows the loads of the 1RM measured on or before its day, and the saved copy uses the same one
* A log dated before the day it was opened shows no duration and no hours. The panels of the open workout, the finish control and its confirmation name its day
* `/app/log` reads the open log on its own, so an old one stays in the list beyond the latest 20

## The open workout

### A planned session

* Each line shows what is prescribed, the sets done with their remove buttons, and the form of the next set, with no link to open
* The form shows the amount, the weight with its unit in the label, and Save. The total and the bar show below them, and so does the last logged weight when there is one
* The bar, total or plates only, the unit and the effort are inside "Bar, unit and effort", a native `details` closed by default. Its fields are sent with the set. Its title says the effort when one is filled in. A saved set clears the effort, and an error about these fields opens it
* The number over the form is the one the set will get. Outside a group, when the planned sets are done the form stays and says the next one is extra
* In a group, each exercise shows the form of its next set inside its round, see [programs.md](programs.md)
* A free text line outside a group keeps its form behind "Add set: name". Inside a group it has no form
* The form for an exercise outside the routine sits apart, in a dashed box, behind the button "Add an exercise outside the routine"
* Save buttons are outlined, except the one of the next set in reading order, in a group or not. With no planned set left, the filled one is in the form outside the routine ([ADR 0014](adr/0014-design-direction-stone-and-royal-blue.md))
* Under 390 px the Save button takes its own row below the two fields

### A free workout

* The set form shows every field, with no disclosure

## Saving a set

* The form sends the exercise, the bar, the amount, the weight with its unit, the effort and, with meters, the optional time. Extra fields are ignored
* `setInputSchema` validates: amount from 1, up to the ceiling of a performed set (200 reps, 86400 seconds, 500000 meters, `LOGGED_CEILING`), an optional time only with meters, weight above 0 up to 2000, effort from 1 to 10 in half points, ids as UUIDs
* The server reads the weight of the bar from the database. A bar the person cannot see does not exist for them
* `buildSetRecord` and `resolveBarLoad` build the row: total in kilograms with three decimals, bar weight, typed value and unit. A total lighter than the bar is rejected
* The row has no owner. Row level security derives it from the workout
* The number of a set is the largest number of that exercise in the workout plus one. When two sets arrive at once, the loser looks again and tries once more
* The workout must be the own one and still open
* The measure is always written. A set counted in seconds is never read as repetitions
* A bodyweight line, or a line whose load rule is added to body weight, can be saved with the weight blank or zero. The set then stores no load and no bar. A set in meters of a conditioning, bodyweight or bike exercise, such as a run, can also be saved without a weight, both a free one and one of a planned line that asks only for an effort. Any other set needs a weight above zero
* A set saved with no weight reads "bodyweight", except on an externally loaded exercise, a bike or a rope, where it reads only the amount, see [programs.md](programs.md#lines-with-no-weight-given)
* A weight so small that it rounds to zero kilograms is rejected
* Database checks hold even for a direct call with a token: amount 1 to 200 reps (86400 seconds, 500000 meters, a plan stops at 28800 and 30000, see [ADR 0050](adr/0050-long-aerobic-sets.md)), a time only on a set in meters, load 0 to 2000 kg and never lighter than the bar, bar 0 to 100 kg, effort 1 to
  10, typed value above zero
* The exercise picker in the free set form is a select grouped by category. It reads up to 1000 exercises ordered by slug, and the page sorts them by name in code. It has no search. Search is in the library, see
  [exercise-library.md](exercise-library.md)
* The form shows one message per error type, for example "Check the details of the set". It marks the weight, amount and effort fields as invalid but does not point to the one at fault
* The form starts from the line: the amount from `reps_min` (or `reps_max`), and the weight from the current 1RM or the fixed load, in the unit of the person.
  With no prescribed weight it starts from the [last logged weight](#last-logged-weight). The person confirms or changes it

### Bar selector

* Decision record: [ADR 0026](adr/0026-bar-selector-total-or-plates-only.md)
* The set form and the max form ask what the number includes: the total on the bar, or the plates only
* The form sends `weightMode` (`total` or `plates`). A missing value means total
* In pounds the Olympic bar is 45 lb and the women bar is 35 lb, stored as the exact kilograms of those values
* Plates only adds the bar in the unit typed. A bare bar with no plates is refused with `plates_required`

### Last logged weight

* Each line of the program with a set form in an open workout reads the last weight the person logged for the same exercise, measure, load rule and side (per side or both)
* A line with no prescribed weight starts from it. This includes a percent line with no 1RM, an effort (RPE) line and a line with no weight given on an external load, such as a goblet squat
* A bodyweight line does not start from it: a line stored as bodyweight, or added to body weight, on an exercise that `usesExternalLoad` does not read as externally loaded.
  The field stays empty with the usual bar, and the last weight is only a reference. An own exercise with no equipment, bar or default rule is read this way
* A line with a prescribed weight still starts from the prescription. The last weight shows above the weight field as a reference, with its day
* The last one is of the newest workout day up to the day of the open log, and within a day the set saved most recently, also in the open workout. Sets with no load, and sets with no stored load rule, do not count
* The number is a total. It shows as typed in the same unit, else converted and rounded to plate steps, and never under its bar
* A line that starts from it also starts with the bar of that set. A bar that is gone or changed gives the usual bar of the line when it fits under the total, else no bar
* While the person has not touched the weight, the bar, the mode or the unit, the field and the bar follow the last weight after each save or removal, also back to empty
* The text that says the form starts with that weight shows only during that time. A touched form is never moved by a refresh
* In plates only mode the field subtracts the bar, while the person has not typed in it
* A change of the unit of the form changes that starting weight, while the person has not typed in the field. The last weight is read from the stored load in each unit, so 45 lb comes back as 45 lb. A prescribed weight is converted. A typed number is never changed (ADR 0026)
* The untouched form follows the unit of the profile. A touched form keeps its unit and its starting weight when the profile unit changes in another tab
* With no history there is no message and the field is empty. A failed read says so in the form, and the set can still be added
* The query filters by the own id (`workout_logs.user_id`), because row level security also lets a coach with consent read a client
* Nothing is stored until the person sends the set. The prescription does not change. There is no migration
* The free set form has no suggestion
* A free set is stored with both sides, so it never feeds the last weight of a per side line
* Code: `apps/web/src/lib/last-weight.ts` and `packages/shared/src/last-weight.ts`

## Comparing against the prescription

* In an open workout, each line shows the sets done out of the sets prescribed, and for each set whether the amount and the load are below, met or above the target (`compareLine`). The words
  carry the meaning, not only a color
* Reps count as met inside the range of the line. They are not compared when the set and the line count different measures
* A load counts as met within the smaller of half a plate step (1.25 kg, or 2.5 lb) and 2.5 percent of the prescribed load, with a floor of 50 g (`loadToleranceKg`)
* Sets with no line, or an exercise added by hand, are listed below the lines as in a free workout
* If the program was removed, or the session is not visible, the workout shows as a free one and its sets keep their data. A plan that does not fit the expected shape stops the page with an error
* Groups of lines are logged by rounds, see the exercise groups section of [programs.md](programs.md)

## Finishing a workout

### Controls and confirmation

* A workout can be finished from the top and the bottom of the open workout, and from Today when it is the session of the card. Another open workout is not finished from Today
* The top of the open workout also says "In progress" with the number of sets logged. Today says it on the card
* The three controls are one component, `FinishWorkout`. Its button is outlined and only opens a confirmation, a native modal `dialog`
* The confirmation counts the sets and the different exercises of this workout. In a planned session it also says how many exercise lines have no linked set. Free text notes do not count
* A Yes in the first half second after opening is ignored, so a double tap cannot finish a workout
* A workout with no sets can be finished. The confirmation says that it will count as done, with no weights, and that they cannot be added later
* "Yes, finish" sends the form once. "Keep logging", Escape and a tap on the background close it and change nothing. The focus starts on "Keep logging" and returns to the button that opened it
* The form exists only inside the open dialog, and the button is disabled until the page hydrates. Without JavaScript a workout cannot be finished
* The counts come with the page. A set added in another tab after it loaded is not in the confirmation, and is kept
* A failed read of the sets shows the error state of the page or the card, with no finish control
* A failure to finish opens the workout with its error message, also when it was started from Today

### In the database

* `finishWorkoutAction` calls `public.finish_workout(p_log)`. The only argument is the id. The database reads the lines, percents and 1RM
* In one transaction the function checks that the workout is the caller's and open, replaces any copy rows, inserts one row per line of the session, and sets `ended_at` to the database time
* A second finish is refused with code 55000 and the first end and copy stay. The action treats it as done. Code 55006 means "could not be finished" and is an error. A workout of someone
  else answers P0002, no session answers 42501, and anonymous visitors have no execute grant
* The copy keeps sets, amount, measure, side, load rule, load type, percent or fixed kg, effort, `rest_seconds`, the line text fields, the group fields, the 1RM of the day, and the
  prescribed load in kg
* The trigger `app.fill_log_prescription` fills every column except the line id. The browser cannot write them
* The prescribed load comes from `app.percent_load_kg`, rounded to plates of the unit of the person at the time of the finish (2.5 kg, or 5 lb). The 1RM is the latest one on or before
  `performed_on`. No 1RM, a percent outside 0 to 120, or a result above 2000 kg leave the load null, and finishing still works
* `workout_exercise_id` and `exercise_id` of the copy have no foreign key, so the copy survives an edit or delete of the program
* Each set keeps `load_rule` and `per_side` from its line when logged (trigger `set_logs_snapshot`). A free set gets `total` and both sides. Only sets from before the copy existed can have them null
* `set_logs.planned_line_id` is a copy of the line id with no foreign key, so a finished workout still matches its sets to the copy after the line is deleted
* A finished workout cannot be reopened: the trigger `workout_logs_no_reopen` refuses `ended_at` going back to null (55000)
* The trigger `workout_logs_times_fixed` (migration 0046) refuses changing `started_at` or `ended_at` of a finished workout (55000, message prefix `times_of_finished_workout`). Notes and effort stay writable
* The trigger `workout_logs_id_fixed` (migration 0047) refuses changing the `id` of a finished workout (55000, message prefix `id_of_finished_workout`)
* `ended_at` can still be set by a direct update, which skips the copy. That workout is read as an older one (live comparison with a note)

### Which comparison a finished workout shows

* The choice is made by `comparisonSource` in `packages/shared/src/snapshot.ts`
* Finished with a copy: only the copy is read. A removed program still shows what was prescribed
* One word is the exception: whether a `bodyweight` line of the copy reads "bodyweight" depends on the exercise as the library says today
* Finished with a copy that no longer matches the session (a line was removed, or a set answers a line the copy lacks): the copy is shown with a visible partial note
* Finished without a copy: the live program with a note that it may not match what was prescribed that day
* A free workout, or a session without lines: no comparison and no note
* The finished view shows `Rest 90 s` only from the copy, never from today's routine

## Finished workouts stay read only

* The trigger `set_logs_no_delete_finished` refuses deleting a set of a finished workout (55000, message prefix `set_of_finished_workout`)
* The trigger `set_logs_no_move_finished` refuses moving a set into or out of a finished workout, with the same prefix
* The trigger `set_logs_no_insert_finished` refuses adding a set to a finished workout, with the same prefix. `addSetAction` maps it to the `workout_finished` message
* The policy `workout_logs_delete` lets the owner delete only an open workout (`ended_at IS NULL`). A finished one changes 0 rows
* `deleteSetAction` maps the prefix to `?error=set_finished`. Nothing of the database message reaches the page
* The interface has no delete button on a finished workout
* Deleting the account and discarding an open workout still remove their sets by cascade
* Editing the amount or load of a set in a finished workout is possible through the API and is not blocked
* Decision record: [ADR 0024](adr/0024-finished-workouts-read-only-in-the-database.md)

## Discarding an open workout

* `discardWorkoutAction` deletes an open workout of the signed in person. Its sets go by `ON DELETE CASCADE`
* A workout with sets is deleted only when the form carries exactly one `confirm=yes`
* A finished, missing or foreign workout is not touched, and the person goes to Today with no hint of which case it was
* The sets are counted and then the workout is deleted in two requests. A set added between them is a known small window

## Server actions

* `apps/web/src/app/actions/workouts.ts`: `startWorkoutAction`, `startPlannedWorkoutAction`, `addSetAction`, `deleteSetAction`, `finishWorkoutAction`, `discardWorkoutAction`
* All access uses supabase-js with the session of the person ([ADR 0007](adr/0007-data-access-through-supabase-js.md)). There is no secret key in the web app
* Writes confirm the person with `getUser()`. Rows that come back are checked with zod
* Errors tell apart wrong data, a rejected write and an unavailable service

## Database objects

* Tables: `workout_logs`, `set_logs`, `workout_log_prescriptions`, `bars`
* Functions: `public.finish_workout`, `app.fill_log_prescription`, `app.percent_load_kg`, `app.set_log_snapshot`, `app.line_fits_log`, `app.log_links_ok`, `app.refuse_finished_set_delete`,
  `app.refuse_finished_set_insert`, `app.check_workout_log_day`, `app.check_finished_workout_times`
* A set linked to a line must belong to a log of the same session, repeat the exercise of the line and use its measure (restrictive policies on `set_logs`). A line of another session or
  person is refused
* A coach with consent can read a client program but cannot start a log on it or log for the client
* A coach with the training scope can read a finished log but not its copy. There is no coach screen yet

## Tests

* `packages/shared/src/workout.test.ts`, `planned.test.ts`, `snapshot.test.ts`, `bar-load.test.ts`: validation, comparison, copy shape, bar math
* `packages/shared/src/log-day.test.ts`, `packages/db/src/workout-log-day.test.ts`: the day of a log, in the app and in the database
* `packages/db/src/workout-contract.test.ts`, `planned-log.test.ts`, `stable-comparison.test.ts`, `finished-sets-and-rest.test.ts`: policies, triggers and functions on PostgreSQL
* `apps/web/src/app/actions/workouts.test.ts`: the actions
* `apps/web/src/app/[locale]/app/log/log-pages.test.ts`, `finished-page.test.ts`, `log-groups.test.ts`: the screens
* `apps/web/src/components/bar-selector.test.ts` (jsdom): renders the set form and the max forms
* `apps/web/src/components/set-form.test.ts` (jsdom): the form of a planned line and its disclosure
* `apps/web/src/components/workout/discard-workout.test.ts`, `apps/web/src/lib/prescription.test.ts`, `finished-rest.test.ts`
* `apps/web/src/components/workout/finish-workout.test.ts` (jsdom) and `apps/web/src/lib/finish-summary.test.ts`: the finish confirmation and its counts
* `packages/shared/src/last-weight.test.ts`, `apps/web/src/lib/last-weight.test.ts`, `packages/db/src/last-weight.test.ts`: the last logged weight
* End to end: `apps/web/e2e/20-routine-and-workout.spec.ts` and `30-history-progress-library.spec.ts`, see [e2e.md](e2e.md)

## Not done yet

* A finished workout cannot be reopened, and a set cannot be edited, only removed and added again in an open workout
* A single finished workout cannot be deleted from the app. Deleting the account removes them
* While a workout is open, the prescription shown is the one in the program now. If the program changes meanwhile, the comparison moves
* Ending a workout with a direct update of `ended_at` is still possible and skips the copy
* The comparison is per set in order. There is no weekly view or trend yet
* A line with no sets that was never saved in the copy looks like a line added later
* The exercise picker of the set form has no search
* The form does not point to the field at fault
* A coach cannot see the copy of a client workout
