# ADR 0044: Attempt limits per account and per address before sign in

Español: [0044-attempt-limits-before-sign-in.es.md](0044-attempt-limits-before-sign-in.es.md)

* Status: proposed
* Date: 2026-12-26
* Issue: 49. Related: ADR 0020 (CAPTCHA, invite only), ADR 0011 (no service key), migration 0019

## Context

* Sign in and password recovery had no limit of our own. The only counter (migration 0019) needs a session, so it cannot protect the forms before sign in
* Supabase Auth limits per IP address of the caller. Every call of the app comes from the servers of the host, so those limits are shared by every person who uses the app, and nothing limits the failed sign ins of ONE account. Whether Supabase sees the real address of the person is a panel setting we cannot verify
* The CAPTCHA is verified by Supabase, not by the app. It is the real brake against bots, but it does not count failures
* The project stance is that anon runs no function (migration 0020). A counter before sign in has no session, and the app has no service key (ADR 0011), so the stance needs one documented exception
* A counter that anyone can call has two risks: locking out another person, and filling the table

## Options

* A. Do nothing, rely on Supabase limits and the CAPTCHA. No cost, but no limit per account
* B. A counter in the database called by anon, with keys that are hashes made by the server of the app with a secret. Count only failures that passed the CAPTCHA
* C. A counter in memory or a Redis store at the host. Does not hold across serverless instances and adds a new service
* D. Use the service key from the server. Breaks ADR 0011 and gives the web app a key that bypasses row level security

## Decision

* Option B. Migration 0049 adds the table `auth_throttle` (row level security, no policy, no grant) and two functions, `check_auth_throttle` (read only) and `record_auth_failure`, open to anon and authenticated. They are the only exception in `ALLOWED_OPEN` of `function-grants.test.ts`
* Keys are HMAC SHA-256 hashes made with `AUTH_THROTTLE_SECRET`. The table holds no email and no address. Someone who calls the API directly cannot make the key of another person, so cannot lock them out
* Limits, fixed windows: sign in 10 failures per account and 30 per address in 15 minutes. Recovery 5 requests per account and 15 per address in 60 minutes
* Sign in counts only a wrong password or unknown email answered by Supabase, which happens after the CAPTCHA was checked. A request that only posted a fake token counts for nothing, so a bot without a solved challenge cannot lock an account
* The answer is `rate_limited` for every email alike, the table never learns whether an account exists
* The address is read from `x-real-ip` or `x-vercel-forwarded-for`, which Vercel sets and overwrites. Without them only the limit per account applies. `x-forwarded-for` is never read. No platform or NODE_ENV switch is read (guard of issue 39)
* Fail closed: a missing or short secret in any environment, with no default value, a counter that errors or an answer of the wrong shape make sign in and recovery answer "unavailable"
* Rows are bounded: closed lists, a key of 64 hex characters, failures up to 1000, expired rows deleted on every count, and a cap of 10000 rows. At the cap the oldest rows with at most 1 count are deleted to make room. Only if the table is still full (every row has 2 or more counts, about 20000 calls with the public key in an hour) is a new key not stored
* Sign up is not limited here: it is closed for the pilot. Limits for write endpoints are issue 100

## Consequences

* Easier: a limit per account that does not depend on the shared address, and the same answer for any email
* Harder: a new secret in Vercel (Production and Preview) that must exist before the deploy, a migration to rehearse and apply before the merge, and one more exception to the anon rule
* Accepted: the check and the count are two calls, so requests at the same instant can pass together, but each needs a solved CAPTCHA. Someone with solved challenges can lock one account for 15 minutes. People behind one address share its limit. If the cap is filled with rows of 2 or more counts, new keys are not limited until rows expire. A successful sign in does not reset the counter, so nobody can clear a counter through a public function
* Rollback: roll the app back first, then drop the functions and the table (header of 0049)
