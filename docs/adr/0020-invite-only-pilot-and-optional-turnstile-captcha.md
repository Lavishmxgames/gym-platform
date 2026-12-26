# ADR 0020: Invite only pilot and optional Cloudflare Turnstile CAPTCHA

Español: [0020-invite-only-pilot-and-optional-turnstile-captcha.es.md](0020-invite-only-pilot-and-optional-turnstile-captcha.es.md)

* Status: accepted, merged on 2026-11-12 (PR #174). The manual steps are listed in `docs/pilot-invitations.md` and the repo cannot show whether they are done
* Date: 2026-11-11
* Amends: ADR 0008 (one CSP exception)

## Context

* Issues 45 and 83: anyone can use up the hourly email quota through sign up, and the access screens say "Private pilot" while sign up is open
* The owner decided: Cloudflare Turnstile, no own domain (so no custom email sender yet), open sign ups off in the Supabase dashboard, pilot accounts created from the dashboard with a temporary password handed over out of band
* ADR 0008 keeps `connect-src 'self'` and the nonce with `strict-dynamic`; ADR 0006 and ADR 0012 define roles and the consent at sign up; ADR 0011 and ADR 0019 make My account re-prove the current password
* supabase-js 2.118: `signUp`, `signInWithPassword`, `resetPasswordForEmail`, `resend` and `signInWithOtp` accept `options.captchaToken`. GoTrue answers a closed sign up with status 422, code `signup_disabled` and message "Signups not allowed for this instance" (`otp_disabled`, "Signups not allowed for otp" for one time codes), and a refused token with code `captcha_failed`
* Supabase enforces CAPTCHA on every password sign in. The app calls `signInWithPassword` in two more places: `verifyCurrentPassword` (change password, change email, erase account) and the export route. They fail as soon as CAPTCHA is on unless they send a token too

## Options

* A. Turnstile in the app, optional by environment variable, token passed by every server action that Supabase protects. Pros: no change in behavior until the owner chooses, tests cover both states. Cons: a second hidden field and a script to maintain
* B. Only enable CAPTCHA in the Supabase dashboard. Cons: the app sends no token, so every auth call fails
* C. hCaptcha. Cons: the owner chose Turnstile, which has no visual puzzle in most cases
* D. Keep sign up open and rely on rate limits. Cons: does not stop use of the hourly email quota, and the "Private pilot" label stays untrue

## Decision

* Option A, with these details
* Closed sign up: `signUpAction` reads the refusal (`signup_disabled`, `otp_disabled`, or the message "Signups not allowed" on older servers) and returns `signup_closed`. GoTrue refuses before looking at the email, so the answer is the same for an address with an account and one without. The existing rule of ADR 0006 and issue 72 holds: sign in has one answer for any wrong credential, sign up says "check your email" for new and existing addresses, the reset says the same for both
* The sign up code stays complete: if the owner reopens sign ups later, the consent, metadata and confirmation link work as before
* Access copy: the eyebrow "Private pilot" is now true and stays. `Access.signup.line` says sign up is by invitation only, and the sign up page opens with the same sentence and a link to sign in. Sign in stays the main path
* Switch: `turnstileSiteKey()` in `apps/web/src/lib/captcha.ts` reads `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and checks its shape with zod (`turnstileSiteKeySchema`). A wrong shape counts as unset. The key is public by design
* Server: `readCaptcha()` validates the posted `captcha_token` with `captchaTokenSchema` (printable ASCII, 1 to 2048 characters). With CAPTCHA on and no valid token, the action answers `captcha_required` and calls Supabase for nothing. With it off, the field is ignored and the Supabase arguments are exactly the ones they were. The token is never logged and never returned. A refusal from Supabase (`captcha_failed`) is `captcha_failed`, which says nothing about the email
* Calls that pass the token: sign in, sign up, reset password, and the password proof of change password, change email, erase and export. `resend` and `signInWithOtp` are not used by the app today. Any new call to one of them must pass the token the same way. For account actions the check runs before the attempt counter of migration 0019 is spent
* Browser: `CaptchaField` renders nothing without the key. With it, it renders an explicit light widget in the language of the page, a group with a name, a hidden field and a status line (loading, ready, verified, error, expired, load failed) with a retry button that takes the place of the widget, so nothing moves (71 px reserved, measured on the widget of Cloudflare). The widget starts when it is on screen, so the closed sections of My account do not start four challenges on page load. After each answer of the server the used token is dropped and a new one asked for, because a token works once
* Failure to load: the script has a 15 second timeout, a failure shows the message and the retry, and `withCaptcha()` stops a submit without a token on the client, so no request that Supabase would refuse is sent. The server checks again, which also covers a browser without JavaScript. With CAPTCHA off `withCaptcha()` returns the action itself and progressive enhancement is untouched
* Nonce: the script is added with the nonce read from the first script of the page that carries one. A client side navigation keeps the policy of the document that was loaded first, and the nonce used to render a later page can differ, so the document is the source that always matches
* Size: the flexible widget is never narrower than 300 px, so a `ResizeObserver` measures the container and the compact widget (146 px high) is used below 300 px, which is the case at 320 px inside the padding of the access layout and of the My account cards. The space is reserved per size. On a failure the focus goes to the retry button, unless the person is typing in another field, and after a retry it goes to the status line. A visual check at 320 px by the owner is pending, jsdom has no layout
* Where the key lives: Vercel Production only. Preview deployments must not get it, and should point to gym-QAE and never to the pilot database. The Cloudflare widget for production lists the production hostname only; localhost gets a separate widget or the Cloudflare test keys, and a test secret (`1x`, `2x`, `3x`) must never reach the pilot Supabase project because the CAPTCHA would always pass
* A refusal (`captcha_failed`) with the key unset means CAPTCHA was enabled in Supabase before the key was deployed. The person cannot fix it, so the answer is "the service is not available right now" and not "try the check again"
* CSP: `buildCsp(nonce, { turnstile })` adds `frame-src https://challenges.cloudflare.com` and the host to `connect-src`, only when the key is set. `script-src` is not widened: the script is added with the nonce and `strict-dynamic` makes browsers ignore a host list there. This could not be checked in a real browser from the tests, so the report only mode and `/api/csp-report` are the check before enforcing. Everything else is identical, a test compares both policies directive by directive, counts the host exactly twice and checks the wiring in the proxy. The policy applies to every page, not only the access screens, because a soft navigation keeps the policy of the first document. Report only versus `CSP_ENFORCE=true` is untouched
* ORDER of the manual steps (in `docs/pilot-invitations.md`, in capitals): widget in Cloudflare, site key in Vercel, deploy, check the widget, and only then paste the secret key in Supabase. If CAPTCHA is on in Supabase before the key is deployed, all auth calls fail. Turning it off in Supabase restores everything at once
* No migration. No change to any database or any Supabase setting from code

## Consequences

* Easier: the pilot has no open door, the hourly email quota is protected from strangers once both switches are on, and the access screens tell the truth
* Easier: the same code works with CAPTCHA off, on, and with sign up reopened
* Harder: a `NEXT_PUBLIC_` variable is read at build time, so a change needs a new deployment
* Harder: a person with a content blocker that blocks Cloudflare cannot sign in once CAPTCHA is on. The message says what happened and offers a retry
* Harder: a wrong CAPTCHA answer on a password proof still counts as an attempt of the counter of 5 per 30 minutes, because Supabase refuses it after the counter
* Accepted risk: the Turnstile script has no Subresource Integrity and no version pin (Cloudflare serves a moving file by design), and it runs in the first party origin on pages with password fields. Session cookies are httpOnly and cannot be read by scripts (ADR 0007, ADR 0008), but a password typed on the page could be. We accept it for the pilot because the CAPTCHA is optional and Cloudflare is the vendor of the protection. Reverse this if the risk is not acceptable: leave the key unset
* Accepted risk: `frame-src` now exists, so same origin frames no longer fall back to `default-src 'self'` and are blocked when the policy is enforced. The app has no frames
* Before flipping `CSP_ENFORCE`, check `/api/csp-report` for violations after enabling the widget: it may set inline styles that `style-src` with a nonce would block. The step is in `docs/pilot-invitations.md`
* Known limits: without an own domain, the default Supabase email service only sends to the team members of the project, so "forgot password" mails do not reach the other pilot people until a custom SMTP exists (Brevo with a verified single sender, with a deliverability caveat; Resend needs a domain). A forgotten password cannot be recovered by the person until then.
* The accounts created from the dashboard have no stored privacy consent (ADR 0012). How the five people give it is open
* What would make us reverse this: an own domain with a custom sender and sign ups open again to more people, then reconsider invitations by email and keep CAPTCHA on

## Summary

* The pilot is invitation only: the owner turns off open sign ups in Supabase and creates the five accounts from the dashboard with Auto Confirm and a temporary password that each person changes in My account
* A sign up refused with `signup_disabled` shows a calm bilingual message that is the same for any email, so it reveals nothing. The sign up code stays complete in case sign ups reopen
* Cloudflare Turnstile is optional and exists only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set. The token is validated on the server and passed as `options.captchaToken` by sign in, sign up, reset password and the password proofs of My account and the export
* The CSP names `https://challenges.cloudflare.com` only with the key set, in `frame-src` and `connect-src` (not `script-src`: the script carries the nonce and `strict-dynamic` ignores host lists), and keeps the nonce, `strict-dynamic` and the report only switch
* Order matters: deploy the site key first, enable CAPTCHA in Supabase last. No migration, no dashboard setting changed from code

## Addendum 2026-12-06 (issue 366 of the previous repository, now issue 18)

* A production build with `CSP_ENFORCE=true` and the Turnstile test key was opened in a normal browser. The sign in screen showed no violation and the widget finished with success. So the Turnstile scripts are not blocked by `script-src` with the nonce and `strict-dynamic`
* The report seen on 2026-12-06 came from report only mode in Production. It is not a sign of blocking, and no host is added to `script-src`
* The `eval` report comes from Zod probing `new Function` inside a `try` (`util.js` in Zod 4.6.7). This is read from the Zod source, it was not confirmed by turning `jitless` off in a browser
* Zod now runs with `jitless` in the browser. With that change in the build, no `eval` violation showed on the sign in screen. `jitless` is read when a schema is created, so the file runs before any client schema. `'unsafe-eval'` stays out of production
* The test key `1x00000000000000000000AA` always passes. It does not prove the behavior with the real key, so `CSP_ENFORCE` stays off until the real key is tested
* Not checked yet: sign up and forgot password with the widget under an enforced policy. `CSP_ENFORCE` stays off in Production until they are

## Addendum 2026-12-26 (issue 18)

* Question: why was the second Turnstile script (`/turnstile/v0/g/.../api.js`) reported against `script-src`
* How we load it: `loadTurnstile` in `apps/web/src/lib/turnstile.ts` creates the script tag with `script.nonce` set to the nonce of the page. `/turnstile/v0/api.js` answers with a redirect to the versioned `g/<hash>/api.js`, so the second URL is the same script after the redirect
* Check: a local page with the same policy as ours, enforced (`script-src 'self' 'nonce-...' 'strict-dynamic'`, `frame-src` and `connect-src` with the Cloudflare host) and the test key. Chrome loaded the script, rendered the widget and sent no report. It also sent none when the tag had no nonce, because the tag was added by a script that has the nonce and `strict-dynamic` trusts what a trusted script adds
* Conclusion: the code is right and needs no change. The nonce is already passed, the redirect and the scripts that Turnstile adds are trusted by `strict-dynamic`. We could not reproduce the 2026-12-06 console message. The cause is not proven, and a content blocker, an extension or a page served before the nonce existed are possible. The check used a plain page, not the full app
* Decision: no code change, no host in `script-src`, no `'unsafe-eval'`, no `'unsafe-inline'`. Zod `jitless` (the commit `fix(web): clear the eval CSP report with Zod jitless`, issue 366 of the previous repository) already removed the `eval` report and a test fails if it is not set
* Still open and owner only: on a preview deployment with `CSP_ENFORCE=true` and the test key, sign in, sign up and forgot password must work with no line in `/api/csp-report`. `CSP_ENFORCE` stays off in Production until then
