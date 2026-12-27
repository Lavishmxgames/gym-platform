Español: [environments.es.md](environments.es.md)

# Environments

* Setup steps: [setup.md](setup.md)
* Values are never written here. Only names and places

## Environments and Supabase projects

* Local: the project named in `apps/web/.env.local`. See [setup.md](setup.md)
* gym-dev: the database of the published app. Vercel Production uses it. Migrations reach it with `packages/db/.env.dev.local`
* gym-QAE: the test database. Vercel Preview uses it. Migration rehearsals and the end to end tests use it
* Region, confirmed in the dashboards on 2026-12-24: Supabase `eu-central-1` (Frankfurt) and the Vercel functions `fra1` (Frankfurt). The privacy notice states both, so change the notice and its version if either one moves
* The region is pinned in `apps/web/vercel.json` with `"regions": ["fra1"]`, so a dashboard change cannot move the functions. The file is in CODEOWNERS and a test checks it
* Vercel reads `vercel.json` from the project Root Directory, which must be `apps/web`. Check it when you link a new Vercel project, and keep `fra1` in the project settings too
* Vercel Production: gym-dev. The Vercel project is linked to the repository `Lavishmxgames/gym-platform` since 2026-12-24 and Production tracks `main`
* Vercel Preview: gym-QAE. deployment protection is on for Preview
* Vercel skips the build when everything since the last successful deployment of the branch is documentation: `*.md`, `docs/` and `.claude/` (`scripts/vercel-ignore-build.mjs`). Only Preview builds are skipped, Production always builds. Any doubt builds, also a redeploy of the same commit, and a last deployment more than about 10 commits back. After changing a Preview variable, redeploy the last built deployment and not a skipped one
* The first deployment of a branch builds, since there is nothing to compare with. Branches named `docs/**` are never deployed, so do not put code in them
* A skipped build still counts in the deployment quota of Vercel. Only the `docs/**` rule avoids the deployment itself
* It needs "Enable access to System Environment Variables" on in the Vercel project. Without it every build runs
* The Vercel Node setting is 24.x
* Supabase sends authentication emails through a custom SMTP provider, Brevo
* The Supabase plan is Free and has no automatic backups. Encrypted local backups are used, see [backups.md](backups.md) and ADR 0031

State set by hand in the Vercel dashboard:

* Checked on 2026-11-16: Production and Preview each had `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and no other variable
* `NUTRITION_ENABLED` is `true` in Production only, since 2026-11-30. `CSP_ENFORCE` is not set in any Vercel environment
* `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set in Production only, since 2026-12-01

## Variables

### apps/web/.env.local

* `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  * Required. `apps/web/src/lib/supabase/env.ts` throws when either is missing
  * Both are public and safe for the browser. Row level security protects the data
  * A build without them does not fail. Only a request that needs them fails
* `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
  * Optional. Without it there is no CAPTCHA and nothing changes
  * Public by design. Set it in Vercel for Production only, never Preview
  * `NEXT_PUBLIC_` values are read when the app is built, so redeploy after changing one
  * Steps: [runbooks.md](runbooks.md) and [pilot-invitations.md](pilot-invitations.md)
* `CSP_ENFORCE`
  * Optional. With the exact text `true` the content policy blocks violations. Otherwise it only reports them
  * Code: `apps/web/src/lib/csp.ts`. Decision: ADR 0008
* `AUTH_THROTTLE_SECRET`
  * Required, server only, never `NEXT_PUBLIC_`. At least 32 random characters. It keys the hashes of the sign in and recovery attempt limits
  * Without it sign in and recovery answer "unavailable". There is no default value. Set it in Vercel for Production and Preview and in `apps/web/.env.local`
  * Code: `apps/web/src/lib/auth-throttle.ts`. Decision: ADR 0044. Not a database password, rotating it only resets the counters
* `NUTRITION_ENABLED`
  * Optional, server only, never `NEXT_PUBLIC_`. The whole nutrition feature is on only when the value is exactly `true`
  * Code: `apps/web/src/lib/nutrition-switch.ts`. Decision: ADR 0029, addendum
  * To try it locally, set it in `apps/web/.env.local`. See [nutrition.md](nutrition.md)
  * Turn it on in Production only after the health review. See [runbooks.md](runbooks.md)

### packages/db/.env.dev.local and packages/db/.env.qae.local

* `DATABASE_URL`
  * The Session pooler connection string, one line in each file. It gives full access to the database
  * `.env.dev.local` points to gym-dev. `.env.qae.local` points to gym-QAE
  * Migrations and backups use it from both files. The end to end seed and cleanup scripts use the QAE file only. Never `NEXT_PUBLIC_`
  * `pnpm db:migrate` reads `DATABASE_URL` from the environment and no file. `packages/db/drizzle.config.ts` explains why
  * It is not given to GitHub Actions. See [e2e.md](e2e.md)

### apps/web/.env.e2e.local

* Only for gym-QAE, never gym-dev or Production. See [e2e.md](e2e.md)
* `E2E_SUPABASE_URL` and the `E2E_` account variables are written by the seed script
* `E2E_SUPABASE_PUBLISHABLE_KEY` is added by hand
* `apps/web/e2e/guard.ts` refuses any project other than gym-QAE

### Other

* `SUPABASE_SECRET_KEY`: not used. Do not create it
* `PRIVACY_NOTICE_FINAL`: set to `1` for the tests on the day the privacy notice goes to the real people. Normal CI leaves it unset
* `QAE_ENV_FILE`: path of a `.env.qae.local` from another checkout, read by `packages/db/scripts/e2e-common.mjs`
* `BACKUP_TEST_PASSPHRASE_FILE`: only for backup rehearsals on gym-QAE. See [backups.md](backups.md)
* `CONCURRENCY_DATABASE_URL`, `CONCURRENCY_REPETITIONS` and `CONFIRM_THROWAWAY_DB`: for the concurrency scripts, only against a local throwaway PostgreSQL. See `packages/db/README.md`

## Who changes what

* Vercel variables, Supabase dashboard settings and Cloudflare settings are changed by hand by the owner. See [pilot-invitations.md](pilot-invitations.md)
* Migrations are rehearsed on gym-QAE and then applied to gym-dev. An agent never applies a migration file. See [migrations.md](migrations.md)
* Code and documents change through pull requests that are squash merged. See [CONTRIBUTING.md](../CONTRIBUTING.md)
* `main` is protected by a GitHub ruleset: only the owner merges into it. Changes go through pull requests and are squash merged
