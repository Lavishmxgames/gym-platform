# Exercise history and progress charts

Issue #54.

## Resumen

* Por cada ejercicio la persona ve su historial de series realizadas: fecha, carga, repeticiones, 1RM estimado, volumen, mejores series y graficos de progreso
* Todo esta en la unidad del perfil (kg o lb), respeta la medida (repeticiones, segundos, metros), por lado y la regla de carga
* Solo se leen datos realizados de la propia persona. La prescripcion del programa no se lee ni se mezcla
* Cada grafico tiene un resumen en texto y sus numeros en una tabla. Los graficos son SVG en el servidor, sin libreria y sin JavaScript en el navegador
* No hay migracion. Las lecturas pasan por row level security, sin vistas ni funciones nuevas

## Screens

* `/app/progress` lists the exercises the person has performed, newest first, with the number of sets and the last day
* `/app/progress/[exerciseId]` shows the history of one exercise. The address is only a lookup key: the sets are asked for with the own `user_id`, an id that is not a UUID or an exercise that is not visible answers 404
* The home of `/app` links to the list

## What the page shows

* One section per way of reading the sets, called a variant: measure (repetitions, time, distance), per side, and load rule. Sets that are read differently are never merged, 20 kg per dumbbell and 40 kg for both dumbbells added are not the same number. The variant with most sets comes first
* Records: heaviest set (the longest for time and distance), best estimated 1RM, most volume in a day. On a tie the earlier day keeps the record
* Charts, oldest to newest (axis labels and the last value use short text such as 12,000 kg, the longer wording only goes in the summary; the left margin grows with the longest label so nothing is cut at 320 px; counts of seconds, meters and reps use whole number guide lines and never go below zero): estimated 1RM, heaviest set per day and volume per day. Time, distance and repetitions with no load chart the best value per day
* A table by day, newest first: date, sets, best set, estimated 1RM, volume. It is the text alternative of the charts
* A closed `details` with every set, newest first, up to 200 rows, with date, set number, what was performed, RPE and the estimate of the set
* Weights are in the unit of the profile. A set typed in that same unit shows the value typed (135 lb stays 135 lb), in the other unit it is converted. Charts and tables of derived values (estimate, volume) are rounded to one decimal

## Rules of the numbers (`packages/shared/src/history.ts`)

* Estimated 1RM: Epley through `estimateOneRepMaxKg`, only for repetitions, 1 to 12 reps, and only when the load rule is total, per dumbbell or both dumbbells added. Not for time, distance, added to body weight or a sled, where the weight lifted is not the whole load. For per dumbbell the estimate is per dumbbell
* Volume: load times repetitions, only for repetitions with a load. 45 seconds with 20 kg is not 900. A bodyweight set has no volume
* Best set: the heavier one, then more repetitions. For time and distance, the longer one, then the heavier
* Per side: reps are counted for each side. Volume is per side too, the heading says so
* The load rule and per side are not stored in the set. They come from the program line the set answered (`set_logs.workout_exercise_id`), only as the way to read the load, never the prescribed numbers
* Sets with neither a value nor a load are left out
* Sets with no program line (free sets, a removed program, a null `workout_exercise_id`) are never read as total. They are a variant of their own, labelled load rule unknown, with a visible note. They get the heaviest set, the charts of the heaviest set per day, and the tables, but no estimated 1RM and no volume. The real fix, keeping `load_rule` and `per_side` on the set when it is logged, is tracked in issue #78

## Charts (`packages/shared/src/chart.ts`, `apps/web/src/components/progress-chart.tsx`)

* The geometry is a pure function: the horizontal position follows the calendar, so a gap of a month looks like a gap. A single point is drawn without a line. Guide lines are at round values (1, 2 or 5 times a power of ten). The vertical axis does not start at zero, it fits the data, so a small change can look large: the summary always gives the numbers
* Accessibility: the SVG is one image (`role="img"`) with a title and described by a visible summary with start, end, lowest, highest and change. The numbers are written on the axes and on the last point, the dates at both ends, and every value is also in the table. Meaning does not depend on colour
* Mobile: the SVG scales to the width with a viewBox, 11 units of text are 11 px on a 320 px screen. The tables scroll sideways inside a region that can be reached with the keyboard
* Reduced motion: there is no animation or transition, so there is nothing to turn off
* No client JavaScript: the chart is rendered on the server
* Colours live only in `apps/web/src/lib/chart-theme.ts`, as Tailwind classes, so the design system (issue 84) can re-theme them in one place. A test checks that the component writes no colour of its own and that the text colours stay dark. Contrast: neutral 700 and 900 text and blue 700 lines on white are above 4.5 to 1 and 3 to 1 as needed

## Data access

* Plain selects through supabase-js with the session of the person, see ADR 0007. There is no view, no function and no migration. The indexes already there serve the query: `set_logs_exercise_id_idx`, `set_logs_workout_log_id_idx` and `workout_logs_user_date`, a test checks they exist
* The query is `set_logs` with an inner join to `workout_logs` and an optional join to `workout_exercises`, filtered by exercise, by `workout_logs.user_id` equal to the own id, and `completed`
* Row level security also lets a coach with the `training` scope read a client, so the filter on the own id is what keeps this page personal. A coach without the scope, a pending link and anonymous visitors read nothing, see the database test
* The latest 5000 sets are read. If there are more, the page says that older sets are not included and that records and charts may miss earlier efforts, because a record set before the cut is not seen
* An exercise that is not visible to the person, or an address that is not an id, answers 404. Only sets with `completed` true count, an incomplete set is not part of the history
* The profile row decides the unit. If it is missing or unreadable the page throws to the error page, it does not fall back to kilograms
* A failed query, or a row that does not fit the expected shape, throws and shows the error page. It never shows an empty history or a chart with partial data
* Prescribed and performed stay apart: the pages read no program table except the embedded `load_rule` and `per_side` that say how to read the load

## Tests

* `packages/shared/src/history.test.ts`: estimate and volume rules, best sets, records, grouping by variant and day, series for the charts, pounds
* `packages/shared/src/chart.test.ts`: days, round ticks, layout by calendar, one point, bounds, statistics
* `packages/db/src/exercise-history.test.ts`: the same joins as the pages run as the owner, another person, a coach with and without the scope, a pending coach, anonymous visitors and a signed out caller, and the indexes
* `apps/web/src/app/[locale]/app/progress/progress-pages.test.ts`: own id in the queries, no program table, units, outages, wrong shapes, 404, the limit
* `apps/web/src/components/history-variant.test.ts` and `progress-chart.test.ts`: records, tables, text alternative, kilograms and pounds, seconds, each side, body weight, accessibility attributes, no script or animation, colours only from the theme
* `apps/web/src/lib/history-data.test.ts`: the shape of the rows and the defaults

## Known limits

* The load rule of old sets comes from the program line today. If the line is edited after the set was logged, the set is read with the new rule. If the program is removed, the set moves to the unknown variant. Issue #78 will keep the rule on the set
* The estimate and the volume treat each variant on its own. There is no combined view of, for example, barbell and dumbbell presses
* There is no date range filter or comparison with the recorded 1RM of `/app/maxes` yet
* The estimate is not shown above 12 reps. A set of 15 repetitions appears in the best sets and in the volume, but not in the 1RM line
* The charts have no zoom or tooltip on purpose, the table has the values
* Distances are in meters as stored, `distance_unit` of the profile is not applied
* The screens were not tried by a person in a browser or with a screen reader yet, they are covered by tests and the build
