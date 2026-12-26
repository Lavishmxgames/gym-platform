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

* One transaction that is read only twice: `BEGIN READ ONLY` and `default_transaction_read_only = on`. It always ends with `ROLLBACK`
* One `SELECT` over `pg_catalog`. It never reads a table of the application
* No function that writes, no `INSERT`, `UPDATE`, `DELETE`, `CREATE`, `ALTER`, `DROP`, `GRANT`, `TRUNCATE` or `COPY`. The test scans the text for each of them
* One row per check: `check_id`, `status` and `detail`. The status is `pass`, `fail` or `info`
* The detail holds counts and object names, at most 10 names. It never holds row data
* Schemas that Supabase creates and owns (`auth`, `storage`, `realtime`, `extensions` and similar) are reported as information only. Our schemas and any other schema are judged

## 3. The checks

| check_id | What it checks |
| --- | --- |
| `a_default_privileges` | Default privileges of the roles that create our objects, in `public`, `app` or global, give nothing to `anon`, `authenticated` or PUBLIC |
| `b_anon_relations` | `anon` has none of the seven privileges (SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER) on a table, view, materialized view, foreign table or partition. It counts what comes through PUBLIC, roles and inheritance |
| `c_anon_columns` | `anon` has no column privilege, from a column grant or a table grant |
| `d_rls_enabled` | Row level security is on in every table of `public` and `app` |
| `e_rls_not_forced` | `FORCE ROW LEVEL SECURITY` is off in every table, on purpose (ADR 0045) |
| `f_policy_present` | Every table has a policy, except `auth_attempts` and `auth_throttle`, the list of `rls-audit.test.ts` |
| `g_no_open_policy` | No permissive policy with `true` or `1 = 1` for `authenticated`, `anon` or PUBLIC. It sees only those literal shapes, `rls-matrix.test.ts` covers what each policy lets an actor read |
| `h_views_invoker` | A view is `security_invoker`, or `anon` and `authenticated` have no privilege on it. A materialized view has no such option, so it needs no privilege |
| `i1_definer_search_path` | Every `SECURITY DEFINER` function has an empty `search_path`. The Supabase helper `public.rls_auto_enable` is read in `i_info_rls_auto_enable` instead |
| `i2_definer_anon_execute` | `anon` runs no definer function, except `check_auth_throttle` and `record_auth_failure`, which run before sign in (ADR 0044) |
| `i3_definer_public_execute` | PUBLIC runs no definer function. An empty access list means PUBLIC can run it |
| `j1_owner_not_api_role` | No table and no definer function of ours is owned by `anon`, `authenticated` or `service_role` |
| `j2_single_owner` | All of them have one owner |
| `k_api_roles_no_bypass` | `anon` and `authenticated` exist and have neither `SUPERUSER` nor `BYPASSRLS` |

* Information rows, for your eyes and for the log, they are not judged:
  * `a_info_other_role_defaults`: default privileges of other roles, such as the Supabase admin role. They do not touch our objects
  * `b_info_managed_schemas`: how many relations of each Supabase schema `anon` can use. Those schemas must not be exposed, see section 6
  * `i_info_definer_inventory`: definer functions per schema with their owners
  * `i_info_rls_auto_enable`: owner, security type, `search_path` setting, language, return type, event triggers, whether the body has the shape of the event trigger helper, body length, body hash and the first 200 characters of the code. The code is not data
  * `k_info_privileged_roles`: `SUPERUSER` and `BYPASSRLS` of `postgres` and `service_role`. `BYPASSRLS` on them is normal on Supabase
  * `l_info_exposed_schemas_dashboard`: a reminder of the manual check in section 6
  * `l_info_exposed_schemas_setting`: the `pgrst.db_schemas` setting of a role, when the catalog has it
  * `z_info_scope`: how much the run saw, to confirm it read the database you meant

## 4. Step by step for the owner

* Do it first on gym-QAE, then on gym-dev. Use your own terminal, never paste the connection string anywhere
* Needs `psql` installed. The file `packages/db/.env.qae.local` (or `.env.dev.local`) must hold `DATABASE_URL`, the Session pooler string, port 5432. See [environments.md](environments.md)

1. Open a terminal in the repository folder
2. Run it on gym-QAE:
   * `set -a; . packages/db/.env.qae.local; set +a; psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 -f packages/db/scripts/audit-catalog.sql`
3. If the shell cannot read the file (a password with special characters), let Node read it:
   * `node --env-file=packages/db/.env.qae.local -e "process.exit(require('node:child_process').spawnSync('psql',[process.env.DATABASE_URL,'-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-f','packages/db/scripts/audit-catalog.sql'],{stdio:'inherit'}).status ?? 1)"`
4. You get one line per check as `check_id|status|detail`, 22 lines. Nothing is written in the database
5. Count the lines with `fail`. Then repeat with `packages/db/.env.dev.local` for gym-dev
6. Do the manual check of section 6

* Use the Session pooler string. The Transaction pooler (port 6543) may reject the session settings
* Do not run it with a connection that is not gym-QAE or gym-dev
* If `psql` stops with a permission error, say only that in the issue. The catalog reads need no special role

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
* The row `l_info_exposed_schemas_setting` may show a `pgrst.db_schemas` value. If it does, it must agree with the dashboard

| Project | Date checked | Exposed schemas read | Who |
| --- | --- | --- | --- |
| gym-QAE | | | |
| gym-dev | | | |

## 7. Limits

* It reads the catalog as it is at that moment. Run it again after a migration that changes grants, policies, views or functions
* Check `g_no_open_policy` sees only literal `true` and `1 = 1`. A policy such as `auth.uid() IS NOT NULL` is covered by `rls-matrix.test.ts`
* The lists of the allowed exceptions repeat the ones of `rls-audit.test.ts`. The test fails when they differ
* The shim differs from Supabase in `public.rls_auto_enable`: a plain SQL stub on the shim, an event trigger function on Supabase. The row `i_info_rls_auto_enable` shows the real one
