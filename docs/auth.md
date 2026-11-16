# Authentication

## Resumen

* Registro e inicio de sesion con correo y contrasena, con Supabase Auth y la sesion en cookies
* Quien no ha iniciado sesion es enviado a login, pero quien decide el acceso a los datos es la base de datos, no la web
* La configuracion de Supabase que hace falta esta en la seccion Supabase setup
* Cambiar el correo y cambiar la contrasena fuera de una recuperacion piden la contrasena actual, con un contador por cuenta en la base de datos (5 comprobaciones cada 30 minutos, tambien las correctas). Una sesion de recuperacion se reconoce por el token verificado, no por nada del navegador
* El enlace de restablecer que falla dice por que (otro navegador, ya usado o caducado, servicio caido), sin revelar correos. El codigo de respaldo espera al remitente propio de la issue 45
* El registro pide una casilla obligatoria de consentimiento con enlace al aviso de privacidad. La fecha y la version se guardan en el perfil con un disparador de la base de datos, ver ADR 0012

## How it works

* `src/lib/supabase/server.ts` builds a client from the cookies of the request, every query then runs under row level security (ADR 0007)
* `src/proxy.ts` refreshes the session first and localizes second. A refresh rotates the refresh token, so the page that renders next must receive the new cookies in the same request, and a test proves it. It never authorizes, a failure is logged and does not take the site down
* `src/app/actions/auth.ts` holds the sign in, sign up, sign out and password reset request server actions. Inputs are validated with the schemas of `packages/shared`
* `src/app/actions/sign-out-everywhere.ts` closes every session of the person (`signOut({ scope: "global" })`) from My account, after the consent and the session checks, with no password. The menu sign out in `auth.ts` is `scope: "local"` on purpose, the default of supabase-js is global. Both are explained in ADR 0032. Refresh tokens are revoked, access tokens already issued live until they expire
* `src/app/auth/callback/route.ts` receives the link from the confirmation email and exchanges the one time code for a session
* `src/app/[locale]/app/page.tsx` is the private area. It identifies the person with `getClaims()`, which validates the token, and redirects to login when there is none

## Privacy consent at sign up

* The sign up form has a required checkbox, not ticked, with a label that links to `/privacy`. It is a plain field of a form that posts, so it works without JavaScript
* `signUpAction` checks the field on the server after the credentials and answers `consent_required` without calling Supabase when it is missing
* The action sends `privacy_consent: true` and `privacy_notice_version` (`PRIVACY_NOTICE_VERSION` of `packages/shared`) as user metadata. The trigger `app.handle_new_user` validates them and writes `profiles.privacy_consent_at` (clock of the database) and `profiles.privacy_notice_version`, migration 0023
* The person cannot change those columns through the API. The account page shows the consent, or says that the account has none (the two accounts that existed before the notice)
* Someone who calls the sign up API directly without the metadata gets an account with no consent recorded, see ADR 0012

## Privacy consent for accounts without one

* Accounts made from the Supabase dashboard (Add user, Auto Confirm) skip the sign up trigger, so `privacy_consent_at` is NULL. The app asks for the consent on first use, see ADR 0021
* The layout of `/app` and every private page read the own profile row once (`loadShellState`) and send a NULL consent to `/app/consent`. This is the experience and not the authority: row level security protects the data either way
* `/app/consent` has one required checkbox with the sign up wording and one filled button. `recordConsentAction` checks the box on the server and calls `public.record_privacy_consent(p_version)` (migration 0031) with the `PRIVACY_NOTICE_VERSION` of the code. The function acts on `auth.uid()` only, where the consent is NULL, with the clock of the database, and never overwrites
* A state that cannot be read fails closed: an error state with a retry, never the app. Sign out, the account export and the erase action stay open, and the consent screen offers them to whoever does not accept
* A new private page must call `requireConsent(locale)` after its session check, a test fails when it does not
* A new server action that writes must start with `assertConsent()` (state actions, answers `consent_required` or `unavailable`) or `requireConsentForAction()` (actions that redirect). A test scans `app/actions` and lists the open ones (auth, consent, account), see ADR 0021 and issue 183

## Password reset and email change

* `/forgot-password` asks for an email and sends a link. The answer is the same whether or not the email has an account, including when Supabase limits the emails: that limit of one email per minute per address only applies to an address that exists, so showing it would show which emails exist. Only the limit per client address and an outage are told apart, they say nothing about the email
* The link comes back through `/auth/callback`, which exchanges the one time code for a session and opens `/app/account?reset=1`, where the new password is typed twice. The code only works in the browser that asked for the link, a different browser sees the invalid link message. A second request overwrites the verifier of the first, so only the newest link works
* `/app/account` also changes the email, and asks for the current password again, because the email decides who can recover the account and a stolen session alone must not be enough. Not even a recovery session is exempt from this. Supabase sends a confirmation link, and with secure email change on, also one to the old address. The answer is the same for an address that already has an account
* `src/app/actions/account.ts` confirms the person with `getUser()`, changes the password with the same rules as sign up, and closes the other sessions afterwards. If that fails the person is told that the other sessions stay open

### Recovery session or normal session

* A password change asks for the current password in a normal session and does not in a recovery session, the one opened by the link of a reset, because that person does not know it
* `src/lib/recovery.ts` tells them apart with the authentication methods (`amr`) claim of the access token. It runs only after `getUser()` confirmed the person, it reads the claims with `getClaims()`, which verifies the token, and it requires the claims to belong to the same user. Nothing from the browser counts: `?reset=1`, form fields and flags are ignored, the page only uses them to show a banner
* A session counts as recovery only with an `amr` entry whose method is `recovery` and whose timestamp is at most one hour old (`RECOVERY_WINDOW_SECONDS`, `packages/shared/src/auth.ts`). Anything else fails closed to a normal session: no entry, an old one, another user, a string only `amr`, an error reading the claims
* The page decides whether to show the field of the current password, and the action decides again by itself, so removing the field from the page does not skip anything
* To check once against the real project: open a real reset link and look at the `amr` of the session. If the method is not named `recovery`, a person who resets will be asked for a current password they do not have, and `isRecoveryAmr` has to learn the real name

### Counter of password checks

* Both the email change and the password change in a normal session check the current password with a sign in. Before that, `src/lib/current-password.ts` calls `begin_password_attempt` in the database (migration 0019, table `auth_attempts`)
* The database counts the check BEFORE the password is tried, so ten requests sent at once cannot all pass: the row is locked while it is counted. Five checks per window of 30 minutes, per account, shared by the email form, the password form, the export of the data and the erasure of the account (issue 32). Right passwords count too, nothing resets the count except the end of the window: there is no function to clear it, and no table access for any signed in person. The sixth check is refused until the window ends, a refused call changes nothing and does not extend the window
* The table has row level security, no policy and no grant for anon, authenticated or PUBLIC. Only `begin_password_attempt` touches it, and it always uses `auth.uid()`: there is no id parameter to forge. It is `SECURITY DEFINER` because the table has no grants, with an empty `search_path`, schema qualified names and execute only for authenticated
* If the counter fails (function missing, error, an answer that is not the expected shape) the check is not made and the person gets "unavailable": no counter, no check
* The person sees how many minutes are left. It says nothing about other accounts
* Honest limits: anyone who knows an email can guess passwords straight against Supabase (`POST /auth/v1/token`), without the app. The counter only slows the two forms of the app and protects them where someone else has a way in, for example an unlocked laptop. The real protection against guessing is the limit per address of Supabase and the CAPTCHA of issue 45
* Accepted cost: whoever holds a stolen session can use up the five checks and lock the owner out of the email and password changes for 30 minutes.
* Audit queries and the rollback are in the header of `packages/db/drizzle/0019_auth_attempts.sql`

### If Secure password change is turned on

* The dashboard has Secure password change and Require current password OFF, and they must stay off: the app asks for the current password itself
* If Secure password change is ever turned on, Supabase answers a password change that is not recent with `reauthentication_needed`, `reauthentication_not_valid` or `reauth_nonce_missing`. The app shows "sign out, sign in again and repeat the change" and does not report the change as saved. The app proves the password with a sign in right before the change, which is a recent sign in, so it should not happen. A screen for the code sent by email does not exist

### Failures and trust of the request

* A network failure arrives with status 0 or none, both are reported as an outage, never as a sent link
* If the origin of the request cannot be trusted nothing is sent: the link would land on the Site URL and never be exchanged. The origin check uses `x-forwarded-host`, Vercel sets that header itself, check it if the app moves to another host

### Supabase settings for these flows

* The Supabase setup needs `/auth/callback` in the Redirect URLs, already there for sign up. Turn on Secure email change in the Email provider settings. Keep Secure password change and Require current password off, see above

### Messages for a link that failed

* When the link fails, the callback says why, from what Supabase answers about the link and nothing else (`src/lib/callback-failure.ts`): `pkce_code_verifier_not_found` or `bad_code_verifier` is a link opened in another browser, `otp_expired`, `flow_state_expired` or `flow_state_not_found` is a link already used or expired, status 0 or 500 and up is "service not available", anything else is "not valid". The login page only believes those four values from `?error=`. None of the messages mentions an email or an account
* A mail scanner can open the link before the person uses it, so the person then sees "already used". The text tells them to ask for a new link

### Fallback code, depends on issue 45

* NOT BUILT, and blocked by issue 45 (custom email sender): a person could type the 8 digit code of the email when the link fails in another browser. The default Supabase email template does not carry the token, and templates cannot be edited without a custom email sender
* When issue 45 is done, the template can carry `{{ .Token }}` and a screen with `verifyOtp` can be added. Until then there is no code entry and no screen for it, on purpose

### Minimum response time

* The reset and the email change wait for a floor of `MIN_RESPONSE_MS` (2 seconds, `src/lib/min-latency.ts`) before they answer, so an address with an account (Supabase sends an email) and one without it take the same time. Only the call to Supabase is padded: invalid input, an origin that cannot be trusted and a wrong password answer at once because they do not depend on the address. The wait never exceeds the floor and adds nothing to a slower answer. Measure the real send time of the project and raise the floor if the email takes longer
* Cost: every call to `/forgot-password` now holds a serverless function for at least 2 seconds, a cheap amplification for whoever sends many requests. A rate limit of the platform or the CAPTCHA of issue 45 should cover it, the limits of Supabase do not stop the waiting

## Profile settings

* `src/app/[locale]/app/settings/page.tsx` shows the language, the weight and distance units, the time zone and the name. The row comes back through row level security, so only the own one
* `src/app/actions/profile.ts` saves them. The person is confirmed with `getUser()`, which asks Supabase, and not only with the claims of the token, because it is a write
* The update is filtered by the own id and sends only the five columns in `PROFILE_SETTINGS_COLUMNS`. The role and the identity are never sent, even if the form carries them
* The database lets a person update only some columns. `packages/db/src/app-contract.test.ts` fails if the app ever writes a column the policies do not allow
* Row level security hides rows that are not yours instead of failing, so an update that returns no row is reported as not saved
* A change of language moves to the same screen in the new language, because the language is part of the address

## Rules this code follows

* Sign in answers with the same message for a wrong email and a wrong password
* Sign up answers "check your email" whether or not the email already has an account
* The redirect target of the callback comes from a query string, so `safeRedirectPath` only lets paths of this site through and rejects absolute URLs, `//host`, backslashes and control characters
* Passwords have between 10 characters and 72 bytes, 72 bytes is the limit of bcrypt and it counts bytes, so a password with accents or emoji can be shorter in characters
* Session cookies are httpOnly, lax and secure in production. The app has no Supabase client in the browser, so a script injected into a page cannot read the refresh token
* The proxy matcher leaves out the whole segments `/api`, `/auth`, `/trpc`, `/_next` and `/_vercel`, the callback is not localized and sets its own cookies. Routes that only start with the same letters, like `/authors`, are still handled
* The confirmation link is built from the Origin header only when it matches the host that served the request
* The callback answers with `Cache-Control: no-store` and sends failures to login in the language of the target
* Errors are told apart: wrong data, too many requests and an unavailable service are different messages, and none of them reveals whether an email exists
* Server actions check the Origin header, which protects against cross site requests
* The secret key and the database URL are never used here

## Supabase setup

* Authentication, URL Configuration: the Site URL is the production address, Redirect URLs are the exact addresses `http://localhost:3000/**` and the production address with `/**`. Never a wildcard such as `*.vercel.app`, any site on that domain could receive authentication codes
* Authentication, Sign In / Providers, Email: keep Confirm email on and set the minimum password length to 10, the same rule the app applies
* The default email sender has a low hourly limit, enough for the pilot, use a custom sender before opening to the public
* A real production project must not list `localhost` in its Redirect URLs

## Known limits

* Anyone can send confirmation emails to any address through sign up, and can use up the hourly email quota of the project, after which real sign ups get "too many requests". The fix is closing open sign ups (the app already handles that, see `docs/pilot-invitations.md`), a CAPTCHA in Supabase Attack Protection (the app already sends the token when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set, ADR 0020) and a custom email sender (still open, it needs an own domain). All three are dashboard steps for the owner, in the order of that document
* Open sign ups stay on until the owner turns off "Allow new users to sign up" in Supabase. Once off, the pilot people are created from the dashboard and the sign up form answers "Sign up is by invitation only", the same for any email
* `getClaims()` verifies the token locally, so a copied access token keeps working until it expires, one hour by default, even after sign out. That is acceptable for the pilot. For sensitive changes use `getUser()` and keep the token lifetime short
* A second sign up for the same address within a minute can answer "too many requests" for an unconfirmed account and succeed for a confirmed one. It leaks only whether the account is confirmed, to be checked against the real project
* The Content Security Policy is in report only mode until `CSP_ENFORCE=true` is set, so an injected script is not blocked yet, only kept from reading the cookies. See ADR 0008

* A recovery session changes the password without the current one, for up to one hour after the link. Someone who holds a recovery session already controlled the inbox of the account, and still needs the current password to change the email
* Anyone can ask for reset emails for any address, one per minute per address. Together with sign up this can use up the hourly email quota of the project and block real sign ups, the fix is the CAPTCHA and the custom sender already tracked in an issue
* Whether an address has an account is hidden in the response time by a floor of 2 seconds, on the reset request and on the email change. It holds only while the email is sent faster than the floor, and a very slow send still shows. Sign up has the same difference and is not covered yet
* Answering the one email per minute limit like a sent link also hides a project quota that ran out, a person may see "we sent a link" when nothing was sent
* The current password can still be guessed by calling the Supabase API directly, the counter of the database only covers the two forms of the app, see above
* The reset link opened in another browser fails and now says so, but there is no code entry as a fallback, it waits for the custom email sender of issue 45

## Not done yet

* Multi factor authentication and passkeys, both exist in Supabase
* Rate limiting of our own on top of the one Supabase applies, except the counter of wrong current passwords above
* An end to end test of the whole flow with a real inbox, today it is covered by unit tests with the session library replaced, and by probing the running server
