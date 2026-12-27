# ADR 0040: New device notice, proposal and why it is not built yet

Español: [0040-new-device-notice.es.md](0040-new-device-notice.es.md)

* Status: accepted by the owner on 2026-12-26. Option B is approved. The database half is built in migration 0053 (issue 123), waiting for the owner to rehearse and apply it. The email half waits for the sender decision (issue 142)
* Date: 2026-12-26

## Context

* Issue 45 asks to tell a person when someone signs in from a new device, if it is feasible
* Supabase Auth keeps a user agent and an IP per session in `auth.sessions` and in the audit log. The data API does not expose the `auth` schema, and the app has no secret key by design (ADR 0011)
* The app sends no email of its own. Emails come from Supabase Auth through Brevo, with templates in the dashboard (docs/security.md). There is no first party sender, no template in the repository and no queue
* There is no device table. A notice needs one, to know what is new

## Options

* Option A: do nothing. No cost, a stolen session or a new sign in stays unnoticed
* Option B: a table `known_devices` with a salted hash of the user agent family, the person's id and the first date. A `security definer` function with `search_path = ''`, called by the sign in action, inserts the hash and returns whether it was new. A new one sends an email through a sender to be chosen, once per hour per person, counted in the database and not in memory (a serverless instance forgets), with no sign in link in it (a link in a security email is a phishing shape),  with no IP, no place and no health data. Needs a sender (Brevo API key as an environment variable, ADR and `.env.example`), a template in both languages and a migration with row level security and a policy test
* Option C: ask Supabase to send the notice. There is no such feature in the Auth settings today

## Decision

* Proposed: Option B, built in a separate issue, because it needs a new secret (a sender key), a migration reviewed by the owner and a template
* The salt is per person, random, and kept in a table the person cannot read, never in the same table as the hash, because a hash of a few dozen browser families is easy to reverse with the salt beside it
* The privacy notice is updated, and `known_devices` is deleted with the profile (cascade) when the account is erased
* Not stored: raw IP, exact user agent, location. A coarse hash of browser family and system only, with a per person salt, so the table cannot be read as a device list
* Rate limit: one notice per person per hour, and none for the first device
* Not decided: the sender, the wording, and whether a signed in banner in My account is enough for the five pilot people

## Consequences

* Easier: a new sign in after a stolen password is visible to the owner of the account
* Harder: a new secret, a migration, a template to review and a false positive when a browser updates
* The follow up issue holds the work. This ADR changes no code
