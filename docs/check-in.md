Español: [check-in.es.md](check-in.es.md)

# Daily check-in

The daily check-in is what the person reports about a day. It is subjective data, owned by the person. It is not prescribed data and not a workout record.

## What a person can do

* Record, for a day: sleep hours and quality, how hard the session felt, how the stomach felt, discomfort by zone with an intensity, and a short note
* Fill in today, or a day they forgot, up to 14 days back. Never a future day
* Edit a day that already has an entry. Saving twice for a day updates the same row
* Remove a day. Its discomforts go with it
* Record a weekly weight in the same screen, see [Weekly weight](#weekly-weight)
* Hide the weight in the settings

## Rules

* Every field is optional, but an empty check-in is not saved. Digestive tolerance counts as an answer
* Sleep hours: 0 to 24 in steps of 0.1. Sleep quality: 1 to 5. Session effort: 1 to 10. Digestive tolerance: 1 to 5. Discomfort intensity: 1 to 10. Notes: up to 500 characters, with no
  control characters
* Zones: neck, shoulder, elbow, wrist, upper back, lower back, hip, knee, ankle, foot, other. A zone appears once per day
* Digestive tolerance words: very uncomfortable, uncomfortable, so-so, comfortable, very comfortable. It says how the stomach felt and nothing else
* `session_effort` is how hard the day session felt. It is separate from the effort of each set in the workout log
* Access: only the owner reads and writes, enforced by row level security. A coach with any scope reads nothing, and neither does an admin. See [ADR 0010](adr/0010-daily-check-in-access.md)
* Deleting the account removes every check-in

### Days and time zones

* Today is the date in `profiles.timezone`. The form says which zone it uses, and says so when the profile has none that works and UTC is used
* The window is today and the 14 days before it (`CHECK_IN_MAX_DAYS_BACK`). The database enforces it
* The chosen day comes from `?day=YYYY-MM-DD` in a plain GET form that holds no health data. A day outside the window, a future day or a value that is not a date falls back to today and says so
* The form sends the day in a hidden field `checkedOn`. The action does not trust it. It computes today in the zone of the profile and refuses a later day (`day_future`) or an older one
  (`day_too_old`)
* The insert policy of `daily_check_ins` is `user_id = auth.uid() AND app.in_check_in_window(user_id, checked_on)`
* `save_check_in` checks the same window and answers 23514 with a message that starts with `day_out_of_window`
* Days older than the window that already exist stay readable and removable, and cannot be edited
* `profiles.timezone` must be a name of the IANA database. The trigger `profiles_normalize_time_zone` stores it with canonical capitalization and refuses anything else (offsets,
  abbreviations that are not listed, `posix/` copies, spaces, empty) with the prefix `invalid_time_zone`
* Decision records: [ADR 0013](adr/0013-checkin-digestive-tolerance-weight-and-day-window.md) and [ADR 0025](adr/0025-profile-time-zones-and-check-in-window-in-the-database.md)

### Safety notice

* The screen always shows a fixed notice: if you feel unwell, stop and seek medical help or local emergency services. It has no symptom list and no triage
* From intensity 7 in a zone (`STRONG_DISCOMFORT_INTENSITY`) an extra notice suggests stopping and talking to a health professional. It shows inside that zone, in a `role="status"` region
* That threshold is the only place where the numbers are interpreted. There is no score, trend or advice

## Screen

* Route: `/app/check-in`
* The header shows the status of the chosen day: done, pending or no entry
* A day picker (a compact `details`, plain GET) and a strip of the last 7 days. Each day of the strip links to `?day=` and is named by the day and its state
* The check-in form: sleep, how you feel, discomfort, notes, and a save bar
* Scales (sleep quality, effort, stomach, discomfort intensity) are radio groups built by `ScaleField` in `apps/web/src/components/ui/scale-field.tsx`. Each has an explicit "no answer"
  option that sends an empty value. The chosen option is shown by border, fill, bold text and a check, not by color alone
* The selected look of a chip uses `:has()`. Where it is missing, the chips still work as radios
* The save bar sticks above the bottom navigation on small screens and is static on desktop and on short viewports. It holds the status region
* A field focused by the keyboard is scrolled clear of the sticky bar (`keepClearOfBar`)
* The recent list shows up to 15 entries (today and the 14 days before), each with a Remove button. Removing asks for a second tap
* Each problem is shown next to its field and linked with `aria-describedby`. After a failed save the focus goes to the first field with a problem. The fields keep what was typed, because
  the form is sent from a handler
* The check-in form and the weight form are sent from a handler, and their button is disabled until React hydrates. This keeps a native submit from becoming a GET with health answers in the
  address. Without JavaScript the person can read the page and choose a day, but cannot save
* Nothing from the answers goes to logs, and error messages never contain the answers
* The sleep and effort values also appear on the progress screen at `/app/progress`

## Weekly weight

* A separate small form under the check-in. The unit of the profile is preselected, kg or lb, switchable per entry
* `saveWeeklyWeightAction` validates with `weeklyWeightInputSchema`, converts to kg, and stores a row in `body_metrics` with `source = manual` and today in the time zone of the profile
* A second weight on the same day replaces the first. This is a check then write, so two taps at the same instant could leave two rows
* The range is 20 to 500 kg, checked by the action and by the database
* The screen shows the last weight in the unit of the profile
* The weekly reminder shows only when there is no weight or the last one is 7 days old or more (`WEIGHT_REMINDER_DAYS`, days counted in the time zone of the profile). It has no counter and
  blocks nothing
* `profiles.hide_weight` ([ADR 0017](adr/0017-hide-weight-preference-and-finished-workout-text.md)): the weight form is collapsed behind an optional link, with no reminder and no last
  weight, and the page does not read the weights. The dashboard and progress screens show no weight either. Stored weights are kept, exported and erased as usual
* A failed weight read is its own block error. The rest of the page works. A failed check-in or profile read stops the page with the error page
* Coaches read `body_metrics` only with the `body_metrics` scope

## Server actions

* `apps/web/src/app/actions/check-in.ts`: `saveCheckInAction`, `saveWeeklyWeightAction`, `deleteCheckInAction`
* `saveCheckInAction` reads the profile for the zone, checks the day, validates with `checkInInputSchema`, and makes one call to `public.save_check_in`. There is no other write
* `buildCheckInRecord` builds the columns with no owner and no day
* Errors tell apart wrong data (with the field, including the day), a rejected write and an unavailable service

## Database objects

* Tables: `daily_check_ins`, `check_in_discomforts`, `body_metrics`. See [Performed](data-model.md#performed) in the data model
* `daily_check_ins` has a unique key on `user_id` and `checked_on`, and a CHECK of `checked_on` from 2020-01-01
* Row level security on both check-in tables for `authenticated` only. Select, insert, update and delete are one policy each, for `user_id = auth.uid()`. Discomforts check the owner through
  their check-in. `anon` has no privilege
* Only `sleep_hours`, `sleep_quality`, `session_effort`, `digestive_tolerance` and `notes` can be updated, and only `intensity` on a discomfort. The owner, the day and the zone never change
* `public.save_check_in(p_day, p_sleep_hours, p_sleep_quality, p_session_effort, p_notes, p_discomforts, p_digestive_tolerance)`: one transaction. It upserts the day on (`user_id`,
  `checked_on`), upserts the zones, and deletes the zones no longer in the list
* It is `SECURITY INVOKER` with an empty search path, executable by `authenticated` only, with no owner argument. It refuses a signed out caller (42501), a day outside the window, more than
  11 zones, a repeated zone, and an entry that is not an object with a zone and an intensity (23514)
* `app.canonical_time_zone(text)`, `app.profile_today(uuid)` and `app.in_check_in_window(uuid, date)` are `STABLE`, `SECURITY INVOKER`, with an empty search path, executable by `authenticated` only
* Two saves at the same moment are expected to end with the last one winning. This follows from the row locks of `INSERT ... ON CONFLICT DO UPDATE` and is not proven by a concurrency test

## Tests

* `packages/db/src/check-in.test.ts`, `check-in-save.test.ts`, `check-in-window.test.ts`, `check-in-contract.test.ts`, `checkin-cleanup.test.ts`, `checkin-time-zones.test.ts`, `body-weight.test.ts`
* `packages/db/src/account-export.test.ts` and `account-erasure.test.ts`: digestive tolerance and weight are in the export and gone after erasure
* `packages/shared/src/check-in.test.ts` and `body-weight.test.ts`
* `apps/web/src/app/actions/check-in.test.ts`
* `apps/web/src/app/[locale]/app/check-in/check-in-page.test.ts`
* Components: `check-in-form.test.ts`, `weekly-weight-form.test.ts`, `check-in-layout.test.ts`, `check-in-focus.test.ts` (jsdom), `ui/scale-field.test.ts`
* End to end: `apps/web/e2e/10-today-check-in.spec.ts`, see [e2e.md](e2e.md)

## Not done yet

* A coach scope for check-ins does not exist. Check-ins are owner only
* There is no trend view of check-in data
* A zone name that the browser knows and the server PostgreSQL does not is refused by the database when the person saves it, with the generic save error
* Saving without JavaScript is not supported
* One manual weight per day is not enforced by a unique index, see ADR 0025
