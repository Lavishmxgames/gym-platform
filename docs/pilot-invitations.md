Español: [pilot-invitations.es.md](pilot-invitations.es.md)

# Pilot invitations and CAPTCHA

* Decision: ADR 0020

## Summary

* The pilot is by invitation only. The owner turns off open sign ups in the Supabase dashboard and creates the five accounts there
* The code is ready
  * A closed sign up shows a calm message that is the same for any email
  * The Cloudflare Turnstile CAPTCHA is optional and turns on only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` exists
* The owner does everything in the Supabase, Cloudflare and Vercel dashboards by hand, in the order of this document. There is no migration and no database change
* Never write a real email, password or key in the repository, an issue or a PR

## Current state

* Checked on 2026-11-16 with the owner
* Updated on 2026-12-01 with the owner: the CAPTCHA is on. The site key is in Vercel for Production only and the protection is on in Supabase gym-dev
* The owner checked sign in on two browsers and the password change. The password reset email also arrives: Brevo marked the email as sent at 06:40 (CET) and it reached the inbox at 06:54
* The email can take several minutes and arrives in English
* Updated on 2026-12-06 with the owner
  * The link of the reset email was tested. It opens My account in recovery mode and does not ask for the current password
  * The check at 320 px was done on 2026-12-01, on sign in and on forgot password
  * Brevo anonymous tracking is on. The free account cannot turn tracking off. The link still goes through a Brevo tracking domain and the click is logged with the recipient anonymized
  * Delivery to a Hotmail address took from a few seconds to about 5 hours in the tests. The link of a late email has already expired
  * The report only policy flags `unsafe-eval` on `/es/login`. It comes from Zod and is harmless today
  * In the browser console the Turnstile script also violated `script-src`. It could not be reproduced and needs no code change, see the addendum of ADR 0020. `CSP_ENFORCE` stays off until both owner tests of issue 18 pass (test key on Preview, then the real key), see `docs/security.md`. It is not safe to enable now
  * Cookies of `challenges.cloudflare.com`, both Secure, counted from 2026-12-06: `__cf_logged_in` lasts about 26 days and `CF_VERIFIED_DEVICE_...` about 6 months and is HttpOnly
  * Local storage of `challenges.cloudflare.com` has one key, `cf.turnstile.u`. Session storage is empty
* Before turning the CAPTCHA on in another environment, try the widget in a real browser
* Supabase uses a custom SMTP through Brevo
* Open sign ups were turned off on 2026-11-27, see issue 83. Whether the five accounts exist is not recorded here. Use the checklist in part 1

## Recommended order

* 1. Deploy with `NEXT_PUBLIC_TURNSTILE_SITE_KEY` not set. Nothing changes
* 2. Turn off open sign ups and create the accounts (parts 1.1 to 1.4)
* 3. Check the closed sign up with a real new address and a real existing address (part 1.5)
* 4. Check that email works (part 2)
* 5. Create the Turnstile widget for production only and put the key in Vercel for Production only (part 3, steps 1 to 3)
* 6. Redeploy, check the widget at 320 px and check the content policy report (part 3, steps 4 and 5)
* 7. Only then paste the secret key in Supabase (part 3, step 6)

## Part 1. Pilot accounts

### 1.1 Turn off open sign ups

* Supabase, pilot project, Authentication, Sign In / Providers
* Under User Signups, turn off "Allow new users to sign up" and save
* Check that "Allow anonymous sign-ins" is off and that no OAuth provider is enabled. Either one would let users be created even with sign up closed
* Effect: any new sign up gets "Signups not allowed for this instance"
  * The app shows it as "Sign up is by invitation only. If you have one, sign in with your account"
  * The message is the same for any email, so it does not reveal who has an account
* Signing in with an account that already exists keeps working

### 1.2 Create the accounts

* Supabase, Authentication, Users, Add user, Create new user
* Type the email of the person and a long random temporary password. Use at least 15 characters, the rule of the app, ideally made by a password manager
* Tick "Auto Confirm User", so the account needs no confirmation email
* Create the user and repeat for each person
* These accounts have no stored privacy consent. The consent gate asks each person on the first sign in, see ADR 0021

### 1.3 Hand over the temporary password

* Use a channel apart from the email, and different from the one you used to announce the account
  * In person, an end to end encrypted message, or the sharing feature of a password manager
* Never in a group chat, never in the same message as the email, never in an issue, a PR or the repository
* Ask the person to delete the message after reading it

### 1.4 Change the password in My account

* Each person signs in, opens the account menu, My account, Security, and replaces the temporary password with their own (at least 15 characters)
* Ask them to keep it in a password manager
* Check with each person that the temporary password no longer works

### 1.5 Check that sign up is closed

* In a private window open `/en/signup`, type a real new email you do not use and a 10 character password, tick the consent and submit
* It must say "Sign up is by invitation only. If you have one, sign in with your account"
  * No email must arrive and no new user must appear in Authentication, Users
* Repeat with the email of an account that does exist. It must show exactly the same message

### 1.6 Remove the localhost addresses

* Supabase, Authentication, URL Configuration, Redirect URLs
* Once the pilot runs in production, remove `http://localhost:3000/**`. Keep only the production address with `/**`. The Site URL is the production one
* Consequences:
  * Local development can no longer use the email links of that project. Use another project for that, see [setup.md](setup.md)
  * Preview deployments are not in the list, so their email links fall back to the Site URL, that is production
* Preview deployments point to the gym-QAE project and never to the pilot database

### 1.7 Checklist for the five accounts

* [ ] "Allow new users to sign up" off and saved
* [ ] "Allow anonymous sign-ins" off and no OAuth provider enabled
* [ ] Person 1: account created with Auto Confirm, temporary password handed over, password changed in My account, the temporary one no longer works
* [ ] Person 2: same
* [ ] Person 3: same
* [ ] Person 4: same
* [ ] Person 5: same
* [ ] A real new sign up from `/en/signup` is refused with the invitation message
* [ ] A sign up with the real email of an existing account gives the same message
* [ ] Redirect URLs without `localhost`, and Preview points to gym-QAE
* [ ] No real email, password or key was left in the repository, an issue or a PR

## Part 2. Recovery email

* Supabase uses a custom SMTP through Brevo for its emails
* The default Supabase email service only sends to the addresses of the project team members and has a very low hourly limit
  * Without a custom SMTP, pilot people who are not on the team would receive neither the "forgot password" email nor the confirmation link of an email change
  * The change would then never complete and nobody would notice
* Do not add pilot people as Supabase team members to make email reach them. It would give them access to the dashboard
* Setup of the SMTP, in Supabase, Authentication, Emails, SMTP Settings
  * With one verified single sender at Brevo, emails sent in the name of an address at a free provider (Gmail, Outlook) can land in spam or be rejected
  * The cause is that there is no own domain with SPF, DKIM and DMARC
  * That is acceptable for five people and not for opening to the public
* Test with a pilot person who is not on the team: forgot password, and an email change
* Brevo tracks the clicks on the links of its emails and the free account cannot turn that off
  * Anonymous tracking is on since 2026-12-06 (Brevo, Settings, Transactional emails, Tracking). The click log shows the recipient as anonymized
  * The link still goes through a Brevo tracking domain before it reaches the app
* Delivery can be slow. Ask people to request the email once, wait, and open the link right away in the same browser
  * The link expires after a short time. How long is not recorded here: check the email OTP expiration in the Supabase email settings
* When an own domain exists, set up the SMTP with that domain and test again. This is the custom sender part of issue 45
* If a person forgets the password and email does not arrive
  * The owner can set a new temporary password with the Supabase Admin API from a local script that is never committed
  * Never delete and recreate an account. It destroys all its data

## Part 3. CAPTCHA

### Mandatory order

* Before step 1, the privacy notice must name Cloudflare and show its new version in production, see ADR 0012
* Do not enable the CAPTCHA in Supabase before the public site key is deployed in Vercel
* If Supabase requires the CAPTCHA and the app does not send the token yet, every call that signs in fails
  * That means sign in, sign up, forgot password and the check of the current password in My account
  * In My account those are change password, change email, export and delete
* Steps 1 to 5 come first and step 6 comes last

### Steps

* Step 1: Cloudflare, Turnstile, Add widget for production
  * Give it a name, add only the Vercel production hostname (no `localhost`) and pick the Managed mode
  * Copy the Site Key and the Secret Key. Both are real values: do not paste them in the repository, an issue or a chat
* Step 1 bis: for local development create a separate widget with `localhost`, or use the Cloudflare test keys for development and gym-QAE only
  * Never put a Cloudflare test secret key (the ones starting with `1x`, `2x` or `3x`) in the pilot Supabase project. The CAPTCHA would always pass and protect nothing
* Step 2: Vercel, project, Settings, Environment Variables
  * Create `NEXT_PUBLIC_TURNSTILE_SITE_KEY` with the Site Key, for Production only. Preview must not have it
  * The Site Key is public by design. The Secret Key does not go in Vercel
* Step 3: Deploy again (Redeploy without cache). A `NEXT_PUBLIC_` variable is read at build time, so an earlier deployment does not have it
* Step 4: Check the production site
  * `/en/login` and `/en/forgot-password` show the security check, and sign in still works
  * At 320 px wide the widget does not overflow the screen. The app picks the compact size when there is little room
  * With Supabase still without CAPTCHA the app already sends the token and Supabase ignores it
* Step 5: Check the content policy report (`/api/csp-report`, in the Vercel logs) after using the widget. There must be no new violations
  * In the same check, look at the cookies and storage of `challenges.cloudflare.com` in the browser, and note them for the legal review of the notice. Keep pre-clearance off
  * The widget may set inline styles, and the style policy only allows those with a nonce
  * This is required before setting `CSP_ENFORCE=true` (ADR 0008). With blocking on, a violation would break the widget
* Step 6: Only then, in Supabase, Authentication, Attack Protection, Enable CAPTCHA protection
  * Choose Turnstile, paste the Secret Key of the production widget and save
* Step 7: Test sign in, forgot password, and in My account change the password, which uses the current password

### If something fails

* Turn off "Enable CAPTCHA protection" in Supabase. Everything works again at once, even if the site still shows the check
* If the check does not load (content blocker, network), the app says so and offers a retry
* If Supabase requires the CAPTCHA and the site has no key, the app answers "the service is not available right now"
* To remove the check from the app, delete the variable in Vercel and deploy again, and only after turning the CAPTCHA off in Supabase
* If the CAPTCHA is removed for good, change the privacy notice back with a new version

### CAPTCHA checklist

* [ ] The privacy notice that names Cloudflare is in production with its new version
* [ ] Production widget created in Cloudflare with the production hostname only, no `localhost`
* [ ] No Cloudflare test secret key in the pilot Supabase project
* [ ] `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in Vercel for Production only
* [ ] New deployment done and the check shows on sign in, sign up and forgot password
* [ ] Checked at 320 px wide
* [ ] Content policy report reviewed with no new violations
* [ ] Secret Key pasted in Supabase only after all of the above
* [ ] Sign in tested, password recovery tested, password change in My account tested
* [ ] The Secret Key is not in the repository and not in Vercel

## Recognise a fake email

* Text for pilot people. The owner fills in the placeholders before sending it: `<sender-name>` and `<app-domain>`
* How to tell a real email from a fake one
  * You only get these emails after you asked for them, for example "forgot password". If you did not ask, do not use the link
  * The sender name `<sender-name>` alone proves nothing, because anyone can write a name
  * A real email never asks you to type your password in the email or to send it by reply or by message. You only type your password on the app page
  * The page that opens is on `<app-domain>`. If it is another address, close it
* If you are in doubt
  * Do not click the link and do not answer the email
  * Write to the owner through the usual channel. Tell us what it said or send a screenshot
  * If you already typed your password in a page that looked wrong, tell the owner at once and change it. If you use that password elsewhere, change it there too
* Longer review, SPF, DKIM, DMARC and link rules: [email-authentication.md](email-authentication.md)

## What stays manual

* Everything in parts 1, 2 and 3: the Supabase, Cloudflare and Vercel dashboards
* An own sending domain for the email, if wanted (issue 45, custom sender)
* Switching the content security policy to blocking (`CSP_ENFORCE=true`) is a separate decision, see ADR 0008
