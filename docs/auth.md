Español: [auth.es.md](auth.es.md)

# Authentication

* Sign up and sign in use email and password, with Supabase Auth and the session in cookies
* A person who is not signed in is sent to login, but the database decides access to data, not the web app
* The Supabase settings that are needed are in the section Supabase setup
* Changing the email, and changing the password outside a recovery, ask for the current password
  * A counter per account in the database limits the checks, see Counter of password checks
  * A recovery session is recognized by the verified token and not by anything from the browser
* A failed reset link says why (other browser, already used or expired, service down) and never reveals an email
* Sign up has a required consent checkbox with a link to the privacy notice. The date and the version are stored in the profile by a database trigger, see ADR 0012

## How it works

* `src/lib/supabase/server.ts` builds a client from the cookies of the request. Every query then runs under row level security (ADR 0007)
* `src/proxy.ts` refreshes the session first and localizes second
  * A refresh rotates the refresh token, so the page that renders next must receive the new cookies in the same request. A test proves it
  * The proxy never authorizes. A failure is logged and does not take the site down
* `src/app/actions/auth.ts` holds the sign in, sign up, sign out and password reset request server actions. Inputs are validated with the schemas of `packages/shared`
* `src/app/auth/callback/route.ts` receives the link from the email and exchanges the one time code for a session
* Private pages and write actions confirm the person with `getUser()`, which asks Supabase. The proxy refreshes the session with `getClaims()`, which verifies the token locally

## Sign out

* The menu button Sign out (`signOutAction` in `auth.ts`) closes this device only: `signOut({ scope: "local" })`. The default of supabase-js is global, so the scope is explicit
* The button Sign out on all devices in My account (`src/app/actions/sign-out-everywhere.ts`) uses `signOut({ scope: "global" })`
  * It checks the consent first, then confirms the session with `getUser()`
  * It takes no input and asks for no password
  * On success it redirects to `/login?signedout=all`. A failure is never shown as done
* `global` revokes every refresh token of the person. Access tokens already issued keep working until they expire
  * The code comment says one hour, the default JWT lifetime of the project. A shorter lifetime is a Supabase dashboard setting
  * The screen says that open devices can keep working for a short time but cannot renew the session
* A password change and an email change close the other sessions with `scope: "others"`
* The export closes only its own temporary session. The erasure ends with the account gone
* The decision is in ADR 0032

## Privacy consent at sign up

* The sign up form has a required checkbox, not ticked, with a label that links to `/privacy`. It is a plain form field, so it works without JavaScript
* `signUpAction` checks the field on the server after the credentials. It answers `consent_required` without calling Supabase when it is missing
* The action sends `privacy_consent: true` and `privacy_notice_version` (`PRIVACY_NOTICE_VERSION` of `packages/shared`) as user metadata
* The trigger `app.handle_new_user` validates them and writes `profiles.privacy_consent_at` (database clock) and `profiles.privacy_notice_version`, migration 0023
* The person cannot change those columns through the API. The account page shows the consent, or says that the account has none
* Someone who calls the sign up API directly without the metadata gets an account with no consent recorded, see ADR 0012

## Privacy consent for accounts without one

* Accounts made from the Supabase dashboard (Add user, Auto Confirm) skip the sign up trigger, so `privacy_consent_at` is NULL. The app asks for the consent on first use, see ADR 0021
* The layout of `/app` and every private page read the own profile row once (`loadShellState`) and send a NULL consent to `/app/consent`
* That is the experience and not the authority. Row level security protects the data either way
* `/app/consent` has one required checkbox with the sign up wording and one button
  * `recordConsentAction` checks the box on the server and calls `public.record_privacy_consent(p_version)` (migration 0031)
  * The function acts on `auth.uid()` only, where the consent is NULL, with the database clock, and never overwrites
* A state that cannot be read fails closed: an error state with a retry, never the app
* Sign out, the account export and the erase action stay open, and the consent screen offers them to whoever does not accept
* A new private page must call `requireConsent(locale)` after its session check. A test fails when it does not
* A new server action that writes must start with `assertConsent()` (state actions) or `requireConsentForAction()` (actions that redirect)
  * A test scans `app/actions` and lists the open ones (auth, consent, account), see ADR 0021

## Password reset and email change

* `/forgot-password` asks for an email and sends a link
  * The answer is the same whether or not the email has an account
  * That includes when Supabase limits the emails. Its limit of one email per minute per address only applies to an address that exists, so showing it would show which emails exist
  * Only the limit per client address and an outage are told apart. They say nothing about the email
* The link comes back through `/auth/callback`, which exchanges the one time code for a session and opens `/app/account?reset=1`, where the new password is typed twice
  * The code only works in the browser that asked for the link. Another browser sees the invalid link message
  * A second request overwrites the verifier of the first, so only the newest link works
* `/app/account` also changes the email and asks for the current password again
  * The email decides who can recover the account, so a stolen session alone must not be enough. A recovery session is not exempt here
  * Supabase sends a confirmation link and, with secure email change on, one to the old address too
  * The answer is the same for an address that already has an account
* `src/app/actions/account.ts` confirms the person with `getUser()`, changes the password with the same rules as sign up, and closes the other sessions afterwards
  * If closing them fails, the person is told that the other sessions stay open

### Recovery session or normal session

* A password change asks for the current password in a normal session. It does not in a recovery session, opened by the link of a reset, because that person does not know it
* `src/lib/recovery.ts` tells them apart with the authentication methods (`amr`) claim of the access token
  * It runs only after `getUser()` confirmed the person
  * It reads the claims with `getClaims()`, which verifies the token, and requires them to belong to the same user
  * Nothing from the browser counts. `?reset=1`, form fields and flags are ignored. The page only uses `?reset=1` to show a banner and to draw the new password form first, above the profile. The form still asks for the current password unless the verified session is a recovery session
* A session counts as recovery only with an `amr` entry whose method is `recovery` and whose timestamp is at most one hour old (`RECOVERY_WINDOW_SECONDS`, `packages/shared/src/auth.ts`)
* Anything else fails closed to a normal session: no entry, an old one, another user, an `amr` that is only a string, an error reading the claims
* The page decides whether to show the current password field, and the action decides again by itself. Removing the field from the page skips nothing
* Check once against the real project: open a real reset link and look at the `amr` of the session
  * If the method is not named `recovery`, a person who resets will be asked for a current password they do not have, and `isRecoveryAmr` has to learn the real name

### Counter of password checks

* The email change, the password change in a normal session, the export and the erasure check the current password with a sign in
* Before that, `src/lib/current-password.ts` calls `begin_password_attempt` in the database (migration 0019, table `auth_attempts`)
* The database counts the check before the password is tried, so ten requests sent at once cannot all pass: the row is locked while it is counted
* Five checks per window of 30 minutes, per account, shared by the four forms
  * Right passwords count too. Nothing resets the count except the end of the window
  * There is no function to clear it and no table access for any signed in person
  * The sixth check is refused until the window ends. A refused call changes nothing and does not extend the window
* The table has row level security, no policy and no grant for anon, authenticated or PUBLIC
  * Only `begin_password_attempt` touches it, and it always uses `auth.uid()`, so there is no id parameter to forge
  * It is SECURITY DEFINER because the table has no grants. It has an empty `search_path`, schema qualified names and execute only for authenticated
* If the counter fails (function missing, error, an answer of the wrong shape) the check is not made and the person gets "unavailable". No counter, no check
* The person sees how many minutes are left. It says nothing about other accounts
* Limit: anyone who knows an email can guess passwords straight against Supabase (`POST /auth/v1/token`), without the app
  * The counter only slows the forms of the app and protects them where someone else has a way in, for example an unlocked laptop
  * The protection against guessing is the limit per address of Supabase and the CAPTCHA
* Accepted cost: whoever holds a stolen session can use up the five checks and lock the owner out of those forms for 30 minutes
* Audit queries and the rollback are in the header of `packages/db/drizzle/0019_auth_attempts.sql`

### Limits before sign in

* Sign in and recovery have a counter per account and per address in the database (migration 0049, ADR 0044). Table, thresholds and open points: [bots-abuse.md](bots-abuse.md)
* It fails closed: without `AUTH_THROTTLE_SECRET`, or with a counter that errors, both answer "unavailable"

### If Secure password change is turned on

* In the dashboard, Secure password change and Require current password must stay OFF. The app asks for the current password itself
* If Secure password change is turned on, Supabase answers a password change that is not recent with `reauthentication_needed`, `reauthentication_not_valid` or `reauth_nonce_missing`
  * The app shows "sign out, sign in again and repeat the change" and does not report the change as saved
  * The app proves the password with a sign in right before the change, so this should not happen
  * A screen for the code sent by email does not exist

### Failures and trust of the request

* A network failure arrives with status 0 or none. Both are reported as an outage, never as a sent link
* If the origin of the request cannot be trusted, nothing is sent, because the link would land on the Site URL and never be exchanged
* The origin check uses `x-forwarded-host`. Check it if the app moves away from Vercel (`src/lib/origin.ts`)

### Messages for a link that failed

* When the link fails, the callback says why, from what Supabase answers and nothing else (`src/lib/callback-failure.ts`)
  * `pkce_code_verifier_not_found` or `bad_code_verifier`: a link opened in another browser
  * `otp_expired`, `flow_state_expired` or `flow_state_not_found`: a link already used or expired
  * Status 0 or 500 and up: service not available
  * Anything else: not valid
* The login page only believes those four values from `?error=`. None of the messages mentions an email or an account
* A mail scanner can open the link before the person does, so the person then sees "already used". The text tells them to ask for a new link

### Fallback code

* Not built. A person could type the 8 digit code of the email when the link fails in another browser
* The default Supabase email template does not carry the token. A custom template could carry `{{ .Token }}`, and a screen with `verifyOtp` would be needed
* Issue 45 tracks the custom email sender. Until a screen exists there is no code entry, on purpose

### Minimum response time

* The reset and the email change wait for a floor of `MIN_RESPONSE_MS` (2 seconds, `src/lib/min-latency.ts`) before they answer
  * An address with an account (Supabase sends an email) and one without it then take the same time
  * Only the call to Supabase is padded. Invalid input, an origin that cannot be trusted and a wrong password answer at once
  * The wait never exceeds the floor and adds nothing to a slower answer
* Measure the real send time of the project and raise the floor if the email takes longer
* Cost: every call to `/forgot-password` holds a serverless function for at least 2 seconds. A platform rate limit or the CAPTCHA should cover it

## Second factor (TOTP)

* Optional for athletes, required for coach and admin (issue 130, ADR 0041, migration 0050). Full page: [mfa.md](mfa.md)
* Sign in: `signInAction` sends a person with a verified factor to `/second-factor` (`src/app/[locale]/second-factor/page.tsx`). `verifySecondFactorAction` calls `mfa.challengeAndVerify` and the session becomes `aal2`
* The layout of `/app` sends a session at `aal1` that has a verified factor to the same page on a full page load, so the session opened by a reset link (`recovery`, `aal1`) also types the code before the app. It is the experience and not the authority
* My account, Security, opens `/app/account/two-factor`: list, add (QR image and text secret, then a code) and remove with a question first. The actions are in `src/app/actions/two-factor.ts`
  * The factor id that comes from a screen must be a UUID and a factor of the signed in person, taken from the user that `getUser()` returned
  * Adding or removing a verified factor needs `aal2`. A coach or admin keeps at least one
* The database refuses coach reads and role changes without `aal2`. Details and limits: [mfa.md](mfa.md)
* Supabase setup: Authentication, Multi-Factor must have TOTP enabled. Whether it is in the plan is unverified, an owner check
* Lost factor: only the owner can remove it in the dashboard, see the runbook in [mfa.md](mfa.md)

## Profile settings

* `src/app/[locale]/app/settings/page.tsx` shows the language, the weight and distance units, the time zone and the name. The row comes back through row level security, so only the own one
* `src/app/actions/profile.ts` saves them. The person is confirmed with `getUser()`, because it is a write
* The update is filtered by the own id and sends only the columns in `PROFILE_SETTINGS_COLUMNS`. The role and the identity are never sent, even if the form carries them
* The database lets a person update only some columns. `packages/db/src/app-contract.test.ts` fails if the app ever writes a column the policies do not allow
* Row level security hides rows that are not yours instead of failing, so an update that returns no row is reported as not saved
* A change of language moves to the same screen in the new language, because the language is part of the address

## Rules this code follows

* Sign in answers with the same message for a wrong email and a wrong password
* Sign up answers "check your email" whether or not the email already has an account
* The redirect target of the callback comes from a query string. `safeRedirectPath` only lets paths of this site through and rejects absolute URLs, `//host`, backslashes and control characters
* New passwords have at least 15 characters and at most 72 bytes, with a check against common and context specific passwords, see [passwords.md](passwords.md). Sign in does not apply it
  * 72 bytes is the limit of bcrypt and it counts bytes, so a password with accents or emoji can be shorter in characters
* Session cookies are httpOnly, lax and secure in production, kept 30 days at most (`src/lib/supabase/cookies.ts`), see [session-security.md](session-security.md)
  * The browser has no Supabase client, so a script injected into a page cannot read the refresh token
* The proxy matcher leaves out the whole segments `/api`, `/auth`, `/trpc`, `/_next` and `/_vercel`. Routes that only start with the same letters, like `/authors`, are still handled
* The callback is not localized and sets its own cookies
* The confirmation link is built from the Origin header only when it matches the host that served the request
* The callback answers with `Cache-Control: no-store` and sends failures to login in the language of the target
* Errors are told apart: wrong data, too many requests and an unavailable service are different messages, and none of them reveals whether an email exists
* Server actions check the Origin header, which protects against cross site requests
* The secret key and the database URL are never used here

## Supabase setup

* Authentication, URL Configuration
  * The Site URL is the production address
  * Redirect URLs are the exact addresses `http://localhost:3000/**` and the production address with `/**`
  * Never use a wildcard such as `*.vercel.app`, because any site on that domain could receive authentication codes
  * A production project must not list `localhost` in its Redirect URLs
* Authentication, Sign In / Providers, Email: keep Confirm email on and set the minimum password length to 15, the same rule as the app. The other password settings are in [passwords.md](passwords.md)
* Turn on Secure email change in the Email provider settings. Keep Secure password change and Require current password off
* Email uses a custom SMTP through Brevo. The default Supabase sender has a low hourly limit
* [ ] Owner check, issue 53: Secure email change is on, so an email change sends a link to the old and to the new address. Checked on: ________

## Known limits

* Anyone can send confirmation or reset emails to any address through sign up and `/forgot-password`
  * This can use up the hourly email quota of the project, after which real people get "too many requests"
  * The fixes are closing open sign ups (the app handles that, see [pilot-invitations.md](pilot-invitations.md)), the CAPTCHA (ADR 0020, on in Production since 2026-12-01) and a custom sender
  * The dashboard steps belong to the owner
* Open sign ups are off since 2026-11-27 ("Allow new users to sign up" in Supabase)
  * The pilot people are created from the dashboard and the sign up form answers "Sign up is by invitation only", the same for any email
* A copied access token keeps working until it expires, even after sign out, because there is no way to revoke an access token
  * Pages and write actions use `getUser()`, so a revoked session is refused there. The database still accepts the token until it expires
  * For sensitive changes the app asks for the current password. A shorter token lifetime is a dashboard setting
* A second sign up for the same address within a minute can answer "too many requests" for an unconfirmed account and succeed for a confirmed one
  * It leaks only whether the account is confirmed. It is to be checked against the real project
* The Content Security Policy only reports until `CSP_ENFORCE=true` is set, so an injected script is not blocked, only kept from reading the cookies. See ADR 0008
  * It is not set in any Vercel environment as of 2026-11-16
* A recovery session changes the password without the current one, for up to one hour after the link
  * Someone who holds a recovery session already controlled the inbox of the account, and still needs the current password to change the email
* Whether an address has an account is hidden in the response time by a floor of 2 seconds, on the reset request and on the email change
  * It holds only while the email is sent faster than the floor
  * Sign up has the same difference and is not covered yet. A failed sign in waits for the same floor
* Answering the one email per minute limit like a sent link also hides a project quota that ran out. A person may see "we sent a link" when nothing was sent
* The current password can still be guessed by calling the Supabase API directly. The counter of the database only covers the forms of the app
* The reset link opened in another browser fails and says so, but there is no code entry as a fallback

## Not done yet

* Passkeys (WebAuthn). Exist in Supabase, a later ADR after TOTP (ADR 0041, option D)
* A second factor for athletes that the database enforces. Today it is optional and checked by the screens only
* Rate limiting of our own on top of the one Supabase applies, except the counter of password checks above and the limits of sign in and recovery in [bots-abuse.md](bots-abuse.md). Write endpoints: [write-limits.md](write-limits.md)
* An end to end test of the whole flow with a real inbox. Today it is covered by unit tests with the session library replaced
