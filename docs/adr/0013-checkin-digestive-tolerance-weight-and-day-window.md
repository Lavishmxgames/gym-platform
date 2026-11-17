# ADR 0013: Digestive tolerance in the check-in, weekly weight in body metrics and a day window in the database

Español: [0013-checkin-digestive-tolerance-weight-and-day-window.es.md](0013-checkin-digestive-tolerance-weight-and-day-window.es.md)

* Status: accepted, merged on 2026-11-08 (PR #122). The review of the health copy by a person with health knowledge is still open, see `docs/check-in.md`
* Date: 2026-11-08
* Amends: ADR 0010 (day rule)
* Amended by: ADR 0025 (the window now uses one database function)

## Resumen

* La tolerancia digestiva es una columna opcional del registro diario (1 a 5, como la calidad del sueno), no un campo de nutricion de la fase 2
* El peso semanal va en `body_metrics`, siempre en kg, con rango de 20 a 500 kg en servidor y base de datos
* Se puede completar un dia olvidado: hoy o hasta 14 dias atras en la zona horaria del perfil, nunca futuro. La base de datos lo exige con la politica de insercion, no solo la app
* La seguridad por fila sigue igual: solo el dueno. El ambito de entrenador es el issue 81

## Context

* Issue 82 is what issue 59 asked for and PR 80 left out: weekly weight, digestive tolerance and missed days
* `body_metrics` already exists with its own coach scope, ADR 0010 keeps check-ins owner only
* A CHECK constraint cannot use `now()`, so a window of days needs a policy or a trigger
* Health data is sensitive, the copy must describe how a person feels and never diagnose or advise

## Options

Digestive tolerance
* A. Nullable `smallint` column on `daily_check_ins`, 1 to 5 with a CHECK, like `sleep_quality`
* B. A field of the nutrition tables of phase 2: nothing exists yet and the pilot would wait

Weekly weight
* A. A row of `body_metrics` (existing table, own scope), entered from the check-in screen, stored in kg
* B. A column of the check-in: it would mix a body measure into the subjective log and leave the coach scope of weight unused

Window of the day
* A. The insert policy of `daily_check_ins` with a subquery on `profiles.timezone`
* B. A `BEFORE INSERT` trigger that reads the profile
* C. Only in the app, rejected: CLAUDE.md says never rely only on the app layer

## Decision

* Digestive tolerance: option A. `digestive_tolerance smallint NULL` with `CHECK (digestive_tolerance IS NULL OR digestive_tolerance BETWEEN 1 AND 5)`. It can move to the nutrition of phase 2 later by copying the column, nothing in the schema blocks it. The labels describe how the stomach felt (1 very uncomfortable, 5 very comfortable). They give no diagnosis and no advice
* Weekly weight: option A. `body_metrics.weight_kg` gets `CHECK (weight_kg IS NULL OR weight_kg BETWEEN 20 AND 500)`, added `NOT VALID` so rows that exist are not scanned or refused. The app converts the unit of the profile (kg or lb, the person can switch per entry) and stores kg. A second manual weight on the same day replaces the first. A reminder shows on the check-in screen when there is no weight in the last 7 days, and nowhere else
* Window of the day: option A. The insert policy allows `checked_on` from today minus 14 days to today, where today is the date in `profiles.timezone`, and UTC when PostgreSQL does not know that zone. It is a policy because it is next to the rule it replaces (tomorrow in UTC), it is declarative, it adds no function to audit and it does not fire for maintenance and erasure, which run outside the policies. A trigger would also cover writes that skip RLS, which we do not want to block. The policy applies to the proposed row of `INSERT ... ON CONFLICT DO UPDATE` as well, so an old day cannot be rewritten through the upsert, and the day is not an updatable column
* A new `save_check_in` with the seventh argument repeats the window with error code 23514 so the app can tell a rule from a permission error. The six argument function of migration 0015 stays, so the previous app keeps working. It does not write the digestive tolerance and is subject to the new window policy. Follow up: drop it in a later migration once the new app has been deployed for a while
* The page chooses the day with a plain GET form (`?day=`), which holds no health data and works without JavaScript. The save action takes the day from the form, checks the window in the profile time zone and the database checks it again. The old `day_changed` guard is gone: the day is now chosen on purpose and a form left open still saves under the day it showed, as long as that day is in the window
* Row level security does not change: owner only, no coach scope for check-ins (issue 81)
* The export needs no change: `export_my_data` builds each check-in with `to_jsonb(c)`, so the new column is exported as it is. A test proves it. Erasure cascades from `profiles`

## Consequences

* Easier: the data a person misses can be filled in, and the database, not only the app, says how far back
* Easier: the weekly weight reuses the coach scope and the export of `body_metrics`
* Harder: a profile with a time zone that PostgreSQL does not know uses UTC in the database while the app uses its own check, so the day at the edge can be refused (audit query in migration 0025)
* Harder: two overloads of `save_check_in` exist until the follow up migration removes the six argument one. Migration first and app second is the safe order, and the opposite order is safe too
* Harder: a person can write only the last 15 days. A day older than that stays readable and removable, and cannot be created or edited. This is the product limit asked for in the issue
* Open: the health copy (the five digestive answers, the reminder) needs review by a person with health knowledge before the pilot
* Reverse this if the digestive data should live with nutrition: add the column there, copy, and drop it from the check-in in a later migration

## Update (ADR 0025)

* The six argument `save_check_in` was dropped by migration 0035, and the window now uses `app.in_check_in_window`, with the time zone validated when it is written. The rules of this ADR do not change

## Rollback

* See the header of migration 0025: drop the seven argument `save_check_in`, restore the old insert policy, drop the constraints. The column and the weights are kept unless someone drops them on purpose
