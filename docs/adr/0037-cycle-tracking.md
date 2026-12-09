# ADR 0037: Optional menstrual cycle tracking with owner only data and coach grants per field

Español: [0037-cycle-tracking.es.md](0037-cycle-tracking.es.md)

* Status: accepted on 2026-12-09 by the owner. The decision is accepted, the feature is not open: it stays behind the server switch `CYCLE_ENABLED`, off, until a person reviews the privacy notice (issue 384) and a health professional reviews the copy and thresholds, and the preconditions below are met. A first pass by the legal and health review agents was done on 2026-12-09 and its findings are in this text. It does not replace a lawyer or a health professional
* Date: 2026-12-09
* Related: [ADR 0006](0006-supabase-auth-and-role-model.md), [ADR 0010](0010-daily-check-in-access.md), [ADR 0011](0011-account-export-and-erasure-without-a-service-key.md), [ADR 0012](0012-privacy-consent-at-sign-up.md), [ADR 0025](0025-profile-time-zones-and-check-in-window-in-the-database.md), [ADR 0029](0029-nutrition-safety-and-language-rules.md), [ADR 0036](0036-program-status-only-through-functions.md)
* Issues: 383 (this ADR), 384 (privacy notice and legal review), 81 (coach scope for check-ins), 60 (weekly review rules), 85 (profile), 131 (progression), 45 (CAPTCHA and closed pilot, to be extended with a line about this feature)

## Context

* The owner approved an optional cycle feature for anyone who has a menstrual cycle, with no third party app and no external API
* A cycle log is health data and, for the European Union, special category data (RGPD art. 9). For Mexico it is sensitive data (LFPDPPP). In the United States the FTC has acted against period apps that shared this data, and some states have their own health data laws. The reviewer of the notice must confirm the exact list
* The pilot is five people we know. The data can still hurt them if it leaks, so the rules are the same as for a public product
* The project rules apply: access is enforced in the database (CLAUDE.md), no service key serves a person (ADR 0007), prescribed and performed data stay apart, roles are user, coach and admin
* The current coach model is `coach_clients.scopes` plus `app.coach_can(client, scope)`. A scope is all or nothing for a whole table. It cannot say "phase and energy, not dates", and row level security cannot hide columns
* ADR 0010 keeps check-ins owner only and leaves the coach scope open in issue 81. Training data is readable by a coach with the `training` scope, so any cycle context written there would leak
* The evidence for training by cycle phase is weak and mixed. Day to day symptoms are a better guide than a calculated phase. Counting days from the calendar cannot place ovulation, and apps that try it are often wrong, so we do not compute a luteal or follicular phase
* There is no analytics, no error reporting service and no AI call in the web app today. We want to keep it that way for this data

## Options

Where the data lives and how a coach reads it
* A. Add `cycle` to the `coach_scope` enum and reuse `app.coach_can`. Pros: same pattern as issue 81, one consent screen. Cons: all or nothing, the coach would read raw dates, and a new enum value needs two migrations
* B. Own tables, no coach policy on them, and a per grant table that a SECURITY DEFINER read function checks. The function returns only the fields the person granted. Pros: field level control built in the database, revocation and expiry on the next call, no raw table access for any coach. Cons: one more pattern next to `coach_scope`, a function to keep tight
* C. Put cycle columns in `daily_check_ins`. Pros: no new tables. Cons: mixes data with different consent, erasure and sharing rules, and ADR 0010 would need to change. Rejected
* D. Do not build it, or import from a third party app. Rejected: the owner wants no third party, and an import would send data out

Where the estimate is computed
* E. In TypeScript only, in `packages/shared`. Pros: pure and easy to test. Cons: the coach function needs the phase inside the database, so the rule would exist twice
* F. In one SQL function used by the owner and by the coach function. Pros: one copy of the rule, tested with the policies. Cons: SQL is harder to change than TypeScript

Suggestions for routines
* G. Store the suggestion or the cycle context in the workout, the program or `plan_revisions`. Rejected: a coach with `training` scope would read it, and it mixes prescribed and performed data
* H. Compute the suggestion on read, show it to the owner, store nothing. Chosen

## Decision

* Build the feature with options B, F and H. It is off by default and the person opts in with a consent of its own, separate from the sign up consent

### Principles

* Opt in, off by default, never inferred. No code reads `profiles.sex`, `birth_date` or any gender field to show, hide, suggest or enable the feature. The entry is a neutral line in the account page for everybody, with wording such as "Menstrual cycle tracking, optional". Nothing in the app asks a person to turn it on
* Owner only by default. Admins, coaches and the service role path have no access. A coach sees something only through a grant of the person
* Data minimization: dates and four small numbers. No free text, no photos, no location, no sexual activity, no pregnancy, no contraception, no fertility data
* Nothing leaves the database for any other service. No AI, no analytics, no email, no push, no third party. A future AI use needs a new ADR and a separate explicit consent
* The estimate is approximate and says so. Only the days of a logged period are shown as a phase, and a phase is context, never a rule
* Cycle and nutrition data are never combined. No rule, suggestion or screen reads both

### Preconditions before the feature opens to the pilot

* A new version of the privacy notice with a section of its own for this feature, and a consent of its own, separate from the sign up consent and given by an explicit action. The current notice says that consent is withdrawn by deleting the account and that it is given when the account is created. For this feature, withdrawing must be as easy as giving it and must not close the account. `disable_cycle_tracking` is that withdrawal
* The notice names the real region and the processors that hold the data (database, hosting, email, CAPTCHA), their contracts and the transfer mechanism. Today it says the region is not stated. This needs the legal reviewer
* The notice mentions the local encrypted backups of ADR 0031 and says that an erasure does not reach older copies until they expire
* A short data protection impact assessment and a written procedure for a data breach, with the 72 hour notification rule to be confirmed by the legal reviewer
* Minimum age: a declaration of being 18 or older when turning it on. In Spain a person under 14 cannot consent alone. A declaration is not proof, and the legal reviewer decides if more is needed
* A coach already sees `sex` and birth date through an accepted link. The grant screen says what a coach could infer. The legal reviewer checks that this is acceptable
* The feature stays behind the server switch `CYCLE_ENABLED`, off, until the legal and the health reviews are done by people, not only by the first pass agents

### Data model sketch

* Names follow the repo style. The migrations start at 0048 and each table has row level security enabled in the same migration
* Enums
  * `cycle_share_field`: `energy`, `pain`, `mood`. The phase and raw period dates are not shareable in v1. Adding a value later needs its own migration and review. `mood` is mental health data: it is shared only when the person adds an extra explicit tick on the grant screen, off by default, stored as `mood_confirmed_at` on the grant
  * The estimate status is a text value checked in the function, not a stored enum
* `cycle_settings`: one row per person
  * `user_id` uuid primary key, references `profiles(id)` on delete cascade
  * `enabled_at` timestamptz not null, set with `clock_timestamp()` by the opt in function, never by the client
  * `notice_version` text, format `YYYY-MM-DD` as in ADR 0012, the cycle section of the notice that was shown
  * `typical_cycle_days` smallint null, 15 to 60 (the same range the estimate uses), optional hint typed by the person
  * `show_estimate` boolean default true. A neutral switch "hide the estimate and the phase" for people on hormonal contraception, with irregular cycles or who do not want it. No reason is stored and no contraception data is asked, as the principles require
  * No row means off. Turning it off deletes the row after the revoke of every grant. The proof of consent lives in `cycle_consent_log`, not here
* `cycle_periods`: one row per period
  * `id` uuid, `user_id` uuid, `started_on` date, `ended_on` date null (open until the person closes it)
  * CHECK: `ended_on >= started_on`, at most 14 days long, `started_on` not before 2020 and not later than today in the time zone of the profile (ADR 0025 rule, enforced in the insert policy)
  * UNIQUE (`user_id`, `started_on`). No overlap per person, by an exclusion constraint on the date range or by a trigger. At most one open period per person
  * A cap of 200 rows per person, as in ADR 0009
* `cycle_day_logs`: optional symptoms
  * Primary key (`user_id`, `logged_on`) with the same day window as check-ins (today and 14 days back, ADR 0013 and 0025)
  * `energy` smallint 1 to 5 null, `pain` smallint 0 to 10 null, `mood` smallint 1 to 5 null. At least one is not null. No notes column
  * The three values are stored as the person enters them and are never combined into a score
* `cycle_consent_log`: the minimal proof that a valid consent existed, with no health data
  * `id`, `user_id`, `event` (`enabled` or `withdrawn`), `notice_version`, `occurred_at` set by `clock_timestamp()` in the functions. No dates of periods, no values, no coach
  * Written only by `enable_cycle_tracking` and `disable_cycle_tracking`. It is not deleted when the feature is turned off, because the proof must outlive the withdrawal (RGPD art. 7.1, to be confirmed by the legal reviewer). It is deleted with the account and it is part of the export. How long it is kept after that is a question for the legal reviewer
  * The same pattern as the consent history of ADR 0012
* `cycle_coach_grants`: one row per grant
  * `id`, `user_id` (the owner), `coach_id` (references the coach profile with `on delete cascade`: a coach who leaves loses every grant), `fields` `cycle_share_field[]` not empty, `mood_confirmed_at` null (required when `mood` is in `fields`), `granted_at`, `expires_on` date not null (at most 180 days ahead), `revoked_at` null
  * One active grant per (`user_id`, `coach_id`): a partial unique index where `revoked_at IS NULL`
  * The person revokes, she does not delete a row, so the history of grants stays while the feature is on. Turning the feature off or erasing the cycle data revokes and then deletes the grants, in that order, and the export taken before it includes them. Written only by the functions below
* Computed, not stored: the estimate, the phase, the day of the cycle and every suggestion
* Prescribed data (`programs`, `workout_exercises`, `nutrition_targets`) and performed data (workout logs, food logs, check-ins) get no cycle column and no foreign key to the cycle tables

### Row level security in words

* All five tables: RLS enabled, `REVOKE ALL FROM PUBLIC, anon`, `GRANT` to `authenticated` only what each table needs
* `cycle_periods` and `cycle_day_logs`: select, insert, update and delete only where `user_id = (SELECT auth.uid())`. Insert and update also need `app.cycle_enabled()`, a SECURITY DEFINER function that reads the own settings row. Reading the old rows stays possible when the feature is off, so a person can still export or erase them. No policy mentions `app.coach_can`, `app.is_coach` or `app.is_admin`. Column grants keep `user_id` and `created_at` from changing
* `cycle_settings` and `cycle_consent_log`: select for the owner. No insert, update or delete grant. Only the opt in, opt out and settings functions write them, as in ADR 0036
* `cycle_coach_grants`: select for the owner, and select of own rows for the coach limited to `id`, `fields`, `expires_on` and `revoked_at` through the read function, not through the table. No write grant for anybody. Only `grant_cycle_access` and `revoke_cycle_access` write
* A test with a coach holding every `coach_scope`, an accepted link and an active grant must read zero rows from the three raw tables by a direct select

### Functions, all in `public`, empty search path, closed to anon and PUBLIC

* `enable_cycle_tracking(p_notice_version text)`: acts for `auth.uid()`, validates the version like ADR 0012, creates the settings row
* `disable_cycle_tracking(p_erase boolean default true)`: revokes every grant, writes the `withdrawn` event, deletes the settings row and the grants, and when `p_erase` is true deletes periods and logs in the same transaction. Withdrawing consent and keeping the data has no legal basis unless the legal reviewer validates one, so the default is to delete. A person who wants to keep her logs without the estimate uses `show_estimate` instead
* `erase_my_cycle_data()`: deletes periods, logs and grants of the caller and keeps the settings row. The account erasure of ADR 0011 already cascades through `profiles`
* `my_cycle_estimate()`: returns the estimate for the caller
* `grant_cycle_access(p_coach uuid, p_fields cycle_share_field[], p_mood_confirmed boolean, p_expires_on date)`: needs an accepted `coach_clients` link with that coach, the coach must have the role `coach`, replaces an older active grant, no scope of the link is needed
* `revoke_cycle_access(p_coach uuid)`: sets `revoked_at`
* `coach_cycle_view(p_client uuid, p_from date, p_to date)`: SECURITY DEFINER, read only, see below
* The internal function `app.cycle_estimate_for(uid, on_date)` holds the algorithm. The public ones are thin wrappers. It is closed to the API roles
* Every statement inside a definer function filters by the person, as ADR 0036 requires, and the tests cover the rows of another person

### How a coach grant works

* The person opens a screen that names the coach, lists the fields as plain choices (energy, pain, and mood with its own extra tick), shows an expiry date (default 90 days, at most 180) and says what the coach will and will not see
* `coach_cycle_view` returns rows only when all of this is true at the moment of the call: the caller has the role `coach`, the link with the client is `accepted`, an active grant exists, it is not revoked and not expired. Otherwise it returns zero rows, not an error, so the call cannot tell a coach whether the client uses the feature
* The columns of a field that was not granted come back as NULL. Raw period dates are never returned
* The range is capped at 31 days and the function writes nothing
* Revoking, expiring, revoking the coach link or demoting the coach each cut access on the next call. Disabling the feature revokes every grant
* The grant does not touch `coach_clients.scopes`. A link with no scope at all can still carry a cycle grant, and a link with every scope carries none
* The person sees the list of active and past grants. Whether a coach read is logged is an open question

### Estimate algorithm and its limits

* Input: the last 7 period start dates of the person. The intervals between consecutive starts are the cycle lengths, at most 6. The filter below is applied to those 6 intervals, never before taking them
* Intervals shorter than 15 days are ignored, because they are most likely a double log. Intervals longer than 60 days are not used for the estimate but are never hidden: while one of them is among the 6 intervals, the flag `long_gap_seen` is true and the screen only says "check that your dates are complete". That message has no professional line, because a skipped log in a 28 day cycle gives about 56 to 58 days and 60 days cannot tell a missed log from a real gap. Nothing is deleted
* Long gap rule, the only trigger of the professional line about missing periods: when today is 90 days or more after the reference date, the status is `long_gap` and the screen shows the fixed professional line, not an estimate. The reference date is the last logged start, or `enabled_at` if no period was ever logged, so a person who turns the feature on after a long time without a period is also covered. The line does not depend on `show_estimate`: a person who hides the estimate still sees it, and its text covers contraception and other life stages. The threshold and these choices are for the health professional
* Precedence of statuses, written once and tested with a table: `long_gap`, `hidden`, `late`, `wide_range`, `estimated`, `not_enough_data`. `long_gap` and `hidden` return no window
* With fewer than 3 valid intervals the status is `not_enough_data`. If the person typed a typical length, the screen may say "based on the length you gave" with a window of plus or minus 3 days and the label "very approximate"
* Otherwise take the median length M and the spread, the longest minus the shortest valid interval
  * Spread up to 9 days: status `estimated`. The next period window is from `last_start + M - h` to `last_start + M + h`, with `h = max(2, ceil(spread / 2))`
  * Spread over 9 days: status `wide_range`. No central date. The window runs from `last_start + shortest` to `last_start + longest`, with the text that cycles vary too much for a reliable estimate
  * Today after the end of the window and no new period, and fewer than 90 days since the last start: status `late`. The window is not moved and the text says it is later than the estimate, with no alarm. After 90 days the `long_gap` rule above applies
* The result is always a window of days and never one date. The screen says "approximate" next to it
* Phase today: `menstrual` only inside a logged period (or the first 5 days of an open one), otherwise `unknown`. We do not compute luteal, follicular or ovulation phases, because counting days cannot place them. The word ovulation and any fertile window never appear. The phase is never shared with a coach in v1
* The thresholds (15, 60, 90, 9, 5, 3 intervals) are product decisions without a source, for the health reviewer to check. The spread (longest minus shortest) changes with one odd cycle, so the reviewer may prefer another measure. They live in one place in the function and in `packages/shared` constants
* Limits we state in the app and in the docs
  * Counting days is not a measure of hormones. The real phase can differ by several days
  * It ignores hormonal contraception, pregnancy, breastfeeding, perimenopause, PCOS, stress, illness and travel. With a pill, a hormonal IUD or an implant the bleeding pattern is not a natural cycle, and the person can hide the estimate. Teens, perimenopause, PCOS and very irregular cycles will often show `wide_range`, and the text says so kindly, with no judgement
  * The first cycles are weak, and one missed log shifts the result
  * It is not a method to avoid or plan a pregnancy, and the app says so
  * It does not diagnose. A fixed neutral line, as in ADR 0010, tells the person to talk to a health professional when pain is severe or new, or when there is no period for 90 days or more (the `long_gap` rule). Missing periods can be a sign of low energy availability or disordered eating, so this line matters, but that reason is never written on the screen, because it could blame or trigger a person, and the evidence for that syndrome is still debated. The exact text and thresholds are for the health professional

### How suggestions stay apart from the prescription

* A suggestion is a pure, tested function in `packages/shared`, built after issue 60 as its own rule set. Input: today's `energy`, `pain`, `mood` and the session kind. Output: a kind (`none`, `lighter`, `listen`) and a reason code. No model, no network
* The phase never triggers a suggestion and is not shown inside one
* The pain threshold is its own constant in `packages/shared`, `CYCLE_PAIN_LINE`, used by both the card and the professional line so they never disagree. It starts at 7 on the 0 to 10 scale and is not tied to `STRONG_DISCOMFORT_INTENSITY`, which measures effort discomfort in exercise, a different scale. "New pain" cannot be computed from our data, so the rule is a number of logged days at or above the line, for the health professional to set. Example rules to be reviewed: pain at that level or energy of 2 or less suggests "consider fewer sets or a lower effort today". It never names a load, never lowers a percentage and never skips a session
* The suggestion is computed when the session screen opens and shown to the owner only. It is never stored, and it is not written to `workout_exercises`, `workout_log_prescriptions`, `plan_revisions.input_summary` or any column a coach reads with the `training` scope
* If the person accepts, the log form is pre-filled with a lighter plan for that day in the browser. The prescription and its snapshot stay as the coach or the person wrote them. What is saved is only what was performed, as today. No field says the change came from the cycle
* When low energy repeats over several days, the app shows the neutral professional line and not another "lighter day" card. The number of days is for the health professional. The suggestion function never reads nutrition data
* A coach who holds a grant sees the granted fields through `coach_cycle_view` and decides on their own. The app never tells the coach to change the plan because of the phase
* Issue 60 weekly review: its rules must not read the cycle tables. If that is wanted later, it needs a new ADR
* Issue 131 progression: logging the cycle never counts for points, streaks or rewards

### Retention, export and deletion

* Data is kept until the person deletes it or the account is erased. There is no automatic purge in the pilot. A rolling window (for example 24 months for symptoms) is an open question
* Opt out deletes the data by default. Keeping it after withdrawing consent needs a legal basis the legal reviewer must validate. Hiding the estimate is the way to keep the logs
* The person can delete one period or one day any time
* `export_my_data()` gets a `cycle` section, with the same explicit filter by `auth.uid()` as the rest (ADR 0011). The existing test that lists every table fails if a cycle table is neither exported nor excluded on purpose. `cycle_coach_grants` is exported with the name of each coach and the fields and dates, because the person has the right to know the recipients of her data (RGPD art. 15.1.c, to be confirmed by the legal reviewer). `cycle_consent_log` is exported too
* Account erasure removes everything through the foreign keys. Local encrypted backups (ADR 0031) keep older copies until their own retention ends, and the notice must say so. A restore must never bring back data that a person erased or withdrew: the restore procedure re-runs the erasures recorded in `cycle_consent_log`, and the rehearsal checks it
* The cycle export is a file with sensitive data. The screen warns about it and the route is `no-store`, like the account export

### Keeping it out of other systems

* No analytics event, log line, error report or trace contains cycle content, dates, values or the fact that a person enabled it. A test scans server actions and routes of the feature for logging calls. Error messages carry codes only
* Pages and actions of the feature send `Cache-Control: no-store`, the service worker never caches them (see `docs/pwa.md`), and dates never travel in URLs or query strings, only in POST bodies
* No email, SMS or push about the cycle. A push or an email shows on a lock screen and passes through a provider
* The AI input builders have an allowlist of tables, and a test fails if a cycle table is added to it
* The name shown in the browser tab and the app switcher stays neutral

### What we refuse to do

* Turn it on by default, by nudge, by a dashboard card, or from a sex or gender field
* Sell, share, or send the data to any third party, for ads or for anything else
* Send it to an AI or any outside service without a separate explicit consent and a new ADR
* Give a coach or an admin raw access, or access that the person did not grant for a limited time
* Fertility, ovulation, pregnancy or contraception claims
* Automatic changes to a prescription, or a hard rule such as "no heavy lifting in the luteal phase"
* Reminders by email, SMS or push, a partner view, community features, streaks or points for logging
* Free text notes in v1, because free text is the field that leaks the most
* Import from Apple Health, Health Connect or other apps in v1
* The service role key for any of this

### Threat model

* Another signed in person: blocked by owner only policies. Tests try forged `user_id`, other ids, anonymous calls and direct table access
* A coach without a grant, or with an expired or revoked one: gets zero rows. Tests cover a link with all scopes, a revoked link, a demoted coach and a grant of another coach
* A coach with a grant who wants more: the function returns only granted fields, at most 31 days per call. Scraping is limited by a call cap per hour, in the style of `begin_export_attempt`. A coach can still remember or copy what they saw, and the consent text says so
* An admin: no policy, no function. Support lists show no cycle fact
* A stolen session or shared device: export and erase ask for a recent password sign in as ADR 0011. Reading the screen does not, which is an accepted limit. An optional "ask for the password to open this screen" is an open question
* Leaks by side channel: cycle context in training logs, plan revisions, notifications, URLs, caches, logs and analytics. Each one has a rule above and a test
* Inference by a coach from patterns in the performed data (for example lighter sessions every month): not preventable and not our data to hide. The person is told in the grant screen
* Legal process: data we hold can be requested by an authority. Minimization and real deletion are the defense. The notice must not promise that data is never disclosed. The legal reviewer decides the wording
* The operator: the owner of the database, the SQL editor, the service role and the backups can read the rows. That is the limit of the guarantee, as in the audit log of ADR 0011. We state it. Supabase hosting logs and Vercel logs must hold no cycle content, which the rule above enforces

## Consequences

* Easier: the strictest access rule there is, a field level coach grant enforced by the database, one copy of the estimate rule, no new service and no new cost on the free tiers
* Easier: a person can use the feature, hide it and erase it in one place, and the export proves what we hold
* Harder: one more access pattern next to `coach_scope`, and a definer function that must stay tight with a test for every new statement
* Harder: the estimate rule lives in SQL, so a change is a migration and a rehearsal on gym-QAE
* Harder: the legal review, the health review of the copy and the consent text come before the feature can open to the pilot, and the feature stays behind a server switch until then, like nutrition in issue 221
* Cost: about 10 to 12 small issues, two or three migrations, and tests of the policies as in the other health tables
* Reverse or change this if
  * the legal reviewer says special category data needs a measure we cannot build on the free tier, then we stop and keep the feature off
  * the pilot coaches never use the grant, then drop the coach part and keep the owner features
  * the SQL estimate is too hard to change, then move it to TypeScript and have the owner's device send only the phase to a definer function. That weakens the coach guarantee, so it needs a new ADR
  * issue 81 settles a field level pattern, then align the cycle grants with it

## Open questions

* Log each coach read (who, when and which fields, never values) and show it to the person, and export it. Both second pass reviews and the first legal pass strongly suggest it, because without it nobody can say who saw what or investigate a breach. The owner decides before the coach part is built
* Lawyer and health professional questions are collected in a comment of issue 384 (legal) and one of issue 383 (health). Main points: legal basis after withdrawal, region and processors, impact assessment, breach procedure, coach as controller or third party, age, the 90 day line with adolescents, postpartum and perimenopause, naming pregnancy in the line, disordered eating history, days of low energy before the line, whether pain needs its own tick
* See `open-questions.md` of this proposal. The main ones: phase placement in the roadmap, the minimum age, the retention window, whether the coach read is logged, the exact copy and thresholds, and who does the legal and health reviews

## Proposed texts, to be confirmed by a health professional

* Fixed note about what the feature is not
  * ES: "El seguimiento del ciclo es una ayuda para que te conozcas. No es un método para evitar ni buscar un embarazo, no calcula ovulación ni días fértiles, no diagnostica y no sustituye a una persona profesional de la salud. Las fechas son aproximadas y pueden fallar. Puedes ocultar la estimación o borrar tus datos cuando quieras."
  * EN: "Cycle tracking is a way to get to know yourself. It is not a method to avoid or plan a pregnancy, it does not work out ovulation or fertile days, it does not diagnose, and it does not replace a health professional. Dates are approximate and can be wrong. You can hide the estimate or delete your data at any time."
* Line after 90 days without a period
  * ES: "Han pasado 90 días o más desde tu último periodo registrado. Puede tener muchas causas y a veces es normal, por ejemplo con anticonceptivos o en otras etapas. Si quieres, comenta esto con una persona profesional de la salud. Revisa también que tus fechas estén completas."
  * EN: "It has been 90 days or more since your last logged period. There are many possible causes and sometimes it is normal, for example with contraception or at other life stages. If you wish, talk to a health professional about it. Please also check your dates are complete."
* Line for strong or new pain and warning signs
  * ES: "Si tienes dolor fuerte o nuevo, sangrado muy abundante, mareo, desmayo o dolor de pecho, habla con una persona profesional de la salud. Si es urgente, busca atención médica."
  * EN: "If you have strong or new pain, very heavy bleeding, dizziness, fainting or chest pain, talk to a health professional. If it feels urgent, seek medical care."
* Line for repeated low energy
  * ES: "Llevas varios días con poca energía. Puede ser un buen momento para descansar y hablar con una persona profesional de la salud si sigue así."
  * EN: "You have had low energy for several days. It may be a good time to rest and talk to a health professional if it continues."
* The thresholds that no source supports yet and a professional must validate: 90 days, 60 days, 15 days, spread of 9 days, 3 intervals minimum, 5 days of menstrual phase, 14 days maximum length of a period, pain line 7, energy 2 or less, days of low energy, 180 days of grant
