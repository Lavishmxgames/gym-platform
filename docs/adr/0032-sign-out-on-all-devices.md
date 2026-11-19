# ADR 0032: Sign out on all devices, local sign out by default

Español: [0032-sign-out-on-all-devices.es.md](0032-sign-out-on-all-devices.es.md)

* Status: accepted, merged on 2026-11-16 (PR #233)
* Date: 2026-11-17

## Context

* Issue 196, leftover of issue 136 and ADR 0019, which left it out because the product did not have it
* Supabase Auth `POST /logout?scope=`: `global` revokes every session and refresh token of the user, `local` only the one of the token, `others` all but the current one. `others` is already used after a password change and an email change
* Verified in the installed `@supabase/auth-js` 2.118.0: `signOut()` defaults to `global`. The library removes the local session (the cookies) even when the call fails, except for scope `others`. It ignores 401, 403 and 404, because an invalid token is already signed out
* There is no way to revoke an access token before it expires. `getClaims()` verifies it locally (docs/auth.md, known limits). Pages and actions that write use `getUser()`, which asks Supabase, so a revoked session is refused there; the database still enforces row level security with whatever token arrives

## Decision

* No password and no recent sign in window for the global sign out. The test is what a stolen session could do with it: lock the owner out until they sign in again, which is a nuisance and is recoverable with the password or a reset link. It cannot export, erase or change the email: those ask for the current password (`apps/web/src/app/actions/account.ts`: email change line 164, erase line 213, and the database refuses an erase without a password sign in in the last 60 seconds, `recent_sign_in` at line 227, ADR 0011). A normal session cannot change the password without the current one either (lines 106 to 112). The exception: a session opened by a password reset link is exempt from the current password (line 106), but holding one means having had access to the email inbox, and the password change then closes the other sessions (`scope: "others"`, line 128). A stolen normal session also still reads the person's own data until it is closed, as before this change Asking for the password would also spend attempts of the shared counter and the CAPTCHA, and would make it hardest to use for the person who most needs it
* Consent is checked first like every write action (ADR 0021). A person with no consent uses the normal sign out of the consent screen
* The normal sign out is local. This is a change of behavior of the existing menu button: before, it also closed the other devices
* Only a session that is truly missing (`AuthSessionMissingError`, a 401 or a 403, or no user and no error) goes to plain login. A `getUser()` that fails for another reason (network, 5xx, 429, a throw) answers an error and never redirects, because the person could believe it worked while other devices stay open
* The action takes no input. The scope is fixed in the code and nothing is read from the form
* On failure the copy says what is true: the other devices may still be signed in, and this one may ask to sign in again, because the library clears the local cookies anyway. We do not hide that, and we do not claim a state we could not confirm
* Success is shown on the login page (`?signedout=all`, the exact value only, nothing else is believed)
* The server action `signOutEverywhereAction` checks the consent first (`assertConsent`), then the session with `getUser()`, and calls `auth.signOut({ scope: "global" })`. On success it redirects to `/login?signedout=all`, keeping the language, and that page shows a neutral notice
* The menu sign out button now uses `scope: "local"` explicitly, so each button does what it says
* Honest limit: a copied access token stays valid until it expires (one hour by default), and the screen says so

## Consequences

* Easier: a lost phone or a shared computer can be closed in two taps, with tests
* Harder: the normal sign out no longer closes other devices, which is the usual expectation but a change for the five pilot people
* Open: the access token of a closed device works until it expires. Shortening the JWT expiry is a dashboard setting for the owner
* Open: the list of who can see what (issue 81) and body measurements (issue 85) stay in issue 196

## Summary

* New button in My account with an inline confirmation, a server action that checks consent, then the session, then `signOut({ scope: "global" })`, and a redirect to login with the language kept
* No password or recent sign in needed: it only closes sessions, nothing is lost, and the damage of a stolen session is a recoverable lockout
* Failure is never shown as success
* The existing menu sign out is now explicitly local, because supabase-js defaults to global
* Limit: already issued access tokens live until they expire, and the screen says so
