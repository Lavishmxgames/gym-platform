Español: [backdoors.es.md](backdoors.es.md)

# Audit for backdoors

* Review of hidden access that skips authentication, in our code, in the database and in a dependency. Issue 39, item 8 of the threat list
* Checked on 2026-12-26 against the real migrations in `packages/db/drizzle` (built in PGlite), the source of `apps/web` and the installed packages
* It lists every account, role and function with high privilege with an owner, a reason and the place where the access is enforced
* It does not repeat other documents, it links them: [security.md](security.md), [backend-attacks.md](backend-attacks.md), [session-security.md](session-security.md), [supply-chain.md](supply-chain.md), [secrets-inventory.md](secrets-inventory.md), [passwords.md](passwords.md), [environments.md](environments.md), [e2e.md](e2e.md)
* Decisions behind it: ADR 0006 (roles), ADR 0011 (erasure without a service key), ADR 0027 (end to end tests on QAE), ADR 0033 (dependency policy)

## 1. Result in short

* No backdoor was found. No route, header, query parameter or variable opens access, no migration creates an account, a role or a password, and the web app holds no database client
* Small gaps fixed: the guards below did not exist, and the CODEOWNERS file had no line of its own for migrations, database scripts, the proxy, the Next.js config and the end to end guard. They have one now
* One real database change was not needed, so there is no migration and no ADR
* What only the owner can see is in section 8

## 2. Inventory

### 2.1 Database roles

| Role | Owner and reason | What it can do | Where it is enforced | Guard |
| --- | --- | --- | --- | --- |
| `postgres` | Supabase creates it, the owner of every object. Used only through the owner's `DATABASE_URL` in local scripts | Everything | Never in the web app, never in Vercel, never in GitHub Actions. See [secrets-inventory.md](secrets-inventory.md) | `secrets-exposure.test.ts`, section 3 |
| `anon` | Supabase API role for signed out requests | No schema usage on `app`, no table, no sequence, and no function we own except the two throttle functions of ADR 0044 | Revokes in migrations 0001, 0002 and 0020 | `backdoors.test.ts`, `function-grants.test.ts`, `rls-audit.test.ts` |
| `authenticated` | Supabase API role for signed in people. Roles user, coach and admin are data in `profiles.role`, not database roles | Select, insert, update and delete on the tables with grants, always through row level security. Execute on the functions of section 2.2. Never truncate, references or trigger | Grants and policies of the migrations | `backdoors.test.ts`, `policies.test.ts`, `rls-audit.test.ts` |
| `service_role` | Supabase creates it. We do not use it | Nothing in our code. It is not named in any migration and the web app has no key for it | `SUPABASE_SECRET_KEY` is not used and must not be created | Migrations never name it (`backdoors.test.ts`), the web source never names it (`backdoors.test.ts`, `secrets-exposure.test.ts`) |
| `PUBLIC` | Default of PostgreSQL | No execute on our functions, no table privilege | `ALTER DEFAULT PRIVILEGES` in 0001 and the sweep of 0020 | `function-grants.test.ts`, `backdoors.test.ts` (every grant of every migration goes to `authenticated`) |
| Any custom role | None | Not applicable | No migration creates or alters a role, or sets `BYPASSRLS`, `SUPERUSER`, `SET ROLE` or `SESSION AUTHORIZATION` | `backdoors.test.ts` |

### 2.2 SECURITY DEFINER functions

* All 36 are owned by `postgres` and set `search_path = ''` (the Supabase helper `rls_auto_enable` is the one exception, it has no search path of its own and only enables row level security)
* PUBLIC can execute none of them. Anon can execute only the two throttle functions of the kind pre session throttle (ADR 0044, migration 0049). Authenticated can execute only the rows marked yes
* The full list with a reason for each one is the `SECURITY_DEFINER` table in `packages/db/src/backdoors.test.ts`. The test fails when a function exists that is not in the table, or the table names one that does not exist
* Each kind has a rule that the test checks on the catalog

| Kind | Functions | Authenticated can execute | Rule | Enforced in |
| --- | --- | --- | --- | --- |
| Admin | `app.set_role`, `public.admin_support_profiles` | Yes, and refused unless admin | Body calls `app.is_admin()` itself. `set_role` is the only writer of `profiles.role`, never the own role, advisory lock, always at least one admin, every change audited | The function, ADR 0006, ADR 0011, `role-audit.test.ts` |
| Own data function | `activate_program`, `finish_program`, `activate_meal_plan`, `finish_meal_plan`, `begin_export_attempt`, `begin_password_attempt`, `pending_coach_requests`, `record_privacy_consent`, `erase_my_account`, `own_exercise_use`, `repoint_log_prescriptions` | Yes | Body reads `auth.uid()` and acts only on that person | The function and the actions in `apps/web/src/security-inventory.ts` |
| Pre session throttle | `check_auth_throttle`, `record_auth_failure` | Yes, and anon too, the only exception | No session exists yet, so no `auth.uid()`. They take keyed hashes of 64 hex characters, touch only the private table `auth_throttle`, and say nothing about any account. Rows are bounded, see [bots-abuse.md](bots-abuse.md) | The functions, ADR 0044, `auth-throttle.test.ts`, `backdoors.test.ts`, `function-grants.test.ts` |
| Policy helper, reads the session | `is_admin`, `is_coach`, `coach_can`, `can_read_program`, `can_write_program`, `line_fits_log`, `user_of_workout_log` | Yes, policies need it | Body reads `auth.uid()`. Returns a boolean or an id | The policies of the tables |
| Policy helper, gated lookup | `program_of_section`, `program_of_week`, `program_of_workout`, `program_of_workout_exercise`, `program_user` | Yes, policies need it | Maps an id to a program id or an owner id and ends in `app.can_read_program()`, so it returns NULL unless the caller may read the program (migration 0001). The test checks the gate and the return type | The policies of the tables |
| Policy helper, ungated boolean | `log_links_ok`, `phase_in_program` | Yes, policies need it | Returns only a boolean about two ids, with no session and no gate. It reveals only whether two ids are linked, and the ids are random uuids the caller already holds | The policies of the tables, open point 2 |
| Trigger | `handle_new_user`, `erase_user_data`, `audit_role_change`, `limit_pending_coach_requests`, `limit_program_rows`, `limit_write_rate` | No | Return type trigger, no API role may execute | `backdoors.test.ts`, `function-grants.test.ts` |
| Event trigger | `enforce_rls` | No | Turns row level security on for every new table in `public` | `rls-audit.test.ts`, `backdoors.test.ts` |
| Supabase helper | `public.rls_auto_enable` | No | Created by the dashboard option. Execute removed by 0002 | `rls-audit.test.ts`, `backdoors.test.ts` |

### 2.3 Role assignment and the first admin

* Only `app.set_role` writes `profiles.role`. The test reads every function body and fails if another one does. The API has no column grant on `role`, no insert on `profiles` and no write on `role_audit`
* A new profile always starts as `user`. `handle_new_user` never reads user metadata
* A trigger on `profiles` writes an append only row to `role_audit` for every change of role, from any path, including the owner changing it by hand with SQL (the actor is empty then)
* The first admin cannot be made through the API. The owner does it by hand with direct database access, see [data-model.md](data-model.md). The row shows in `role_audit`
* No migration sets a role to admin. After all migrations the database has no user, no profile and no audit row (test)
* The last admin cannot be erased and `set_role` refuses to leave zero admins

### 2.4 Seed, demo and test accounts

* Migrations: none. They create no account, no password hash, no `crypt` call and no insert into `auth` (test)
* The exercise catalog seed (0005, 0030) holds public exercise rows and no person
* End to end accounts: four synthetic ones, `e2e-...@example.test`, only in gym-QAE, plain role user. The password is 24 random bytes written to `apps/web/.env.e2e.local`, which git ignores, and rewritten at each seed. See [e2e.md](e2e.md) and ADR 0027
* Guards refuse any project other than gym-QAE: `apps/web/e2e/guard.ts` for the browser suite and `packages/db/scripts/qae-only.mjs` for the seed. The end to end tests sign in with the real form, there is no helper that forges a session. CI never runs them
* Default passwords in docs or scripts: none found. A scan of the repository for `password = "..."` outside tests found none

### 2.5 Scripts and connection strings

| Script | Credential | Owner and reason | Guard |
| --- | --- | --- | --- |
| `backup.mjs`, `restore-check.mjs` | `DATABASE_URL` of gym-dev or gym-QAE, local throwaway database for the restore | The owner, encrypted backups, ADR 0031 | `backup-common.mjs`, `local-only.mjs`, `backup.test.ts`, `restore-check.test.ts` |
| `e2e-seed.mjs`, `e2e-cleanup.mjs` | `DATABASE_URL` of gym-QAE | The owner, test accounts | `qae-only.mjs`, `qae-guard.test.ts` |
| `admin-concurrency.mjs`, `exercise-concurrency.mjs`, `export-timing.mjs` | `CONCURRENCY_DATABASE_URL`, `EXPORT_TIMING_DATABASE_URL` | The owner, local throwaway PostgreSQL only | `local-only.mjs`, `local-guard.test.ts`, `CONFIRM_THROWAWAY_DB` |
| `pnpm db:migrate` | `DATABASE_URL` from the environment | The owner flow of [migrations.md](migrations.md). An agent never applies a migration | `drizzle.config.ts` |

* The web app imports no database client and lists none in `package.json` (test). It talks to Supabase with the publishable key only
* `DATABASE_URL` is not given to GitHub Actions or to Vercel

### 2.6 GitHub, Vercel and keys referenced in the repository

* Accounts named in the repository: the owner `Lavishmxgames` (CODEOWNERS, `scripts/setup-github.sh`). No other person, bot or deploy key is named
* CODEOWNERS: `*` and the paths that decide access or hold a credential have their own line: `.github`, `.githooks`, `.claude`, `scripts`, the lockfile and manifests, `packages/db/drizzle`, `packages/db/scripts`, `apps/web/src/proxy.ts`, `apps/web/next.config.mjs`, `apps/web/e2e/guard.ts`, `apps/web/vercel.json`
* Workflows: read only token, no repository secret besides the automatic `GITHUB_TOKEN`, pinned actions, no `pull_request_target`. See [supply-chain.md](supply-chain.md)
* Deploy keys, SSH keys and personal tokens live outside the repository. See the owner checklist

## 3. Debug and hidden access

* What was searched by hand in `apps/web/src`, `next.config.mjs`, `apps/web/e2e`, the Playwright config, the scripts and the workflows: debug and test routes, `NODE_ENV` and `VERCEL_ENV` branches, bypass headers and query parameters, hard coded tokens, emails and uuids, E2E flags, role comparisons with a literal, and any "skip auth" shape
* The guard test covers only `.ts`, `.tsx` and `.mjs` files under `apps/web/src` and `next.config.mjs`. The e2e folder, the Playwright config and the scripts were searched by hand and are not covered by the test. The header check does not see `headers["x"]`, `.has()` or `forEach`
* Result: none. The routes and actions are the ones of `security-inventory.ts`, see [backend-attacks.md](backend-attacks.md). The proxy only refreshes the session and never authorizes, access is decided by the database
* Access in the app is by session only. No path trusts a header: the only headers read are `x-vercel-ip-country` (order of privacy sections), `x-gym-pathname` (the proxy overwrites it on every request, it only avoids a redirect loop), `origin`, `host` and `x-forwarded-host` (the origin check), `x-real-ip` and `x-vercel-forwarded-for` (only the key of the limit per address, ADR 0044), and the sizes and types of the export and report routes
* The only query parameters read are `code` (one time, bound to the verifier cookie) and `next` (`safeRedirectPath` keeps it on this site)

### Environment variables that change behaviour

| Variable | Default | If set in Production | Gates auth |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | None, required. A request that needs them fails closed | Point to gym-dev. A public key opens nothing, row level security decides | No |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Unset, no CAPTCHA | Set. Only adds a widget | No |
| `CSP_ENFORCE` | Unset, the content policy only reports | Not set today. `true` makes it block, it cannot loosen anything | No |
| `NUTRITION_ENABLED` | Unset, nutrition off | `true`. One feature switch, the data is owner only in the database either way | No |
| `AUTH_THROTTLE_SECRET` | Unset, sign in and recovery answer "unavailable" | Set, 32 characters or more. It only keys the hashes of the attempt limits, a missing one refuses | No |
| `NODE_ENV` | Set by Next.js | `production`. Changes the secure flag of two cookies and the development allowance of the content policy | No |

* The test `apps/web/src/backdoors.test.ts` fails when the app reads any other variable, when `VERCEL_ENV`, `VERCEL_URL` or `NEXT_RUNTIME` appear, when `NODE_ENV` is read outside the three files that use it, when an `E2E_` variable appears in the app, and when a variable is missing in [environments.md](environments.md)
* The variables of scripts and tests (`CI`, `E2E_PORT`, `PRIVACY_NOTICE_FINAL`, `QAE_ENV_FILE`, `CONFIRM_THROWAWAY_DB` and the others) never run in the web app. They are in [secrets-inventory.md](secrets-inventory.md)
* Preview deployments use gym-QAE, and [environments.md](environments.md) says deployment protection is on. The repository cannot see it, so the owner confirms it in the checklist. No variable relaxes anything there

## 4. Dependencies

* Policy: ADR 0033 and [supply-chain.md](supply-chain.md), not repeated
* Reviewed by hand on 2026-12-26: every direct dependency of the four `package.json` files, 25 registry packages (27 locked versions, some have two) plus the workspace package `@gym/shared`, which is our own code. Each was checked against the registry with `npm view name@version`
* What was compared: the `dist.integrity` hash against the lockfile (all 27 locked versions match), the maintainers and the publisher, the repository, install scripts (none), provenance attestations, and the name against typosquatting
* Added or changed in the last 30 days, by `git log` of the manifests and the lockfile: `@supabase/supabase-js` 2.121.0, `next` 16.5.3, `next-intl` 4.17.5, `postgres` 4.3.0, `postcss`, the minor and patch group of 2026-12-24, the `vite` 8.3.8 override. All match the registry and come from the official repository of each project
* `@supabase/*` (the packages that handle authentication): `auth-js`, `ssr`, `supabase-js`, `postgrest-js`, `storage-js`, `realtime-js`, `functions-js` and `phoenix` were read in `node_modules`. No install script, no `eval`, no `new Function`, no `child_process`, no base64 payload, and no network address other than Supabase hosts and documentation links. `@supabase/ssr` is published by GitHub Actions with a provenance attestation
* Without attestation: `eslint` and `@eslint/js`, `postgres`, `typescript`, and the `@types/*` packages. Their maintainers match the known project teams
* Names and repositories seen: `react` and `react-dom` now point to `react/react` on GitHub, the project moved from `facebook/react` and both addresses resolve to the same repository. [supply-chain.md](supply-chain.md) was updated
* No typosquat: every name is the official one. The `@eloqnt/*` and `@next/safe-image-optimization*` packages of the December raises are transitive and were reviewed in ADR 0033

## 5. Gaps found and fixed

* The database had guards for search path and for anon, but no list of who owns each high privilege function. Now `packages/db/src/backdoors.test.ts` fails when a SECURITY DEFINER function exists that is not listed with a kind, a migration and a reason
* Nothing checked that only `set_role` writes a role, that no migration creates an account or a role, or that every grant goes to `authenticated`. Now it does
* Nothing stopped a new environment variable, header, query parameter, test route or hard coded token from reaching the app. Now `apps/web/src/backdoors.test.ts` does
* CODEOWNERS covered migrations, database scripts, the proxy, the Next.js config and the end to end guard only through the catch all line. They have their own lines now, and a test keeps them
* These are small and targeted. They change no behaviour, so there is no migration

## 6. Guard tests

| Test | Fails when |
| --- | --- |
| `packages/db/src/backdoors.test.ts` | A SECURITY DEFINER function is not listed or has a wrong kind. Anon can execute a function. A function other than `set_role` writes a role. A migration creates a role, `BYPASSRLS`, `SET ROLE`, an auth insert, a password hash, or grants to anything but `authenticated`. A view runs as its owner. A policy is open to every row for a write. A trigger on `auth.users` or an event trigger appears. CODEOWNERS loses a security path |
| `apps/web/src/backdoors.test.ts` | The app reads an unlisted variable, header or query parameter. A route or folder is called debug, test, admin, internal and the like. A token, JWT, Authorization header, service role name, password, email or uuid is written in the source. The web app imports a database client |

* Both read files and the catalog only and use `fileURLToPath` and forward slashes, so they run on Windows and Linux
* Related guards: `function-grants.test.ts`, `rls-audit.test.ts`, `role-audit.test.ts`, `policies.test.ts`, `backend-attacks.test.ts`, `secrets-exposure.test.ts`, `supply-chain-controls.test.ts`
* New `console` calls added by this change: none

## 7. Bulletin entry

Ready to paste into the Notion page "Boletin de ciberseguridad":

```
2026-12-26 Backdoor audit (issue 39)
* Checked: database roles and grants, 34 SECURITY DEFINER functions, role assignment and first admin, seed and test accounts, scripts with connection strings, CODEOWNERS, environment variables, debug and test routes, bypass headers and query parameters, hard coded tokens, 25 direct registry dependencies against the registry, @supabase packages read in node_modules
* Result: no backdoor found. No account, role or password in any migration, only set_role writes a role, anon has nothing, the web app has no database client and no variable that gates auth
* Fixed: CODEOWNERS lines for migrations, db scripts, proxy, Next.js config and e2e guard. Two new guard tests: database catalog allowlist with owner and reason, and web source guard for variables, headers, routes and tokens
* Open for the owner: see the checklist in docs/backdoors.md
```

## 8. Owner checklist

* Only the owner can read or change these. The repository cannot show them
* [ ] Supabase dashboard, gym-dev and gym-QAE: Organization and Project members, and their roles. Remove anyone who should not be there
* [x] Supabase, Project Settings, API keys: no secret key exists and the legacy keys are disabled, gym-dev and gym-QAE, 2026-12-27 (ADR 0047)
* [ ] Supabase, Data API settings: "Exposed schemas" lists only `public`. The `app` schema must not be exposed, because `authenticated` can execute its functions
* [ ] Supabase, Authentication: confirm no user with an unknown email, and the list of admins in `profiles` is what you expect (`SELECT id, role FROM public.profiles WHERE role <> 'user'` in the SQL editor, then `role_audit`)
* [ ] Supabase, Database, Roles: no custom role was added by hand. Only the Supabase ones
* [ ] Vercel: team members and roles, access tokens, and the integrations list. Deployment protection on for Preview. Environment variables of Production are exactly the four of [environments.md](environments.md), with no extra one
* [ ] GitHub: Settings, Collaborators and teams. Deploy keys (Settings, Deploy keys) empty or each known. Actions secrets and variables empty except what you know. Personal access tokens and SSH keys of the account reviewed, with expiry
* [ ] GitHub: installed GitHub Apps and OAuth apps, and webhooks of the repository
* [ ] Supabase: if "Enable automatic RLS" is switched in the dashboard, `public.rls_auto_enable` may be recreated with default grants. Re-check that migration 0002 still holds (no execute for `anon`, `authenticated` or PUBLIC)
* [ ] npm: no npm account or publish token exists for this project. Create none
* [ ] Cloudflare (Turnstile), Brevo and the domain registrar: members and API keys
* [ ] Write the date of the review in the Notion bulletin and repeat it every 6 months or after a person joins

## 9. Open points

1. `public.rls_auto_enable` is created by Supabase as SECURITY DEFINER without a search path. Migration 0002 removes execute from every API role and only the owner runs it, so it cannot be reached. Setting its search path would need a migration on an object we do not own. Left as it is, listed in the test
2. `app.phase_in_program` and `app.log_links_ok` are ungated booleans: they say whether two ids are linked, for any ids given. The ids are random uuids and the answer is one bit, never a row. The five lookups (`program_user`, `program_of_week`, `program_of_workout`, `program_of_section`, `program_of_workout_exercise`) are gated and return NULL unless the caller can read the program. Today the policies need all seven to run as the owner, so they stay. The trial in section 10 recommends moving `phase_in_program` to invoker. A future change could gate the two booleans too. The trial and the recommendation are in section 10
3. Anything the repository cannot show (dashboards, tokens, members) depends on the checklist above
4. A backdoor inside a package that only runs when imported is not stopped by the install script ban, see [supply-chain.md](supply-chain.md). The review above is a point in time
5. TOTP for coach and admin is built (issue 130, ADR 0041, migration 0051, [mfa.md](mfa.md)). It makes a stolen admin or coach password worth less once the factor is enrolled. Until then the password is the only protection of that account

## 10. Trial of SECURITY INVOKER for the two boolean helpers (issue 152)

* What was tried: a scratch run, not committed, that changed `app.phase_in_program` and then `app.log_links_ok` to `SECURITY INVOKER` in the in memory database and ran 26 test files, one process at a time. They were the behaviour tests of `definer-helpers.test.ts` (with the INSERT path of `program_weeks_refs_insert` and `public.create_program`), the access matrix, the definer scope, the row level security audit, policies, coverage, function grants, backdoors and the contract tests that write `workout_logs` and `program_weeks`
* Result for `app.phase_in_program`: 6 tests failed and 615 passed, with no recursion error. The 6 are exactly the tests that pin today's design: 4 in `definer-helpers.test.ts` (the rows of the coach without training, the revoked coach and the stranger, and the test "is not blocked by the policies of program_phases"), 1 in `backdoors.test.ts` and 1 in `definer-scope.test.ts` (the two lists of definer functions). They fail because the helper then answers from what the caller can read, which is the point of the change. Every update, insert, policy and contract test passed, including `create_program`
* Result for `app.log_links_ok`: the same 6 failures (4, 1 and 1 in the same three files) and no recursion error, in the first run of 26 files. It also passed every update test, but it changes the direction of an unseen row. The check says true when no linked set exists, so a caller who cannot read the sets would get true instead of false. Today only the owner of the log reaches it and the owner reads the sets, so nothing breaks, but it would stop failing closed
* Why a legitimate update is not refused for `app.phase_in_program`: only the owner and a coach with the training scope who created the program pass the `USING` of `program_weeks`, and both can read the phases of that program. A revoked coach, a coach without the scope and a stranger never reach the check
* Recommendation: switch `app.phase_in_program` to `SECURITY INVOKER`, keep `app.log_links_ok` as `SECURITY DEFINER`
* Decision today: no migration is written here. A migration that touches a policy helper of health data tables needs the rehearsal on gym-QAE and the audit through the owner flow in [migrations.md](migrations.md)
* Accepted risk while both stay `SECURITY DEFINER`: each one is a yes or no for a pair of ids the caller passes. The answer is one bit for ids that cannot be guessed, and never a row. The controls are the grants (authenticated only, see `function-grants.test.ts`), the `search_path = ''`, the classification in `definer-scope.test.ts` and `backdoors.test.ts`, and the behaviour tests of `definer-helpers.test.ts`
* Migration 0054 is written and not yet applied: the decision above and the steps below stand until the owner rehearses it
* Follow up for the owner, if the recommendation is accepted:
  * open a migration issue that runs `ALTER FUNCTION app.phase_in_program(uuid, uuid) SECURITY INVOKER`, with a rollback note that sets it back to `SECURITY DEFINER`. `ALTER FUNCTION` keeps `SET search_path = ''` and is transactional
  * the helper is used by the INSERT policy `program_weeks_refs_insert` too, and `public.create_program` (invoker, migrations 0011 and 0013) inserts a phase and then a week that points to it. The trial covered both
  * rehearse it on gym-QAE, audit it through the owner flow, then apply it to gym-dev
  * in the rehearsal, run `EXPLAIN ANALYZE` of an update and of a read on a program with many weeks: each row would evaluate the select policy of `program_phases` through `can_read_program`
  * in the same pull request, remove the function from `SECURITY_DEFINER` in `backdoors.test.ts` and from `definer-scope.test.ts`, change the lines of `definer-helpers.test.ts` that pin the stranger and the revoked coach, and move `phase_in_program` out of the definer list in `data-model.md` and its Spanish counterpart
