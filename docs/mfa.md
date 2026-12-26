Español: [mfa.es.md](mfa.es.md)

# Second factor (TOTP) for coach and admin

* Issue 130, decision in [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md), option B
* Related: [auth.md](auth.md), [security.md](security.md), [admin-access.md](admin-access.md), [migrations.md](migrations.md)

## Owner decision pending: the recovery path

* The build follows the default of the ADR: there is no recovery code and no service key in the app
* A person who lost every factor asks the owner, who removes the factor in the Supabase dashboard (Authentication, Users)
* The owner has not chosen yet. **The owner confirms this path before migration 0051 is applied.** If another path is chosen, this page and the ADR change first
* The installed `supabase-js` (2.121) has an experimental recovery code API (`auth.mfa.recoveryCodes`). Its own types say it is not available to projects and needs a server setting. It is not used here and its availability is unverified

## Gate B1: adding a factor at aal1 (unverified, a condition to apply the migration)

* Our server action refuses to add a factor to an account that already has a verified one, unless the session is `aal2`. That check lives in the app only
* The Auth API can be called without our app, with the public key and a password. Verifying a factor raises the session to `aal2`. If Supabase accepts a new factor from an `aal1` session of an account that already has a verified one, the second factor would not protect that account
* **It is NOT verified whether Supabase refuses this on the server.** Do not assume it. Until it is checked on gym-QAE, nothing in this repository says the second factor is safe
* Check, before migration 0051 is applied, on gym-QAE only:
  1. Make one synthetic account (`e2e-...@example.test`), sign in through the app and enroll one factor with the page of My account
  2. Set the variables `MFA_CHECK_URL` (the gym-QAE URL), `MFA_CHECK_ANON_KEY` (the publishable key), `MFA_CHECK_EMAIL` and `MFA_CHECK_PASSWORD` in your shell. Do not write them in a file of the repository
  3. Run `node packages/db/scripts/mfa-aal1-check.mjs`
  4. It signs in with the password only (`aal1`), tries to add and verify a new factor by calling the Auth API directly, removes what it made, and prints one result line with the status and the error code it saw, so you can confirm them. It never prints a secret, a token or a key. It refuses any URL that is not gym-QAE, a key that starts with `sb_secret_` and a legacy key whose role is `service_role`. A failing network call prints a fixed code, not a stack
  5. It also prints the result of its own cleanup (`cleanup: ok` or `cleanup: FAILED`). After every run, open Authentication, Users for the synthetic account and remove any leftover factor named `gate-b1-*`
* The four results (exit code in brackets)
  * `PASS` (0): Supabase answered 401 or 403 with the code `insufficient_aal`, the refusal for the assurance level, on the enroll, the challenge or the verify. B1 is closed for this project and plan. Write the date and the status and code that were printed in the Notion log
  * `FAIL` (1): Supabase let a new factor be verified from an `aal1` session. **Do not apply the migration.** The design must change first, for example an Auth hook or another control that refuses the enrollment at `aal1`. Open an issue and tell the owner
  * `PRECONDITION` (2): the account or the variables were not right. Nothing was tested. Fix it and run again
  * `INCONCLUSIVE` (3): anything else, for example a rate limit, an outage, a repeated name, the maximum of factors, an enroll without a usable secret or a wrong code. It proves nothing. Rerun or investigate. **Never read it as PASS**
* Only the refusal for the assurance level counts as PASS. A refusal for an invalid code is INCONCLUSIVE. The code maker of the script is tested with the vectors of RFC 6238 (`packages/db/src/mfa-gate.test.ts`), and the script checks that the enroll returned a usable secret, so a refusal cannot be blamed on our own wrong code
* Repeat the check if Supabase changes its MFA settings or the plan

## What a person sees

* My account, Security, "Two step verification" opens `/app/account/two-factor`
  * It lists the authenticator apps, adds one (QR image and the text secret, then a six digit code) and removes one with a question first
  * Up to three verified factors per person. Two are recommended, so a second phone is a backup. A single factor shows a hint
  * Adding a factor when one is already verified needs a session that passed the code (`aal2`). Removing a verified factor needs it too
  * A coach or an admin keeps at least one factor. To change phones, add the new one first and then remove the old one
* Sign in: after the password, a person with a verified factor goes to `/second-factor` and types the code. The session becomes `aal2`
* The layout of `/app` asks for the code on a full page load when a session has a verified factor and is still `aal1`. This covers the session opened by the link of a password reset (method `recovery`, `aal1`): the person types the code, comes back to the page and then sets the new password
* Athletes: optional, never required. Coach and admin without a factor are told on the page that their role needs one
* A screen that only a coach or admin uses must call `requireSecondFactor` (`apps/web/src/lib/require-second-factor.ts`) after `requireConsent`. It sends a coach or admin without a factor to enroll, and a person at `aal1` to the code. No such screen exists today

## What the database enforces

* Migration 0051. The app is the experience, the database is the authority (CLAUDE.md)
* A token has the claim `aal`: `aal1` after the password, `aal2` after a verified code. The database reads it with `auth.jwt()`
* These need `aal2`, and a token with no `aal` fails closed:
  * `app.coach_can(client, scope)`: every coach read and write of a client, through programs, nutrition rows of source coach and the program helpers
  * `app.set_role(target, role)`: role changes, after the admin check. Everything else of 0022 is kept
  * `public.admin_support_profiles(limit, offset)`: the list of people for the roles screen
  * policy `coach_clients_select`: the coach side and the admin side. The client always sees their own rows
  * policy `profiles_select`: a coach reads the profile of a client (name, height, sex, birth date) only at `aal2`. The own row is always readable. This term is defense in depth: no behavior test tells it apart, because `coach_clients_select` already hides the link rows from the subquery at `aal1`. The shape test of the migration pins it
  * policy `role_audit_select`: the audit of role changes
* The checks only bite for someone who is a coach or an admin, because each rule already needs the role first. An athlete is not affected, with or without a factor
* A coach or admin at `aal1` still reads and writes their own rows, and reaches enrollment (an Auth API call, not a table). Nobody is locked out of turning the factor on
* Not covered, on purpose: catalog edits by an admin, the erasure tombstones, the coach insert of a link request, and the own data of an athlete who enrolled a factor. None of them is health data of another person
* Tests: `packages/db/src/totp-second-factor.test.ts` (coach at `aal1`, no claim and `aal2`, athlete, admin role change and list, shape of the migration), `apps/web/src/app/actions/two-factor.test.ts`, `second-factor.test.ts`, `apps/web/src/lib/require-second-factor.test.ts`, the layout test

## Known limits

* Not covered by the database, on purpose or not yet:
  * Gate B1 above, until it is checked on gym-QAE
  * The first enrollment: until a coach or admin enrolls the first factor, the password is the only protection of that account, and whoever has it could enroll their own authenticator. The owner enrolls the admin and the coaches right after the app is deployed
  * The factor of an athlete is checked by the screens, not by the database. A password only token still reads the own rows of the athlete
  * Catalog edits by an admin, the erasure tombstones of an admin, and the coach insert of a link request still need only the role. None of them is health data of another person
* The "keep one factor" rule of a coach or admin is an application check. Two requests sent at the same moment can both pass it and leave the account with no factor. The person can enroll again at `aal1`, so nobody is locked out, but the account is back to the password only until they do
* The code step has no counter of our own: it does not use `auth_throttle` (ADR 0044). Supabase limits the tries of a code. This is a conscious choice for now and an open question for the owner. The app answers a fixed message and never says which part failed
* The QR is an SVG data URL in an image tag. The CSP already allows `data:` for images (`img-src 'self' blob: data:`). `script-src` is untouched, with no `unsafe-inline` and no `unsafe-eval`. The secret and the QR only exist in the answer of the action that makes them, are never logged and are not stored in the browser
* Supabase stores the secret of the factor and the optional name of the phone with the account. The privacy notice names the sign in provider but does not list these two items. The owner decides whether the notice changes, which moves its version (ADR 0012)

## Owner steps before the migration

* [ ] Supabase dashboard, Authentication, Multi-Factor: TOTP enrollment and verification enabled, for gym-QAE, gym-dev and production. Whether TOTP is included in the plan is unverified, check the Supabase pricing page. Also check the limit of factors per person (the app asks for at most three)
* [ ] Confirm the recovery path of this page
* [ ] Run the check of gate B1 on gym-QAE and see `PASS`. `FAIL` or `INCONCLUSIVE`: stop. Then open Authentication, Users for the synthetic account and remove any factor named `gate-b1-*`
* [ ] Deploy the app, then enroll two factors for the admin account and sign in once with the code
* [ ] Enroll every pilot coach. A coach who is not enrolled reads nothing of other people once the migration is applied
* [ ] Rehearse migration 0051 on gym-QAE with the header of the file, then apply to gym-dev, [migrations.md](migrations.md)
* [ ] Check that you can open Authentication, Users in the dashboard and remove a factor of a synthetic account on gym-QAE. This is the whole recovery path

## Runbook: a person lost every factor

* Who: a coach, an admin or an athlete who cannot give a code and has no other phone with the app
* The app cannot help: there is no recovery code and no service key. Only the owner can
* Steps for the owner
  1. Check who is asking by another channel you already trust (a call or a message you started). Never trust an email asking for it
  2. Open the Supabase dashboard of the project, Authentication, Users, and open the user. Delete the factor under its multi factor list, or use the option that removes the factors
  3. Tell the person to sign in with the password. They have no factor now: a coach or admin is sent to enroll again, and gets nothing of other people until they do
  4. Ask them to add two factors this time
  5. Removing a factor in the dashboard does not end a session that is already `aal2`: that token works until it expires. So also sign the person out everywhere (the dashboard can sign a user out, or they use Sign out on all devices once they are in). Do it always when the phone was stolen. They change the password from My account, [session-security.md](session-security.md)
  6. Log it in the Notion project log: the date and the role, never the name
* A lost phone that was stolen is also a lost password risk: ask for a password change right after

### The owner lost the phone

* The owner is the only admin. Without a code the owner cannot change roles, but can still reach the Supabase dashboard (its own login and second factor, [admin-access.md](admin-access.md)) and remove the own factor there. Then sign in, enroll again and add a second phone
* If the owner also lost access to the dashboard, follow the account recovery of Supabase and of the email account first. Nothing in this app can replace that
* Recommended: two factors for the admin account, and a second admin account whose factor lives on another phone. Create it with the normal path to assign a role, [admin-access.md](admin-access.md). Two admins can remove each other's factor only from the dashboard, never from the app
* Note that `app.set_role` leaves at least one admin and never lets an admin change their own role

## Checking it works on gym-QAE (end to end note)

* The suite of [e2e.md](e2e.md) runs only on gym-QAE and never in CI. It has no spec for this flow yet
* A fixed seed is not needed: Supabase makes the secret, and the page shows it as text. A spec would read the text of the secret, compute the six digit code with the standard TOTP rule (RFC 6238, SHA-1, 30 seconds, 6 digits) and type it
* Use a synthetic coach only. Never run it against gym-dev or production
* Not verified: no end to end run was made for this change
