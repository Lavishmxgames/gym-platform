Español: [e2e.es.md](e2e.es.md)

# End to end tests

Decision: ADR 0027.

## Overview

* The tests use Playwright and a real browser (Chromium) against a local Next.js server (`next dev`)
* They run only against the gym-QAE Supabase project and only on your machine
* They never run against gym-dev or production
* A bare local PostgreSQL is not enough, because the app needs the Supabase API (Auth and PostgREST)
* CI never runs them. There is no GitHub Actions workflow and no CI credential for QAE
* This is on purpose: `DATABASE_URL` is an administrator credential and is not given to GitHub
* The owner runs the suite before releases and after changes to the main flows

## Guards

* `apps/web/e2e/guard.ts` requires the URL to be exactly the QAE one and the key to be a public key (a secret or service role key is refused). The URL pin ties the key to QAE
* `packages/db/scripts/qae-only.mjs` requires the database connection to be the QAE one
* If a guard fails, the run aborts
* The server is never reused, and `apps/web/.env.local` (which may point to gym-dev) is not used
* The variables of the suite win over it
* Nothing is printed: no database URL, no keys, no passwords
* Traces are off, because they can hold what was typed and the session

## Test accounts

* The accounts are synthetic: `e2e-...@example.test`
* The password is random, generated when the seed script runs, and written only to `apps/web/.env.e2e.local`, which git ignores
* Each account carries the marker `e2e_synthetic` in `raw_app_meta_data`
* Only accounts with the marker and one of the four fixed addresses are ever deleted
* If an account with one of those addresses exists without the marker, the seed stops with exit code 2
* In that case the cleanup skips the account and reports how many it skipped

## Variables

Names only. Values never go in the repository, an issue or a PR.

* `E2E_SUPABASE_PUBLISHABLE_KEY`: the publishable key (`sb_publishable_...`) of the gym-QAE project. You add it to `apps/web/.env.e2e.local`
* `E2E_SUPABASE_URL`: the public QAE URL, written by the seed script
* `E2E_USER_EMAIL`, `E2E_USER_PASSWORD`, `E2E_MOBILE_USER_EMAIL`, `E2E_MOBILE_USER_PASSWORD`: written by the seed script
* `E2E_NOCONSENT_EMAIL`, `E2E_NOCONSENT_PASSWORD`, `E2E_MOBILE_NOCONSENT_EMAIL`, `E2E_MOBILE_NOCONSENT_PASSWORD`: written by the seed script
* `DATABASE_URL` from `packages/db/.env.qae.local`, or `QAE_ENV_FILE` with the path of that file: only to seed and clean up

## How to run

Requirements:

* Node 24 and `pnpm install`
* The QAE project with the migrations applied (`pnpm db:migrate:qae` in `packages/db`)
* CAPTCHA protection off in Supabase QAE while the tests run
* A minimum password length in QAE that accepts the passwords of the test accounts (32 characters)

Steps:

1. Download the browser. It is a separate and explicit step, because there are no install scripts: `pnpm --filter @gym/web e2e:browsers`
2. Create the accounts: `pnpm --filter @gym/db e2e:seed`
3. Add `E2E_SUPABASE_PUBLISHABLE_KEY=...` to `apps/web/.env.e2e.local`
4. Run the suite: `pnpm --filter @gym/web e2e`
5. Clean up: `pnpm --filter @gym/db e2e:cleanup`

Notes:

* The seed deletes and recreates the marked accounts, so every run starts without data
* Repeat the seed before every run, because the account without consent works only once
* The suite always uses `next dev`, on port 3100 unless `E2E_PORT` sets another one
* There is no production build mode on purpose: its public values are fixed at build time and could not be proved to be the QAE ones

## What is covered

* Sign in and out, and a wrong password
* The consent gate
* Today, and the check-in of today and of a past day
* Import of the fictitious example routine from `docs/examples`, then program and session views
* Start a workout, add a set with the bar selector in total mode and in plates mode, cancel the finish confirmation, and then finish it
* History and its detail, Progress (with sleep), maxes, the exercise library (search and muscle filter) and the account
* Every flow runs twice: at 1280 px and at 320 px, with its own accounts and data
* Both sizes check that the page does not scroll sideways
* Status: 33 tests (15 flows at 1280 px, 15 at 320 px and 3 setup steps) passed two runs in a row against gym-QAE, with the seed repeated before each one

## What is not covered

* Nutrition flows. The warmup only compiles the nutrition routes, no spec uses them
* Sign up. The suite signs in with seeded accounts and never creates an account through the form
* The second factor (issue 130). No spec exists. A spec would read the text secret that the enrollment page shows and compute the code with RFC 6238, so no fixed seed is needed, see [mfa.md](mfa.md). Unverified, never run
* Anything in CI, because CI never runs this suite

## Cold start and waits

* `next dev` compiles each route on its first visit, and that can take longer than the 20 s of an assertion
* A `warmup` project (`apps/web/e2e/warmup.setup.ts`) runs before the flows
* It only reads and creates no data. It uses the session of the desktop account and goes through the same guarded page and the same QAE guard
* It visits each route family once. For dynamic routes it uses ids that do not exist. A 404 or a redirect is fine, because the route was compiled to answer
* The long wait (600 s in total, 180 s per page) lives only in that step, the one place where a cold compile is expected
* The assertions of the flows stay at 20 s, so a page that is really slow still fails

## Rules learned

* Redirect people without consent straight to `/app/consent` after sign in
* A chain of two redirects (`/app`, then the layout to `/app/consent`) made `next dev` request the same page again and again without drawing it
* `signInAction` follows this rule. If the profile cannot be read, it goes to `/app` and the gate of the app decides
* A loop with the same symptom was reproduced on a production build and fixed in the layout, see the addendum of ADR 0021 (issue 231). The dev server was not checked again
* "Routine activated" is not a toast. It is a status inside the activation form, which sits in the closed "Change start date" section after the page refreshes as active
* Tests check the durable result instead: the "Start date" heading, the "Started on ..." text, and that the activate button is gone

## Dependencies

* `@playwright/test` is pinned to the exact version 1.65.1, published on 2026-11-13
* `minimumReleaseAge` is 24 hours (`pnpm-workspace.yaml`)
* `@supabase/*`, `postgres` and `drizzle-orm` wait 7 days from publication unless the raise fixes a security advisory, see ADR 0033
* pnpm does not enforce the two week age rule for new packages. Check it by hand when a dependency is added or bumped
