Español: [admin-access.es.md](admin-access.es.md)

# Admin access

* Who can act as admin, how a role is assigned, and which external dashboards need a second factor (issue 51)
* The only path to assign a role is one database function, with a log. The app never sends a role
* No default, shared or temporary password value is committed. A test checks it
* Related: [auth.md](auth.md), [passwords.md](passwords.md), [security.md](security.md), [secrets-inventory.md](secrets-inventory.md), [pilot-invitations.md](pilot-invitations.md)
* Second factor inside the app: [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md) (proposed) and issue 130. Second factor in the dashboards: owner step, issue 136

## The only path to assign a role

* The function is `app.set_role(target uuid, new_role role)`, defined in `packages/db/drizzle/0001_rls_policies.sql`, and
  * replaced by a stricter body in `packages/db/drizzle/0022_account_export_erasure.sql`
* The `role_audit` table and its trigger are in the same file of migration 0022
* How each point is enforced and which test covers it:

| Point | Where | Test |
| --- | --- | --- |
| It runs as the owner of the function (`SECURITY DEFINER`) with an empty, fixed `search_path` | 0022, `app.set_role` | `role-audit.test.ts`, "takes the same lock as the erasure and checks the admin again after it" reads the definition (lock, two admin checks, final check). The `SECURITY DEFINER` and `search_path` lines come from the migration text, no test reads them |
| Only an admin can call it, a user or coach is refused, and the admin check is made again after the lock | 0022, `app.set_role` | `role-audit.test.ts`, "records nothing when the change is refused", and "takes the same lock as the erasure". `policies.test.ts`, "only an admin can change a role" |
| An admin cannot change their own role | 0022, `app.set_role` | `role-audit.test.ts`, "records nothing when the change is refused" |
| An unknown profile is refused | 0022, `app.set_role` | `role-audit.test.ts`, the same test |
| The caller cannot name the actor: the function takes only a target and a role | 0022, `app.set_role` | `role-audit.test.ts`, the same test checks the signature |
| Anon cannot run it, only `authenticated` can | grants of 0001, kept by 0022 | `review-findings.test.ts` (finding 6), `account-migration.test.ts`, `coverage.test.ts`, `function-grants.test.ts` (every function closed to anon and PUBLIC) |
| A person cannot update their own role through the API | column grant of `profiles` in 0001 | `role-audit.test.ts`, "cannot be skipped by a person updating their own role through the API" |
| Every role change is logged, with actor, target, old role and new role | trigger on `profiles` in 0022 | `role-audit.test.ts`, "what is recorded" |
| A change made in the SQL editor is logged too, with no actor | trigger on `profiles` in 0022 | `role-audit.test.ts`, "records the removal of a role too, and a change made in the SQL editor with no actor" |
| `role_audit` is append only, for the API roles and for the owner of the database | triggers in 0022 | `role-audit.test.ts`, "append only" |
| `role_audit` is readable only by an admin, and closed to anon | row level security in 0022 | `role-audit.test.ts`, "who reads it" |
| No function the API can call writes to `role_audit` | 0022 | `role-audit.test.ts`, "is not reachable through a function the API can call" |
| An actor is capped at 100 role changes per hour | trigger in 0022 | `role-audit.test.ts`, "the cap" |
| The last admin cannot be removed, also with two admins at the same moment (advisory lock) | 0022, `app.set_role` and `erase_my_account` | `role-audit.test.ts`, "never zero admins through app.set_role". `account-erasure.test.ts`, "serialises with app.set_role". The script `packages/db/scripts/admin-concurrency.mjs` rehearses it |
| The only functions that mention `role_audit` are the trigger, the guard and the erasure | 0022 | `role-audit.test.ts`, the same "not reachable" test |

* `function-grants.test.ts` covers the grants of every function in general: none is executable by anon or PUBLIC
  * It has no case named for `app.set_role`. The case for `set_role` itself is in `review-findings.test.ts` and `account-migration.test.ts`
* Erasing an account anonymizes its `role_audit` rows (the person id goes to NULL) and never deletes them. The test is in `role-audit.test.ts`, "append only"
* A change made by someone with direct access to the database (the SQL editor) is logged with no actor, so that access is as sensitive as the admin role. See the Supabase row below

## The app never sends a role

* Checked by search on 2026-12-26 over `apps`, `packages/shared`, `scripts` and `.github`: the name `set_role` appears nowhere outside `packages/db`
* The profile update the app sends is built by `toProfileUpdate` in `packages/shared/src/profile.ts`. It names display name, locale, units, time zone and the weight hiding option. Never a role
* The database also refuses it: the update grant on `profiles` lists columns, and `role` is not one of them
* Repeat the check after a change with `grep -rn "set_role" apps packages/shared scripts .github`. An empty result means the app still never calls it
* Not covered by a test: there is no automated guard on the app side for this search. If someone adds a call, only a review catches it

## No default, shared or temporary password in the repository

* The test is `apps/web/src/default-passwords.test.ts`. It reads the tracked text files and fails if it finds:
  * a password literal in code or configuration, for example a key that ends in password with a quoted value, or `NAME_PASSWORD=value` in an env, shell or yaml file
  * a common default (admin, changeme, postgres and similar) used as a password
  * a password inside a connection URL
  * in documents, a line that gives the value of a temporary, default, initial or shared password
  * a script that creates a user or sets a password through the Admin API
* It reports the file and the line, never the value
* Skipped by design: test files and the end to end folders (they use invented values), lock files, and the i18n message files
* Allow list: `ALLOWED` in the test, empty today. An entry needs the file and a reason, and the test checks both
* Result of the check of 2026-12-26 for the line in [pilot-invitations.md](pilot-invitations.md) about a temporary password set through the Admin API:
  * The line says the owner uses a local script that is never committed
  * A search of the tracked files found no such script and no value
  * The test keeps it that way
* Limits of the guard
  * It looks for obvious shapes. A password built in pieces, encoded, or in a file type it does not read is not found
  * It does not read the Git history. If a value was committed once, rotate it, see [secrets-inventory.md](secrets-inventory.md)
  * A key written in snake case with quotes (`"db_password": "x"`) is missed, to avoid false hits on text such as an error code. The env style form is found
  * It does not know if a literal is real. A reviewer decides, and an invented fixture goes in a test file
  * The guard does not check the dashboards, only the repository

## External admin dashboards

* Who owns each one, and the checks the owner records. The owner fills the two last columns and the date, in the form `yes, 2026-MM-DD`
* Never write an email, a handle, a project id or a value here
* The steps are issue 136

| Dashboard | What it controls | Second factor (checked by the owner, date) | No shared account (checked by the owner, date) |
| --- | --- | --- | --- |
| Supabase | The database, sign in settings, the Admin API, backups, the SQL editor where roles can be changed | | |
| Vercel | Deployments, environment variables, domains | | |
| GitHub | The repository, branch protection, Actions, secrets, who can merge | | |
| Email | The mailbox that owns the other accounts and receives their recovery messages | | |
| Brevo | The sender of sign in and reset emails, its API key | | |
| Cloudflare Turnstile | The CAPTCHA keys and its settings | | |

* The email account is the key to every other one, because recovery messages go there. Give it a second factor first
