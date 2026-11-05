# One rep max and percent loads

Issue #51. The plan prescribes many loads as a percent of the one rep max (1RM), so the app needs the max first.

## What is stored

* Table `one_rep_maxes`, one row per measurement, not overwritten by the app. The history stays
* `value_kg` is the total on the bar, bar included, always in kilograms
* `entered_value` and `entered_unit` keep what the person typed, so 315 lb shows as 315 lb and not 142.9 kg. Both are empty for an estimate
* `source` is `test`, `manual` or `estimated`. An estimate is never shown as a test
* `measured_on` is a calendar day in the time zone of the person. It cannot be in the future
* `created_at` breaks ties when two maxes share a day: the one saved last is the current one
* `corrects_id` is empty, or the id of the row this one replaces, see Corrections

## Order and tie rule

One rule, used by the screen (`compareMaxesNewestFirst` in `packages/shared/src/strength.ts`) and by the database (`app.fill_log_prescription`, the 1RM of the day of a workout):

* 1. The latest `measured_on`
* 2. On the same day, the latest `created_at`, read down to the microsecond
* 3. If both were saved in the same instant, the larger `id`, so every read gives the same order
* Rows that a correction replaces are skipped when the current max is chosen, never in the history
* The pages ask the database for the same order (`measured_on`, `created_at`, `id`, all descending) and sort again with the shared function

## Corrections

Issue #76, migration 0017. Append only by convention in the app: a saved max is not edited, a wrong one is corrected with a NEW row that replaces it. The database grants still allow the owner to UPDATE and DELETE their own rows, the app just does not use UPDATE.

* `corrects_id` points at the wrong row, and the wrong row stays in the history marked as replaced
* The current max is the newest row that nobody corrects. The correction may carry another day, the rule above still applies to the rows that are left
* A composite foreign key `(corrects_id, user_id, exercise_id)` to `(id, user_id, exercise_id)` means a correction is of the same person and the same exercise. An id of another person fails like an id that does not exist, so nothing leaks
* A unique constraint on `(corrects_id, user_id, exercise_id)` means a row is corrected once. Correcting a row that is already replaced is refused: correct the newest one
* `corrects_id <> id`, and a trigger freezes `corrects_id` on update, so no cycle can be built
* Row level security is the one of the table: only the owner writes. A coach with consent reads. Same CHECK limits as a new max (ADR 0009)
* A correction dated before other rows of the same exercise does not become the current max: the order is by day first, so a newer day wins. The correction form says so
* An owner can clear `corrects_id` with an UPDATE through the API (the trigger only refuses setting it to another value). Both rows become candidates again and the tie rule picks the newest, the test shows it. It only affects their own data
* Deleting the account removes the whole chain, the foreign key clears the link inside the cascade
* Removing a correction makes the replaced row current again, that is how a correction is undone. Removing the replaced row keeps the correction and only clears the link
* No function is needed, a correction is one insert, atomic by itself
* The correction form asks the weight, unit, bar, date and type. The exercise is the one of the corrected row, read on the server

## Rules in the database

* Value above 0 and up to 2000 kg
* Typed value above 0 when present, and typed value and unit are both present or both empty
* Row level security: a person writes and removes only their own rows. A coach with consent can read the rows of a client, so every query in the app filters by the own `user_id`

## Calculations (`packages/shared/src/strength.ts`)

* Estimate: Epley, `weight * (1 + reps / 30)`, for 1 to 12 reps. One rep is the weight itself. More than 12 reps is not estimated because the formula stops being reliable
* Load at a percent: percent of the max, rounded to the plates. Step is 2.5 kg or 5 lb, ties go up. Percent must be above 0 and up to 120
* Table of percents: 50 to 95, including the half steps the plan uses (72.5, 77.5, 82.5, 87.5)

## Unit conversion in the forms

* Changing the unit does not change the typed number. When the unit differs from the one the number was typed in, a button "Convert" appears next to the unit. If the person does not press it, the number stays and is saved in the unit shown
* The conversion is `convertTypedWeight`: it goes through kilograms and keeps one decimal, it is not rounded to plates because a typed max is not a load on the bar. 80 lb becomes 36.3 kg, 80 kg becomes 176.4 lb and 135 lb becomes 61.2 kg. Plate rounding stays only in the loads of a percent (`loadAtPercent`). After pressing Convert the focus goes to the number It is only for the form, what is stored is what the person saved
* The result is announced in a live region, and a value that cannot be converted says so
* The same field is used by the max form, the estimator and the correction form

## Screen

`/[locale]/app/maxes`

* Current max per exercise with its percent table, in the unit of the person
* Form to record a tested or typed max with the bar and a date
* Estimator from a set, saved as an estimate
* History with remove and correct. Each row shows the value in the unit it was typed, with the equivalent in the unit of the profile in brackets when they differ. Current, correction and replaced rows are labelled
* The button "Save estimate" is disabled until weight and reps are valid. A visible hint says what is missing and is linked to the button with `aria-describedby`

## Decisions

* A new max does not edit the old one. Progress is read from the history
* A correction is a new row that replaces the wrong one, append only, see Corrections
* The estimator never writes a typed value, so an estimate cannot be mistaken for a measurement
* The weight of the bar is read from the database on the server, the browser is not trusted for it
* When a workout ends, the prescribed load of each percent line is computed by the database with the max of the day performed (the latest `measured_on` on or before that day, the one saved last on a tie) and saved with it. A max recorded later does not change a finished workout, see `docs/workout-log.md`
* Logging a planned session starts the form from the percent load of the line, taken from the current max in the unit of the person and rounded to plates. It is only a starting value, the person confirms it and the set stores what they sent

## Known limits

* A correction keeps the exercise of the row it replaces. To move a max to another exercise, remove it and record it again
* A row is corrected once at the database. After that only the newest row of the chain can be corrected again
* The pages read the latest 500 rows plus, in a second query, every correction of the person, so a replaced row is never current because of the window. If the 500 rows are all read, a notice says older ones may be missing, and an exercise whose rows in the window are all replaced shows no Current label and no Correct button, because its real current max could be older and cut
* The log and programs pages have no "uncertain" logic: they read the window plus every correction, and a wrong current max there would need over 500 rows of an exercise and very old corrections
* After a correction the form of the row goes away, so the result is announced in a live region of the page that also takes the focus
* After a save the forms are sent by hand (`onSubmit`, `method="post"`, disabled until hydrated) and not through the action prop, because React resets the form after an action and that puts the controlled selects back to the first option while the state keeps the old value. This also changes the 80 lb note below: that reset can make the unit select and the labels disagree, a possible cause of the report below
* Removing a correction brings back the wrong row as current, on purpose
* The estimate is always saved as an estimate. Correcting an estimate gives a typed max, not an estimate
* Two saves in the same instant are ordered by id, which is stable but arbitrary

## The report of 80 lb next to 80 kg (issue 76)

* The owner saved 80 lb on the bench press and the lists still showed only 80 kg tested
* Tests in `packages/db/src/one-rep-max-corrections.test.ts`, `packages/shared/src/strength.test.ts` and `apps/web/src/app/[locale]/app/maxes/maxes-page.test.ts` save 80 kg and 80 lb on the same day: both rows are stored, the one saved last is first and current, and both show in the history
* What could not be reproduced here: a save that is lost. The database has no unique rule that could reject the second row, the action does not skip it, and the page does not hide it. A rejected save would have shown an error in the form, so it needs a manual repeat on the preview with the browser console open
* What did change: before, a value typed in the other unit was shown converted and rounded (80 lb as 36.25 kg), so it did not look like the 80 lb that was typed. Now the history and the list show the unit typed, with the equivalent in brackets
* Rows of the same day were compared by the text of `created_at`, which is fragile when the database prints the fraction of a second with a different length. The order is now read as a time, down to the microsecond, then by id
* Fixed in the forms (hand submit, see Known limits). Still to check by hand on a phone: after a save the unit and exercise selects keep what was chosen
