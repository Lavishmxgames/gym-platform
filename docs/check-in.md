# Daily check-in

## Resumen

* Cada dia la persona puede anotar horas y calidad de sueno, esfuerzo de la sesion (1 a 10), como se sintio su estomago (1 a 5) y molestias por zona con intensidad (1 a 10), mas una nota corta
* Puede completar un dia que olvido: hoy o hasta 14 dias atras, nunca un dia futuro, segun su zona horaria. Un dia que ya tiene registro se edita, no se duplica. La base de datos exige la ventana
* El peso semanal se anota en la misma pantalla y se guarda en `body_metrics` en kg, con un aviso tranquilo si no hay peso en los ultimos 7 dias. Ver ADR 0013
* Es dato subjetivo que escribe la persona. No es lo prescrito ni un registro de entrenamiento, vive en sus propias tablas
* Solo el dueno lo lee y lo escribe, la base de datos lo exige. Un entrenador no lo ve, ver ADR 0010
* La pantalla muestra siempre una linea neutra: si te sientes mal, para y busca ayuda medica o emergencias. No lista sintomas ni hace triaje
* Desde intensidad 7 en una zona aparece un aviso extra que sugiere parar y hablar con un profesional. Es la unica interpretacion de los numeros
* Una persona con conocimiento de salud debe revisar los textos y el umbral antes del piloto

## Screen

* `/app/check-in`: the fixed notice, a day picker, the form for the chosen day, the weekly weight and the last 15 days (today and the 14 before it)
* Layout (issue 135): the header has the status of the day (done, pending, no entry) beside the title, not inside the h1. Then, on a phone and a tablet, the fixed safety notice right under the header (as in the old page), the day picker as a compact `details` ("Change day", a plain GET form, open by itself when the day was refused, reached by keyboard before the long form), the check-in form with four blocks (sleep, how you feel, discomfort, notes) and the save bar closing it, then the weight in its own form (its own title, its own outline button and a line saying it is saved on its own), then the last 7 days (icon and word per day, each one a link to that day). From 1280 px the notice, the day picker and the 7 days are a sticky column on the right and the form and the weight are on the left. The board put the notice at the end and the weight between discomfort and notes: it was refined for prominence of the notice and because the weight is a separate form
* Save bar: below 1024 px and on a viewport at least 32 rem tall it sticks above the bottom navigation (about 4.3 rem tall, the bar sits at 4.5 rem) while the form is on screen and ends with the form, so it never covers the weight, the days or the notice. On a desktop, on a short viewport (which covers 200 percent zoom and a phone turned sideways) and on a very narrow one it is static, the last block of the form. One CSS variable, `--save-bar-space`, feeds the scroll padding of the page and the scroll margin of what carries `data-clear-of-bar` (the strong discomfort notice). A field the keyboard focuses is scrolled clear of the bar (`keepClearOfBar`, with the visual viewport when there is one, and nothing when the bar is static). The strong discomfort notice is announced in the `role="status"` region of its zone and is moved clear of the bar only when the bar covers it, see below. The bar holds the status (`role="status"`), so the saved word and the errors are next to the button. The one filled button of the screen is the check-in save, the weight and the day picker are outline buttons. A failed weight read is its own block error (traced with `traceBlock`, no reminder, no last weight) and the rest of the page works; a failed check-in or profile read still stops the page
* Scales as radio groups (issue 166): sleep quality (1 to 5), effort (1 to 10), stomach (1 to 5) and the intensity of each discomfort zone (1 to 10) are `fieldset`s with a `legend`, built by `ScaleField` in `components/ui/scale-field.tsx`. Each value is a native radio chip of 44 px or more with 16 px text, and the first option is an explicit "No answer" ("None" for a zone) that sends an empty value, so the form data, the names and the server validation are the same as with the selects. Native radios give the keyboard for free: Tab enters the group once and the arrow keys move and select. The chosen chip has a royal border, a tint fill, bold text and a check, not colour alone, and the focus ring is drawn on the chip. The chips wrap, the zones keep 1 column under 360 px, 2 and then 3. After a failed save the focus goes to the fieldset of the first field with a problem. It works the same with and without JavaScript, the person still cannot save before hydration (see Known limits)
* The selected state of a chip needs `:has()` support (Chrome 105, Safari 15.4, Firefox 121). Where it is missing the chips are still working radios with a label, only the selected look is lost, and the browser still tells the checked radio to assistive technology. Not checked in a browser without it
* The strong discomfort notice (intensity 7 or more) shows inside the zone being used, in a `role="status"` region that is always there, so it is announced and sits next to the chips. It is not scrolled into view. When it appears the page checks it against the sticky save bar (`keepClearOfBar` with `reveal`) and scrolls only if the bar covers it, or it is below the bar, just enough to bring it 16 px above the bar. Nothing scrolls when it is already visible, when the bar is static, or while the arrow keys move between chips of a zone that already shows it. Each zone shows its own notice
* The 7 day strip (issue 165): each day is a link to `/app/check-in?day=YYYY-MM-DD`, 44 px or more, named by the day and its state, with no prefetch. The day shown in the form has `aria-current="page"` and the ring. The day picker stays. The window rules are the same, a day outside it falls back to today
* The day picker is a plain GET form (`?day=YYYY-MM-DD`), it holds no health data and works without JavaScript. Default is today, `min` is 14 days back, `max` is today, all in the time zone of the profile. A day outside the window, a future day or something that is not a date falls back to today and says so
* The form edits the entry of the chosen day if there is one. Saving twice for a day updates the same row, the page loads the existing answers when the day already has a check-in
* Digestive tolerance is a radio group from 1 to 5 with words, in the same style as the sleep quality (issue 166). The scale is how the stomach felt and nothing else: 1 very uncomfortable, 2 uncomfortable, 3 so-so, 4 comfortable, 5 very comfortable (es: muy incomodo, incomodo, regular, comodo, muy comodo). The help line says it is only how the person felt. It has no diagnostic wording, no threshold and no advice. It counts as an answer, so a check-in with only this field can be saved
* Weekly weight: a separate small form under the check-in, with the unit of the profile preselected (kg or lb, switchable per entry with the same convert button as the maxes screen). It is stored in kg in `body_metrics` with `source = manual` and the date of today in the time zone of the profile. A second weight on the same day replaces the first. Weights outside 20 to 500 kg are refused by the action and by the database. The screen shows the last weight in the unit of the profile
* A person can choose not to see their weight (`profiles.hide_weight`, migration 0028, ADR 0017, set in the settings). Then the weight form is collapsed behind "Log my weight (optional)", with no reminder and no last weight, and the page does not read the weights. The dashboard shows no weight, chart or reminder either. Weights already stored are kept, exported and erased as before
* The weekly reminder is a quiet note above the weight form. It shows only when there is no weight at all or the last one is 7 days old or older (days counted in the time zone of the profile), and disappears once a weight is saved. It never shows otherwise, has no counter and does not block anything
* Every field is optional but an empty check-in is not saved
* The fixed notice says: if you feel unwell, stop and seek medical help or local emergency services. It has no symptom list and no triage
* From intensity 7 in any zone (`STRONG_DISCOMFORT_INTENSITY`) the form shows an extra notice that suggests stopping and talking to a health professional. This threshold is the only place where the numbers are interpreted, there is no score, trend or advice. A person with health knowledge should review the copy and the threshold before the pilot
* Each recent day has a Remove button, and removing a day removes its discomforts
* Today means the date in the time zone of the profile. The form shows which time zone it uses, and says so when the profile has no valid one and UTC is used
* The form sends the chosen day in a hidden field named `checkedOn`. The action never trusts it: it computes today in the time zone of the profile and refuses a day later than today (`day_future`) or more than 14 days back (`day_too_old`) with an error next to the day title, and the database refuses it again
* The old guard `day_changed` (the day shown differs from today) no longer exists: the day is chosen on purpose and a form loaded at 23:59 still saves under the day it showed while that day is in the window
* Before React hydrates the submit button is disabled (and the form has `method="post"`), so a tap or the Enter key cannot do a native GET that would put the answers in the address, history, logs and Referer. A test renders the server markup and checks this, and another test checks that every form of the app has a server action or a method
* After a failed save the focus goes to the first field with a problem, or to the message when there is none. The word saved disappears as soon as the person edits again
* The fields keep what the person typed after a failed save, the form is sent from a handler and not through the action prop, which would reset it
* Each problem is shown next to its field (hours not in steps of 0.1, out of range, notes too long or with control characters, a repeated zone), linked with `aria-describedby`
* Removing a day asks for a second tap, and the buttons are at least 44 px high

## Data

* `daily_check_ins`: id, user_id, checked_on, sleep_hours (0 to 24, one decimal), sleep_quality (1 to 5), session_effort (1 to 10), digestive_tolerance (1 to 5, nullable, migration 0025), notes (500 characters), created_at, unique on user_id and checked_on
* `body_metrics.weight_kg`: 20 to 500 kg (CHECK added NOT VALID in migration 0025, so rows from before are not refused). Weekly weights are rows with `source = manual`
* `check_in_discomforts`: check_in_id, zone, intensity (1 to 10), primary key on check_in_id and zone. Zones: neck, shoulder, elbow, wrist, upper_back, lower_back, hip, knee, ankle, foot, other
* `session_effort` is how hard the person felt the day's session. It is separate from `workout_logs.perceived_effort` and from the effort of each set, which stay with the performed data of a workout

## Rules in the database (migration 0015)

* Row level security on both tables, `authenticated` only, `anon` has no privilege
* Select, insert, update and delete are one policy each and only for `user_id = auth.uid()`. The discomforts check the owner through their check-in
* `public.save_check_in(day, sleep_hours, sleep_quality, session_effort, notes, discomforts)` (the six argument version of 0015, dropped by migration 0035, see below) does the whole save in one transaction: upsert of the day on (user_id, checked_on), upsert of the zones on (check_in_id, zone) and delete of the zones that are no longer in the list. It is `SECURITY INVOKER` with an empty search path, executable by `authenticated` only, and has no owner argument, the owner is `auth.uid()`. It refuses a signed out caller (42501), a day later than tomorrow in UTC, more than 11 zones, a repeated zone, and an entry that is not an object with a zone and an intensity (23514)
* The day rule of 0015 was only an upper bound (tomorrow in UTC) plus the floor of 2020, replaced by the window of 0025 and 0035 below. An authenticated person can write any past day from 2020 through the function or the table with their own token. The data is their own and only they read it, so this is accepted. The app only ever writes today
* Insert is refused for a day later than tomorrow in UTC (UTC+14 is the furthest ahead). A day before 2020 is a CHECK
* Column grants: only `sleep_hours`, `sleep_quality`, `session_effort` and `notes` can be updated, and only `intensity` on a discomfort. The owner, the day and the zone never change
* No policy uses `app.coach_can`, a coach with every scope reads, writes and removes nothing. Admins neither
* Deleting the account cascades from `profiles`, so every check-in goes with it
* Rollback of 0015 (only after dropping the later migrations): `DROP FUNCTION public.save_check_in(date, numeric, smallint, smallint, text, jsonb, smallint); DROP TABLE public.check_in_discomforts; DROP TABLE public.daily_check_ins; DROP TYPE public.discomfort_zone;`

## Rules added by migration 0025 (issue 82, ADR 0013)

* Column `digestive_tolerance smallint`, nullable, CHECK 1 to 5, update granted to `authenticated`
* The insert policy of `daily_check_ins` allows `checked_on` between today minus 14 days and today, today being the date in `profiles.timezone` (UTC when PostgreSQL does not know the zone). It replaces the old bound of tomorrow in UTC. A CHECK cannot use `now()`, a policy sits where the old rule was and needs no new function. It is also evaluated for the proposed row of `INSERT ... ON CONFLICT DO UPDATE`, so an old day cannot be rewritten through the function
* `save_check_in` has a seventh argument `p_digestive_tolerance` and checks the same window with error 23514 and the message "the day must be today or up to 14 days back". The six argument version of 0015 stayed for the previous app and was dropped by migration 0035 (issue 123)
* Days older than the window that already exist stay readable and removable, and cannot be edited. No policy was added for coaches, check-ins are still owner only (issue 81)
* Weights: `body_metrics` keeps its policies, the owner writes and a coach reads only with the `body_metrics` scope
* Rollback: header of `packages/db/drizzle/0025_checkin_weight_digestive_backfill.sql`

## Rules added by migration 0035 (issues 123 and 124, ADR 0025)

* The six argument `save_check_in` is gone. Nothing called it: the app sends `p_digestive_tolerance`. Only the seven argument one exists, still `SECURITY INVOKER`, empty search path, `authenticated` only. `function-grants.test.ts` asserts it
* `profiles.timezone` is validated when it is written. A trigger (`profiles_normalize_time_zone`, `BEFORE INSERT OR UPDATE OF timezone`) needs a name of the IANA database and stores it with its canonical capitalization (`europe/madrid` becomes `Europe/Madrid`). Anything else (an unknown name, an offset such as `+01:00`, an abbreviation, a `posix/` copy, spaces, empty) is refused with 23514 and the message prefix `invalid_time_zone`. An update that does not change the zone is not checked
* `app.canonical_time_zone(text)`, `app.profile_today(uuid)` and `app.in_check_in_window(uuid, date)` are `STABLE`, `SECURITY INVOKER`, empty search path, executable by `authenticated` only. The insert policy is `user_id = auth.uid() AND app.in_check_in_window(user_id, checked_on)`, one evaluation per row, and `save_check_in` uses `app.profile_today`. `UTC` needs no scan of `pg_timezone_names`
* The rules are the same: today and 14 days back, never a later day, in the time zone of the profile. The window error of the function now starts with `day_out_of_window` (23514)
* A person whose stored zone is not valid (data from before the migration, expected none): nothing is rewritten and nothing fails. The database and the app use UTC for them (the check-in screen says so), the database does not block their other settings (an update that leaves the zone as it is is not checked). The settings page does not offer a stored zone that is not valid, so the person sees the default and picks a real zone, and the action refuses the old value if it is sent back. The migration only rewrites the capitalization of zones that match a name
* Real names such as `EST`, `CET` and `GMT` are accepted, they are in `pg_timezone_names`. Refused: offsets, abbreviations like `PST` that are not listed in `pg_timezone_names`, `posix/` and `right/` copies, spaces and empty text
* The UPDATE policy of `daily_check_ins` has no window (the columns that can change never include the day). Only the function and its upsert are bounded by the window, and the INSERT policy
* `isValidTimeZone` (packages/shared) matches the database: it no longer accepts offsets such as `+01:00`
* Not done: a unique index for one manual weight per day (ADR 0025 explains why)
* Rollback: header of `packages/db/drizzle/0035_checkin_cleanup_and_time_zones.sql`

## How a save works

* `checkInInputSchema` in `packages/shared` validates the answers (notes may not contain control characters, including U+0000) and `buildCheckInRecord` turns them into columns, with no owner and no day
* The action reads the profile for the time zone, checks the chosen day against the window, validates, and makes one call to `save_check_in`. There is no other write
* Because it is one transaction, a failure in the middle changes nothing: the scalars and the zones stay as they were, and repeated saves of the same day never fail. That two saves at the same moment do not fail and the last one wins is reasoning about the row locks of `INSERT ... ON CONFLICT DO UPDATE`, it is not proven: the pglite tests run one statement at a time and there is no real concurrency test
* Errors tell apart wrong data (with the field, including the day), a rejected write and an unavailable service. A failed query on the page stops it with the error page, an empty list would invite the person to enter the day again
* The weekly weight is saved by `saveWeeklyWeightAction`: it validates the number and unit with `weeklyWeightInputSchema`, converts to kg, finds a manual weight of today (update) or inserts one. It is a check then write, two taps at the same instant could leave two rows for the day, which only costs a duplicate point and is not a security issue
* Nothing from the answers goes to logs and the error messages shown never contain the answers

## Tests

* `packages/db/src/check-in.test.ts`: another person reading, writing, forging the owner, moving a row, attaching a discomfort to a check-in of someone else, a coach with every scope, an admin, anonymous visitors, the ranges and text limit, one row per day, the future day, cascades and account deletion
* `packages/db/src/check-in-save.test.ts`: the function creates and edits, removes zones, never errors on repeated saves, leaves everything unchanged when a discomfort or a scalar fails, refuses anonymous, signed out, future days and repeated zones, has no owner argument, and runs as the caller with an empty search path
* `packages/db/src/checkin-cleanup.test.ts`: the six argument function is gone and the seven argument one works, the journal and snapshot chain, no row changes. `packages/db/src/checkin-time-zones.test.ts`: the canonical name for any capitalization, what is refused, the trigger on insert and update, a legacy bad zone, a lower case zone, the window with `America/New_York` and `Europe/Madrid` around the clock change, a stranger, anonymous visitors and the data fix of the migration
* `packages/db/src/check-in-window.test.ts`: today and 14 days back accepted, 15 days back and tomorrow refused, by the policy and by the function, with UTC, UTC+14 and UTC-12 profiles at the edge of the day, an unknown zone falling back to UTC, old days kept readable, edit of an existing day instead of a second row
* `packages/db/src/body-weight.test.ts`: the 20 to 500 kg range on insert and update, owner only, anonymous refused, a coach reads only with the `body_metrics` scope
* `packages/db/src/account-export.test.ts` and `account-erasure.test.ts`: the digestive tolerance and the weight are in the export and gone after the erasure
* `packages/db/src/check-in-contract.test.ts`: the record the app builds is accepted at the edges of every range
* `packages/shared/src/check-in.test.ts` and `body-weight.test.ts`: validation, empty check-in, one decimal of sleep, repeated zones, digestive range, the window of the day, the weight range in kg and lb, the reminder rule
* `apps/web/src/app/actions/check-in.test.ts`: invalid input with the field, the owner never from the form, the window of the day with time zones, the digestive tolerance, the single database call, the weekly weight (kg and lb, range, replace, outages, logs)
* `apps/web/src/app/[locale]/app/check-in/check-in-page.test.ts`: own rows only, the notice, today in the time zone, the day picker and its fallback, the reminder and the unit of the weight, outages and wrong shapes. `check-in-form.test.ts` and `weekly-weight-form.test.ts` render the server markup: POST forms, disabled button, labels in both languages

## Known limits

* A coach scope for check-ins is issue 81, nothing changed there
* The check-in and the weight form are sent from a handler and their button is disabled until React hydrates (so a native submit is never a GET with health answers). Without JavaScript the person can read the page and choose a day, but cannot save. Making the save work without JavaScript needs a server action on the form and gives up keeping the typed values after an error, it is not done here
* The progress screens (per exercise) do not show digestive tolerance or weight, there is no trend view, that belongs to the adaptation of phase 3. The recent days list shows the digestive answer as words
* The five digestive answers and the weekly reminder need a review by a person with health knowledge before the pilot, together with the other copy
* A zone that the browser knows and the PostgreSQL of the server does not (zone files of another version) is refused by the database when the person saves it, with the generic save error. The audit query is in migration 0035
* The form, the confirmation of a removal and the accessibility attributes have no component test yet (issue 56), they are checked by the build and by reading the code
* The extra notice from intensity 7 and the fixed notice need a review by a person with health knowledge before the pilot
* There is no trend view, that belongs to the adaptation of phase 3
* The screens were not tried by a person in a browser yet, they are covered by tests and the build
* Migration 0015 is applied to gym-dev (2026-11-05). Migration 0025 is not applied to any database yet. Migration 0035 is not applied to any database yet, it is rehearsed on QAE first
