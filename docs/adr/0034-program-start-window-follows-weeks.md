# ADR 0034: A program may start further back while today is still inside it

Español: [0034-program-start-window-follows-weeks.es.md](0034-program-start-window-follows-weeks.es.md)

* Status: accepted, merged on 2026-11-28 (PR #317). The owner confirmed the 14 day floor the same day
* Date: 2026-11-28
* Amends: [ADR 0015](0015-one-active-program-per-person.md), only the date window of a program
* Amended by: [ADR 0036](0036-program-status-only-through-functions.md), how the window is enforced

## Context

* Issue 314. ADR 0015 set the start date of a program from 14 days back to 90 days ahead of today
* A block that started earlier, for example an imported one that is 26 days in, could not be activated with its real date. Its weeks then drifted from their labels and phases
* Owner decision of 2026-11-28: widen the activation window backwards. No program may get a narrower window than before

## Options

* A. The start may go back only while today is still inside the program: a program of 1 or 2 weeks, or with none, would go back less than before
* B. "Start at week N": the person picks a week instead of a date. It needs a second way to say where a program is. Not built, by the owner decision
* C. A larger fixed number of days: any number is too short for some blocks
* D. Option A, never less than 14 days back: nothing gets narrower, but a block of 1 or 2 weeks can start already over

## Decision

* Option D. With N weeks, the start goes back the greater of 14 days and 7 N minus 1 days, and ahead up to 90 days
* N is the number of weeks the program has (rows of `program_weeks`), the same count the app uses to tell the current week
* A program with no weeks goes back 14 days
* Today is still the date in the time zone of the profile (`app.profile_today`, ADR 0025). The limit ahead does not change
* The same rule applies when the start date of the active program is moved
* The app (`programStartWindow` in `packages/shared`) and the database function `public.activate_program` (migration 0043) apply the same rule
* The function checks the limit back after the owner check and the finished check, under the same locks, so it says nothing about the program of another person
* A date too far back keeps code 23514 and the prefix `start_out_of_window`
* Menus keep 14 days back and 90 ahead (ADR 0030). The check-in window does not change

## Consequences

* Easier: a block that is under way is activated with its real date and shows its real week
* No program gets a narrower window. With no weeks, 1 week or 2 weeks it is the same as before
* "Today is inside the program" does not hold for 1 and 2 week programs: with a start up to 14 days back they can be over already, and show as ended
* A start further back also moves the end of the program that was active: the day before the new start, never before its own start. It can end before workouts that were logged for it
* Logged workouts, sets and their copies do not change. Sessions of past days with no finished workout show as not done
* The window is checked when the date is set. Rows already stored are not checked again
* The function is the rule of the app path. The update grant on `programs` that ADR 0015 relies on still lets a direct API call write `starts_on`. Closing it would be a separate change, as done for menus
* Reverse this: run the rollback in the header of migration 0043 after rolling back the app. No data is lost
