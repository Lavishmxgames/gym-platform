# ADR 0021: Privacy consent gate for accounts without a consent

Español: [0021-privacy-consent-gate-for-accounts-without-consent.es.md](0021-privacy-consent-gate-for-accounts-without-consent.es.md)

* Status: accepted, merged on 2026-11-12 (PR #180)
* Date: 2026-11-12

## Context

* Issue 176: the five pilot accounts are made from the dashboard, so the sign up trigger of migration 0023 never runs and `privacy_consent_at` is NULL. The account page only says "no consent recorded"
* Health data is a special category (ADR 0012). The consent has to be asked before the app shows or collects it
* CLAUDE.md: access is enforced in the database, never only in a middleware, a proxy or a layout
* A layout has no path, and it does not render again on a soft navigation between pages (Next.js partial rendering)

## Options

* A. A redirect in the layout, repeated in every private page, plus a definer function that records the consent. Pros: small, one cached read, nothing to change in the policies, easy to test. Cons: the redirect is UX, a client that calls the API directly is not stopped by it
* B. Enforce it in the database: every policy of a health table also requires `profiles.privacy_consent_at IS NOT NULL` for `auth.uid()`. Pros: no way around it, not even by calling the API by hand. Cons: a change to the policies of about twenty tables, a join or a helper in every read and write, a risk of locking the five people out by mistake, a slower hot path, and a larger rollback. Coaches and admins would need rules of their own (whose consent counts)
* C. Block in the proxy only. Rejected: the proxy has had bypass advisories, ADR 0007, and it cannot read the database cheaply

## Decision

* Option A now. The consent is a legal and UX requirement of the web flow, the confidentiality of the data is already enforced by RLS (ownership and coach scopes), and a person who calls the API directly can only read their own rows anyway. Option B stays open: when the pilot grows past people we know, or a coach role starts reading data of clients without the client being sure of the notice, the policies get the extra condition in a new migration and this ADR is superseded
* THE REDIRECT IS NOT AN ACCESS CONTROL. It decides what a person sees first, not what the database lets them read. Nothing in this change widens or narrows a policy
* `public.record_privacy_consent(p_version text) RETURNS boolean`, migration 0031: SECURITY DEFINER, `SET search_path = ''`, `auth.uid()` only, no id and no timestamp parameter, `UPDATE ... WHERE id = auth.uid() AND privacy_consent_at IS NULL` that sets both columns at once with `clock_timestamp()`. The version has the same check as the sign up trigger (YYYY-MM-DD, a real date, not later than tomorrow). Not signed in: 42501. Bad version: 22023. No profile: P0002. It returns true when it recorded and false when a consent was already there. `REVOKE ALL FROM PUBLIC, anon`, `GRANT EXECUTE TO authenticated`. The column grants of 0023 stay as they are: no API role can UPDATE the two columns
* The gate runs in two places, from ONE cached read of the own profile row (`loadShellState`, selecting `display_name` and `privacy_consent_at` only, nothing about weight or health), so a person with a consent pays no extra query:
  * the layout of `/app` redirects a NULL consent to `/app/consent`. The layout learns the path from the header `x-gym-pathname`, which the proxy sets on every request and overwrites if the client sends it. Without the header the layout fails closed (the error state) instead of looping
  * every private page calls `requireConsent(locale)` right after its own session check and before its first read, because a layout does not render again on a soft navigation. A test lists the pages and fails when a new one forgets it
* Fail closed: a state that cannot be read (an outage, no profile row, a value of another type) is `unknown`. The layout shows an error state with one filled retry and a way out, a page throws and the error page of the site shows
* Excluded from the gate: the consent screen itself, sign out (a server action), the public notice (outside `/app`), the account export (a route handler) and the erase action. None of them passes through the layout. The consent screen also offers them to the person who does not accept, in a closed block
* The consent screen uses the page anatomy, the wording of the sign up checkbox (`Auth.consentLabel`), a post with the guarded submit and a server action that checks the box again, sends the `PRIVACY_NOTICE_VERSION` of the code (never a value from the form) and then opens `/app`. Nothing travels in the address
* A person who calls the RPC directly records a consent for their own account without reading the notice. Like the sign up, it is evidence of the web flow only
* The record is made by the function `public.record_privacy_consent(p_version)` (migration 0031), SECURITY DEFINER with an empty `search_path`: it acts only on `auth.uid()`, only where the consent is NULL, with the database clock and the version validated like the trigger. It never overwrites
* The consent screen has ONE mandatory checkbox (the same wording as the sign up) and a filled button
* Nothing fabricates a consent: not user metadata, not service keys, not admin routes

## Consequences

* Easier: the five accounts made from the dashboard get a recorded consent with a date and a version on first use, and it travels in the export as before
* Harder: a new private page must call `requireConsent`, the test says so. The layout depends on a header set by the proxy
* A bump of `PRIVACY_NOTICE_VERSION` does NOT ask again: the gate only looks at NULL (ADR 0012 still holds). That is the moment for a history table
* The WRITE server actions (workouts, check-in, maxes, programs, program import, exercises, profile) are gated too (issue 183). Each one starts with `assertConsent()` (actions with a state) or `requireConsentForAction()` (actions that only redirect), both in `lib/consent-gate.ts` and both reading the same cached `loadShellState`. Nothing from the form is read. Granted writes. Missing answers the fixed code `consent_required` (translated es and en, shown next to the form, no redirect, so no loop) or, for a redirecting action, opens `/app/consent`. Unknown fails closed as `unavailable` (or throws to the error page). Signed out goes to login and refuses
* The actions that stay open on purpose: sign in, sign up, reset and sign out, the consent action itself, and the account actions (export, erase, password, email). A test scans every `"use server"` file: each exported action must start with the check unless the file is in an explicit allow list with a reason, so a new action cannot forget it
* Still not a database rule: a client that talks to the API directly is stopped by row level security only. Option B stays open as described above
* The database accepts any well formed past version date for the own account (as in 0023), it cannot know which versions of the notice were published
* Rollback: roll the app back first, then `DROP FUNCTION public.record_privacy_consent(text)`. Recorded consents stay

## Addendum: the redirect of the layout looped (issue 231)

* Reproduced on a production build (`next build` and `next start`) with a synthetic Supabase on the local machine: sign in where the first profile read fails sends the person to `/app`, and the redirect of the layout then made the browser ask for `/app/consent` about 460 times in 8 seconds, with nothing drawn
* Observed: of the paths tried, only that one looped. A direct page load, a stale tab that navigates and a stale tab that sends an action did not
* The likely cause, not confirmed in the code of Next.js: the router keeps the redirect as the content of the layout, which a navigation to the consent screen does not render again
* Now the layout calls `redirect` only for a full page load (`sec-fetch-dest: document`). For any other answer it draws a component that opens `/app/consent` with a new document, with a link as a fallback, and nothing of the app
* A browser that does not send the header gets the component too (covered by a unit test, not exercised on the production build). The header only chooses how the person is moved: the layout never draws the app without the consent, and the pages and the database keep their own checks
* After the change the same path asks for the consent screen once
