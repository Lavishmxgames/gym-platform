Español: [README.es.md](README.es.md)

# @gym/db

* Database schema, migrations, access policies and database tests
* PostgreSQL on Supabase, Drizzle ORM for the schema
* The data model and the access rules are in [docs/data-model.md](../../docs/data-model.md)

## Layout

* `src/schema.ts`: the 35 tables and 29 enums
* `drizzle/`: 42 SQL migrations (0000 to 0041) and the journal in `drizzle/meta/_journal.json`
* `src/*.test.ts`: tests that run on an in memory PostgreSQL
* `src/testing/`: the test harness (`pglite.ts`, `session.ts`, `person-data.ts`)
* `src/catalog/`: the exercise catalog data and its tests
* `scripts/`: backup, end to end seed and local check scripts

## Scripts

* The root has no `db:` scripts. Run every command in this page inside `packages/db`
* `pnpm test`: runs the tests with Vitest. No database and no Docker needed
* `pnpm typecheck`: runs `tsc --noEmit`
* `pnpm lint`: runs ESLint
* `pnpm build`: compiles with `tsconfig.build.json`
* `pnpm db:generate`: creates a migration from changes in `src/schema.ts`
* `pnpm exec drizzle-kit generate --custom --name=my_change`: creates an empty SQL migration for policies and functions
* `pnpm db:migrate`: applies the migrations to the database in `DATABASE_URL` of the environment. It reads no file on purpose
* `pnpm db:migrate:qae`: applies the migrations to gym-QAE with the connection in `packages/db/.env.qae.local`
* `pnpm db:migrate:dev`: applies the migrations to gym-dev with the connection in `packages/db/.env.dev.local`
* `pnpm db:backup:dev` and `pnpm db:backup:qae`: make an encrypted local backup
* `pnpm db:backup:verify -- <file>`: checks that a backup file can be opened
* `pnpm db:erasures:export:dev` and `pnpm db:erasures:export:qae`: write the erasure log next to the backups, read only, `--dry-run` writes nothing, see [docs/backups.md](../../docs/backups.md)
* `pnpm db:audit:dev` and `pnpm db:audit:qae`: read only audit of the real database. It checks that every migration of the repository is applied and runs the catalog checks of `scripts/audit-catalog.sql`. It prints `check_id|status` per line, `--detail` adds counts and names, never row data. The owner runs it, see [docs/catalog-audit.md](../../docs/catalog-audit.md)
* `pnpm db:restore:check -- <file>`: restores a backup into a throwaway local database, counts rows and deletes it, see [docs/backups.md](../../docs/backups.md)
* `pnpm e2e:seed` and `pnpm e2e:cleanup`: create and remove the synthetic accounts of the end to end tests

## Tests

* The tests apply every migration to an in memory PostgreSQL (PGlite) with a small stand in for Supabase. PGlite 0.5.16 embeds PostgreSQL 18.6 and production is PostgreSQL 17, so a green run is strong evidence but not the same engine. Minor and major raises of PGlite are reviewed by hand (ADR 0033)
* They cover policies, grants, limits, functions, export and erase, and the migrations themselves
* Policy tests must try to break access, not only check that the owner can read
* `src/function-grants.test.ts` fails when a function is open to `anon` or `PUBLIC`
* `src/performance.test.ts` fails on overlapping permissive policies, on a foreign key without an index and on a table without RLS
* The list of tests that pin the rules is in [docs/data-model.md](../../docs/data-model.md)

## Migrations

* The full procedure is in [docs/migrations.md](../../docs/migrations.md)
* Rehearse on gym-QAE first, then apply to gym-dev. Run the tests before you migrate
* Use the Supabase Session pooler connection string. It works on IPv4 networks
* The database password goes only in `.env.dev.local` and `.env.qae.local`, never in a chat, an issue or a commit
* The `.env.*` files are ignored by git
* A migration that already ran is never edited. Fix forward with a new one
* How to add a table or a function safely: see [docs/data-model.md](../../docs/data-model.md)

## Rules

* Every table with personal data ships with row level security and tests in the same pull request
* A table created without policies is closed to everyone. Default privileges for `anon` and `authenticated` are revoked
* Roles are never taken from user editable metadata
* Every new function in `app` or `public` revokes `EXECUTE` from `PUBLIC` and `anon`, and grants it to `authenticated` only when the app needs it

## Backups

* Encrypted local backups with `pg_dump` and `gpg`. See [docs/backups.md](../../docs/backups.md)
* The scripts are `scripts/backup.mjs` and `scripts/verify.mjs`

## End to end seed

* `scripts/e2e-seed.mjs` and `scripts/e2e-cleanup.mjs` work only on gym-QAE and refuse any other database
* Only accounts marked as synthetic are deleted
* See [docs/e2e.md](../../docs/e2e.md)

## Checks on a real PostgreSQL

* These scripts need a throwaway PostgreSQL on localhost. They refuse any host other than `localhost` or `127.0.0.1`
* `admin-concurrency.mjs` and `exercise-concurrency.mjs` delete every row of `auth.users` between scenarios
* All three scripts apply a small Supabase stand in and every migration when the database has no `public.profiles`
* The two concurrency scripts also refuse a URL with a query string and a database that already has accounts, unless `CONFIRM_THROWAWAY_DB=yes` is set
* Never point them at a Supabase project
* Create a throwaway cluster with `initdb -U postgres --auth=trust -E UTF8` and start it on localhost, for example on port 54329

### Two admins at once

* `CONCURRENCY_DATABASE_URL=postgres://postgres@localhost:54329/postgres node packages/db/scripts/admin-concurrency.mjs`
* `CONCURRENCY_REPETITIONS` changes the runs per scenario. The default is 5
* `--without-lock` is the negative control. It must reach zero admins and print `CONTROL OK`
* Background: ADR 0011

### Exercise functions

* `CONCURRENCY_DATABASE_URL=postgres://postgres@localhost:54329/postgres node packages/db/scripts/exercise-concurrency.mjs`
* It checks `public.delete_own_exercise`, `public.merge_own_exercise` and `app.fill_log_prescription` with two real connections
* `--without-lock` is the negative control and prints `CONTROL OK`
* Background: ADR 0023

### Export timing

* `EXPORT_TIMING_DATABASE_URL=postgres://postgres@localhost:54330/postgres node packages/db/scripts/export-timing.mjs`
* It times `public.export_my_data()` with large synthetic accounts
* `EXPORT_TIMING_TIMEOUT` changes the statement timeout. The default is 8s
* `EXPORT_TIMING_REPEATS` changes the runs per size. The default is 3
* Background: ADR 0011
