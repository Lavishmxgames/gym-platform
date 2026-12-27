# ADR 0039: Storage buckets are private by default

Español: [0039-storage-buckets-private-by-default.es.md](0039-storage-buckets-private-by-default.es.md)

* Status: accepted by the owner on 2026-12-27
* Date: 2026-12-26

## Context

* The project stores no files today. There is no bucket, no `storage.objects` policy and no code that calls `.storage`
* Files such as progress photos or PDFs may come later, and they would be personal and health related data
* A public bucket serves every file to anyone who knows or guesses the URL, and row level security does not apply to it

## Options

* Option A: no rule, decide each bucket when it appears. Simple, but a public bucket can slip in unnoticed
* Option B: private by default, public only with an ADR, and a test that checks the migrations. Small cost, catches the mistake early

## Decision

* We choose option B
* No bucket is created public without an ADR that names the bucket and says why its files hold no personal data
* A bucket that holds personal data is always private
* The required pattern for the first bucket:
  * the bucket is private
  * policies on `storage.objects` allow a person to read and write only their own files, for example by a first folder equal to `auth.uid()`
  * the app serves files with short lived signed links, created on demand, never with a public URL
  * the policies are tested with the same style of test as the tables
* A test in `packages/db/src/storage-buckets.test.ts` scans the migrations and fails on a public bucket unless the same migration cites an existing ADR
* The test reads text outside SQL comments, so an ADR is cited in a string literal, for example `COMMENT ON SCHEMA storage IS 'ADR 0040'`
* If a `supabase/config.toml` with buckets ever appears, the test must scan it too
* The list of real buckets in the Supabase dashboard is checked by the owner, because the repository cannot see it
* Checked on 2026-12-27 with `db:audit` on gym-QAE and gym-dev: no public bucket and no policy on `storage.objects`
* While the app stores no files, `db:audit` also fails on any policy of `storage.objects`. The first bucket changes that check together with its policies and tests

## Consequences

* Public files need a written decision first
* The first bucket needs its own migration, policies and tests, which is more work up front
* The test reads migration text only, so a bucket made by hand in the dashboard is not caught. The owner check covers that
* We would reverse this if the project needs many public assets, and then a dedicated public bucket with its own ADR is the way
