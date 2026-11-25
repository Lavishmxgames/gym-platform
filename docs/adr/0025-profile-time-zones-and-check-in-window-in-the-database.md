# ADR 0025: Profile time zones are validated in the database, and the check-in window uses one function

Español: [0025-profile-time-zones-and-check-in-window-in-the-database.es.md](0025-profile-time-zones-and-check-in-window-in-the-database.es.md)

* Status: accepted, merged on 2026-11-14 (PR #197)
* Date: 2026-11-14
* Amends: ADR 0013 (window of the check-in)
* Number: 0024 is the finished workouts ADR, so this one is 0025

## Summary

* Issues 123 and 124, follow up of the check-in (issue 82, ADR 0013). Migration 0035, a single file
* 123: the six argument `public.save_check_in` is removed. Migration 0025 left it for the previous app. The app, the tests, the documents and the SQL were searched: nothing calls it, the app sends `p_digestive_tolerance`. The seven argument one stays, with the same `REVOKE` and `GRANT`
* 124: `profiles.timezone` was free text. A `BEFORE INSERT OR UPDATE OF timezone` trigger requires a name from the IANA database and stores it with its canonical capitalization (`europe/madrid` becomes `Europe/Madrid`). An unknown zone gives 23514 with the fixed prefix `invalid_time_zone`
* The policy `daily_check_ins_insert` read `pg_timezone_names` twice per row and `save_check_in` once more, and compared with case sensitivity while `timezone()` does not. Now there are three `STABLE`, `SECURITY INVOKER` functions, with an empty `search_path`, in the `app` schema: `canonical_time_zone`, `profile_today` and `in_check_in_window`. The policy makes a single evaluation per row. `UTC` answers without querying the view
* The rules do not change: today and up to 14 days back, in the zone of the person, UTC if they have no valid one. The window error of the function now carries the fixed prefix `day_out_of_window`
* A person with an invalid zone that already exists: it is not rewritten and it does not fail. The database and the app use UTC for them, the database does not block their other settings, the settings screen does not offer the saved invalid zone (the default zone is shown) and it is fixed by choosing a real zone. The migration only fixes the capitalization of those that match a name
* The app also adjusts: `isValidTimeZone` no longer accepts offsets such as `+01:00`, which `Intl` accepts and the database does not
* The partial unique index of `body_metrics` was not made (the issue said to consider it): see below
* Order: the migration and the app can go in any order. The migration is not applied to any real database in this PR, it is rehearsed in QAE

## Context

* Migration 0025 added the window of the day as a policy on `daily_check_ins` and a seven argument `save_check_in`, and kept the six argument one for the previous app, with a note to drop it later
* The policy read `pg_timezone_names` twice per row and `save_check_in` once more. The view reads the zone files on every query. With five pilot people it did not matter, and it is easy to fix
* `n.name = p.timezone` is case sensitive, `timezone()` is not. A profile with `europe/madrid` was UTC for the policy and Madrid for `timezone()` and for the app (`Intl`). At the edge of the day the app and the database could disagree, with error 23514 or 42501 and the message `save_failed`
* `profiles.timezone` had only a length CHECK of 64 characters. The settings action validates with `isValidTimeZone`, a direct API call did not
* Health data is sensitive and stays owner only. The window is a product limit and a consistency rule, not an access rule, so no policy gets wider

## Options

Validating the zone when it is written
* A. A CHECK with a function. Rejected: a CHECK must be immutable, this reads a system view that depends on the zone files of the server, and every dump and restore re-runs it. It would also fail the rows that are bad today, or need NOT VALID, which still checks every later update of the row
* B. A foreign key to a table of zone names filled from `pg_timezone_names`. Rejected: a table to keep in step with the server version, and a seed to maintain
* C. A trigger that checks and normalizes only when the zone is new or changes. Chosen

Computing today
* A. Keep the inline expression and fix the comparison to `lower()`. Rejected: three copies of the same scan stay
* B. Trust the stored value (the trigger validated it) and call `timezone(p.timezone, now())` directly. Fast, but a legacy bad value would raise an error or read as a POSIX rule, so the app and the database could disagree
* C. One function that returns the canonical name or `UTC`, `UTC` first so it needs no scan, and two more that build on it. Chosen. A scan is still done for a zone other than `UTC`, once per policy check and once per `save_check_in` (two per save, three before, zero for `UTC`)

Existing bad zones
* A. Rewrite them to `UTC` in the migration. Rejected: the effect is the same as the fallback, and it would hide that the data was bad
* B. Leave them and read them as `UTC` (database and app). Chosen. The audit query counts them

## Decision

* `app.canonical_time_zone(text)` returns the name in the capitalization of `pg_timezone_names`, or NULL. It refuses `posix/` and `right/` copies, offsets, abbreviations, POSIX rules, empty text and anything with spaces, so it accepts what `isValidTimeZone` accepts
* `app.profile_today(uuid)` and `app.in_check_in_window(uuid, date)` read the profile as the caller. Row level security means a person gets their own date and anybody else gets the UTC date
* The policy is `user_id = auth.uid() AND app.in_check_in_window(user_id, checked_on)`, changed with `ALTER POLICY`. `save_check_in` calls `app.profile_today` and keeps the same checks and the same 23514 for the window, now with the prefix `day_out_of_window`
* The trigger function `app.normalize_profile_time_zone` is closed to everybody, like the other trigger functions. The three helpers are in `app` (not exposed as RPC), closed to `PUBLIC` and `anon`, executable by `authenticated` only
* The data fix rewrites the capitalization only, before the trigger exists. Rows with an unknown zone stay as they are
* `isValidTimeZone` in `packages/shared` rejects text that is not made of letters, digits, `_`, `+`, `-` and `/`, starting with a letter, before asking `Intl`. The write server actions keep the consent check first, and none was changed

## Not done

* The partial unique index on `body_metrics (user_id, measured_on)` for `source = 'manual'`. It fails to create if a person has two manual weights on one day, and choosing which to remove is a decision about health data, not a migration detail. It also needs the app to change from a read and then a write to an upsert, and a failed second tap would need its own message. The audit query F of the migration counts the duplicates. Follow up issue when the number is known
* Done afterwards in migration 0036 (issue 199), see the addendum below: the two functions of migration 0026 (`activate_program`, `finish_program`) now call `app.profile_today`

## Consequences

* Easier: one definition of today for the policy and the function, no scan for `UTC`, no capitalization mismatch, and a clear error for a zone that is not a name
* Easier: the six argument overload and its tests are gone, and `function-grants.test.ts` asserts that only the seven argument one exists
* Harder: a zone that `Intl` of a newer browser knows and the server zone files do not is refused by the database. The settings form shows the generic `save_failed` message, and the list the form offers comes from the browser. The error has the fixed prefix `invalid_time_zone` if the app wants to map it later
* Harder: a `BEFORE INSERT` trigger also fires on `COPY` during `pg_restore`, so a dump that holds a profile with a legacy invalid zone fails to load unless triggers are disabled. Run audit query D before any restore or clone
* Harder: a person with a bad zone keeps it until they pick another. The database does not block their other settings, the settings page leaves the bad value out of the list, and the action refuses it if it is sent back. They are read as `UTC`, and the check-in screen already says so
* Open: the scan still costs a few milliseconds for a zone other than `UTC`. A table or a cached setting could remove it if the pilot grows
* Reverse this by the rollback in the header of migration 0035. No data is restored: the capitalization fix is the same zone

## Rollback

* See the header of migration 0035: drop the trigger and its function, put the 0025 policy and body of `save_check_in` back, drop the three helpers. The six argument function can be recreated from migration 0015 if ever needed

## Addendum: program activation uses app.profile_today (issue 199, migration 0036)

* `public.activate_program(uuid, date)` and `public.finish_program(uuid)` (migration 0026, ADR 0015) are replaced with `CREATE OR REPLACE`. The body is the one of 0026, the latest that defines them, with one change each: `v_today := app.profile_today(v_user)` instead of the inline `pg_timezone_names` expression with a case sensitive comparison
* Every check, the advisory lock, the `FOR UPDATE`, the error codes and prefixes (`start_out_of_window`, `program_finished`, `program_not_found`, `invalid_input`), the dates written, SECURITY INVOKER, the empty `search_path` and the grants (no PUBLIC, no anon, EXECUTE for authenticated only) are unchanged
* Same answer for a zone stored with its canonical capitalization and for a profile with no valid zone (both read as UTC). The PGlite tests run the same inputs on a database before 0036 and one after it, at the edges of the window (15 and 14 days back, today, 90 and 91 days ahead), for UTC+14, UTC-12, daylight saving zones, half hour and 45 minute offsets, zone files that are abbreviations, and invalid values
* The only differences come from data that migration 0035 already fixed or now stops: a zone stored with other capitalization (the old expression read UTC, the new one reads the zone the person meant), and a `posix/` or `right/` name. Audit query D in the header of 0036 counts the people affected, expected 0
* There is one definition of today now, so a future change of the rule happens in one place. No new ADR: this completes the decision of this one
