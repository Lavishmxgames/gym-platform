Español: [exercise-history.es.md](exercise-history.es.md)

# Exercise history and progress charts

The history shows what a person performed, exercise by exercise. It reads performed data only. The prescription of a program is never read here.

## What a person can do

* See, for each exercise: date, load, amount, estimated 1RM, volume, best sets and progress charts
* See the exercises they trained recently, with the number of sets and the last day
* Read everything in the unit of the profile (kg or lb), with the measure (repetitions, seconds, meters), the side and the load rule respected
* Open the history from the library detail or from the progress screen

## Screens and routes

* `/app/progress`: the progress overview. It has summary cards, the weight with a period choice, workouts per week, the latest maxes, the load of the exercises trained recently, and sleep
  and effort from the check-in
* The loads section of `/app/progress` shows small charts for the 6 most recently trained exercises, and a closed list of every exercise trained, newest first, with the sets and the last
  day. Each links to its history
* `/app/progress/[exerciseId]`: the history of one exercise. The address is only a lookup key. The sets are asked for with the own `user_id`. An id that is not a UUID, or an exercise that is
  not visible, answers 404
* A person who hides their weight gets no weight on the overview, see [check-in.md](check-in.md)
* A profile that cannot be read stops the history page with an error. There is no fallback to kilograms
* Every block of the overview fails on its own with an error state and a retry link

## What the exercise page shows

* One section per variant: a way of reading the sets, defined by measure (repetitions, time, distance), per side, and load rule. Variants are never merged, because 20 kg per dumbbell and 40
  kg for both dumbbells added are not the same number. The variant with most sets comes first
* Records: heaviest set (the longest for time and distance), best estimated 1RM, most volume in a day. On a tie the earlier day keeps the record
* Charts, oldest to newest: estimated 1RM, heaviest set per day, and volume per day. Time, distance and repetitions with no load chart the best value per day
* A table by day, newest first: date, sets, best set, estimated 1RM, volume. It is the text alternative of the charts
* A closed `details` with every set, newest first, up to 200 rows (`MAX_SET_ROWS`): date, set number, what was performed, RPE and the estimate of the set
* Weights are in the unit of the profile. A set typed in that unit shows the value typed (135 lb stays 135 lb). In the other unit it is converted. Derived values (estimate, volume) are
  rounded to one decimal
* A set with repetitions and no load reads `bodyweight × 12`, or `12 reps` on an externally loaded exercise, a bike or a rope, also when the set has no stored load rule, see [programs.md](programs.md#lines-with-no-weight-given)
* Distances are in meters as stored. `distance_unit` of the profile is not applied
* A distance that saved its time reads `5000 m · 29:05 · 5:49 /km`: distance, time and pace per kilometer. The pace is calculated when shown and is not stored. No record, chart or
  comparison comes from the time or the pace ([ADR 0050](adr/0050-long-aerobic-sets.md))

## Rules of the numbers

All are in `packages/shared/src/history.ts`.

* Estimated 1RM: Epley through `estimateOneRepMaxKg`, only for repetitions, 1 to 12 reps, and only when the load rule is total, per dumbbell or combined (both dumbbells added). It is not
  computed for time, distance, added to body weight or a sled. For per dumbbell the estimate is per dumbbell
* Volume: load times repetitions, only for repetitions with a load. 45 seconds with 20 kg is not 900. A bodyweight set has no volume. A set with an unknown load rule has no volume
* Best set: the heavier one, then more repetitions. For time and distance, the longer one, then the heavier
* Per side: reps are counted for each side. Volume is per side too, and the heading says so
* `set_logs.load_rule` and `set_logs.per_side` are stored on the set when it is logged. A trigger copies them from the line the set answers, and a free set gets total and both sides. The
  history never reads the program, and an edited or removed line cannot change how an old set is read
* Sets with neither a value nor a load are left out
* Only legacy sets, logged before those columns existed with no line to fill them from, have a null rule. They are a variant of their own, labelled load rule unknown, with a visible note.
  They get the heaviest set, the charts of the heaviest set per day and the tables, but no estimated 1RM and no volume

## Charts

* The geometry is a pure function in `packages/shared/src/chart.ts`. The horizontal position follows the calendar, so a gap of a month looks like a gap. A single point is drawn without a line
* Guide lines are at round values. The vertical axis does not start at zero, it fits the data, so a small change can look large. The summary always gives the numbers
* Each chart is one SVG image (`role="img"`) with a title, described by a visible summary with start, end, lowest, highest and change. Numbers are written on the axes and on the last point,
  and every value is also in the table. Meaning does not depend on color
* The SVG scales to the width with a `viewBox`. Tables scroll sideways in a region reachable with the keyboard
* There is no animation, no zoom and no tooltip. The chart is rendered on the server with no client JavaScript
* Colors live only in `apps/web/src/lib/chart-theme.ts`. A test checks that the component writes no color of its own

## Data access

* Plain selects through supabase-js with the session of the person ([ADR 0007](adr/0007-data-access-through-supabase-js.md)). There is no view and no function
* The query is `set_logs` with an inner join to `workout_logs`, filtered by exercise, by `workout_logs.user_id` equal to the own id, and `completed`. Only sets with `completed` true count
* Row level security also lets a coach with the `training` scope read a client. The filter on the own id keeps this page personal
* Sets are ordered by the day of their workout (`performed_on`), then by the moment they were saved, so a past session counts on its day. The id breaks ties
* The API cuts every response at its `max_rows`, 1000 by default, without an error. The history is read in pages (`readPages` in `lib/paged-read.ts`), so a lower cap only means more requests
* The first page asks for the exact count. A failed page fails the whole read
* Up to the latest 5000 sets in that order are read (`HISTORY_LIMIT`). If sets are missing, the page says how many are shown and that older sets are not included
* The indexes `set_logs_exercise_id_idx`, `set_logs_workout_log_id_idx` and `workout_logs_user_date` serve the query. A test checks they exist
* A failed query, or a row that does not fit the expected shape, shows the error page. It never shows an empty history or a chart with partial data
* Tables: see [Performed](data-model.md#performed) in the data model

## Tests

* `packages/shared/src/history.test.ts` and `chart.test.ts`
* `packages/db/src/exercise-history.test.ts`: the joins as the owner, another person, a coach with and without the scope, anonymous visitors, and the indexes
* `apps/web/src/app/[locale]/app/progress/progress-pages.test.ts`
* `apps/web/src/components/history-variant.test.ts` and `progress-chart.test.ts`
* `apps/web/src/lib/history-data.test.ts` and `paged-read.test.ts`
* End to end: `apps/web/e2e/30-history-progress-library.spec.ts`, see [e2e.md](e2e.md)

## Not done yet

* The estimate and the volume treat each variant on its own. There is no combined view of, for example, barbell and dumbbell presses
* There is no date range filter, and no comparison with the recorded 1RM of `/app/maxes`
* The estimate is not shown above 12 reps. A set of 15 repetitions appears in the best sets and in the volume, but not in the 1RM line
* Charts have no zoom or tooltip. The table has the values
* Distances are not converted with the distance unit of the profile
* A coach screen for client history does not exist
