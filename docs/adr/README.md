# Architecture Decision Records

Español: [README.es.md](README.es.md)

## Rules

* One file per decision, numbered, never deleted
* Copy `0000-template.md` to start a new one
* Status values: `proposed`, `accepted`, `superseded by ADR NNNN`
* A new ADR starts as `proposed`. When its PR merges, change the status to `accepted` with the merge date
* An ADR that is replaced stays in place. Change its status to `superseded by ADR NNNN` and add a `Superseded by` line. The new ADR adds a `Supersedes` line
* A decision that changes only a part is not superseded. Add `Amended by` to the old ADR and `Amends` to the new one
* An ADR that changes one of its own decisions with an addendum in the same file, such as ADR 0029, stays `accepted`, gets an `Amended by` line that names the addendum and is not superseded
* Open human checks, such as a review of the copy, go in the status line while they are open. Today they are noted in ADR 0010, 0011, 0012, 0013, 0019, 0020 and 0029
* The English file `NNNN-name.md` is the source. The Spanish file `NNNN-name.es.md` has only the status, a short summary and the decision
* Each file has one link line to its counterpart, right below the title
* Style follows `CONTRIBUTING.md`

## Index

| No. | Title | Status | English | Español |
|---|---|---|---|---|
| 0001 | Monorepo instead of two repositories | accepted | [EN](0001-monorepo.md) | [ES](0001-monorepo.es.md) |
| 0002 | Web first, mobile later | accepted | [EN](0002-web-first-mobile-later.md) | [ES](0002-web-first-mobile-later.es.md) |
| 0003 | Pin next-intl to 4.4.x | superseded by 0033 | [EN](0003-pin-next-intl-4-4.md) | [ES](0003-pin-next-intl-4-4.es.md) |
| 0004 | Supabase as database provider | accepted | [EN](0004-supabase-as-database-provider.md) | [ES](0004-supabase-as-database-provider.es.md) |
| 0005 | Drizzle as ORM | accepted | [EN](0005-drizzle-as-orm.md) | [ES](0005-drizzle-as-orm.es.md) |
| 0006 | Supabase Auth and role model | accepted | [EN](0006-supabase-auth-and-role-model.md) | [ES](0006-supabase-auth-and-role-model.es.md) |
| 0007 | Data access on behalf of a person goes through supabase-js | accepted | [EN](0007-data-access-through-supabase-js.md) | [ES](0007-data-access-through-supabase-js.es.md) |
| 0008 | Content Security Policy with a nonce per request | accepted | [EN](0008-content-security-policy-with-nonces.md) | [ES](0008-content-security-policy-with-nonces.es.md) |
| 0009 | What the training scope covers and the limits kept in the database | accepted | [EN](0009-training-scope-and-database-limits.md) | [ES](0009-training-scope-and-database-limits.es.md) |
| 0010 | Daily check-ins are readable only by their owner | accepted | [EN](0010-daily-check-in-access.md) | [ES](0010-daily-check-in-access.es.md) |
| 0011 | Account export and erasure without a service key | accepted | [EN](0011-account-export-and-erasure-without-a-service-key.md) | [ES](0011-account-export-and-erasure-without-a-service-key.es.md) |
| 0012 | Privacy consent stored with the profile at sign up | accepted | [EN](0012-privacy-consent-at-sign-up.md) | [ES](0012-privacy-consent-at-sign-up.es.md) |
| 0013 | Digestive tolerance in the check-in, weekly weight in body metrics and a day window in the database | accepted | [EN](0013-checkin-digestive-tolerance-weight-and-day-window.md) | [ES](0013-checkin-digestive-tolerance-weight-and-day-window.es.md) |
| 0014 | Design direction Stone and royal blue | accepted | [EN](0014-design-direction-stone-and-royal-blue.md) | [ES](0014-design-direction-stone-and-royal-blue.es.md) |
| 0015 | One active program per person, enforced by the database | accepted | [EN](0015-one-active-program-per-person.md) | [ES](0015-one-active-program-per-person.es.md) |
| 0016 | Canonical JSON format to import a routine, saved as a draft after a preview | accepted | [EN](0016-canonical-routine-import-format.md) | [ES](0016-canonical-routine-import-format.es.md) |
| 0017 | Preference to hide the weight, and free text in the finished workout copy | accepted | [EN](0017-hide-weight-preference-and-finished-workout-text.md) | [ES](0017-hide-weight-preference-and-finished-workout-text.es.md) |
| 0018 | Markdown format to import a routine, read into the same canonical model | accepted | [EN](0018-markdown-routine-format.md) | [ES](0018-markdown-routine-format.es.md) |
| 0019 | Avatar menu in the top bar and one My account page | accepted | [EN](0019-account-menu-and-one-account-page.md) | [ES](0019-account-menu-and-one-account-page.es.md) |
| 0020 | Invite only pilot and optional Cloudflare Turnstile CAPTCHA | accepted | [EN](0020-invite-only-pilot-and-optional-turnstile-captcha.md) | [ES](0020-invite-only-pilot-and-optional-turnstile-captcha.es.md) |
| 0021 | Privacy consent gate for accounts without a consent | accepted | [EN](0021-privacy-consent-gate-for-accounts-without-consent.md) | [ES](0021-privacy-consent-gate-for-accounts-without-consent.es.md) |
| 0022 | Groups of exercises done back to back (supersets) | accepted | [EN](0022-exercise-groups-supersets.md) | [ES](0022-exercise-groups-supersets.es.md) |
| 0023 | Atomic delete and merge of an own exercise | accepted | [EN](0023-atomic-delete-and-merge-of-own-exercises.md) | [ES](0023-atomic-delete-and-merge-of-own-exercises.es.md) |
| 0024 | Finished workouts are read only in the database, and the copy keeps the rest | accepted | [EN](0024-finished-workouts-read-only-in-the-database.md) | [ES](0024-finished-workouts-read-only-in-the-database.es.md) |
| 0025 | Profile time zones are validated in the database, and the check-in window uses one function | accepted | [EN](0025-profile-time-zones-and-check-in-window-in-the-database.md) | [ES](0025-profile-time-zones-and-check-in-window-in-the-database.es.md) |
| 0026 | Bar selector, total on the bar or plates only | accepted | [EN](0026-bar-selector-total-or-plates-only.md) | [ES](0026-bar-selector-total-or-plates-only.es.md) |
| 0027 | End to end tests against the shared QAE project, local runs only | accepted | [EN](0027-e2e-tests-against-shared-qae-local-only.md) | [ES](0027-e2e-tests-against-shared-qae-local-only.es.md) |
| 0028 | Default measure and load rule per exercise | accepted | [EN](0028-exercise-default-measure-and-load-rule.md) | [ES](0028-exercise-default-measure-and-load-rule.es.md) |
| 0029 | Nutrition safety and language rules | accepted | [EN](0029-nutrition-safety-and-language-rules.md) | [ES](0029-nutrition-safety-and-language-rules.es.md) |
| 0030 | Nutrition data shape, units and import format | accepted | [EN](0030-nutrition-data-shape.md) | [ES](0030-nutrition-data-shape.es.md) |
| 0031 | Local encrypted pg_dump backups instead of the Supabase Pro plan | accepted | [EN](0031-local-encrypted-backups-instead-of-pro-plan.md) | [ES](0031-local-encrypted-backups-instead-of-pro-plan.es.md) |
| 0032 | Sign out on all devices, local sign out by default | accepted | [EN](0032-sign-out-on-all-devices.md) | [ES](0032-sign-out-on-all-devices.es.md) |
| 0033 | Dependency policy | accepted | [EN](0033-dependency-policy.md) | [ES](0033-dependency-policy.es.md) |
| 0034 | A program may start further back while today is still inside it | accepted | [EN](0034-program-start-window-follows-weeks.md) | [ES](0034-program-start-window-follows-weeks.es.md) |
| 0035 | A past session is logged with its date, limited by the database | accepted | [EN](0035-log-a-past-session-with-its-date.md) | [ES](0035-log-a-past-session-with-its-date.es.md) |
| 0036 | Program status and dates change only through functions | accepted | [EN](0036-program-status-only-through-functions.md) | [ES](0036-program-status-only-through-functions.es.md) |
| 0037 | Optional cycle tracking with owner only data and coach grants per field | accepted | [EN](0037-cycle-tracking.md) | [ES](0037-cycle-tracking.es.md) |
| 0038 | Phases, batches and lanes | accepted | [EN](0038-phases-batches-and-lanes.md) | [ES](0038-phases-batches-and-lanes.es.md) |
| 0039 | Storage buckets are private by default | accepted | [EN](0039-storage-buckets-private-by-default.md) | [ES](0039-storage-buckets-private-by-default.es.md) |
| 0040 | New device notice, proposal and why it is not built yet | accepted | [EN](0040-new-device-notice.md) | [ES](0040-new-device-notice.es.md) |
| 0041 | TOTP second factor for coach and admin, required for the two roles and optional for athletes | accepted | [EN](0041-totp-second-factor-for-coach-and-admin.md) | [ES](0041-totp-second-factor-for-coach-and-admin.es.md) |
| 0042 | Erasure log for restores, what we keep after an erasure | proposed | [EN](0042-erasure-log-for-restores.md) | [ES](0042-erasure-log-for-restores.es.md) |
| 0043 | Rules for AI features and for untrusted text | proposed | [EN](0043-rules-for-ai-features-and-untrusted-text.md) | [ES](0043-rules-for-ai-features-and-untrusted-text.es.md) |
| 0044 | Attempt limits per account and per address before sign in | proposed | [EN](0044-attempt-limits-before-sign-in.md) | [ES](0044-attempt-limits-before-sign-in.es.md) |
| 0045 | Do not force row level security on the tables | accepted | [EN](0045-do-not-force-row-level-security.md) | [ES](0045-do-not-force-row-level-security.es.md) |
| 0046 | Rate limit of writes, enforced in the database | proposed | [EN](0046-write-rate-limit-in-the-database.md) | [ES](0046-write-rate-limit-in-the-database.es.md) |
| 0047 | Key rotation periods and no secret API keys in Supabase | accepted | [EN](0047-key-rotation-and-no-secret-api-keys.md) | [ES](0047-key-rotation-and-no-secret-api-keys.es.md) |
| 0048 | Vulnerability triage, target times and regression tests | accepted | [EN](0048-vulnerability-triage-and-regression-tests.md) | [ES](0048-vulnerability-triage-and-regression-tests.es.md) |
| 0049 | Verified TLS for every database connection | accepted | [EN](0049-verified-tls-for-every-connection.md) | [ES](0049-verified-tls-for-every-connection.es.md) |
| 0050 | Long aerobic sets, distance and time | accepted | [EN](0050-long-aerobic-sets.md) | [ES](0050-long-aerobic-sets.es.md) |
