Español: [secrets-inventory.es.md](secrets-inventory.es.md)

# Secrets inventory

* Every key and environment variable, where it lives, who uses it and how it is rotated
* Names only. Real values are never written here
* Places and setup: [environments.md](environments.md). Short rotation steps: [runbooks.md](runbooks.md)
* Triage and notices: [vulnerability-triage.md](vulnerability-triage.md). Policy: [SECURITY.md](../SECURITY.md)
* Rotation periods were decided by the owner on 2026-12-27 and count from that date, see [ADR 0047](adr/0047-key-rotation-and-no-secret-api-keys.md)

## Inventory

| Name | Kind | Lives in | Used by | Rotation |
| --- | --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Vercel, `apps/web/.env.local` | Browser and server, `apps/web/src/lib/supabase/env.ts` | Only if the project changes |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public | Vercel, `apps/web/.env.local` | Browser and server. Row level security protects the data | On exposure of a related secret, or yearly |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Public | Vercel Production, `apps/web/.env.local` | Browser, `apps/web/src/lib/captcha.ts` | With the Turnstile secret |
| Turnstile secret key | Secret | Supabase dashboard only. Never in the repository, never in Vercel | Supabase Auth, to check the CAPTCHA | Every 12 months, or on exposure |
| `DATABASE_URL` | Secret | `packages/db/.env.dev.local`, `packages/db/.env.qae.local` | Migrations, backups, seed scripts. Never the web app | Every 6 months, or on exposure |
| `CONCURRENCY_DATABASE_URL`, `EXPORT_TIMING_DATABASE_URL` | Secret, connection strings with a password | Shell of the owner, throwaway or test databases only | `packages/db/scripts` | Throwaway databases, rotate or delete with them |
| Supabase service role or secret key | Secret | Not used. None exists on gym-dev or gym-QAE since 2026-12-27, and the legacy keys are disabled | Nobody | Not applicable. Delete it if one appears |
| Brevo SMTP credentials | Secret | Supabase dashboard, custom SMTP | Supabase Auth, to send emails | Every 12 months, or on exposure |
| `AUTH_THROTTLE_SECRET` | Secret, server | Vercel Production and Preview, local env file (optional) | `apps/web/src/lib/auth-throttle.ts`, keys of the attempt limits, ADR 0044 | Every 12 months, or on exposure. Rotating it only resets the counters |
| `CSP_ENFORCE` | Flag, server | Vercel, local env file | `apps/web/src/lib/csp.ts` | Not a secret, no rotation |
| `NUTRITION_ENABLED` | Flag, server | Vercel Production, local env file | `apps/web/src/lib/nutrition-switch.ts` | Not a secret, no rotation |
| `E2E_SUPABASE_URL`, `E2E_SUPABASE_PUBLISHABLE_KEY` | Public values of gym-QAE | `apps/web/.env.e2e.local` | End to end tests | With the gym-QAE key |
| `E2E_*_EMAIL`, `E2E_*_PASSWORD` | Secret, test accounts of gym-QAE | `apps/web/.env.e2e.local` | End to end tests | Rewritten by the seed script |
| `QAE_ENV_FILE`, `BACKUP_TEST_PASSPHRASE_FILE` | Paths to secret files | Shell of the owner | `packages/db/scripts` | Not applicable |
| Backup passphrase | Secret | Owner password manager | `packages/db/scripts/backup.mjs`, see [backups.md](backups.md) | Yearly, keep old ones for old backups |
| Vercel account and project access | Secret | Vercel account of the owner | Deployments | Review access every 6 months |
| GitHub account access, tokens and SSH keys | Secret | Owner account, local machines | Pushes and the `gh` CLI | Every 12 months, expire tokens |
| `GITHUB_TOKEN` of the workflows | Secret, automatic | GitHub Actions | `.github/workflows/security.yml` | Issued per run, nothing to rotate |
| `PRIVACY_NOTICE_FINAL`, `CONCURRENCY_REPETITIONS`, `EXPORT_TIMING_REPEATS`, `EXPORT_TIMING_TIMEOUT`, `CONFIRM_THROWAWAY_DB`, `E2E_PORT`, `CI`, `NODE_ENV` | Flags and settings | Shell or CI | Tests and scripts | Not secrets |
| `PATH`, `HOME`, `USERPROFILE`, `GNUPGHOME` and other system variables | System settings | The operating system | Backup scripts pass a short list to `pg_dump` and `gpg` | Not secrets |

* The code never reads a variable that is not in this table. The test `apps/web/src/secrets-exposure.test.ts` guards the browser side
* GitHub Actions has no repository secrets today beyond the automatic `GITHUB_TOKEN`
* Add a row in the same pull request that adds a variable

## What the test checks

* No `NEXT_PUBLIC_` name looks secret: it must not contain service role, secret, private, password, token or database url
* No module that a client file loads, directly or through others, reads a variable that is not public. Server actions and types are not followed, they send no code
* `packages/shared` reads no environment variable
* No file in `apps/web/src` names the service role, the secret key or `DATABASE_URL`
* A file marked `"use client"`, wherever the directive sits before the code, uses `process.env` only with a `NEXT_PUBLIC_` literal or `NODE_ENV`. Dynamic keys and destructuring fail. It does not import the server Supabase client
* A logging call never prints `process.env` values
* Limits:
  * The imports of client files and of `instrumentation-client.ts` are followed through the app. A package that reads a secret is not seen
  * The logging check is a heuristic, it only sees `console.*` calls on one statement
  * It does not check the live Vercel or Supabase panels, nor git history
* `CSP_ENFORCE` and `NUTRITION_ENABLED` are server only, but they are flags and not secrets

## Rotation and exposure response

* First, in this order: stop the access, replace the value, check the logs, then tell people if needed
* Write down what leaked, where, when it was found and when it was rotated. Log it in the bulletin, owner only
* Do not paste the value in an issue, a PR, a chat or a log while you work on it
* If a real value is found in the repository or its history, report it to the owner in private. Do not describe it in a public place

### Supabase database password and connection string

* Steps: [runbooks.md](runbooks.md), section "Rotate a leaked database password or key"
* Revoke: reset the database password in Project Settings, Database. The old string stops working at once
* Logs: Supabase Logs, Postgres and API, for the time window of the exposure. Look for connections and statements you do not recognize
* Do it for gym-dev and gym-QAE separately

### Supabase publishable (anon) key

* It is public by design, so showing it is not a leak. Row level security is the protection
* If you want to replace it, change it in Supabase, then in Vercel and local files, then redeploy. `NEXT_PUBLIC_` values are read at build time
* Check the row level security tests still pass, see [security.md](security.md)

### Supabase service role or secret key

* It is not used. If one exists or was shown anywhere, treat it as critical, because it bypasses row level security
* Revoke it first in the Supabase dashboard, API keys. Then check Supabase API logs for its use
* Assume data could be read. Follow [vulnerability-triage.md](vulnerability-triage.md) with Critical severity

### Turnstile secret

* Rotate it in the Cloudflare dashboard, then paste the new value in the Supabase dashboard, Auth, CAPTCHA
* Do the change in a quiet moment. A wrong value makes every sign in fail
* The site key is public. Change it only together with the secret, and redeploy after

### Email provider (Brevo SMTP)

* Create a new SMTP key in Brevo, put it in the Supabase dashboard custom SMTP, send a test email, then delete the old key
* Check the Brevo sending logs for emails nobody asked for. Misuse can mean phishing in our name
* Check that password reset and invitation emails still arrive

### Vercel

* Revoke tokens in the account settings, and remove access of people who should not have it
* Change the Vercel variables by hand, then redeploy so the build reads them
* Check the deployment and audit logs for changes you did not make
* Keep Preview protection on, see [environments.md](environments.md)

### GitHub tokens and SSH keys

* Revoke the token or key in the GitHub account settings. Sign in again with `gh auth login`
* Check the account security log and the repository audit for pushes, settings changes and new keys
* Check the workflows and Actions pins did not change, see [CONTRIBUTING.md](../CONTRIBUTING.md)

### Telling the pilot people

* Use the template and the target times in [vulnerability-triage.md](vulnerability-triage.md)
* Notify only when their data or use may be affected. Say "change your password" only when it is true
* A leaked database password or service role key counts as Critical until the logs show no misuse
* A leaked publishable key, flag or site key needs no notice

## Owner checks

* The repository cannot verify these and no agent can. Run them again with each rotation
* Last run: 2026-12-27, by the owner. All passed
* Vercel: only the variables of the inventory, and no secret uses a `NEXT_PUBLIC_` name
* Supabase, gym-dev and gym-QAE: no secret API key, legacy keys disabled. The Turnstile secret and the SMTP key live only in the Supabase dashboard
* Vercel Preview deployments require sign in (Standard Protection)
