# ADR 0041: TOTP second factor for coach and admin, required for the two roles and optional for athletes

Español: [0041-totp-second-factor-for-coach-and-admin.es.md](0041-totp-second-factor-for-coach-and-admin.es.md)

* Status: accepted by the owner on 2026-12-26. Option B is approved. The recovery path is the default of the option and the owner confirms it before migration 0051 is applied
* Date: 2026-12-25

## Context

* Issue 44 asks to consider a second factor, at least for coach and admin
* A coach can read health data of other people (ADR 0037, ADR 0010). An admin changes roles. A stolen password of either role reaches more data than a stolen password of a normal account
* Today a password is the only factor. The policy in [passwords.md](../passwords.md) makes it hard to guess, not hard to phish or to reuse
* Supabase Auth offers TOTP (an authenticator app) through `supabase.auth.mfa`: enroll, challenge, verify. A session moves from `aal1` (first factor) to `aal2` (both) and the access token carries the claim `aal`. Whether TOTP is free on every plan is not verified here, check the pricing page. Phone factors are a paid add on and are not considered
* The app has no secret key by design (ADR 0011), so it cannot remove a factor for someone who lost the phone. Only the owner can, in the dashboard

## Options

* Option A: do nothing. No cost, the strongest role keeps a single factor
* Option B: TOTP offered to everyone, required for coach and admin
  * Enrollment page in My account: QR code (a data URL image, the CSP `img-src` needs `data:` for that page only) and the text secret, then a code to confirm. At least two factors are allowed per person, so a second phone can be a backup (the Supabase limit per person is a setting, to verify)
  * After the password, a second screen asks for the code when the person has a verified factor. The session becomes `aal2`
  * A coach or admin without a factor is sent to the enrollment page before any coach or admin screen
  * The database enforces it (CLAUDE.md, never only middleware): a restrictive row level security policy, or a check inside the security definer functions of coach access, requires `(auth.jwt() ->> 'aal') = 'aal2'` for the coach read paths and for the role change. A coach with an `aal1` session reads nothing of other people
  * Recovery: Supabase has no recovery codes. A person who lost every factor asks the owner, who removes the factor in the dashboard (Authentication, Users). The same owner step covers a lost phone of the owner, which needs a second admin or the dashboard of the project owner. A runbook is part of the work
  * The reset link opens an `aal1` session (method `recovery`). A person with a factor must still pass the second factor after the reset before reaching coach screens, which `aal2` in the database already gives
* Option C: TOTP optional for everyone, never required. Cheap, and the roles at risk may not turn it on
* Option D: passkeys (WebAuthn). Stronger against phishing. Supabase support is newer and is not verified here. A later ADR, after TOTP

## Decision

* Accepted: Option B, built in issue 130 (phase 7, medium priority) with migration 0051. Operations page: [mfa.md](../mfa.md)
* Required only for coach and admin, optional for athletes, so the five pilot people are not slowed down
* The enforcement is in the database through `aal2`, with a test that a coach session at `aal1` reads nothing of another person
* The recovery path is the one of the option: the owner removes the factor in the dashboard. The build follows that default. The owner has not confirmed it yet and must do so before migration 0051 is applied. If another path is chosen, this ADR and [mfa.md](../mfa.md) change first
* What the build covers in the database: `app.coach_can`, `app.set_role`, `admin_support_profiles`, and the policies `coach_clients_select`, `profiles_select` and `role_audit_select`. Gate B1: whether Supabase refuses to add a factor from an `aal1` session is unverified and must be checked on gym-QAE before the migration is applied, see [mfa.md](../mfa.md) Catalog edits by an admin and the erasure tombstones are not covered, none of them is health data of another person
* A person who has never enrolled a factor is protected by the password only until the first enrollment. The owner enrolls the admin and the coaches right after the deploy
* The installed supabase-js has an experimental recovery code API that its own types mark as not available to projects. It is not used, its availability is unverified

## Consequences

* Easier: a phished or reused password is not enough to reach the health data of other people
* Harder: a new enrollment and challenge flow in two languages, a migration that changes row level security (owner flow of docs/migrations.md, rehearsal on gym-QAE), policy tests, a runbook for a lost factor, and an end to end test with a fixed TOTP seed on gym-QAE
* Effort: medium to large. The database change and its tests are the risk, the screens are routine
* Risk: a mistake in the policy locks every coach out, so the migration is rehearsed on gym-QAE first. The rollback note is in the header
* What would make us reverse this: Supabase changes the `aal` claim, or the support cost of lost phones is higher than the risk, with only five pilot people
