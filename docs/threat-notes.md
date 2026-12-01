Español: [threat-notes.es.md](threat-notes.es.md)

# Threat notes

* Short notes on what we protect, from whom, and which control answers each risk
* Details are in [security.md](security.md), [auth.md](auth.md) and the ADRs. Report a vulnerability as in [SECURITY.md](../SECURITY.md)

## Assets

* Health data: workouts, maxes, body metrics, daily check-ins, nutrition
* Accounts: email, password and sessions
* The consent record and the role of each person (user, coach, admin)
* The database of the published app (gym-dev) and its backups

## Who

* The pilot is five close people, invited by the owner
* Anonymous visitors on the internet
* A signed in person who tries to read or write the data of another person
* A coach with or without an accepted link, and a demoted coach
* Someone who steals a session, a device or a token
* A bad dependency or a leaked secret in the supply chain

## Risks and controls

* Reading or writing data of another person
  * Row level security on every table, closed by default, with tests per role. Access never depends only on the proxy
  * SECURITY DEFINER functions are few, set an empty `search_path` and act on `auth.uid()`
  * A test fails when a function is left open to `anon` or PUBLIC
* Data collected without consent
  * Required consent at sign up and a consent gate for accounts without one
  * Server actions that write refuse without a consent
* Nutrition data before it is reviewed
  * A server release switch, `NUTRITION_ENABLED`. It is off unless the value is exactly `true`
  * Owner only in the database, with no coach or admin access
* Injected scripts
  * Content Security Policy with a nonce, and security headers on every route
  * The policy only reports by default. Blocking needs `CSP_ENFORCE=true`
  * Session cookies are httpOnly, so a script cannot read the refresh token
* Strangers creating accounts, and email abuse
  * Invite only pilot: the code is ready, but the Supabase dashboard setting is not recorded in the repository
  * Optional Turnstile CAPTCHA, off by default in the code and on in Production since 2026-12-01
* Guessing passwords, or using a stolen session to change credentials
  * A counter in the database allows 5 password checks per 30 minutes per account
  * Email change, password change, export and erasure ask for the current password
* Taking data out or destroying it with a stolen session
  * Export and erasure need the current password and a password sign in of the last 60 seconds, checked by the database
  * Exports are limited to 3 per hour and are size capped
* Unnoticed privilege changes
  * Every change of role is written to an append only audit log, and the last admin cannot be removed
* Learning which emails have an account
  * Sign in, sign up and reset answer the same for any email, and the reset waits for a minimum time. This hides most differences
* Losing the data
  * A local encrypted backup procedure exists, because the Free plan has no backups, see [backups.md](backups.md)
  * Whether a backup has been taken is not recorded in the repository
* Leaked secrets and bad dependencies
  * gitleaks and a dependency audit in CI, a 24 hour wait for new versions, no install scripts, and Actions pinned to a SHA
  * A daily security review in a private Notion page

## Not covered

* Open sign ups may still be on until the owner confirms the Supabase setting
* Timing and rate limit differences can still reveal whether an address exists, see the known limits in [auth.md](auth.md)
* A person who gives their own password or device to someone else
* Multi factor authentication and passkeys
* Rate limiting of our own, beyond Supabase and the password check counter
* Guessing a password by calling the Supabase API directly, outside the app
* Access tokens already issued, which work until they expire even after sign out
* Enforced Content Security Policy, until `CSP_ENFORCE=true` is set
* Backups and logs of the hosting provider, the CDN and the email provider
* Automatic backups and point in time recovery, because the plan is Free
* GitHub branch protection and native secret scanning, which are not available on this plan
* An incident response and breach notification plan
* A legal review of the privacy notice
