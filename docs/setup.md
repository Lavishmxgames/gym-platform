Español: [setup.es.md](setup.es.md)

# Setup guide

* Environments and variables: [environments.md](environments.md)
* Migrations: [migrations.md](migrations.md)
* Operational tasks: [runbooks.md](runbooks.md)

## Requirements

* Node 24.x, the `engines` field of `package.json`
* The CI floor is the exact version in `MIN_NODE` of `scripts/check-node-version.mjs`, now 24.24.0. CI fails on an older Node
* Check your version with `node scripts/check-node-version.mjs`
* Vercel picks the patch of Node 24 itself and its panel only shows `24.x`. Every build runs `node scripts/check-node-version.mjs --report` first, as the Turbo task `//#node-version:report`, so the build log of each deployment shows the exact version and a warning if it is below `MIN_NODE`. The report never stops a deploy
* pnpm 11.29.0, the exact version is in `packageManager` of `package.json`
* Git
* A development Supabase project, ask the team for access

## First run

* Clone the repository and enter the folder
* Turn on the repository hooks. They reject commits with signatures or AI mentions:

```
git config core.hooksPath .githooks
```

* Install the dependencies at the root:

```
pnpm install
```

## Environment variables

* The template is `.env.example`. A real value is never committed
* Every `.env.*` file is ignored by git, except the template
* Which file holds which variable, and what each environment uses: [environments.md](environments.md)

Where to find each value in the Supabase dashboard:

* URL and publishable key: Project Settings, API
* Connection string: Connect, Session pooler. It is used because it works on IPv4 networks
* If you do not remember the database password: Project Settings, Database, reset the password

Rules:

* The database password never goes in the chat, in an issue or in a commit. It lives only in the `.env.dev.local` and `.env.qae.local` files of `packages/db`
* The file name must not contain spaces. Git does not ignore a name with a space
* The Supabase secret key is not used yet, do not create it

## Run the app

```
cd apps/web
pnpm dev
```

* Open `http://localhost:3000`

## Test the authentication emails

* In Supabase, Authentication, URL Configuration, add `http://localhost:3000/**` to Redirect URLs
* Open the email link in the same browser where you requested the email
* If an email does not arrive, check the spam folder
* More detail in [auth.md](auth.md)

## Commands

From the root:

* `pnpm lint`
* `pnpm typecheck`
* `pnpm build`
* `pnpm test`
* `node scripts/check-docs-pairs.mjs` checks that every document has its Spanish counterpart

All of them must pass before you open a PR. The first four also run in CI.

To run everything CI covers in one go, use `scripts/check-local.sh`:

* It runs lint, typecheck, test, build, the docs pairs check, `pnpm audit --audit-level high` and `gitleaks git`
* It runs one package at a time with 2 test workers, to spare memory. Change the workers with `CHECK_TEST_WORKERS`, for example `CHECK_TEST_WORKERS=4 scripts/check-local.sh`
* Every step runs even if one fails, and it prints a short summary
* The exit code is 1 when any step fails
* Without gitleaks the step fails, because the secrets scan must not be skipped by mistake. Set `ALLOW_SKIP_GITLEAKS=1` to skip it on purpose, the step is then marked SKIPPED
* Install gitleaks from the official releases at https://github.com/gitleaks/gitleaks/releases
* `pnpm audit` needs network access, so an offline run reports FAILED
* It checks the files in your working tree, so run it on the exact head of the PR after merging the latest `main`
* Use it while GitHub Actions is blocked by billing, see the billing section of [../CONTRIBUTING.md](../CONTRIBUTING.md)

The end to end suite runs only on your machine, against gym-QAE. See [e2e.md](e2e.md):

* `pnpm --filter @gym/web e2e:browsers`
* `pnpm --filter @gym/db e2e:seed`
* `pnpm --filter @gym/web e2e`
* `pnpm --filter @gym/db e2e:cleanup`

## Database

* The root has no `db:` scripts. Run them inside `packages/db`, or use `pnpm --filter @gym/db <script>`
* `pnpm db:generate` creates a migration from `src/schema.ts`
* `pnpm db:migrate:qae` applies the migrations to gym-QAE
* `pnpm db:migrate:dev` applies them to gym-dev
* `pnpm db:migrate` uses the `DATABASE_URL` of the environment and reads no file
* `pnpm db:backup:dev`, `pnpm db:backup:qae` and `pnpm db:backup:verify` are described in [backups.md](backups.md)
* The full procedure is in [migrations.md](migrations.md)
* Every table with personal data ships with row level security and tests in the same PR

## Agents

* They live in `.claude/agents`:
  * `dev` implements issues with tests and clean commits
  * `tech-lead` plans, splits work into issues and decides architecture
  * `reviewer-qa-security` reviews quality, tests and security before a PR is merged
  * `reviewer-legal-privacy` does a first pass legal and privacy review of features with health data, it does not replace a lawyer
  * `reviewer-health` does a first pass review of health content and evidence, it does not replace a health professional
  * `security-watch` gathers public security advisories for the daily review, read only, the caller publishes

## Team rules

* Read [CONTRIBUTING.md](../CONTRIBUTING.md). It is binding
* Real personal data is never committed. Health data is sensitive
* The folders `Ejemplo referencia/` and `Ejemplo Emotes/` are listed in `.gitignore` on purpose. Do not add them
