# ADR 0035: A past session is logged with its date, limited by the database

Español: [0035-log-a-past-session-with-its-date.es.md](0035-log-a-past-session-with-its-date.es.md)

* Status: accepted on 2026-11-29 (PR #335). The owner confirmed the same day that today and yesterday are always accepted and that finished routines accept past days
* Date: 2026-11-29
* Amends: [ADR 0024](0024-finished-workouts-read-only-in-the-database.md), only to freeze the day of a finished workout

## Context

* Issue 325. Starting a past session dated its log today. The history and the last logged weight then showed a day that was not the real one, and a finished workout cannot be deleted
* Design approved by the owner on 2026-11-28, screen D: the person chooses the planned day (default), today or another day, from the start of the routine to today, never the future
* Nothing in the database limited `workout_logs.performed_on`. The policy `workout_logs_update` only asks that the log is the own one, so a direct API call could also move the day of a finished workout
* The app deploys on merge, and the previous app must keep working with the new schema

## Options

Where the limit lives
* A. Only the app. Rejected: a direct API call skips it
* B. A CHECK constraint. Rejected: it cannot depend on today or on another table
* C. A policy `WITH CHECK` on insert and update, as the check-in does. Rejected: an update policy runs on every update, so finishing a log whose routine start moved later would fail, and it cannot compare with the old row
* D. A function as the only way to create a log. Rejected: the previous app inserts directly, and revoking that breaks it
* E. A trigger on insert and on a change of the day or of the session. Chosen

The day before today
* A. Only today for a free workout and for a routine that has not started. Strict, but a start at midnight can fail, because the app reads today a moment before the database does
* B. Today and yesterday always. Chosen

Last logged weight in a past log
* A. The newest day of all. A past session would start from a weight lifted later, also after saving its own sets
* B. The newest up to the day of the log. Chosen

## Decision

* Migration `0044_workout_log_day_window`: the trigger `workout_logs_day_window` with `app.check_workout_log_day()`, SECURITY INVOKER and an empty `search_path`
* Today is `app.profile_today`, the date in the time zone of the profile (ADR 0025)
* A day is accepted from the floor to today. The floor is the start of the routine of the session when that routine is not a draft and starts before yesterday, else yesterday
* The rule runs on insert, and on an update that changes the day or links the log to another session. Finishing, notes and clearing the link are not checked
* A finished log keeps its day and cannot move to another session: 55000 `date_of_finished_workout`. A day outside the limits: 23514 `performed_on_out_of_window`
* It binds whoever row level security binds on the table: a person with their own token. Who may write is still decided by the policies
* Not bound: the owner of the database, foreign key actions, a role that bypasses row level security (the service role) and code inside a SECURITY DEFINER function of such a role. No function writes the day or the session today, and a database test reads `pg_proc` to notice a new one
* Rows already stored are not checked or rewritten
* The app offers the choice on the session page when the planned day is before today and the routine is active or finished and has started. It accepts today, or a day from the start of the routine
* A start with no day, from Today or for a session of today or later, is dated today as before
* "Last" follows the day of the log: the last logged weight is the newest day up to the day of the open log, and the progress pages order sets by that day
* The open log shows the loads of the 1RM measured on or before its day, the one the saved copy uses
* A log dated before the day it was opened shows no duration and no hours, and its open panels, its finish control and the confirmation name its day
* A start that resumes an open log of another day than asked says so on the log, with the date
* A date typed next to another choice is refused, never ignored

## Consequences

* Easier: a session done on another day is kept with its real date, in the history, the weeks and the progress
* The database refuses a future day and an old day for every caller that row level security binds. A free workout can go back one day only
* A person can still move the start of their own routine through the API (ADR 0034) and then log older days. The limit ahead does not depend on it
* "Never in the future" is relative to the time zone of the profile, which the person may change. A day can be ahead of the date in another zone, UTC included
* A routine that moves its start later leaves older logs as they are
* A finished routine accepts past sessions up to today, also after its end date. Limiting it to the end date would be a new decision
* `started_at` and `ended_at` stay the moments of opening and finishing. Sets have no day of their own
* The page of a session still shows loads from the current 1RM. The open log shows the ones of the chosen day
* Reverse this: roll back the app, then run the rollback in the header of migration 0044. No data is lost
