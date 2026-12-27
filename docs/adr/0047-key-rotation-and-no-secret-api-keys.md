# ADR 0047: Key rotation periods and no secret API keys in Supabase

Español: [0047-key-rotation-and-no-secret-api-keys.es.md](0047-key-rotation-and-no-secret-api-keys.es.md)

* Status: accepted by the owner on 2026-12-27
* Date: 2026-12-27
* Issue: 32. Related: ADR 0011 (no service key)

## Context

* The inventory of keys proposed how often to rotate each one, and nothing was decided
* Supabase creates a `default` secret key and the legacy `anon` and `service_role` keys for every project. They skip row level security, except `anon`
* The app and the scripts use none of them. The web app uses the publishable key, the scripts use `DATABASE_URL`

## Options

* A. Rotate only after an exposure. Less work, but an unnoticed leak stays valid
* B. Rotate on a calendar and after any exposure. A few manual steps a year
* For the unused keys: keep them, or delete and disable them

## Decision

* Option B. Every 6 months: the database password of gym-dev and gym-QAE, and the review of who has access to Vercel
* Every 12 months: the Turnstile secret, the Brevo SMTP key, `AUTH_THROTTLE_SECRET`, the GitHub tokens and SSH keys, and the backup passphrase, keeping the old ones for old backups
* Any key is replaced at once when it is exposed
* The periods count from 2026-12-27
* gym-dev and gym-QAE have no secret API key and the legacy keys are disabled. Done by the owner on 2026-12-27, and sign in on the published app was checked after it

## Consequences

* Easier: a leaked copy of an old key stops working, and there is no unused key that skips row level security
* Harder: the owner has to remember the dates. The first ones are 2027-06-27 and 2027-12-27
* A server feature that needs a secret key creates a new one, and changes this ADR and ADR 0011
