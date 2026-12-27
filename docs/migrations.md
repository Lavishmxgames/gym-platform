Español: [migrations.es.md](migrations.es.md)

# Migrations

* One procedure for every migration. Environments: [environments.md](environments.md)
* Commands for the database package: [packages/db/README.md](../packages/db/README.md)
* The root has no `db:` scripts. Run every command in this page inside `packages/db`

## Rules

* A migration that was already applied is never edited. Fix forward with a new one
* Reversible means the migration header has a rollback note in SQL. No tool runs it for you. See the headers of 0040 and 0041
* Drizzle runs all pending migrations in one transaction, also on a fresh database and in the PGlite tests
* So never add an enum value with `ALTER TYPE ... ADD VALUE` and use it in a later file. Create what you need and use it in the same file. See the header of 0038
* An agent never applies a migration file. The headers of 0038 to 0041 say so
* Every table with personal data ships with row level security and tests in the same PR

## Procedure

1. Generate the migration
   * Change `src/schema.ts` and run `pnpm db:generate`
   * For policies and functions run `pnpm exec drizzle-kit generate --custom --name=my_change`
   * After generating, check that its `when` in `drizzle/meta/_journal.json` is the newest one. An older date is skipped without an error, see `migration-journal.test.ts`
2. Write the header at the top of the SQL file. Use the headers of 0040 and 0041 as the model:
   * Why and what the migration does
   * An audit to run before applying, with counts and flags only and no personal data
   * An audit to run after applying
   * The rehearsal steps
   * A rollback note. If the app calls the new objects, roll the app back first, then run the SQL in one transaction
   * The order of the app deploy and the migration, when it matters
3. Run the tests: `pnpm test` inside `packages/db`. They apply every migration in one transaction on a fresh in-memory PostgreSQL
4. Rehearse on gym-QAE
   * gym-QAE is on the Free plan, and Supabase pauses a Free project after a period without activity. Before you start, restore it from the Supabase dashboard and wait until it answers
   * While it is paused the connection can fail with `tenant/user ... not found`
   * Run `pnpm db:migrate:qae`, then the audit before and the audit after on gym-QAE
   * Use disposable synthetic accounts, never real people
   * When a lock matters, test with two real connections. PGlite has only one. The header of 0041 shows two sessions, and `packages/db/README.md` describes the local scripts
5. Run the audit before on gym-dev and keep the numbers
6. Make an encrypted backup of gym-dev before applying
   * `pnpm db:backup:dev`, then `pnpm db:backup:verify -- <file>`
   * Details and the passphrase rules: [backups.md](backups.md)
7. Apply to gym-dev from a clean checkout of the branch, before you merge the PR
   * Check that `git status` shows no changes
   * Run `pnpm db:migrate:dev`, then `pnpm db:audit:dev`. The check `m_migrations_applied` must pass before you merge, see [catalog-audit.md](catalog-audit.md)
   * Do it before merging the PR whose app code depends on the migration. Vercel Production deploys on every merge to `main`, so the migration must exist first
8. Verify
   * Run the audit after on gym-dev and compare it with the numbers from step 5
   * Check row level security against the real project
   * Check that the app still works with the new schema
9. Log it in the Notion project log: the migration number, the date, the audit numbers and the backup date with its sha256
