# ADR 0027: End to end tests against the shared QAE project, local runs only

Español: [0027-e2e-tests-against-shared-qae-local-only.es.md](0027-e2e-tests-against-shared-qae-local-only.es.md)

* Status: accepted, merged on 2026-11-14 (PR #204)
* Date: 2026-11-14
* Issue: 56

## Context

* The app signs in through Supabase Auth and reads through PostgREST, so a browser test needs a real Supabase project. gym-dev is the database of the published app and production holds health data: neither can be written by a test suite
* gym-QAE is the shared test project of the repository. Creating and deleting test accounts there needs a database connection, today only the administrator connection string exists
* A GitHub secret holding that string would give any workflow run (and any compromised action or dependency) full access to the QAE database, and the same string shape also opens the other projects if it were ever mixed up

## Decision

* Run the end to end suite only on a developer machine, against gym-QAE, with the guards of `apps/web/e2e/guard.ts` and `packages/db/scripts/qae-only.mjs`
* No CI job, no `workflow_dispatch`, no secrets named `E2E_QAE_DATABASE_URL` or `E2E_SUPABASE_PUBLISHABLE_KEY` in GitHub
* The seed and cleanup scripts delete an account only when it has the marker `e2e_synthetic` in `raw_app_meta_data` and one of the four synthetic addresses (`e2e-...@example.test`). They exit with code 2 when an unmarked account has one of the addresses
* Future option, to be decided in its own ADR before any CI job: a limited database role `e2e_seed`, or a `SECURITY DEFINER` function that only creates and deletes marked accounts, plus a dedicated QAE publishable key. A CI job needs that first
* New packages follow `minimumReleaseAge` of 24 hours in `pnpm-workspace.yaml`. The two week rule for new packages (Playwright 1.64.1 is from 2026-10-14) is checked by hand

## Consequences

* The suite does not run on pull requests and it is not a required check. The owner runs it before releases and after changes to the main flows
* QAE must have CAPTCHA protection off while the suite runs, and its migrations applied
* The suite and the other users of QAE share the project: the marker rule keeps the cleanup away from accounts that are not ours
* If the limited role is built later, this ADR is superseded by the one that adds the CI job
