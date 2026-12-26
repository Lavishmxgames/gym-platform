Español: [session-security.es.md](session-security.es.md)

# Session security

* Issue 45, reviewed on 2026-12-25. Result: one small hardening in the code (cookie lifetime), no real gap in sign out or in the password and email changes, the rest are owner settings in the Supabase dashboard
* Whoever takes over an active session acts as the person. This page covers the lifetime of the session, sign out and devices
* Related: [auth.md](auth.md), [security.md](security.md), [ADR 0032](adr/0032-sign-out-on-all-devices.md), [ADR 0040](adr/0040-new-device-notice.md)

## Session cookies

* One cookie family, `sb-<project>-auth-token`, split in chunks when it is long. The names come from `@supabase/ssr`
* Set in `apps/web/src/lib/supabase/cookies.ts`, applied in `server.ts` and in the proxy (`proxy.ts`)

| Setting | Value | Why |
| --- | --- | --- |
| HttpOnly | yes | The app has no Supabase client in the browser, so a script injected in a page cannot read the refresh token. A test fails if `createBrowserClient` appears |
| Secure | in production | Off only on a local http server, where it would not be stored |
| SameSite | Lax | The cookie is not sent on cross site posts. Server actions also check the Origin header |
| Path | `/` | The whole site |
| Domain | none | Host only, never shared with a sibling subdomain |
| Lifetime | 30 days, rewritten on every refresh | See below |

* `@supabase/ssr` 0.12.7 forces `maxAge` to 400 days on every write and ignores `maxAge` in `cookieOptions`. Left alone, a browser would keep a session cookie for more than a year
* The app lowers it where the cookies are written (`capCookieLifetime`, in `server.ts` and in the proxy) to 30 days. A removal (`maxAge: 0`) is kept as it is
* The cookie is written again each time the token is refreshed, about once an hour of use, so it is an inactivity window of the browser: 30 days without opening the app and the browser forgets the session
* This does not revoke anything in Supabase. It only shortens how long a copy of the cookie file left on a lost device is useful, together with the server side limits below

## Supabase session settings

* There is no `supabase/config.toml` in the repository. Every value below lives in the Supabase dashboard of each project (gym-dev, gym-QAE and the future production project)
* The values are the documented defaults. They were not read from the real projects in this review, so each one is an owner check

| Setting | Where | Default or note | Owner check |
| --- | --- | --- | --- |
| Access token (JWT) expiry | Authentication, JWT settings | 3600 seconds. A copied access token works until it ends, even after sign out | Set 900 to 3600. Shorter means more refreshes, which the proxy already handles |
| Refresh token rotation | Authentication, sessions | On. Each refresh gives a new refresh token | Confirm it is on |
| Detect and revoke compromised tokens | Authentication, sessions | On. Using an old refresh token again outside the reuse interval revokes the session family | Confirm it is on |
| Refresh token reuse interval | Authentication, sessions | 10 seconds. Covers two tabs refreshing together | Keep 10 seconds or lower |
| Time box and inactivity timeout | Authentication, sessions | Plan feature, not on the free plan (to confirm) | Not available (to confirm). The cookie cap above is the only inactivity limit |
| Single session per user | Authentication, sessions | Plan feature, off (to confirm) | Not available (to confirm), and not wanted: a phone and a laptop are normal |
| Secure password change | Authentication, email provider | Asks for a recent sign in before a new password. The app already proves the current password right before | Confirm it is on. The app answers `reauthentication_needed` if it ever asks |
| Secure email change | Authentication, email provider | Sends a link to the old and the new address | Confirm it is on |

* The proxy refreshes with `getClaims()`, which verifies the token locally. Pages and write actions use `getUser()`, which asks Supabase, so a revoked session is refused there. The database still accepts a valid access token until it expires, see [auth.md](auth.md)

## Sign out scopes

* `signOut` of supabase-js defaults to `global`, so every call in the app names its scope. A test lists every call and fails on a new one

| Where | Scope | Why |
| --- | --- | --- |
| `signOutAction` (menu button) | `local` | Closes this device only |
| `signOutEverywhereAction` (My account, issue 196) | `global` | Revokes every refresh token. Checks consent and the session first, ADR 0032 |
| `updatePasswordAction` | `others` | After the new password is saved. Keeps this device |
| `changeEmailAction` | `others` | After the current password is proven, before the change is requested |
| Account export route | `local` | Closes only its own temporary session |
| `eraseAccountAction` | default (`global`) | The account is already gone, the call only clears the cookies |

* The library clears the local cookies even when the call to Supabase fails, except for scope `others`
* A failed `others` after a password change is shown to the person: the other sessions may still be open
* The cookies are cleared with `maxAge: 0` and the same path, so the browser removes them

## Password change and email change

* As far as we know from the Supabase documentation, it does not close the other sessions when a password or an email changes. The app does it itself, as above. Do not remove those calls. The gym-QAE test in the owner checklist is the confirmation
* Password change: the current password is asked in a normal session. A session opened by a reset link is exempt, and the change then closes every other session
* Email change: the current password is asked in every case. The other sessions are closed after the proof, and a new session is opened by that proof
* Open point: with secure email change, the address changes when the link is clicked, later. Sessions opened between the request and the click stay open. Whoever opens one needs the password, which already gives full access, so the app does not add a second close at the callback. The callback cannot tell an email change from a sign up link
* Open point: a reset link flow ends with the password change, which closes the other sessions. The reset email alone does not close them

## What the tests cover

* `apps/web/src/session-hijacking.test.ts`: every `signOut` call and its scope, order of the sign out after the password and the email change, no session word in a log, no browser client, no token in the browser storage
* `apps/web/src/lib/supabase/session-cookies.test.ts`: cookie options and the 30 day cap, also on what the server client writes
* `apps/web/src/proxy.test.ts`: the refreshed cookie reaches the page and the browser in the same request, with the capped lifetime
* `apps/web/src/app/actions/account.test.ts`: the password and the email change close the other sessions, in order, and report a failure
* `apps/web/src/app/actions/sign-out-everywhere.test.ts` and `auth.test.ts`: global and local sign out
* `apps/web/src/data-leaks.test.ts`: the only console call about the session logs the kind of error

## New device notice

* Not built. Evaluated in [ADR 0040](adr/0040-new-device-notice.md): the app has no first party email sender and no key that reads the Auth session table. Follow up issue opened

## Owner checklist

* In the Supabase dashboard of each project, confirm: JWT expiry (900 to 3600 seconds), refresh token rotation on, compromised token detection on, reuse interval 10 seconds or lower, secure password change on, secure email change on
* Write the values found in the Notion log
* Reset email template carries only a link, as in the data leak review
* Confirm in the dashboard that time box, inactivity timeout and single session per user are not offered on the current plan (to confirm)
* Do a real test on gym-QAE, it also confirms that Supabase does not close the other sessions by itself: sign in on two browsers, change the password in one, check that the other asks to sign in again within the access token lifetime

## Open points

* A copied access token works until it expires. Only a shorter JWT expiry reduces it
* No time box or inactivity timeout on the server side on the current plan
* New device notice: ADR 0040 and its follow up issue
* No end to end test of the real Supabase behavior. The unit tests replace the session library
