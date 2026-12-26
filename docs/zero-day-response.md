Español: [zero-day-response.es.md](zero-day-response.es.md)

# Zero day response

* Plan for a flaw in Next.js, Node, PostgreSQL, Supabase or a dependency that has no fix yet, or a fix that is not out. Issue 54, item 23 of the threat list
* It cannot be avoided. The aim is to react fast and keep the damage small
* This is a review and a plan. It describes controls and steps, and says nothing about the live state of any dashboard
* Related: [vulnerability-triage.md](vulnerability-triage.md), [runbooks.md](runbooks.md), [release-switch.md](release-switch.md), [traffic-floods.md](traffic-floods.md)
* Related: [secrets-inventory.md](secrets-inventory.md), [environments.md](environments.md), [security.md](security.md)
* Related: [supply-chain-and-installers.md](supply-chain-and-installers.md)

## 1. Who decides

* The owner decides. Nothing in production changes without the owner
* Severity and target times: [vulnerability-triage.md](vulnerability-triage.md). When in doubt, take the higher severity
* The backup rule is the one in the triage document: for a critical report the owner names a backup person, or the targets pause during announced absences
* An agent prepares the change, the analysis and the notice draft. The owner presses every dashboard button and merges
* Vercel variables, Supabase settings and Cloudflare settings are owner steps, see [environments.md](environments.md)
* Never write the details of an open flaw in a public issue, commit or PR. Use private reporting first, see [vulnerability-triage.md](vulnerability-triage.md)

## 2. From advisory to action

* Owner steps are marked "Owner". The rest can be prepared by an agent

### Step 1. Confirm that we use it

* Read the advisory: affected package, affected versions, and whether a fix exists
* Find the installed version: `pnpm why <package>` and `pnpm-lock.yaml`. For Node, `node --version` and the Vercel Node setting
* Check that our code reaches the affected part. A development only tool is not a production risk
  * See "Respond to a Dependabot or audit alert" in [runbooks.md](runbooks.md)
* If we do not use it, write the finding in the bulletin and stop

### Step 2. Decide a temporary mitigation

* Owner decides. Pick the smallest step that closes the way in, see section 3
  * Turn the affected feature off with a switch, if one exists
  * Tighten what stands in front of it: Vercel Attack Mode or a firewall rule, see [traffic-floods.md](traffic-floods.md)
  * If nothing else works, go back to the previous deployment in Vercel, if it does not have the flaw. Check in the dashboard that the feature is available for the plan
* Closing sign ups, the CAPTCHA and row level security stay on all the time. They are not part of the response, they are the baseline

### Step 3. Upgrade or pin

* If a fixed version exists, update it in a `chore/` or `fix/` branch, as in [runbooks.md](runbooks.md)
* If no fix exists, pin to the last version without the flaw, or add an override in `pnpm-workspace.yaml` with the advisory named in a comment. This is the pattern already used there
* The 24 hour wait for new versions (`minimumReleaseAge`) is a supply chain control
  * Waiting is the default. Bypassing it for a critical fix is the owner's decision, written in the PR
* `@supabase/*`, `postgres` and `drizzle-orm` wait 7 days unless the raise fixes a security advisory, see ADR 0033
* For GitHub Actions keep the full commit SHA and the version in a comment
* A security fix ships with a regression test, see [vulnerability-triage.md](vulnerability-triage.md)
* Run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build`

### Step 4. Redeploy. Owner

* Owner merges the PR. Production tracks `main`, so Vercel builds it
* Changing a Vercel variable needs a new deployment too
* A Node fix may need the Vercel Node setting to be the patched line. Check it in the dashboard, then raise the CI floor, see section 5

### Step 5. Verify

* Open the production site, sign in with a test account and open Today, the log and My account
* Confirm that the fixed version is the one running: lockfile in the merged commit and the deployment of that commit in Vercel
* Check the content policy report and the Vercel logs for new errors
* Turn the temporary mitigation off, only if the fix makes it unnecessary. Write the date

### Step 6. Notify. Owner

* Tell the pilot people only if their data or their use may be affected, using the template in [vulnerability-triage.md](vulnerability-triage.md)
* Spanish first, then English. Plain words, no technical detail that helps an attacker
* Write "change your password" only when it is true
* Target times: see the table in the triage document

### Step 7. Record

* Write the result in the Notion page "Boletin de ciberseguridad", with sources and actions. Owner
* Open an issue labeled `type: security` for any follow up. A real decision goes into an ADR

## 3. Switches that exist today

* Read from the code on 2026-12-26. Only one feature has a switch in code. Every other change to the app is a code change through a PR
* A Vercel variable needs a new deployment to take effect. Supabase dashboard settings take effect when saved

| Switch | What it turns off | Where it changes | Redeploy | Who |
| --- | --- | --- | --- | --- |
| `NUTRITION_ENABLED` | The whole nutrition feature. No data is deleted | Vercel, Production variable, server only. Remove it | Yes | Owner |
| Closed sign ups | New accounts. Existing ones keep working | Supabase, Authentication, Sign In / Providers | No | Owner |
| `CYCLE_ENABLED` | The cycle tracking feature, ADR 0037 | Not in the code today, the feature is not built | Yes | Owner |

* `NUTRITION_ENABLED` turns off the screens, the actions, the navigation entry, the My account block and the menu block on Today. Any value other than the exact text `true` is off
* `NUTRITION_ENABLED` is documented as set to `true` in Production, see [environments.md](environments.md)
* To turn it off, remove it or set anything other than `true`, then redeploy
* Test and CI flags such as `PRIVACY_NOTICE_FINAL` are not switches. They only change how the tests run
* `NUTRITION_ENABLED`: code in `apps/web/src/lib/nutrition-switch.ts`, details in [release-switch.md](release-switch.md)
* Closed sign ups: the setting is "Allow new users to sign up". It is expected to be off, confirm it in the dashboard, and keep it off. Keep anonymous sign ins and OAuth off too
* `CYCLE_ENABLED`: when the feature is built, the switch follows the pattern of `nutrition-switch.ts` and is added to this table
* Closed sign ups: details in [pilot-invitations.md](pilot-invitations.md), part 1
* Per person levers, not switches: a person can use "Sign out on all devices", see [runbooks.md](runbooks.md)
* Accounts are created and removed by the owner in Supabase

### Settings that are not kill switches

* They harden or protect. Do not turn them off to react to a flaw, except where noted
* `NEXT_PUBLIC_TURNSTILE_SITE_KEY` with the CAPTCHA protection in Supabase: protects sign in, sign up and recovery
  * If it breaks sign in, turn the protection off in Supabase first, see "Turn the CAPTCHA on" in [runbooks.md](runbooks.md)
* `CSP_ENFORCE`: with the exact text `true` the content policy blocks violations, otherwise it only reports. It is not set in any Vercel environment. It only tightens, see ADR 0008
* The Vercel region pin and the Supabase and Vercel keys are not switches, see [environments.md](environments.md)

### Not covered by a switch

* Sign in, programs, workout log, check in, imports and the account export have no switch
* To stop one, the answer is a code change by PR, or going back to the previous deployment
* If a flaw needs a new switch, add it in the fix PR, with a test, and list it in the table above

## 4. Smallest surface

* Audit made on 2026-12-26, read only
* Every dependency in the four `package.json` files (root, `apps/web`, `packages/db`, `packages/shared`) was matched against the imports and the config files
* The root development tools (`eslint`, `typescript`, `turbo`, `vitest` and the ESLint packages) were checked against `eslint.config.mjs`, `turbo.json` and the vitest configs
* Every route and server action was matched against its references
* No file, package or setting was changed by the audit, except where the PR says so

### Dependencies

* Every runtime dependency is imported: `next`, `react`, `react-dom`, `next-intl`, `zod`, `@supabase/ssr`, `@supabase/supabase-js`, `@gym/shared`, `drizzle-orm`, `postgres`
* Every development dependency has a user: tests, lint, types, build or a script
  * `drizzle-kit`: the `db:` scripts and `drizzle.config.ts`. `@electric-sql/pglite`: the database tests
  * `jsdom`: the component tests. `@playwright/test`: the end to end suite
* `@tailwindcss/postcss` is read by `apps/web/postcss.config.mjs` and `tailwindcss` by `globals.css`
* One to review later, not removed: `postcss` is a development dependency of `apps/web` and no file imports it
  * `@tailwindcss/postcss` brings its own copy
  * Removing it is likely safe, but it changes the lockfile and needs a full build check, so it is a follow up
* Install scripts are denied by default in `pnpm-workspace.yaml`

### Routes and actions

* Every `page.tsx` and `route.ts` is reached by a link, a redirect, the framework or a test
  * `/app/settings` is a redirect to My account, kept for old bookmarks on purpose
  * `/account-deleted` is the redirect target of the erasure action
  * `/api/csp-report`, `/auth/callback`, `/app/account/export` and the manifest are used by the browser or by a form
* Every exported function in `apps/web/src/app/actions` is referenced outside its own file and its tests
* Keep it this way: remove a route or an action in the same PR that removes its last user

### Repeat the audit

* Before each pilot phase, and after a large dependency change
* A new dependency needs a reason in its PR. Prefer the platform and the libraries already in use

## 5. Daily review and the Node floor

* The daily review of advisories is in [CONTRIBUTING.md](../CONTRIBUTING.md), section Security routine. The result goes to the bulletin. This is an owner task in Notion
* The Node floor is `MIN_NODE` in `scripts/check-node-version.mjs`, now 24.24.0. CI and the weekly security job run the script and fail below it

### Checklist to keep the floor current

* Where to bump
  * `MIN_NODE` and the comment naming the release, in `scripts/check-node-version.mjs`
  * "now X" in [setup.md](setup.md) and [setup.es.md](setup.es.md)
  * The `engines` line stays `24.x` in the root and in `apps/web/package.json`
  * A new major line is a separate change. It also moves the two `node-version` values, the Vercel Node setting and `@types/node`
* What to check
  * Run `node scripts/check-node-version.mjs` and `node --test scripts/check-node-version.test.mjs`. The test compares the floor with the engines, the two workflows and the setup docs
  * Both workflows use `check-latest: true`, so the runner gets the newest 24 release
  * The Vercel Node setting is expected to be 24.x. Owner: confirm in the dashboard that the deployment runs at least the floor
  * Tell people to update their local Node
* Steps in full: "Raise the Node minimum" in [runbooks.md](runbooks.md)

## Owner checks

* They are facts that only the owner can read or do. Nothing here claims their state
* [ ] Name a backup person for critical reports, or confirm the absence rule, see [vulnerability-triage.md](vulnerability-triage.md)
* [ ] Vercel: confirm that going back to a previous deployment is available for the plan
* [ ] Vercel: confirm the Node setting is expected 24.x and the running version is at least the floor
* [ ] Write the result of this review in the bulletin "Boletin de ciberseguridad"
