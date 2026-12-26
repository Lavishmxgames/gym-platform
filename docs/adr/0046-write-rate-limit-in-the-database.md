# ADR 0046: Rate limit of writes, enforced in the database

Español: [0046-write-rate-limit-in-the-database.es.md](0046-write-rate-limit-in-the-database.es.md)

* Status: proposed
* Date: 2026-12-26
* Issue: 100. Related: ADR 0030 (row caps), ADR 0044 (attempt limits before sign in), ADR 0011 (no service key), migration 0019

## Context

* A person with a session, or a stolen one, can call the REST API without our app and repeat writes without end. Row caps and size limits bound how much is kept, not how fast it is written
* Supabase limits only sign in and email. A limit in server actions or in the proxy does not hold against a direct call, and the project rule is that access is enforced in the database
* ADR 0044 counts attempts before sign in, with keyed hashes, because there is no session there. Here there is always a session, so the limit can follow `auth.uid()` and cover every caller of the API
* Real use has bursts: a workout logged late, a day of food entered at night, a program or a menu imported in one call. The limits must not block them
* `/api/csp-report` is public, has no person and writes nothing but a capped log line

## Options

* A. Count in the server actions (an RPC called first). Simple, but a direct API call skips it, and every action needs the call
* B. Limit at the edge (Vercel WAF rules). Useful for floods, not per person, and not available on every plan, see traffic-floods.md
* C. Reuse the ADR 0044 functions with hashed keys. They are open to anon on purpose and need a server secret. A signed in write has a session, so a hash adds nothing and the public functions would stay a bigger surface
* D. Statement level triggers on the tables a person writes, with a private counter per person and bucket. Holds for any caller, adds no function an API role can run

## Decision

* Option D. Migration 0050 adds the table `write_throttle` (row level security, no policy, no grant) and the trigger function `app.limit_write_rate(bucket)`, SECURITY DEFINER with an empty search_path, closed to every API role. It is listed as kind `trigger` in `backdoors.test.ts`
* It counts ONE write per transaction, so a program import, a saved check-in or a multi row insert count once. Row caps still bound the rows. Edits count, deletes do not (they are bounded by the rows that exist)
* Fixed window of 10 minutes per person and bucket. Over the limit the trigger raises SQLSTATE `GY429` with a fixed message and the transaction rolls back, so a refused write counts for nothing
* Buckets and limits: workout sets 200, workout logs 40, check ins 40, maxes 60, food log 200, water 100, nutrition setup 60, own profile settings 30, library (exercises, foods, bars, programs and their parts, menus and menu lines) 60, health samples 200 (a batch is one call), coach links 60. The guard test also reads column level grants Reasoning in [write-limits.md](../write-limits.md)
* It counts only a session person with the role `authenticated`. The owner of the database, migrations, restores and the seed are not counted. There is no service key in the app
* Fail closed: if the counter cannot be written, the write fails
* The key is `user_id` with `ON DELETE CASCADE`, the same as `auth_attempts`. It is not hashed: a hash made in the database would need a secret in the database, and the id already sits in every table of the person. No email, no address, no health value. Erasing the account removes the rows
* The app reads only the code `GY429` and shows a translated sentence in es and en. The message of the database is never shown
* `/api/csp-report`: 120 requests per minute per instance, kept in memory, answered with 429 before the body is read. It has no person, stores nothing and a database call on a public route would add a surface

## Consequences

* Easier: one rule for every caller, no change per action, a new table is covered by adding one trigger line
* Harder: a migration to rehearse and apply before the merge, and a table with a trigger that can write many rows per request must be added to a bucket on purpose. Tests that write as a person in a loop must clear the counter
* Accepted: if one person touches two buckets in opposite order in two concurrent transactions the counter rows could deadlock. It is unlikely, and one of the two fails closed with a normal error
* The `write_throttle` row is personal data (a pseudonym: the user id, timing and counts). It leaves with the erasure of the account
* Accepted: the limit is per person, so a person at the limit cannot write to that bucket for up to 10 minutes. The window is fixed, so up to twice the limit can pass across a window edge. A write made as the database owner is not counted. The CSP route limit is per instance. Profile role and consent changes are not counted, they have their own caps
* Rollback: roll the app back first, then drop the triggers, the function and the table (header of 0050). The old app never calls any of it
