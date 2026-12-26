Español: [write-limits.es.md](write-limits.es.md)

# Rate limit of writes

* Work of issue 100, from the review of direct attacks on the backend ([backend-attacks.md](backend-attacks.md))
* Decision: [ADR 0046](adr/0046-write-rate-limit-in-the-database.md). Migration 0050. Related: [bots-abuse.md](bots-abuse.md) for the attempts before sign in
* Reused, not repeated: [security.md](security.md), [data-model.md](data-model.md), [backdoors.md](backdoors.md)

## The problem

* The server actions and routes that write had no limit of their own. The database caps rows and sizes, but a person with a session, or a stolen one, could repeat writes as fast as the API answers
* A limit in our server code or in the proxy does not stop a direct call of the REST API, so the limit lives in the database like the caps

## How it works

* The table `write_throttle` has one row per person and bucket: a count, the start of a fixed window and the id of the last transaction that counted. No policy and no grant, only the trigger function touches it
* A statement level `BEFORE INSERT OR UPDATE` trigger on each table a person writes calls `app.limit_write_rate(bucket)`
  * It reads `auth.uid()`, so it counts only the session person, never a value sent in the row
  * It counts ONE write per transaction. A program import, a saved check-in or a multi row insert count once. Row caps still bound the rows
  * Over the limit it raises SQLSTATE `GY429` with a fixed message and the transaction rolls back. A refused write is not stored and is not counted
  * It does nothing when there is no session or the role is not `authenticated` (the owner, migrations, restores, the seed)
* Edits count, deletes do not. A delete is bounded by the rows that exist, and every row cost one counted insert
* The window is 10 minutes, fixed, and starts with the first counted write. After it ends the count starts over
* Fail closed: if the counter cannot be written, the write fails

## Buckets and limits

| Bucket | Tables | Limit per 10 minutes | Why this number |
| --- | --- | --- | --- |
| `workout_sets` | `set_logs` | 200 | A heavy session has about 100 sets. 200 allows logging it late, with edits, at one every 3 seconds |
| `workout_logs` | `workout_logs`, `run_logs`, `workout_log_prescriptions` | 40 | Start, finish and discard of a few workouts |
| `check_ins` | `daily_check_ins`, `check_in_discomforts`, `body_metrics` | 40 | One check in is one call. 40 allows many corrections |
| `maxes` | `one_rep_maxes`, `test_results`, `goals` | 60 | A person enters a handful of maxes at once, for each exercise |
| `food_log` | `food_logs` | 200 | A day of food entered at night, or a menu copied line by line |
| `water` | `water_logs` | 100 | The daily cap is 50 additions per day (ADR 0030), this stops the rest of the speed |
| `nutrition_setup` | `nutrition_targets`, `nutrition_preferences` | 60 | Targets and switches change rarely |
| `profile` | `profiles`, only the own settings | 30 | Display name, units, height, time zone. Role and consent are not counted, they have their own caps |
| `library` | `exercises`, `exercise_translations`, `foods`, `food_portions`, `bars`, `meal_plan_items`, `meal_plans`, `programs` and its parts (`program_phases`, `program_weeks`, `workouts`, `workout_sections`, `workout_exercises`, `run_plans`, `plan_revisions`) | 60 | Creating and editing exercises, foods, programs and menus, including imports (one call counts once). An own food is two calls (the food and its portions), so about 30 foods per 10 minutes. Review with real use |
| `health_samples` | `health_samples` | 200 | A sync sends a batch. One call with many rows counts once |
| `coach_links` | `coach_clients` | 60 | Requests to a coach and the answers. Above the cap of 50 pending requests per coach (migration 0009), which still applies |

* Normal use stays far below. The highest, 200 sets in 10 minutes, is more than one set every 3 seconds for 10 minutes
* A script that repeats a write is stopped within seconds, and at most 200 sets, 30 own foods and so on can be added per 10 minutes by a stolen session
* The limit is per person and bucket. One person at the limit leaves everyone else, and the other buckets of the same person, untouched
* New tables a person writes must be added to a bucket with a trigger. `write-throttle.test.ts` fails when a table with an INSERT or UPDATE grant to `authenticated` has no trigger and no written exception (the list of exceptions is empty)
* Retries and offline replays: a client must send them as ONE call with many rows (one transaction counts once), not as many calls
* A coach who acts for athletes counts against the own counter of the coach, not the one of the athlete. Today no coach writes for an athlete
* A function that writes many tables as the person (`create_program`) counts once per bucket, tested

## What a person sees

* A fixed sentence in Spanish and English: "Too many changes in a short time. Wait a few minutes and try again". It names no counter, limit or bucket
* The app reads only the code `GY429` (`apps/web/src/lib/write-limit.ts`) and maps it to the key `rate_limited` of the screens of sets, maxes, check in, weight, nutrition and programs
* Screens without a key of their own (the own profile settings, exercises, program activation, menus) show the generic "could not save, try again". They never show the message of the database

## `/api/csp-report`

* It is public, has no person, reads no data and stores nothing but a capped log line
* A database counter would need a key for an anonymous caller (an address) and a public function, which ADR 0044 allows only where there is no other way
* So it keeps 120 requests per minute per instance in memory and answers 429 with an empty body before the body is read. A browser sends a few reports per page, so real use is far below
* Each instance counts for itself. This keeps one instance from spending its time on a flood, it is not a limit per person. Vercel WAF rules are the next layer, see [traffic-floods.md](traffic-floods.md)

## Privacy of the counter

* The only personal data is `user_id`, with `ON DELETE CASCADE`: erasing the account removes the rows. It is the same as `auth_attempts` and it is not hashed. A hash made in the database would need a secret in the database, and the id is already in every table of the person
* The table holds counts and a window start. No email, no address, no health value, nothing is logged
* It is not part of the data export, like `auth_attempts`: it is security bookkeeping, not data of the person

## Tests

* `packages/db/src/write-throttle.test.ts`: refusal after the limit, fixed message, nothing stored over the limit, edits count, a new window works, independence of other people and of other buckets, normal use of a whole day passes, one write per transaction, the owner is not counted, no access to the counter, erasure
* `apps/web/src/app/actions/workouts.test.ts` and `apps/web/src/lib/write-limit.test.ts`: the code is mapped to `rate_limited`, nothing of the message is shown, es and en sentences exist
* `apps/web/src/app/api/csp-report/route.test.ts`: the budget per minute, 429 before the body is read
* The guard tests list the new trigger function (`backdoors.test.ts`, `function-grants.test.ts`) and the new table (`rls-audit.test.ts`)

## Owner checklist

* Before the merge of the PR
  * Apply migration 0050 as the owner flow of [migrations.md](migrations.md) says: rehearsal on gym-QAE, then gym-dev
  * Rehearsal: sign in as a test user, add sets in a loop through the API and see the 201st refused with code `GY429` in under 10 minutes, see another test user unaffected
  * The end to end suite on gym-QAE needs the migration too. A suite that writes more than the limits in 10 minutes as one user needs a pause or another user
* After the deploy
  * Use the app for a normal day (log a workout, food and water) and confirm no refusal
* Log the result in the Notion page "Boletin de ciberseguridad"

## Open points

* The window is fixed, so up to twice the limit can pass across the edge of a window
* The `library` limit covers many tables and edits of programs. Review it with real use
* The limits are a first choice for a pilot of five people. Raise a limit with a migration if real use hits it
* The CSP route limit is per instance. A flood spread over many instances is a job for the WAF
* The guard looks at grants on a whole table and on single columns
* Deletes and the changes of role and consent are not counted
* Server actions that read are not limited here
