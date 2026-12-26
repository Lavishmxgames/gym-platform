# ADR 0012: Privacy consent stored with the profile at sign up

Español: [0012-privacy-consent-at-sign-up.es.md](0012-privacy-consent-at-sign-up.es.md)

* Status: accepted, merged on 2026-11-07 (PR #108). The review of the notice by a person with legal knowledge is still open, see `docs/security.md`
* Date: 2026-11-07

## Context

* Issue 104: the pilot has five people and health data is a special category, so there must be a published notice and an explicit consent before the account exists
* The owner chose two legal frames at once: Mexico (LFPDPPP, express consent for sensitive data) and the European Union (RGPD art. 9, explicit consent, withdrawal)
* CLAUDE.md: access is enforced in the database. A consent that the person could edit with a plain update would be worth little as evidence
* The sign up call is made by the web action with the anon key. Supabase stores what is sent in `options.data` as `raw_user_meta_data` of the new row of `auth.users`, and the trigger of migration 0001 creates the profile in the same transaction

## Options

* A. Columns on `profiles`, filled by the sign up trigger from the metadata. Pros: one row, one place, the profile already travels in the export and disappears with the account, no new table or policy. Cons: one consent only, no history of later versions
* B. Append only table `privacy_consents` (person, version, date), written by a SECURITY DEFINER function. Pros: a history when the notice changes. Cons: a new table with policies, grants, export and erasure work, and a function the person could call again and again unless it is capped
* C. A SECURITY DEFINER function the web calls after sign up. Cons: sign up and consent are two steps, a failure between them leaves an account without consent, and the person could call it with any version

## Decision

* Option A. It is the smallest change that is enforced in the database, and the history can come later with a new table when the notice changes for the first time
* The trigger `app.handle_new_user` is replaced with the same signature. It accepts the consent only when `privacy_consent` is the JSON boolean `true` and `privacy_notice_version` is a string `YYYY-MM-DD` that is a real date and not in the future. The moment is `clock_timestamp()` of the database, never a value from the metadata. Anything else stores NULL in both columns and the sign up goes on, a trigger that raises would stop accounts from being created
* The two columns are checked together (both NULL or both set) and the version has a format, so even the owner of the database cannot store half a consent
* `export_my_data` needed no change: it puts the whole profile row in the document, so the two fields are in the export
* The web action refuses a sign up without the checkbox (`consent_required`) before any call, and the form is a plain post, so it works without JavaScript
* The notice page is public, needs no session, and reads only the country header `x-vercel-ip-country` to choose which section comes first. Both sections are always shown. Mexico first is the default
* Unknown facts are constants in `packages/shared/src/privacy.ts` (`PRIVACY_CONTROLLER`, `PRIVACY_CONTACT`, `PRIVACY_EMAIL_PROVIDER`) passed into the messages. A test fails in CI only when `PRIVACY_NOTICE_FINAL=1` and a marker is still there
* The backup retention sentence is a message (`Privacy.backups`) that depends on the Supabase plan: today the Free plan has no automatic backups, Pro would keep 7 days. It must be reviewed on any plan change
* The consent is stored in two nullable columns of `public.profiles`: `privacy_consent_at` (the database clock) and `privacy_notice_version` (the date of the notice version)
* The sign up asks for a mandatory checkbox, unchecked, with a link to the privacy notice. Without it the server action does not call Supabase
* Nobody can write the two consent columns through the API: they are not in the column list of UPDATE and there is no INSERT. Only the trigger `app.handle_new_user` fills them when the account is created, reading and validating the sign up metadata
* This is not legal advice. A person with legal knowledge must review the notice before the pilot

## Consequences

* Easier: the consent is proof with a date and a version, the person sees it on the account page, it is exported and erased with the rest
* Harder: a person who calls the sign up API directly, skipping the web page, ends with NULL (no consent recorded) and the database does not stop that account from existing. A person can also send any well formed past version date for their own account. The two old accounts have NULL, which the account page says
* Changing the notice in a way that matters needs a new version constant and a decision about asking again, with no mechanism yet. That is the moment for option B
* Reverse it if consent must be a condition for the database to create the account: then the trigger raises and every other way of creating accounts (invitations from the dashboard) needs the metadata

## Addendum 2026-11-30: version 2026-11-30 of the notice

* The notice names Brevo as the provider that sends the email (issue 347). It named the built in sender of Supabase
* The owner decided to raise `PRIVACY_NOTICE_VERSION` to `2026-11-30` and not to ask again
* The notice also says that the email provider records clicks on the links of its emails and may record opens. Click tracking was seen on a real email on 2026-11-30, opens were not checked
* A consent already recorded keeps its date and its old version. A consent recorded once this is deployed stores the new version
* No history table yet. No row is overwritten, and the earlier text stays in the git history. Option B stays for the day the app asks again

## Addendum: Cloudflare in the notice, before the CAPTCHA is turned on

* The notice names Cloudflare as the provider of the check against automated programs (Turnstile, ADR 0020, issue 45): what it receives, and that it also uses it on its own account to improve the check
* The facts come from the Turnstile Privacy Addendum of Cloudflare, dated 2025-06-18, read on 2026-11-30
* It is merged right before the CAPTCHA is turned on. Before the merge, `PRIVACY_NOTICE_VERSION` and `PRIVACY_NOTICE_UPDATED` are raised to a date later than the one on `main` and not later than the day of the merge, so two texts never share a version. With `2026-11-30` on `main`, the merge is on 2026-12-01 or after
* A version later than tomorrow is not recorded as a consent by the database (migration 0023), so no future date is set
* If the CAPTCHA is not turned on, or is removed, the notice is changed back with a new version
* Open for the legal review: the legal basis of the own use of Cloudflare, and whether the widget stores cookies. The cookie sentence of the notice is not changed
* Nobody is asked again, as in the version 2026-11-30
* The version was raised to `2026-12-01`, the day of the merge

## Addendum 2026-12-06: anonymous email tracking and the cookies of the check

* The Brevo free account cannot turn link tracking off. The anonymous tracking option is on and was checked with a real click: the log shows the recipient as anonymized (issue 351)
* The notice says that the click records, and the open records if any, are not linked to the email address of the person, and that a link first passes through an address of the provider
  * Opens were never seen in the logs. That the option also anonymizes opens is assumed from the Brevo option and was not seen, so the notice keeps saying that opens may be recorded
* The cookie section now says that the Cloudflare check can store cookies and one local storage entry under its own address, that some last for months, and that our site does not read them
  * Seen on 2026-12-06 in one browser: two cookies of `challenges.cloudflare.com` (one about 26 days, one about 6 months and HttpOnly) and one local storage key. Session storage was empty
  * One of them, `__cf_logged_in`, may come from the owner being signed in to Cloudflare in that browser, so the notice says "a few" and does not list names
* `PRIVACY_NOTICE_VERSION` and `PRIVACY_NOTICE_UPDATED` are raised to `2026-12-06`, the day of the merge
* Nobody is asked again, as in the earlier versions. The change does not add a purpose and does not share more data
* This closes the open point about the cookies of the widget. It replaces "the cookie sentence of the notice is not changed" of the earlier addendum
* Still open for the legal review: the legal basis of the own use of Cloudflare

## Addendum 2026-12-24: local encrypted copies and the real region (issue 22)

* The notice now says that the person in charge makes manual database copies encrypted with `gpg` (ADR 0031): what they hold, where they live, who keeps them, how often they are made, and that an erasure does not reach the copies that already exist
* There is no fixed retention period. The notice says the latest copies are kept, at least the last three, and the older ones are deleted by hand. If a period is set later, `docs/backups.md` and the notice change together
* The region was confirmed in the dashboards on 2026-12-24: Supabase `gym-dev` is in `eu-central-1` (Frankfurt) and the Vercel functions were moved from `iad1` to `fra1` (Frankfurt). The header `x-vercel-id` of production showed `fra1` on that day
* The CDN of the hosting can still answer from other countries. The region of Brevo and the safeguards of each provider are not known yet and stay open for the legal review. The notice says so
* `PRIVACY_NOTICE_VERSION` and `PRIVACY_NOTICE_UPDATED` are raised to `2026-12-24`
* Decision of the owner, 2026-12-24: nobody is asked to tick the box again. The change adds no purpose and shares no more data, it states what already happened. The owner tells the five people directly that the notice changed and what changed
* Open for the legal review: whether explicit consent for health data needs a fresh confirmation, the safeguards of each provider, and the restore then erase rule for the local copies
* The `Privacy.backups` sentence about the provider plan stays as it is

## Addendum 2026-12-26: the erasure log for restores (issue 84, ADR 0042)

* The notice says what is kept after an erasure: an opaque identifier and the date, still personal data while a copy holds the account, only to erase the account again after a restore, readable by the administrators of the service, deleted by hand after about 180 days, with an encrypted copy of the list on the offline disk. It also gives about 150 days for the backups instead of "no fixed period". It replaces the sentence "we are defining how to erase those accounts again"
* `PRIVACY_NOTICE_VERSION` and `PRIVACY_NOTICE_UPDATED` are raised to `2026-12-26`. Raising the version asks nobody again, the gate of ADR 0021 looks only for a missing consent
* This is one more thing kept after an erasure, so it is more than a clarification. The owner tells the five people directly, as on 2026-12-24, and logs only the date. A change of the notice is not a consent
* Open for the legal review (issue 21): the wording, the legal basis, the 180 day period and whether the consent must be asked again

