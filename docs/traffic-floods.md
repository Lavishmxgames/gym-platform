Español: [traffic-floods.es.md](traffic-floods.es.md)

# Traffic floods

* Plan for a flood of requests that takes the service down or makes it expensive. Issue 37, item 6 of the threat list
* It covers the web on Vercel, the Supabase API and auth, the email sender and the CAPTCHA
* This is a review and a plan. It does not change infrastructure and says nothing about the live state of any dashboard
* Related: [security.md](security.md), [threat-notes.md](threat-notes.md), [auth.md](auth.md), [environments.md](environments.md)
* Related: [pilot-invitations.md](pilot-invitations.md), [vulnerability-triage.md](vulnerability-triage.md), [runbooks.md](runbooks.md)

## Rules for reading this document

* Sources are the public docs of each provider, read on 2026-12-26
* Every number that depends on a plan is marked "check in the dashboard" or is given only as the published default
* The plan of the Vercel team and of the Brevo account is not recorded in the repository. Only the owner can read it
* Supabase is on the Free plan, see [environments.md](environments.md)
* Provider pages change. Read the page again before relying on a number

## 1. What the providers offer

### Vercel

* Automatic DDoS mitigation for layers 3, 4 and 7, on all plans. Traffic it blocks is not billed
  * Source: https://vercel.com/docs/vercel-firewall/ddos-mitigation, checked 2026-12-26
  * Requests served before the mitigation starts, and traffic it does not recognize as an attack, are billed as usage
* Attack Mode: every visitor must pass a challenge. Verified bots and our own functions pass. Free on all plans
  * It can be on for 1, 6 or 24 hours and then turns off by itself. Blocked requests do not count toward usage
  * Source: https://vercel.com/docs/vercel-firewall/attack-challenge-mode, checked 2026-12-26
* WAF custom rules, including rate limiting, on all plans
  * Published limits (check on the page): Hobby has 1 rate limit rule, Pro has 40. Counting keys: IP and JA4 digest, more on higher plans
  * Window from 10 seconds to 10 minutes. Counters are kept per region
  * Actions: log, deny, challenge or 429. A rule can start in log mode to watch before it blocks
  * Rate limiting has its own pricing, read the dialog when the first rule is created. Price: check in the dashboard
  * Source: https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting, checked 2026-12-26
* Bot Protection and AI Bots managed rulesets, on all plans, to cut bot traffic that is not an attack
  * Source: the DDoS page above
* Spend Management: budgets with notifications, a webhook or pausing production deployments
  * Published as available on Pro and Enterprise. Hobby is not listed, published, check on the page. Do not rely on it for Hobby
  * Notifications go out at 50, 75 and 100 percent of a budget. Checks run every few minutes, so a pause is not instant
  * A pause makes production answer 503 until each project is resumed by hand
  * Source: https://vercel.com/docs/spend-management, checked 2026-12-26
* Usage and error alerts: usage anomalies, error anomalies, usage increased and usage limit reached
  * On-demand usage notifications can be customized on Pro
  * Source: https://vercel.com/docs/notifications, checked 2026-12-26
* Function limits: the maximum duration is 300 seconds on Hobby, and the default is 300 seconds on Pro (published, check on the page). Concurrency scales with demand
  * Our export route sets `maxDuration = 30`. Other routes use the default of the project, check it in the dashboard
  * The region is pinned to `fra1` in `apps/web/vercel.json`
  * Source: https://vercel.com/docs/functions/limitations, checked 2026-12-26
* Included usage on Hobby, for scale: 1,000,000 CDN requests and 1,000,000 function invocations per month. Over the allowance, Hobby waits for the next period (published, check on the page)
  * Source: https://vercel.com/docs/plans/hobby, checked 2026-12-26

### Supabase

* Auth rate limits, published defaults. Check each value in the dashboard, under Authentication, Rate limits
  * Emails sent by Auth: 2 per hour with the built in sender. With custom SMTP the value can be changed
  * Per IP address: sign up, one time code, recovery, resend and user update, 30 requests per 5 minutes per endpoint, burst up to 30
  * Per IP address: password sign in and token refresh, 150 requests per 5 minutes, burst up to 30. Failed sign ins count
  * Per IP address: token verification, 30 requests per 5 minutes
  * Per user: one email per 60 seconds for sign up confirmation, recovery and magic link
  * Source: https://supabase.com/docs/guides/auth/rate-limits, checked 2026-12-26
* The limits per address use the address that calls Auth. For a call made by a server, an option exists to forward the address of the end user
  * It needs a secret API key and has to be enabled. We do not know if it is, see the owner checks
  * Source: the rate limits page above
* CAPTCHA protection for sign in, sign up and recovery, with Cloudflare Turnstile or hCaptcha
  * Source: https://supabase.com/docs/guides/auth/auth-captcha, checked 2026-12-26
* Custom SMTP is the recommended way to control email limits
  * The going to production guide mentions 30 new users per hour as a default with custom SMTP. Check the real value in the dashboard
  * Source: https://supabase.com/docs/guides/platform/going-into-prod, checked 2026-12-26
* Spend Cap exists only on the Pro plan. The Free plan has quotas and a Fair Use Policy, with service restrictions if the quota is exceeded again and again
  * Quotas that matter for a flood: egress, monthly active users, storage and Edge Function invocations
  * The Free plan notifies when a quota is exceeded. It has no budget or alert settings of its own
  * Sources: https://supabase.com/docs/guides/platform/spend-cap and https://supabase.com/docs/guides/platform/billing-faq, checked 2026-12-26
* A Free project can be paused after a period without activity, see [migrations.md](migrations.md)
* There is no published page about network level DDoS protection in the Supabase guides. Do not assume any detail beyond the rate limits above

### Cloudflare Turnstile

* Free plan: unlimited challenges, up to 20 widgets per account, 10 hostnames per widget, analytics for 7 days
  * Source: https://developers.cloudflare.com/turnstile/plans/, checked 2026-12-26
* The token is checked on the server with the Siteverify API. Supabase does that for us when the secret is set in its dashboard
  * Source: https://developers.cloudflare.com/turnstile/get-started/, checked 2026-12-26
* The widget protects forms, not the whole site. A token is single use and expires, see [pilot-invitations.md](pilot-invitations.md)

### Brevo

* Free plan: up to 300 emails per day, once the account is approved for sending
  * Source: https://www.brevo.com/pricing/, checked 2026-12-26. The plan of our account: check in the dashboard
* API limits: the endpoint that sends transactional email allows 3,600,000 requests per hour. Supabase sends through SMTP, so these are not our limit
  * Source: https://developers.brevo.com/docs/api-limits, checked 2026-12-26
* In practice the daily email quota is the limit that a flood of reset or sign up requests would reach first

## 2. Rate limits today

### What exists

* Supabase Auth per address and per user limits, listed above. The app maps a 429 to a calm "rate limited" message
* Turnstile in Production since 2026-12-01, enforced by Supabase on password sign in, sign up and recovery. See [pilot-invitations.md](pilot-invitations.md)
  * With the key unset, the app sends no token and nothing changes. With it set, a missing token is refused before Supabase is called
* Closed sign ups since 2026-11-27. A new sign up is refused by Supabase, so it sends no email
* A counter in the database, 5 password checks per 30 minutes per account, in front of every action that asks for the current password. See [auth.md](auth.md)
* Account export: 3 per hour per account, the body is read up to a limit, the size of the export is capped and the route has `maxDuration = 30`
* The reset request and the email change wait a floor of 2 seconds, which holds a function open. The CAPTCHA and the Supabase limits are what cover that cost
* Size and count caps on imports, set by the shared schemas, checked before the work grows
* The CSP report route reads at most 8 KiB and logs at most 30 lines per minute per instance

### Costly routes and their control

| Route or action | Why it costs | Control today |
| --- | --- | --- |
| Sign in, sign up, forgot password (server actions) | Calls Supabase Auth, the reset holds a function for at least 2 seconds, sign up and reset can send email | Supabase limits, Turnstile, closed sign ups, minimum response time |
| Auth callback `/auth/callback` | Exchanges a code with Supabase | Supabase token limits. Planned hardening, see owner checks |
| Account actions (password, email, erasure, sign out everywhere) | Auth calls and database work | Session, counter of 5 per 30 minutes, Turnstile |
| Account export `/app/account/export` | Large database read, up to 30 seconds | Session, password proof, 3 per hour, size cap, `maxDuration` |
| Nutrition and program import (server actions) | Parsing and several database writes | Session, byte and entry caps, check against a repeated import. Planned hardening, see owner checks |
| Other signed in writes (workout log, check in, programs, nutrition) | One database write per call | Session, row level security, input schemas. Planned hardening, see owner checks |
| Signed in pages (`/app/...`) | Server render with database reads | Session, platform DDoS mitigation. Planned hardening, see owner checks |
| CSP report `/api/csp-report` | Public POST | Body cap, log cap per minute, only known fields logged. Planned hardening, see owner checks |
| Public pages (`/`, login, signup, privacy) | Server render | Platform DDoS mitigation, caching where the framework allows it. Planned hardening, see owner checks |

### Proposed follow up issues

* They are hardening tasks, listed so the owner can decide. None is created
* Follow up 1: confirm that the per visitor limits behave as expected when calls come from our server
* Follow up 2: study a request limit for signed in writes and imports, enforced in the database like the password counter. It may need an ADR
* Follow up 3: add a Vercel WAF rate limit rule in log mode for public and sign in routes, then decide the action
* Follow up 4: a dashboard owner pass, see the owner checks, with the result noted in this document and in the security bulletin
* No rate limiter is added in this change. The controls above cover the sign in, recovery and export paths

## 3. Alerting plan

* All steps are owner steps in the dashboards. Write the date and the result in this document when done

### Vercel

* Enable web and email notifications for the usage and error alerts, under Settings, My Notifications
* On a Pro team: create a team budget with a notification, and decide if it also pauses production
  * A pause is a controlled outage. For five pilot people, decide on purpose which is worse, a surprise bill or an outage
  * Set the amount below the maximum the owner accepts to pay, because the check is not instant
* On a Hobby team: Spend Management is not confirmed there (published, check on the page)
* Attack Mode is the lever available on every plan, so on Hobby rely on it, usage notifications and the Usage page. Look at the Usage page weekly
* Review the Firewall page once after the first week, to learn what normal traffic looks like

### Supabase

* Turn on the usage and billing emails of the organization, if the dashboard offers them
* Look at the Usage page weekly for egress and monthly active users
* Watch the Auth logs for repeated 429 answers and for `over_email_send_rate_limit`
  * A person who sees "we sent a link" may have been limited, see the known limits in [auth.md](auth.md)
* Check that the email limit of Auth matches the custom SMTP setup, see the owner checks

### Brevo

* Look at the daily count of sent emails. A sudden rise means someone is using the sign up or reset forms
* If the dashboard offers an alert for the daily quota, turn it on

### What counts as unusual

* No baseline is recorded. After two weeks, write the normal numbers for requests, function invocations, egress and emails here
* Until then, any alert from a provider is a reason to look, not a proof of an attack

## 4. Response runbook

* Keep calm. Five pilot people, one owner. The aim is to keep health data safe and the service reachable
* A flood is not a data breach. Say so in any notice, and do not mix the two

### Step 1. Confirm

* Open the Vercel Usage and Firewall pages and the Supabase Auth logs. Note the time and what rose
* Note which route or action is hit, without copying addresses or emails into any public place

### Step 2. Reduce the cost, cheapest first

* Vercel: enable Attack Mode for 1 hour. It turns off by itself, extend it only if the flood continues
* Vercel: add a custom rule for the hit route, first in log mode, then deny or challenge. Block a single address only when it is clear
* Turnstile: documented as on in Production since 2026-12-01
  * Check in the Supabase dashboard that CAPTCHA protection is still on
  * If Turnstile itself fails, see [runbooks.md](runbooks.md) before changing it
* Sign ups: keep "Allow new users to sign up" off. If it had been turned on, turn it off again
* Email: if the daily quota or the hourly email limit is near, tell the pilot people that emails may be late

### Step 3. Protect the money

* A Pro team can pause production by budget. On Hobby, the published behavior is a wait until the next period once the allowance is used (check on the page)
* Do not turn off the database or delete anything to save cost

### Step 4. Tell the pilot people only if their use is affected

* Use the notice template in [vulnerability-triage.md](vulnerability-triage.md). Plain words, no technical detail, Spanish first, then English
* Say what happened in one sentence, that the data is not affected, and what they should do. Usually nothing
* Never write "change your password" unless it is true

### Step 5. After it ends

* Turn Attack Mode off if it is still on, and review the custom rules you added
* Write the date, the route, the control that helped and the cost in the security bulletin
* Open an issue for any gap. If a real decision is taken, write an ADR
* If the flood hides a real report of a vulnerability, follow [vulnerability-triage.md](vulnerability-triage.md)

## Owner checks

* They are facts that only the owner can read in the dashboards. Nothing here claims their state
* [ ] Vercel: which plan the team is on, and which of the features above it has. Check in the dashboard
* [ ] Vercel: Spend Management available and a budget set, or a note that it is not available
* [ ] Vercel: usage and error alerts on, web and email
* [ ] Vercel: function maximum duration and memory of the project. Check in the dashboard
* [ ] Vercel: Firewall page, any custom rule, Bot Protection state, and the price of rate limiting
* [ ] Supabase: Authentication, Rate limits. Write each value next to the default in this document
* [ ] Supabase: custom SMTP active, and the email limit and minimum interval that apply to it
* [ ] Supabase: CAPTCHA protection on, with the Turnstile secret. See [pilot-invitations.md](pilot-invitations.md)
* [ ] Supabase: whether forwarding of the end user address is enabled
* [ ] Supabase: usage and quota emails received, and the current usage against the Free quotas
* [ ] Brevo: plan and daily sending limit of the account
* [ ] Cloudflare: Turnstile widget hostnames limited to the production domain
