Español: [one-rep-max.es.md](one-rep-max.es.md)

# One rep max and percent loads

The plan prescribes many loads as a percent of the one rep max (1RM). The app needs the max first to turn a percent into a weight.

## What a person can do

* Record a max for an exercise, tested or typed by hand, with a bar, a unit and a date
* Estimate a max from a set and save it as an estimate
* Correct a wrong max with a new row that replaces it
* Remove a max
* See the current max of each exercise with a table of percents, in the unit of the profile
* See the history of maxes, each in the unit it was typed

## What is stored

* Table `one_rep_maxes`, one row per measurement. The app does not overwrite a row, so the history stays
* `value_kg`: the total on the bar, bar included, always in kilograms. Above 0 and up to 2000
* `entered_value` and `entered_unit`: what the person typed, so 315 lb shows as 315 lb and not 142.9 kg. Both are present or both empty. Both are empty for an estimate
* `source`: `test`, `manual` or `estimated`. An estimate is never shown as a test
* `measured_on`: a calendar day. The app refuses a date later than today in the time zone of the profile (`future_date`). The database has no check for this
* `created_at`: breaks ties between maxes of the same day
* `corrects_id`: empty, or the id of the row this one replaces
* Tables: see [Prescribed](data-model.md#prescribed) in the data model

## Which max is current

One rule, used by the screens (`compareMaxesNewestFirst` in `packages/shared/src/strength.ts`) and by the database (`app.fill_log_prescription`, for the 1RM of the day of a workout):

* 1. The latest `measured_on`
* 2. On the same day, the latest `created_at`, read down to the microsecond
* 3. If both match, the larger `id`, so every read gives the same order
* Rows that a correction replaces are skipped when the current max is chosen, and stay in the history
* The pages ask the database for the same order and sort again with the shared function

## Corrections

* A saved max is not edited. A wrong one is corrected with a new row where `corrects_id` points at the wrong row
* The wrong row stays in the history, marked as replaced. The current max is the newest row that nobody corrects
* A correction dated before other rows of the same exercise does not become the current max, because the day comes first. The correction form says so
* The correction keeps the exercise of the row it replaces. The form asks the weight, unit, bar, date and type
* A composite foreign key on (`corrects_id`, `user_id`, `exercise_id`) means a correction is of the same person and exercise. An id of another person fails like an id that does not exist
* A unique constraint on the same columns means a row is corrected once. To correct again, correct the newest row of the chain
* `corrects_id <> id`, and the trigger `one_rep_maxes_corrects_frozen` stops `corrects_id` from being changed to another value, so no cycle can be built
* Removing a correction makes the replaced row current again. Removing the replaced row keeps the correction
* An owner can clear `corrects_id` with an update through the API. Both rows become candidates again and the tie rule picks the newest. It only affects their own data
* Deleting the account removes the whole chain

## Screen

* Route: `/app/maxes`
* Current max per exercise with its percent table, in the unit of the person. The percents are 50, 60, 65, 70, 72.5, 75, 77.5, 80, 82.5, 85, 87.5, 90, 95 (`DEFAULT_PERCENTS`)
* A form to record a tested or typed max, with the bar and a date
* An estimator from a set, saved as an estimate
* The history with remove and correct. Each row shows the value in the unit it was typed, with the equivalent in the unit of the profile in brackets when they differ. Current, correction and
  replaced rows are labelled
* The save estimate button is disabled until weight and reps are valid. A visible hint says what is missing and is linked with `aria-describedby`
* After a correction the form of the row goes away, and the result is announced in a live region that takes the focus
* The forms are sent from a handler (`method="post"`, disabled until hydrated), not through the action prop. React resets a form after an action, and that would put the selects back to the
  first option
* The bar selector asks whether the number is the total on the bar or the plates only, see [workout-log.md](workout-log.md)
* The weight of the bar is read from the database on the server

### Reading window

* The pages read the latest 500 rows (`MAX_WINDOW`) and, in a second query, every correction of the person. A replaced row is never current because of the window
* If all 500 rows are read, a notice says older ones may be missing
* An exercise whose rows in the window are all replaced shows no Current label and no Correct button, because its real current max could be older and cut off

## Calculations

All are in `packages/shared/src/strength.ts`.

* Estimate: Epley, `weight * (1 + reps / 30)`, for 1 to 12 reps. One rep is the weight itself. More than 12 reps is not estimated (`MAX_ESTIMATE_REPS`)
* An estimate is saved dated today, as `estimated`, and never writes a typed value
* Load at a percent: the percent of the max, rounded to plates (`loadAtPercent`). The step is 2.5 kg or 5 lb, and a tie goes up. The percent must be above 0 and up to 120
* When a planned session is logged, the set form starts from the percent load of the line, taken from the current max in the unit of the person. It is only a starting value, and the set
  stores what the person sent
* When a workout is finished, the database computes the prescribed load of each percent line with the max of the day performed, and saves it. A max recorded later does not change a finished
  workout, see [workout-log.md](workout-log.md)

## Unit conversion in the forms

* Changing the unit does not change the typed number. When the unit differs from the one the number was typed in, a Convert button appears next to the unit
* If the person does not press it, the number stays and is saved in the unit shown
* `convertTypedWeight` goes through kilograms and keeps one decimal. It is not rounded to plates, because a typed max is not a load on the bar. 80 lb becomes 36.3 kg, 80 kg becomes 176.4 lb
* After pressing Convert the focus goes to the number. The result is announced in a live region, and a value that cannot be converted says so
* The same field `WeightField` is used by the max form, the estimator, the correction form and the weekly weight form

## Server actions

* `apps/web/src/app/actions/maxes.ts`: `addMaxAction`, `saveEstimateAction`, `correctMaxAction`, `deleteMaxAction`
* The owner is the signed in person. Row level security checks it again
* Row level security: a person writes and removes only their own rows. A coach with the training scope can read the rows of a client, so every query in the app filters by the own `user_id`
* CHECK limits follow [ADR 0009](adr/0009-training-scope-and-database-limits.md)

## Tests

* `packages/shared/src/strength.test.ts`
* `packages/db/src/one-rep-max-corrections.test.ts`
* `apps/web/src/app/[locale]/app/maxes/maxes-page.test.ts`
* `apps/web/src/app/actions/maxes.test.ts`
* `apps/web/src/components/max-forms.test.ts`, `max-announcer.test.ts`, `bar-selector.test.ts` (jsdom)

## Not done yet

* To move a max to another exercise, remove it and record it again
* A row is corrected once at the database. After that only the newest row of the chain can be corrected again
* The estimate is always saved as an estimate. Correcting an estimate gives a typed max, not an estimate
* Two saves in the same instant are ordered by id, which is stable but arbitrary
* A window of 500 rows can hide old maxes of very active people, and a notice says so
