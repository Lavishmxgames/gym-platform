Español: [security.es.md](security.es.md)

# Security baseline

* Health data is sensitive. Privacy and access control apply from the pilot
* Access is decided by the database with row level security, never only by the proxy or the web app
* Threat notes: [threat-notes.md](threat-notes.md). How to report a vulnerability: [SECURITY.md](../SECURITY.md)

## Current state

* Checked on 2026-11-16 with the owner
* Vercel Production uses the gym-dev project and Preview uses gym-QAE. Both have the two `NEXT_PUBLIC_SUPABASE_*` variables
* Updated on 2026-12-01: `NUTRITION_ENABLED` is `true` and the Turnstile site key is set, both in Production only. `CSP_ENFORCE` is not set in any Vercel environment
* So nutrition and the CAPTCHA are on in Production and off in Preview, and the Content Security Policy only reports
* The CAPTCHA protection of Supabase is on in gym-dev since 2026-12-01 and off in gym-QAE, which the end to end tests need
* Supabase uses a custom SMTP through Brevo for email
* The Supabase plan is Free, so there are no automatic backups. See [backups.md](backups.md) and ADR 0031

## In place

### Web

* Security headers on every route: nosniff, frame deny, referrer policy, permissions policy, HSTS (`apps/web/next.config.mjs`)
* The `X-Powered-By` header is removed
* Transport: HSTS for two years with subdomains (no preload), and `upgrade-insecure-requests` in the policy in production. The origin check behind sign up links, password recovery, email change and the export route accepts only `https`, or `http` on localhost, 127.0.0.1 or [::1]. Development over a LAN IP needs https or localhost
* Database connections verify the certificate and the host name against the Supabase root kept in the repository, in migrations, scripts and backups. The web app accepts only an `https` Supabase address, or `http` on this machine. See [ADR 0049](adr/0049-verified-tls-for-every-connection.md). Tests: `packages/db/src/tls.test.ts`, `apps/web/src/lib/supabase/env.test.ts`
* Checked on 2026-12-27 on the published site: `http` answers 308 to `https`, and `https` sends HSTS and `X-Frame-Options: DENY`. `upgrade-insecure-requests` has no effect while the policy only reports, so it is not counted as a control yet. What covers mixed content today: the app loads nothing over plain `http` (a test checks it), browsers block or upgrade mixed content by default, and HSTS applies
* The private area `/{es|en}/app/**` is sent with `Cache-Control: private, no-cache, no-store`
* Content Security Policy with a nonce per request, see ADR 0008
  * It only reports violations until `CSP_ENFORCE=true` is set
  * Reports go to `/api/csp-report`, which limits the body size, the number of requests per minute and the number of log lines
  * Checked on 2026-12-06 with a production build, `CSP_ENFORCE=true` and the Turnstile test key: only the sign in screen was opened, with no violation, and the widget completes. The test key always passes, so the real key still needs a check. `eval` is never allowed
  * Zod runs with `jitless` in the browser (`apps/web/src/instrumentation-client.ts`), so it no longer probes `new Function`. No `eval` violation showed on sign in with the change. See issue 366
  * Issue 18, second Turnstile script: the tag is created with the nonce and `strict-dynamic` trusts what Turnstile adds, so no code change is planned and the cause of the old message is unproven. A local page with the same enforced policy and the test key gave no report. See the addendum of ADR 0020
  * Owner test 1, test key, Preview only: the site key is set only in Production today, so in Vercel set `NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA` (Cloudflare test key) and `CSP_ENFORCE=true` for Preview only and redeploy. Without the key the widget does not exist and the test proves nothing
  * On that preview, sign in, sign up and forgot password must complete the widget and submit. Read the Vercel logs of that preview deployment and filter by `csp violation`: expect no line. Vercel protection on previews can give false alarms, so judge the lines by their `blocked-uri`
  * Owner test 2, real key: the test key always passes, so test 1 is not enough. Before `CSP_ENFORCE` is turned on in Production, repeat the three flows with the real site key (Cloudflare dashboard, Turnstile, the production widget) and see no reports
  * Passing both tests does not turn anything on by itself. `CSP_ENFORCE` stays off in Production and only the owner sets it. Today it is not safe to enable
  * Readiness plan, third party list and owner steps: [cookie-theft.md](cookie-theft.md)
* Cloudflare Turnstile CAPTCHA is optional, see ADR 0020 and [pilot-invitations.md](pilot-invitations.md)
  * The widget and the token exist only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set
  * The policy names `https://challenges.cloudflare.com` only then, in `frame-src` and `connect-src`
  * Turning CAPTCHA on in Supabase before the site key is deployed breaks every sign in
* Invite only pilot, see ADR 0020
  * The code is ready: a closed sign up gets the same calm answer for any email
  * The Supabase dashboard setting that closes sign ups is not in the repository. The owner turned it off on 2026-11-27
* Server actions check the Origin header. Every input is validated with the schemas of `packages/shared`
* Installable app with a manifest and no service worker. Nothing with health data is stored on the device outside the browser session, see [pwa.md](pwa.md)

### Accounts and data

* Privacy notice and explicit consent, see ADR 0012
  * A public page in es and en, with a Mexico section (LFPDPPP) and a European Union section (RGPD)
  * A required checkbox at sign up. The sign up trigger stores the consent date (database clock) and the notice version in `profiles`
  * No column grant lets the API change those columns
  * The notice is not legal advice and waits for a human review. Unknown facts are markers in `packages/shared/src/privacy.ts`
  * `PRIVACY_NOTICE_FINAL=1` makes the tests fail while a marker is left
* Account export and erasure work without a service key, see ADR 0011 and [account-export-erasure.md](account-export-erasure.md)
  * They are database functions that act for `auth.uid()`
  * Three exports per hour, current password and a password sign in of the last 60 seconds, checked by the database
  * The last admin cannot be erased
  * Role changes go to an append only audit log
* Daily check-ins are owner only in the database, with no coach scope, see ADR 0010 and [check-in.md](check-in.md)
  * The day of a check-in is limited in the database to today and 14 days back, in the time zone of the profile, see ADR 0013 and ADR 0025
* Nutrition is off by default and owner only in the database, with no coach or admin access, see ADR 0029, ADR 0030 and [nutrition.md](nutrition.md)
  * The release switch is `NUTRITION_ENABLED`, read only on the server. Only the exact text `true` turns it on
  * Off means no navigation entry, 404 on the nutrition pages, and every nutrition action refuses before it touches the database
  * Migration 0038 removed coach access to the food log and targets, and removed the `nutrition` scope from coach links
  * The preference flags live in an owner only table and not in `profiles`
  * Creating a menu uses `create_meal_plan` (migration 0039) and changing its status uses functions (migration 0040)
  * Editing a food with its portions is one atomic function (migration 0041)
* Exercise history reads performed sets with plain selects through row level security, see [exercise-history.md](exercise-history.md)
* Size limits on every free text and json column, and a cap on pending coach requests, are enforced in the database, see ADR 0009

### Supply chain and process

* `.env.example` documents the variables. Real values are never committed and `.env*` files are ignored
* Secret scanning with gitleaks on every pull request, push to main and weekly (`.github/workflows/security.yml`)
* The repository is public, so GitHub secret scanning and push protection are on too
* Dependency audit at high severity (`pnpm audit --audit-level high`) on the same triggers
* Dependabot for npm and GitHub Actions, with minor and patch updates grouped in one PR per ecosystem. Exact pins of ADR 0033 stay out of the group
* The dependency policy is in ADR 0033
* The controls of the supply chain, how each is tested and the owner checklist: [supply-chain.md](supply-chain.md)
* The audit for backdoors, with the list of high privilege roles, functions and variables, and the owner checklist: [backdoors.md](backdoors.md)
* pnpm denies dependency install scripts by default
* pnpm ignores package versions published in the last 24 hours (`minimumReleaseAge`)
* GitHub Actions are pinned to full commit SHAs and the workflows use least privilege tokens
* Commits and PRs are checked by the Policy workflow
* A daily security review is logged in the private Notion page "Boletin de ciberseguridad"
* No CI credential for gym-QAE exists on purpose, because the database connection string is an administrator credential
  * The end to end suite is local only, and its accounts carry the marker `e2e_synthetic`, see ADR 0027 and [e2e.md](e2e.md)

## Paths with a dot

* The proxy skips only known public files: `/manifest.webmanifest`, `/{es|en}/manifest.webmanifest`, `/icons/*.png`, `/favicon.ico` and `/robots.txt`
* It also skips the whole segments `api`, `auth`, `trpc`, `_next` and `_vercel`
* Any other path with a dot, like `/es/app/log/x.y`, goes through the proxy
* `next.config.mjs` sends the security headers and `no-store` even when the proxy does not run
* The locales in the matcher are literal. A test checks that they match `routing.locales`
* A new static file in `public/` must be added to the matcher and to its test (`apps/web/src/proxy.test.ts`)
* Every dynamic route validates its id before it reads anything. A test scans all `[param]` folders and fails when one does not
* A new private route never relies on the proxy to authorize, refresh the session or receive the nonce
* A route that serves a dotted path, like a download `export.json`, authenticates and authorizes inside the handler
* The `/_next/data/<id>/...json` and `.rsc` forms of private paths are also proxied, because Next.js extends the matcher for the data requests of matched pages
* Run the manual check on the published site and not on previews
  * The Vercel protection of previews gives a false alarm
* Manual check on the published site:
  * Run `curl -I https://<site>/es/app/log/x.y` and compare it with `/es/app/log/not-a-uuid`
  * Both must carry `content-security-policy-report-only` (or `content-security-policy` when enforced) and `set-cookie: NEXT_LOCALE`
  * If they differ, open an issue

## Row level security

* Implemented from `packages/db/drizzle/0001_rls_policies.sql` and tested against a real PostgreSQL in memory
* Tables are closed by default. Every grant is explicit and by column where needed
* Deleting and merging an own exercise are `public.delete_own_exercise` and `public.merge_own_exercise` (migration 0033, ADR 0023)
  * They are SECURITY INVOKER with an empty `search_path`, so the policies of the caller apply
  * Two helpers in `app` are SECURITY DEFINER on purpose: a count that must see rows the caller cannot read, and the update of the prescription copies
  * Both act on `auth.uid()` only. All four are closed to anon and PUBLIC. `function-grants.test.ts` pins the definer flags
* `erasure_tombstones` (migration 0048, ADR 0042) keeps only the opaque id and the date of an erased account. Row level security is enabled, not forced (no table is, see [ADR 0045](adr/0045-do-not-force-row-level-security.md)), only admins read it, no API role writes it, only `erase_my_account()` inserts and `purge_erasure_tombstones()` (admin only) deletes. The Supabase role `service_role` keeps its default access, the app uses no service key (ADR 0011). `erasure-tombstones.test.ts` pins this
* Migration 0051 (issue 130, ADR 0041) makes `app.coach_can`, `app.set_role`, `admin_support_profiles` and the policies `coach_clients_select`, `profiles_select` and `role_audit_select` require the claim `aal2` of the token (`auth.jwt()`). A coach or admin at `aal1`, or with no claim, reads nothing of other people. `totp-second-factor.test.ts` pins it. The test helpers `asUser` and `asSession` issue `aal2` by default, a test of the second factor passes `aal1`
* Other SECURITY DEFINER functions include `begin_password_attempt`, `begin_export_attempt`, `erase_my_account`, `record_privacy_consent`, `activate_meal_plan` and `finish_meal_plan`
  * Each one sets an empty `search_path`, uses schema qualified names and takes no user id to forge
* Function grants were swept by migration 0020
  * No function in `app` or `public` is executable by `anon` or PUBLIC
  * `authenticated` holds an explicit grant on each one it needs
  * `packages/db/src/function-grants.test.ts` fails the build when a new function is left open. Its allow list is empty
* Privacy consent gate, see ADR 0021
  * An account with no consent is sent to `/app/consent` by the layout and by every private page. It fails closed when the state cannot be read
  * It is the experience and not the authority. Row level security decides access
  * Server actions that write refuse without a consent (`assertConsent`), so a stale tab or a hand made POST stores nothing
  * The consent is recorded by `public.record_privacy_consent`, which acts on `auth.uid()` only, where the consent is NULL, and is closed to anon
* One active program per person is a partial unique index. `activate_program` and `finish_program` (ADR 0015, migration 0045) are SECURITY DEFINER and filter by `auth.uid()`
  * They are the only way an API role writes `status`, `starts_on` and `ends_on` of a program. A new program is inserted as a draft with no dates (ADR 0036)
* Tests cover owners, coaches with and without consent, revocation, demoted coaches, admins, anonymous visitors, references to rows of others, forged provenance and account deletion
* `packages/db/src/review-findings.test.ts` pins the findings of the independent review of the first migration
* Audit of every table, issue 52. Three tests read the catalog, so a new table or function is covered without editing a list of names
  * `rls-audit.test.ts`: row level security is on in every table of the public schema, each one has a policy (listed tables have none and no API role can touch them), anon has none of the seven table privileges and no column privilege. Tables are read in `public` and `app`
    * It also fails on a policy that matches every row (`USING (true)` or `WITH CHECK (true)`) for authenticated or public, with an empty exception list, and pins that no table is forced (ADR 0045)
    * The counts it expects (more than 30 tables, more than 20 definer functions) are floors against an empty read of the catalog, not the real counts. The `rls_auto_enable` exception fails when the function is gone
  * `rls-matrix.test.ts`: access matrix. Three fictional people get data in every table, then each actor reads every table and the rows seen are compared with the rule of the table
    * Actors: the owner, another user, an admin, a coach with no link, a coach with a pending link, a coach with a revoked link, a coach demoted to user who still has an accepted link, a coach with an accepted link, and a visitor who is not signed in (anon, denied everywhere)
    * The accepted link is tried with no scope, with each scope removed and with each scope alone. The client reading the rows of the coach is also checked, and so are the profiles of the staff, the links and the role audit
    * Rules: owner only, owner plus a coach with the scope, links, admin only, and closed to every API role
    * Every table, view, materialized view and foreign table outside the system schemas must be classified, or the test fails. A table of the public schema is classified in the matrix as health data, or as not health data with a one line reason that is checked against its column names. A view must be `security_invoker` or closed to the API roles. Other relations must be closed to the API roles. To add a table, add one entry
    * It compares reads. The classification lives in `testing/access-matrix.ts`, shared with the write matrix. Rows that everybody may read, such as the public exercise library, are not compared
  * `rls-writes.test.ts`: write matrix of health data. Each actor tries to insert, change and delete the rows of one person, inside a transaction that is rolled back
    * Only the person writes their data. The exception is the tree of a program, which the coach who created it also writes, and loses without the training scope, the link, the coach role or the second factor
    * A second coach with the same access, who did not create the program, writes none of it. A coach with that access may add a program of their own for the person
    * The person is the control: the same statement works for them. A health data table with no write rule fails the test
    * Each case also runs with the restrictive policies of the table dropped, so an open permissive policy cannot hide behind them
    * Triggers of `set_logs` and `workout_log_prescriptions` are off in that transaction, so the policy is what is tested
    * It does not try to move a row of the actor onto another person, `policies.test.ts` covers cases of that
  * `definer-scope.test.ts`: every SECURITY DEFINER function outside the system schemas is classified. It either uses `auth.uid()` or a caller helper (`app.is_*`, `coach_can` and the like) before it changes anything, or it is a trigger no API role can run, or it is a listed exception with a reason and the state the reason claims (return type, who can run it, no write). An unclassified function fails the build
    * The check of the caller is a heuristic on the text of the body, with unit cases for the known ways around it. Tests that call each function as different people are issue 63
  * Result: every relation and every definer function is classified and the tests pass. Views, materialized views and foreign tables are covered by `rls-matrix.test.ts`. Policies that allow everything, the seven anon privileges and the `FORCE` decision (ADR 0045) are covered by `rls-audit.test.ts`. A read only audit of the real catalog is #151 and behaviour tests of two definer helpers are #152
* See [data-model.md](data-model.md) for how access works

## SQL injection review

* Issue 35, checked on 2026-12-25. Result: no real flaw found, no code of the app changed
* What was checked
  * The app (`apps/web`) reaches PostgreSQL only through the Supabase client: `from(...)` with a literal table and `rpc("name", { p_x: value })`. Every value travels as a parameter of PostgREST, never inside a statement
  * No `.or()`, `.filter()` string, `.match()`, `.textSearch()` or `unsafe` exists in the app. The one `ilike` is the duplicate name lookup of the foods. It escapes `\`, `%` and `_` first, and a test proves it
  * The only SQL text built with `${}` is a select list made of fixed column names (`visibleMenuItemColumns`, `SECTION_TO_PROGRAM`). No person's text goes in it
  * `packages/db` scripts use postgres.js tagged templates. `unsafe` appears only in four local scripts for throwaway databases, with constants or numbers of the script
  * Every SQL function was read. None runs `EXECUTE` with an argument. Dynamic SQL exists only in one time `DO` blocks of three migrations (they loop over catalog names, with `%I`, or over `regprocedure` and object identities, which PostgreSQL quotes) and in the event trigger `app.enforce_rls`, which takes no argument from a person
  * Every `SECURITY DEFINER` function sets `search_path = ''`. A test checks it on the real schema
* Tests
  * `packages/db/src/sql-injection.test.ts`: hostile text (quotes, `;`, `--`, `/* */`, `$$`, Unicode, `%`, `_`, backslash) goes through each entry point that takes free text, as a real role with real policies. It is stored as typed and a canary table, the roles and the users do not change. A null byte and a 100000 character text are refused. It also checks the function bodies and the search path
  * `apps/web/src/app/actions/sql-injection.test.ts`: the same text goes through each server action that stores text. It must arrive whole as a value and never in the table, function, column, select, order or filter. A null byte and a very long text must stop before the database
  * `packages/db/src/sql-guard.test.ts`: fails on `unsafe`, `sql.raw`, `.or()`, a non literal table or function name, an unescaped `ilike` and SQL joined with `${}` or `+` outside a tagged template. Exceptions are listed with a reason. It also pins the dynamic SQL of the migrations
* Open points
  * The zod schemas of the display name of the profile and of the name and goal of a program refuse a null byte, other control characters and lone surrogates (joiners such as ZWJ and ZWNJ stay allowed), and the action answers `invalid_input`. The database refuses them too
  * The guard test reads one line at a time and only knows clients named `supabase` or `client`. A call split over lines or a client with another name is not seen, so a reviewer still reads new data access code
  * Actions that take only identifiers, numbers, dates or fixed lists (maxes, workouts, targets, menus, water) are covered by the zod validation and by the guard. They have no free text to try
  * Sign in, sign up, password and email actions send text to Supabase Auth (GoTrue), not to our SQL
* The result goes to the cybersecurity bulletin. No ADR: no decision changed

## Direct attacks on the backend

* Direct attacks on the backend (issue 38): inventory of every server action and route, and the tests that guard it, see [backend-attacks.md](backend-attacks.md)

## Prompt injection

* Prompt injection (issue 36): no AI call exists today, imported text is data and four small gaps were fixed. Binding rules for any future AI feature are in [prompt-injection.md](prompt-injection.md) and [ADR 0043](adr/0043-rules-for-ai-features-and-untrusted-text.md)
* A guard test fails when an AI package, an AI service or a markup sink such as `dangerouslySetInnerHTML` appears without a reviewed entry

## Rate limit of writes

* A counter per person and bucket in the database, filled by triggers on the tables a person writes (issue 100, ADR 0046, migration 0050)
  * 10 minute fixed windows, one write per transaction, edits count and deletes do not, fail closed
  * It holds for any caller of the API, not only for our app. One person at the limit does not affect anyone else
  * A refusal is the code `GY429` with a fixed message. The app shows a translated sentence and nothing else
  * Limits and reasons: [write-limits.md](write-limits.md)
* `/api/csp-report` answers 429 over 120 requests per minute per instance, kept in memory, before the body is read

## Abuse by bots
* Abuse by bots (issue 49): attempt limits per account and per address before sign in, CAPTCHA review, invite only pilot, owner checklist, see [bots-abuse.md](bots-abuse.md) and ADR 0044

## Session hijacking

* Session hijacking (issue 45): cookies, lifetime, sign out scopes, password and email changes, new device notice, owner checklist for the Supabase dashboard, see [session-security.md](session-security.md)
* Result: the browser cookie lifetime is now 30 days instead of 400. No gap found in sign out or in the password and email changes

## Passwords

* Strong passwords (issue 44): one shared policy enforced on the server, review of every place a password is set, owner checklist for the Supabase panel, see [passwords.md](passwords.md)
* Result: minimum 15 characters, maximum 72 bytes, a check against common and context specific passwords, a legacy sign in fix. TOTP for coach and admin is built in issue 130, see [mfa.md](mfa.md) and [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md)

## Second factor for coach and admin

* Issue 130, [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md) (accepted, option B), migration 0051. Full page: [mfa.md](mfa.md)
* A coach or admin needs a verified TOTP code (`aal2`) for coach reads, role changes, the list of people and the audit of role changes. The database enforces it, the screens only guide. An athlete is not affected
* The enrollment page shows the QR as an SVG data URL in an image tag. The CSP already allows `data:` for images. `script-src` is untouched, with no `unsafe-inline` and no `unsafe-eval`
* Open points: recovery is the owner removing the factor in the dashboard, to be confirmed by the owner before the migration. The first factor of an account is protected only by the password until it is enrolled. TOTP availability on the plan is unverified. Gate B1 is unverified: whether Supabase refuses to add a factor from an `aal1` session, a condition to apply the migration, see [mfa.md](mfa.md)

## Impersonation

* Impersonation (issue 53, dev part): someone pretends to be a person, a coach, the project or the sender of an invitation. The owner part is issue 142
* Result: review of controls only. The email change, the coach consent and the link rules were read and no test was missing
* Account recovery depends on the email, so the email change is the most sensitive step

| Case | Control | Defined in | Test |
| --- | --- | --- | --- |
| Someone with a stolen session changes the email | Asks the current password, even in a recovery session, counts every try (5 per 30 minutes, counted in the database), closes the other sessions | `changeEmailAction` in `apps/web/src/app/actions/account.ts`, [auth.md](auth.md) | `apps/web/src/app/actions/account.test.ts`, group "change email": "asks for the current password and changes nothing without it or with a wrong one", "asks for the current password even in a recovery session, the email decides who recovers the account", "stops guessing the password after five wrong attempts", "checks the password before asking for the change, and closes the other sessions after the proof"; `packages/db/src/auth-attempts.test.ts`: "lets five attempts through and refuses the sixth" (the real proof of the limit, `account.test.ts` replaces the counter) |
| Someone learns which emails have an account | The same answer for a taken address and for the email limit of Supabase | same action | same file: "answers the same for an address that already has an account", "gives the limit of emails the same answer as a sent link, it only applies to real addresses" |
| A forged request or a forged link host | The link is built from the verified origin and nothing is sent when it cannot be trusted | `trustedOrigin()` in `apps/web/src/lib/origin.ts` | `account.test.ts`: "sends nothing when the origin cannot be trusted"; `apps/web/src/lib/origin.test.ts`: "rejects a forged origin"; `apps/web/src/email-authentication.test.ts`: "builds every email link from the trusted origin, file by file" |
| Someone pretends to be a coach | Only an admin changes a role. A coach cannot accept a link, widen its scopes or insert an accepted link | `app.set_role` and the policies of `coach_clients`, see ADR 0006 | `packages/db/src/policies.test.ts`: "only an admin can change a role", "cannot ask to be the coach of someone when not a coach", "cannot accept a link or widen its scopes"; `packages/db/src/coverage.test.ts`: "does not let a coach touch the status or the scopes of their own link", "does not let a coach insert a link that is already accepted" |
| A coach reads data without the permission of the person | Row level security: only an accepted link and only the granted scopes. Pending, revoked and demoted coaches read nothing. Nutrition is owner only, see ADR 0029 and ADR 0030. The role table of ADR 0006 predates that decision and still lists the nutrition scope: the code and the constraint win | policies of every table, see [Row level security](#row-level-security) | `packages/db/src/rls-matrix.test.ts`: "who reads each table" (every table, every actor, every combination of scopes); `packages/db/src/coverage.test.ts`: "lets a coach read exactly the scopes that were granted", "gives no access at all to pending or revoked links"; `packages/db/src/policies.test.ts`: "does not see scopes the client did not allow"; `packages/db/src/nutrition-schema.test.ts`: "gives a coach with an accepted link and every other scope no read and no write, also when the link had the old nutrition scope", "cannot grant the nutrition scope again: the CHECK refuses it for the person and for the owner of the database" |
| A coach keeps access after the person decided | The person revokes or erases the link. A coach cannot erase a revoked link to ask again | policies of `coach_clients` | `packages/db/src/coach-requests.test.ts`: "does not let a coach erase a revoked link to ask again", "lets the person erase the link, then the coach can ask again" |
| A stranger signs up pretending to be a pilot person | Sign up is closed and does not reveal which accounts exist, the refusal comes from the auth service, see ADR 0020 | `signUpAction` in `apps/web/src/app/actions/auth.ts`, ADR 0020, [pilot-invitations.md](pilot-invitations.md) | `apps/web/src/components/invite-only-copy.test.ts`: "says on the sign up page that it is by invitation, and points to sign in" (page copy only); `apps/web/src/app/actions/auth-captcha.test.ts`, group "closed sign up (invitation only pilot)": "answers a calm message for every variant of the refusal, never a generic failure", "gives the same answer for an address with an account and one without, the refusal does not depend on the email". The setting "Allow new users to sign up" is in the Supabase dashboard and has no test |
| A fake email in the name of the project or of an invitation | There is no invitation email. People learn to recognise a fake one. The repository has no email template and every link comes from the verified origin | [pilot-invitations.md](pilot-invitations.md) ("Recognise a fake email"), [email-authentication.md](email-authentication.md) | `apps/web/src/email-authentication.test.ts`: "has no email template files or email config in the repository", "builds every email link from the trusted origin, file by file" |

### Not covered by a test

* Secure email change in Supabase (a link to the old and to the new address) is a dashboard setting. The owner check is in [auth.md](auth.md) and [session-security.md](session-security.md)
* SPF, DKIM, DMARC, the Brevo state and the email templates in the dashboard are owner checks, see [email-authentication.md](email-authentication.md)
* There is no own sending domain yet. The sender is one verified sender, so a fake copy is hard to tell apart by the address. Issue 142 tracks the domain, the templates and the bulletin entry
* The second factor for coach and admin is only proposed, see ADR 0041 and issue 130. The second factor in the external admin dashboards is issue 136. The new device notice is issue 123
* The explicit permission of the person for the cycle fields is designed and not built yet: the grants table is issue 101, the read function is issue 102 and the coach view is issue 113. Today the permission is the link and its scopes
* The Redirect URLs allow list of Supabase is a dashboard setting. It is a second defence behind `trustedOrigin()` and an owner item in [email-authentication.md](email-authentication.md)
* Accepted open point: with secure email change, sessions opened between the request and the click on the link stay open, see [session-security.md](session-security.md)
* `trustedOrigin()` assumes that the platform proxy sets the forwarded host header. It is a deployment assumption and no test can check the real platform
* The bulletin entry of issue 53 and the decision about the domain stay open

## Data leak review

* Issue 41, reviewed on 2026-12-25. Result: one small hardening, no real leak of health data found
* What was checked

| Place | Result |
| --- | --- |
| `console.*` in the web app | Five calls, all with fixed words, counts or error codes. One logged `error.message` in the proxy, now it logs only the error name |
| Logger libraries | None are used |
| Error messages returned to the client | Actions answer with fixed codes. No action returns `error.message`, `details` or `hint`. Tests prove it with a database error that carries a sentinel |
| Thrown errors | Every `throw new Error` has a fixed text, none builds a message from data |
| Error boundary and error pages | `app/[locale]/error.tsx` never shows the error, only a fixed text and a retry |
| CSP report endpoint | Cuts the body at 8 KB, logs only four known fields, drops query strings, masks ids and caps the lines per minute |
| Account export | Failure answers only a code. The log writes the database error code, never the message or details. The file goes only to the person after a password check |
| URL query strings | Only fixed codes (`?error=`), a day or an id. No health value travels in a URL |
| Server action responses | Fixed codes. Tests check that the typed text and the database text are not echoed |
| Emails | Sent by Supabase Auth through Brevo. The repository has no templates. They carry a link and no health data. The templates live in the Supabase dashboard, the owner checks them. Brevo region and terms: issue 70 |
| Analytics and third party scripts | None. The only external script is the optional Turnstile widget. A test fails on analytics, error reporting or `dangerouslySetInnerHTML` |
| Vercel and Next.js logging | The code writes only the lines above. Vercel keeps request logs with paths, and paths hold ids, not health values. Log retention is a Vercel plan setting for the owner to check |
| Source maps | The browser source maps are off (the default). A test fails if `productionBrowserSourceMaps` is turned on |
| Backups | AES256 encrypted, no readable file on disk, passphrase and password never in arguments. The script now opens the folder and the file to the owner only on POSIX systems. The real restore test on gym-QAE is pending for the owner, see [breach-response.md](breach-response.md) |
| Backup and restore scripts output | Print file name, size, sha256, table names and counts. Error output is redacted |
| Breach procedure | New, see [breach-response.md](breach-response.md). The legal points wait for the legal reviewer |
| Ransomware | 3 2 1 copies, account checklist and recovery plan, see [ransomware.md](ransomware.md). The real test and the accounts wait for the owner |

* Tests
  * `apps/web/src/data-leaks.test.ts`: fails on a `console` call that is not in the allowlist with its reason, on an error message, body or row in a log, on a thrown error built from data, on a response that carries `error.message`, and on analytics, third party scripts or browser source maps
  * `apps/web/src/app/actions/error-echo.test.ts`: six server actions answer a database failure with a fixed code, echo neither the typed text nor the database text, and log neither
  * `packages/db/src/backup-posture.test.ts`: AES256, passphrase on standard input, owner only modes, no connection data in the output, restore scripts wired
* Open points
  * Real restore test of a backup on gym-QAE: pending for the owner, checklist in [breach-response.md](breach-response.md)
  * The email templates in the Supabase dashboard and the log retention in Vercel are outside the repository. The owner checks them
  * The guard reads text. A log made through a new helper function is not seen, so a reviewer still reads new logging code
  * The breach procedure needs the legal reviewer for deadlines and authorities (issues 70 and 21)

## Audit state

* The audit result changes over time, so it is not recorded here. See the Security workflow (`.github/workflows/security.yml`) and the dependency policy in ADR 0033
* The CI gate fails on high severity. Review moderate findings and write them in the pull request that handles them
* `pnpm-workspace.yaml` overrides `esbuild` and `minimatch` for two development tool advisories, with the reason in comments

## Not available on the current plan

* `main` is protected by a GitHub ruleset: only the owner merges into it, through pull requests and squash merge
* Automatic backups need a paid Supabase plan. Local encrypted backups are the replacement, see [backups.md](backups.md)

## Not done yet

* A consent screen before sharing data with a coach
* Asking for consent again when the privacy notice changes in a way that matters, and a history of consents (ADR 0012)
* Running the Supabase Security Advisor in the dashboard before every deploy and fixing what it reports
* The legal review of the breach procedure: deadlines and authorities, see [breach-response.md](breach-response.md). Health apps can fall under the FTC Health Breach Notification Rule
* The legal review of providers, regions and safeguards, see [providers.md](providers.md). Nothing there is signed off by a lawyer

## Rules for contributors

* Never log health data or tokens
* The secret key (the old service role key) is server only and never has the `NEXT_PUBLIC_` prefix
* Every new table with personal data ships with row level security and a policy test in the same PR
* Validate every input with zod. Schemas live in `packages/shared`
* No SQL concatenation, parameters only, see the database access rule in [CONTRIBUTING.md](../CONTRIBUTING.md)
* A new private page calls `requireConsent(locale)`. A new server action that writes starts with the consent check
* A new server action or route handler is added to `apps/web/src/security-inventory.ts` with its protections. The guard test fails otherwise, see [backend-attacks.md](backend-attacks.md)
* Text from a file, a person, a coach or a model is data. A feature that calls a model follows [prompt-injection.md](prompt-injection.md), and text is never drawn as markup
* Report a vulnerability privately, see [SECURITY.md](../SECURITY.md). Do not open a public issue
