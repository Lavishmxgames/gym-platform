Español: [mfa.es.md](mfa.es.md)

# Second factor (TOTP) for coach and admin

* Issue 130, decision in [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md), option B
* Related: [auth.md](auth.md), [security.md](security.md), [admin-access.md](admin-access.md), [migrations.md](migrations.md)

## Owner decision pending: the recovery path

* The build follows the default of the ADR: there is no recovery code and no service key in the app
* A person who lost every factor asks the owner, who removes the factor in the Supabase dashboard (Authentication, Users)
* The owner has not chosen yet. **The owner confirms this path before migration 0051 is applied.** If another path is chosen, this page and the ADR change first
* The installed `supabase-js` (2.121) has an experimental recovery code API (`auth.mfa.recoveryCodes`). Its own types say it is not available to projects and needs a server setting. It is not used here and its availability is unverified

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
  * policy `role_audit_select`: the audit of role changes
* The checks only bite for someone who is a coach or an admin, because each rule already needs the role first. An athlete is not affected, with or without a factor
* A coach or admin at `aal1` still reads and writes their own rows, and reaches enrollment (an Auth API call, not a table). Nobody is locked out of turning the factor on
* Not covered, on purpose: catalog edits by an admin, the erasure tombstones, the coach insert of a link request, and the own data of an athlete who enrolled a factor. None of them is health data of another person
* Tests: `packages/db/src/totp-second-factor.test.ts` (coach at `aal1`, no claim and `aal2`, athlete, admin role change and list, shape of the migration), `apps/web/src/app/actions/two-factor.test.ts`, `second-factor.test.ts`, `apps/web/src/lib/require-second-factor.test.ts`, the layout test

## Known limits

* Until a coach or admin enrolls the first factor, the password is the only protection of that account. Whoever has the password could enroll their own authenticator. The owner enrolls the admin and the coaches right after the app is deployed
* The factor of an athlete is checked by the screens, not by the database. A password only token still reads the own rows of the athlete
* The code step has no counter of our own. Supabase limits the tries. The app answers a fixed message and never says which part failed
* The QR is an SVG data URL in an image tag. The CSP already allows `data:` for images (`img-src 'self' blob: data:`). `script-src` is untouched, with no `unsafe-inline` and no `unsafe-eval`. The secret and the QR only exist in the answer of the action that makes them, are never logged and are not stored in the browser
* Supabase stores the secret of the factor and the optional name of the phone with the account. The privacy notice names the sign in provider but does not list these two items. The owner decides whether the notice changes, which moves its version (ADR 0012)

## Owner steps before the migration

* [ ] Supabase dashboard, Authentication, Multi-Factor: TOTP enrollment and verification enabled, for gym-QAE, gym-dev and production. Whether TOTP is included in the plan is unverified, check the Supabase pricing page. Also check the limit of factors per person (the app asks for at most three)
* [ ] Confirm the recovery path of this page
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
  5. Sign them out everywhere if the phone was stolen. They change the password from My account, [session-security.md](session-security.md)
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
