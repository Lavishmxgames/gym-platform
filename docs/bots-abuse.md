Español: [bots-abuse.es.md](bots-abuse.es.md)

# Abuse by bots

* Review of issue 49, item 18 of the threat list: programs that create accounts, guess passwords or flood the forms of sign up, sign in and recovery
* Decision: [ADR 0044](adr/0044-attempt-limits-before-sign-in.md). Related: ADR 0020, issue 4 (CAPTCHA and sender), issue 100 (limits on write endpoints, done in [write-limits.md](write-limits.md))
* Reused, not repeated: [auth.md](auth.md), [passwords.md](passwords.md), [session-security.md](session-security.md), [backend-attacks.md](backend-attacks.md)
* Also: [security.md](security.md), [pilot-invitations.md](pilot-invitations.md), [traffic-floods.md](traffic-floods.md), [secrets-inventory.md](secrets-inventory.md)
* What the repository cannot show is marked "unverified". Those items are in the owner checklist

## What was reviewed

### CAPTCHA (Turnstile)

* The token is checked by Supabase Auth with the Cloudflare secret that lives in the Supabase dashboard. The app never sees the secret and does not call Cloudflare
  * The app only checks the shape of the token (`readCaptcha`, `captchaTokenSchema`) and passes it in `options.captchaToken`
  * With the site key set, a missing or malformed token stops the request before Supabase is called
* Covered flows, all tested in `auth-captcha.test.ts`: sign in, sign up, password recovery. The password proofs of My account and the export send a token too (ADR 0020)
* Single use: Cloudflare publishes that a token works once and expires. The widget asks for a new token after every answer. Unverified against the real project: see the checklist
* Hostname and action: Supabase sends only the secret and the token to Cloudflare, as far as its public documentation says. The widget has no `action` and the app does not check the hostname. The protection is that the widget of production lists the production hostname only. Unverified
* If Cloudflare is down: Supabase cannot check the token and refuses the call, so nobody signs in. The app shows "unavailable" or "check failed". It fails closed. Unverified against the real project
* If the secret is missing or the protection is off in Supabase: the token is ignored and nothing is checked. The app cannot see this setting. This is the main thing to test with the real key
  * With the site key unset in the app and the protection on in Supabase, the answer is "service not available" (ADR 0020)
  * With Supabase on and a wrong secret, calls fail closed
* The test keys of Cloudflare (`1x`, `2x`, `3x`) always pass. They must never be in the pilot project

### Limits of attempts

* Before this review nothing of our own limited sign in or recovery. Supabase limits per IP address of the caller, and every call of the app comes from the host, so those limits are shared by all people. No limit per account existed for sign in
* Now migration 0049 keeps a counter in the database (ADR 0044), see the table below
* Answers do not tell whether an account exists
  * A locked account and an unknown email both get `rate_limited`, the counter is keyed by the text of the email and never reads the users table
  * A wrong password and an unknown email both count one failure and both wait the same floor of 2 seconds (`min-latency.ts`)
  * Recovery keeps the same answer for a sent link, an unknown email and the Supabase one email per minute limit (see [auth.md](auth.md))
* The address of the person
  * Read from `x-real-ip` or `x-vercel-forwarded-for`, which Vercel sets itself and overwrites when a client sends them (published behavior, unverified in the project)
  * `x-forwarded-for` is never read, a client can add to it. Without a valid address header there is no limit per address and the limit per account still applies
  * If the app moves away from Vercel, review `clientAddress` in `apps/web/src/lib/auth-throttle.ts`: behind another proxy those headers could be forged
  * IPv6: one address is one key. A person with a whole prefix can change address. Open point
* Privacy of the counter
  * Keys are HMAC SHA-256 with `AUTH_THROTTLE_SECRET`. The table holds no email and no address, and nothing is written to the logs
  * Without the secret nobody can make the key of another person, so the public functions cannot be used to lock someone out
  * Rows are bounded and old rows are deleted on every count, see ADR 0044 and the header of migration 0049
* Fail closed: a missing secret in any environment (there is no default), a counter that errors or a wrong answer make sign in and recovery answer "unavailable"

### Invite only pilot

* Sign up is closed in the Supabase panel since 2026-11-27 ([pilot-invitations.md](pilot-invitations.md), issue 83)
* The code path: `signUpAction` reads `signup_disabled`, `otp_disabled` or the message "Signups not allowed" and answers `signup_closed`, the same for any email
* The panel setting is the only control. The repository cannot show it today, the owner checks it. Anonymous sign ins and OAuth providers must stay off, or accounts can be created anyway
* If sign up is ever opened again, the CAPTCHA and the email limits of the panel are what stands, plus a limit for sign up that does not exist yet

## Limits table

| Flow | Limit | Where it is enforced |
| --- | --- | --- |
| Sign up | Closed for the pilot. CAPTCHA token required when the site key is set | Supabase panel (setting), `signUpAction`, Supabase for the token |
| Sign in, per account | 10 wrong passwords in 15 minutes | Database, `check_auth_throttle` and `record_auth_failure` (0049) |
| Sign in, per address | 30 wrong passwords in 15 minutes, when the address is known | Database (0049) |
| Sign in, CAPTCHA | Token required when the site key is set, one use | Server action, then Supabase |
| Sign in, Supabase | Published default 150 per 5 minutes per IP, check in the panel | Supabase panel, unverified |
| Recovery, per account | 5 requests in 60 minutes | Database (0049) |
| Recovery, per address | 15 requests in 60 minutes, when the address is known | Database (0049) |
| Recovery, Supabase | One email per minute per address, 30 requests per 5 minutes per IP, email quota of the sender | Supabase panel and Brevo, unverified |
| Current password proof in My account | 5 per 30 minutes per account, signed in | Database, `begin_password_attempt` (0019) |
| Write endpoints | Per person and bucket, 10 minute windows, see [write-limits.md](write-limits.md) | Database, triggers (0050) |

* Windows are fixed, they start with the first count. A refused call changes nothing
* Only a wrong password counts for sign in, and only after Supabase checked the CAPTCHA. A request with a fake token counts for nothing
* A recovery request counts unless Supabase refused the CAPTCHA
* A successful sign in does not reset the account counter. The window is fixed and only its end clears it. A reset on success would need a function that anyone with the public key could call to clear the counter of any key they know, and a person who guesses a password right after nine wrong tries should not get a fresh set of tries

## Cleanup

* `record_auth_failure` deletes up to 200 expired rows (older than 1 hour) on every call, so no job is needed
* The table has a cap of 10000 rows. At the cap the oldest rows with at most 1 count are deleted to make room (200 per call), so a flood of one off random keys evicts itself
* Residual risk: someone with the public key who sends every random key twice (about 20000 calls in an hour) fills the table with rows of 2 counts. Then new keys are not stored until rows expire, and keys that exist keep counting. Supabase limits and the CAPTCHA still apply
* Rows have no link to a person, so an account erasure has nothing to remove here

## Tests

* `packages/db/src/auth-throttle.test.ts`: limits, independence of other people, same behavior for unknown keys, closed lists, no direct table access, cap of rows, hostile text
* `apps/web/src/lib/auth-throttle.test.ts`: secret rules, trusted address, hash keys without email or address, fail closed
* `apps/web/src/app/actions/auth-throttle.test.ts`: refusal before Supabase, same answer for any email, what counts, no raw email or address in calls or logs
* `apps/web/src/app/actions/auth-captcha.test.ts`: the token is required and passed in each flow
* The function grants audit lists the two functions as the only ones open to anon, with the reason

## Owner checklist

* Before the merge of the PR
  * Apply migration 0049 as the owner flow of [migrations.md](migrations.md) says: rehearsal on gym-QAE, then gym-dev
  * Set `AUTH_THROTTLE_SECRET` in Vercel for Production and Preview, at least 32 random characters. Without it sign in and recovery answer "unavailable"
  * Set it in `apps/web/.env.local` too, or local sign in answers "unavailable". The end to end suite sets its own test value
  * The end to end suite on gym-QAE needs the migration too
* Turnstile with the real key
  * With the protection on, try a sign in without a token against `/auth/v1/token` and expect `captcha_failed`
  * Try the same token twice and expect the second to fail
  * In Preview and Production, confirm that `x-real-ip` and `x-vercel-forwarded-for` carry the real address of the caller and that a value sent by the client is replaced (send a request with a forged header and look at what the app sees). Until then the limit per address is unverified
  * Check the widget of production lists the production hostname only and that no test secret is in the pilot project
  * Note what happens with a wrong secret on a copy of the setting, if the dashboard allows it
* Supabase panel, Authentication
  * Attack Protection: CAPTCHA on with the Turnstile secret
  * Rate Limits: read and note the real values for sign in, sign up, recovery, email, token verification
  * Whether the Auth rate limits see the address of the person or the address of the host
  * Sign In / Providers: Allow new users to sign up off, anonymous sign ins off, no OAuth provider
  * SMTP: custom sender with its quota, and an alert before the daily Brevo quota
* Log the result in the Notion page "Boletin de ciberseguridad"

## Open points

* The panel settings above are unverified until the owner reads them
* Sign up has no limit of ours. It is closed, and a limit is needed before it opens
* IPv6 prefixes and shared addresses (a gym wifi) are not handled
* A person with solved challenges can lock one account for 15 minutes, accepted in ADR 0044
* The check and the count are two calls, so requests at the same instant can pass together. Each one needs its own solved challenge
* Limits for write endpoints: [write-limits.md](write-limits.md)
* Custom email sender and own domain: issue 4 and [email-authentication.md](email-authentication.md)
