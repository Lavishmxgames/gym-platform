# One rep max and percent loads

Issue #51. The plan prescribes many loads as a percent of the one rep max (1RM), so the app needs the max first.

## What is stored

* Table `one_rep_maxes`, one row per measurement, never overwritten. The history stays
* `value_kg` is the total on the bar, bar included, always in kilograms
* `entered_value` and `entered_unit` keep what the person typed, so 315 lb shows as 315 lb and not 142.9 kg. Both are empty for an estimate
* `source` is `test`, `manual` or `estimated`. An estimate is never shown as a test
* `measured_on` is a calendar day in the time zone of the person. It cannot be in the future
* `created_at` breaks ties when two maxes share a day: the one saved last is the current one

## Rules in the database

* Value above 0 and up to 2000 kg
* Typed value above 0 when present, and typed value and unit are both present or both empty
* Row level security: a person writes and removes only their own rows. A coach with consent can read the rows of a client, so every query in the app filters by the own `user_id`

## Calculations (`packages/shared/src/strength.ts`)

* Estimate: Epley, `weight * (1 + reps / 30)`, for 1 to 12 reps. One rep is the weight itself. More than 12 reps is not estimated because the formula stops being reliable
* Load at a percent: percent of the max, rounded to the plates. Step is 2.5 kg or 5 lb, ties go up. Percent must be above 0 and up to 120
* Table of percents: 50 to 95, including the half steps the plan uses (72.5, 77.5, 82.5, 87.5)

## Screen

`/[locale]/app/maxes`

* Current max per exercise with its percent table, in the unit of the person
* Form to record a tested or typed max with the bar and a date
* Estimator from a set, saved as an estimate
* History with remove

## Decisions

* A new max does not edit the old one. Progress is read from the history
* The estimator never writes a typed value, so an estimate cannot be mistaken for a measurement
* The weight of the bar is read from the database on the server, the browser is not trusted for it
* When a workout ends, the prescribed load of each percent line is computed by the database with the max of the day performed (the latest `measured_on` on or before that day, the one saved last on a tie) and saved with it. A max recorded later does not change a finished workout, see `docs/workout-log.md`
* Logging a planned session starts the form from the percent load of the line, taken from the current max in the unit of the person and rounded to plates. It is only a starting value, the person confirms it and the set stores what they sent
