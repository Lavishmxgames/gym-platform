# ADR 0021: Privacy consent gate for accounts without a consent

Español: [0021-privacy-consent-gate-for-accounts-without-consent.es.md](0021-privacy-consent-gate-for-accounts-without-consent.es.md)

* Status: accepted, merged on 2026-11-12 (PR #180)
* Date: 2026-11-12

## Resumen

* Las cuentas del piloto se crean desde el panel de Supabase (Add user, Auto Confirm) y no pasan por el disparador del registro, asi que `privacy_consent_at` queda en NULL y nada pedia el consentimiento
* Una persona con sesion y sin consentimiento va a `/app/consent`: lee el aviso, marca UNA casilla obligatoria (la misma redaccion del registro) y pulsa un boton relleno
* El registro lo hace la funcion `public.record_privacy_consent(p_version)` (migracion 0031), SECURITY DEFINER con `search_path` vacio: solo actua sobre `auth.uid()`, solo donde el consentimiento es NULL, con el reloj de la base de datos y la version validada igual que el disparador. Nunca sobrescribe
* La redireccion es experiencia de usuario, NO seguridad: los datos siguen protegidos por RLS con o sin consentimiento. Se aplica en el layout de `/app` y en cada pagina privada
* Si no se puede leer el estado, falla cerrado: un estado de error con reintento, no la app
* Quien rechaza puede irse: la pantalla ofrece cerrar sesion, descargar los datos y eliminar la cuenta, y esas rutas no pasan por la puerta
* Nada fabrica un consentimiento: ni metadatos de usuario, ni claves de servicio, ni rutas de administrador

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

## Consequences

* Easier: the five accounts made from the dashboard get a recorded consent with a date and a version on first use, and it travels in the export as before
* Harder: a new private page must call `requireConsent`, the test says so. The layout depends on a header set by the proxy
* A bump of `PRIVACY_NOTICE_VERSION` does NOT ask again: the gate only looks at NULL (ADR 0012 still holds). That is the moment for a history table
* The WRITE server actions (workouts, check-in, maxes, programs, program import, exercises, profile) are gated too (issue 183). Each one starts with `assertConsent()` (actions with a state) or `requireConsentForAction()` (actions that only redirect), both in `lib/consent-gate.ts` and both reading the same cached `loadShellState`. Nothing from the form is read. Granted writes. Missing answers the fixed code `consent_required` (translated es and en, shown next to the form, no redirect, so no loop) or, for a redirecting action, opens `/app/consent`. Unknown fails closed as `unavailable` (or throws to the error page). Signed out goes to login and refuses
* The actions that stay open on purpose: sign in, sign up, reset and sign out, the consent action itself, and the account actions (export, erase, password, email). A test scans every `"use server"` file: each exported action must start with the check unless the file is in an explicit allow list with a reason, so a new action cannot forget it
* Still not a database rule: a client that talks to the API directly is stopped by row level security only. Option B stays open as described above
* The database accepts any well formed past version date for the own account (as in 0023), it cannot know which versions of the notice were published
* Rollback: roll the app back first, then `DROP FUNCTION public.record_privacy_consent(text)`. Recorded consents stay
