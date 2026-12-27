Español: [catalog-audit.es.md](catalog-audit.es.md)

# Catalog audit on the real databases

* A read only SQL file that the owner runs on gym-QAE and then on gym-dev. Issue 151, part of issue 63
* File: [packages/db/scripts/audit-catalog.sql](../packages/db/scripts/audit-catalog.sql). Test: `packages/db/src/catalog-audit.test.ts`
* It checks controls: privileges, row level security, views, definer functions, owners and roles
* Related: [security.md](security.md), [migrations.md](migrations.md), [environments.md](environments.md), [adr/0045-do-not-force-row-level-security.md](adr/0045-do-not-force-row-level-security.md)

## 1. Why the shim is not enough

* The unit tests run on PGlite with a small stand in for Supabase (`packages/db/src/testing/pglite.ts`)
* The stand in has no default privileges of the Supabase admin roles, no `service_role`, and a stub of `public.rls_auto_enable`
* So a green test proves our migrations, not the state of the real project
* The real catalog can differ by what the dashboard, an extension or an old manual change added
* This file asks the real catalog the same questions that the tests ask the shim

## 2. What it does and does not do

* One transaction opened with `BEGIN READ ONLY` and always ended with `ROLLBACK`. That is the guard. A `SET LOCAL default_transaction_read_only` repeats it and adds nothing
* One `SELECT` over `pg_catalog`. It never reads a table of the application
* The test scans the text. It strips comments and string literals, then allows only read only catalog functions and only `pg_catalog` sources, and it pins the exact statement list
* One row per check: `check_id`, `status` and `detail`. The status is `pass`, `fail` or `info`
* The detail is always one line. It holds counts and object names, at most 10 names, never row data. A pipe or a control character in a name is shown as `?`
* Schemas that Supabase creates and owns (`auth`, `storage`, `realtime`, `extensions` and similar) are reported as information only. Our schemas and any other schema are judged

## 3. The checks

* Read `a0_scope_floor` first. On a wrong, empty or unmigrated database every other check passes because there is nothing to judge. If `a0_scope_floor` fails, stop and check the connection string

| check_id | What it checks |
| --- | --- |
| `a0_scope_floor` | The database has more than 30 tables of ours and more than 20 definer functions of ours, the sanity floors of `rls-audit.test.ts` |
| `a_default_privileges` | Default privileges, in any schema that Supabase does not manage or global, give nothing to `anon`, `authenticated` or PUBLIC. It looks at the roles that own our objects today |
| `b_anon_relations` | `anon` has none of the seven privileges (SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER) on a table, view, materialized view, foreign table or partition. It counts what comes through PUBLIC, roles and inheritance |
| `b2_anon_sequences` | `anon` has no privilege on a sequence |
| `b3_anon_schema_rights` | `anon` has no `CREATE` on any schema and no `USAGE` on `app` |
| `c_anon_columns` | `anon` has no column privilege, from a column grant or a table grant |
| `d_rls_enabled` | Row level security is on in every table of `public` and `app` |
| `e_rls_not_forced` | `FORCE ROW LEVEL SECURITY` is off in every table. This follows ADR 0045. If that decision changes, this check and the ADR change together |
| `f_policy_present` | Every table has a policy, except `auth_attempts`, `auth_throttle`, `write_throttle`, `known_devices` and `device_secrets`, the list of `rls-audit.test.ts` |
| `g_no_open_policy` | No permissive policy with `true` or `1 = 1` for `authenticated`, `anon` or PUBLIC. See the limits in section 7 |
| `h_views_invoker` | A view is `security_invoker`, or `anon` and `authenticated` have no privilege on it, not on the view and not on a column. A materialized view has no such option, so it needs no privilege |
| `i1_definer_search_path` | Every `SECURITY DEFINER` function has an empty `search_path`. The Supabase helper `public.rls_auto_enable` is read in `i_info_rls_auto_enable` instead |
| `i2_definer_anon_execute` | `anon` runs no definer function, except `check_auth_throttle` and `record_auth_failure`, which run before sign in (ADR 0044) |
| `i3_definer_public_execute` | PUBLIC runs no definer function. An empty access list means PUBLIC can run it |
| `j1_owner_not_api_role` | No table and no definer function of ours is owned by `anon`, `authenticated` or `service_role` |
| `j2_single_owner` | All of them have one owner |
| `k_api_roles_no_bypass` | `anon` and `authenticated` exist, and they and `authenticator`, when it exists, have neither `SUPERUSER` nor `BYPASSRLS` |

* Information rows, for your eyes and for the log, they are not judged:
  * `a_info_other_role_defaults`: default privileges of other roles, such as the Supabase admin role. They do not touch our objects
  * `b_info_managed_schemas`: how many relations of each Supabase schema `anon` can use. Those schemas must not be exposed, see section 6
  * `i_info_definer_inventory`: definer functions per schema with their owners
  * `i_info_rls_auto_enable`: owner, security type, `search_path` setting, language, return type, event triggers, whether the body has the shape of the event trigger helper, body length, body hash and the first 80 characters of the code. The code is not data. If the function is gone, the row says `NOT FOUND`
  * `k_info_privileged_roles`: `SUPERUSER` and `BYPASSRLS` of `postgres` and `service_role`. `BYPASSRLS` on them is normal on Supabase
  * `l_info_exposed_schemas_dashboard`: a reminder of the manual check in section 6
  * `l_info_exposed_schemas_setting`: the `pgrst.db_schemas` setting of a role, when the catalog has it
  * `z_info_scope`: how much the run saw, to confirm it read the database you meant

## 4. Step by step for the owner

* Do it first on gym-QAE, then on gym-dev. Use your own terminal, never paste the connection string anywhere
* Needs `psql` installed. The file `packages/db/.env.qae.local` (or `.env.dev.local`) must hold `DATABASE_URL`, the Session pooler string, port 5432. See [environments.md](environments.md)
* The string is passed to `psql` as an argument, so other users of the same computer could see it in the process list while it runs. Run it on your own machine
* Before running `psql`, from the repository root, verify the server: `export PGSSLMODE=verify-full PGSSLROOTCERT="$PWD/packages/db/certs/supabase-prod-ca-2021.crt"`
* Never send the output to a file inside the repository

1. Open a terminal in the repository folder
   * Shortest way: `pnpm --filter @gym/db db:audit:qae` (then `db:audit:dev`). It runs the same SELECT inside a read only transaction that is rolled back, and it adds two checks: `m_migrations_applied`, which fails when a migration of the repository is not applied, and `n_storage_buckets_private`, which fails when a bucket of Supabase Storage is public or `storage.objects` has a policy (ADR 0039). It prints `check_id|status` and exits with 1 on any fail. Add `-- --detail` to see the detail column on your screen only. It needs no `psql`. The steps below run only the SQL file by hand: the two checks `m_` and `n_` run only through `db:audit`
2. Run it on gym-QAE. Node reads the file as plain settings and does not run it as shell code, so prefer this one:
   * `node --env-file=packages/db/.env.qae.local -e "process.exit(require('node:child_process').spawnSync('psql',[process.env.DATABASE_URL,'-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-f','packages/db/scripts/audit-catalog.sql'],{env:{...process.env,PGSSLMODE:'verify-full',PGSSLROOTCERT:'packages/db/certs/supabase-prod-ca-2021.crt'},stdio:'inherit'}).status ?? 1)" | cut -d'|' -f1,2`
3. Or with the shell. The parentheses keep `DATABASE_URL` out of your session when it ends. This runs the file as shell code, so use it only with a file you wrote yourself:
   * `( set -a; . packages/db/.env.qae.local; export PGSSLMODE=verify-full PGSSLROOTCERT="$PWD/packages/db/certs/supabase-prod-ca-2021.crt"; psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 -f packages/db/scripts/audit-catalog.sql | cut -d'|' -f1,2 )`
4. You get one line per check as `check_id|status` (25 today). The `cut` hides the detail column. Nothing is written in the database
5. To count only the fails, replace `| cut -d'|' -f1,2` with `| grep -c '|fail|'` at the end of the same command. It prints one number and no detail. It must be 0
6. Read the first line, `a0_scope_floor`, before anything else
7. Repeat with `packages/db/.env.dev.local` for gym-dev
8. Do the manual check of section 6

* Use the Session pooler string. The Transaction pooler (port 6543) may reject the session settings
* Optional extra guard: put `PGOPTIONS='-c default_transaction_read_only=on'` before the command. The pooler may reject it. If it does, run without it, the transaction is read only anyway
* Do not run it with a connection that is not gym-QAE or gym-dev
* If `psql` stops with a permission error, say only that in the issue. The catalog reads need no special role
* To read the `info` rows yourself, run without `cut` and look at the screen only. Do not copy them anywhere public

## 5. How to report

* In issue #151 write only `pass` or `fail` per `check_id` and the date. Counts of passes and fails are fine
* Never paste the `detail` column, a connection string, a name from a failing row or a screenshot of the output
* The `info` rows are not reported in the issue. Read them yourself. Their summary goes in the Notion bulletin, which stays with the owner
* If every check passes, say so and the issue can close once the dashboard check and the bulletin are done

### If a check fails

* Do not describe it in the issue, a pull request or a comment
* Use the private channel of [SECURITY.md](../SECURITY.md) and attach the lines of the failing checks there
* Say in the issue only that a private finding exists
* Then fix it with a migration through the flow of [migrations.md](migrations.md): rehearsal on gym-QAE, then gym-dev

## 6. Manual check: exposed schemas

* The schemas that the Supabase Data API exposes are a dashboard setting. SQL cannot prove it
* In the Supabase dashboard of each project open the API settings and read "Exposed schemas"
* Expected: `public` only. `app` is not exposed
* The Supabase default can also list `graphql_public`. The owner decides whether to accept it or remove it, and notes the decision with the date
* The row `l_info_exposed_schemas_setting` may show a `pgrst.db_schemas` value. If it does, it must agree with the dashboard
* The record of this check (project, date, schemas read, decision) goes in issue #151 and in the Notion bulletin, not in this file

## 7. Limits

* It reads the catalog as it is at that moment. Run it again after a migration that changes grants, policies, views or functions
* What `authenticated` may do is not judged. It has table, column and function grants by design, and row level security is what limits them. Issue #151 lists those privileges, and this file does not cover them yet. The policy tests (`rls-matrix.test.ts`) cover what each role can read and write on the health data tables
* Check `a_default_privileges` covers the roles that own our objects today. If a new role starts to create objects, review the check
* Check `g_no_open_policy` sees only the literal `true` and `1 = 1`. It does not see `2 > 1`, `auth.uid() IS NOT NULL`, `true OR x` or a function that returns true, which is the likeliest open shape. The test pins these four as known limits, and `rls-matrix.test.ts` reads what each policy lets an actor read on the health data tables
* Check `h_views_invoker` reads the stored text of the `security_invoker` option. It counts `true`, `yes`, `on` and `1`. PostgreSQL also accepts short spellings such as `t`. A view stored with one of them fails on the safe side
* Check `e_rls_not_forced` follows ADR 0045
* A schema owned by Supabase is only reported. The default list of such schemas is in the SQL file
* The migration 0001 revokes default execute privileges on functions in `public`, and that has no effect on PUBLIC: a default privilege limited to one schema cannot remove the PostgreSQL default that gives PUBLIC the execute right. A new function keeps that right until a migration revokes it. Checks `i2_definer_anon_execute` and `i3_definer_public_execute`, and the per function tests of `function-grants.test.ts`, cover it
* The lists of the allowed exceptions repeat the ones of `rls-audit.test.ts`, and `definer-scope.test.ts` for the two functions that run before sign in. The test fails when they differ
* The shim differs from Supabase in `public.rls_auto_enable`: a plain SQL stub on the shim, an event trigger function on Supabase. The row `i_info_rls_auto_enable` shows the real one
