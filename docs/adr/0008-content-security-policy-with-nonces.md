# ADR 0008: Content Security Policy with a nonce per request

Español: [0008-content-security-policy-with-nonces.es.md](0008-content-security-policy-with-nonces.es.md)

* Status: accepted, merged on 2026-11-04 (PR #63)
* Date: 2026-11-04
* Amended by: ADR 0020 (one exception when the CAPTCHA is on)

## Resumen

* Cada respuesta lleva una CSP con un nonce nuevo, generado en el proxy
* Arranca en modo solo reporte y se activa el bloqueo con la variable `CSP_ENFORCE=true`
* Todas las paginas se renderizan por peticion, una pagina prerenderizada no puede llevar el nonce

## Context

* Session cookies are httpOnly, but an injected script could still act as the person inside the page
* The app has no browser Supabase client, so the browser only talks to our own origin
* Next.js adds the nonce to its own scripts when the request carries a CSP header with a nonce
* A prerendered page is built once, so it cannot carry a nonce that changes on every request

## Options

* A. Nonce per request from the proxy with `strict-dynamic`: strictest, needs dynamic rendering
* B. Host allow list with `unsafe-inline`: static pages keep working, but inline scripts run, which defeats the point
* C. Hashes of inline scripts: Next.js inline scripts change between builds and pages, hard to keep

## Decision

* Choose A. The proxy creates the nonce, puts the policy on the request so Next.js tags its scripts, and on the response
* The locale layout calls `connection()` so every page is dynamic
* Report only first, so a mistake costs a log line and not a broken page. Switch with `CSP_ENFORCE=true` after the reports stay empty
* Reports go to `/api/csp-report`, which keeps only a few fields and drops query strings
* `connect-src 'self'`: a browser client for Supabase would need this policy to change, together with the cookie decision in ADR 0007
* `unsafe-eval` only in development, never in production

## Consequences

* Easier: an injected script without the nonce does not run once enforcing is on
* Harder: no static prerendering, a small cost in speed that is acceptable for the pilot
* Harder: any new third party script or image host needs an explicit change in `apps/web/src/lib/csp.ts`
* Known limit: the generated `/_not-found` page is static and has no nonce, so its scripts would be blocked when enforcing. The page still renders as HTML
* Before enforcing: `style-src` blocks `style=` attributes, so a future `style={{...}}` needs `style-src-attr` or a class. Test `upgrade-insecure-requests` on local http, and expect noise from development styles
* Routes outside the proxy matcher (`/api/*`, `/auth/callback`) send no policy, they only redirect or answer 204. Decide this again before enforcing
* The proxy deletes any policy header sent by the client, Next.js reads the nonce from either header
* `report-uri` is deprecated in favor of `report-to`, it still works in every browser, revisit later
* ADR 0020 adds one exception: with `NEXT_PUBLIC_TURNSTILE_SITE_KEY` set, `https://challenges.cloudflare.com` joins `frame-src` and `connect-src`. With the variable unset the policy is the one above
* Reverse this if the app needs prerendered public pages for speed or search, then move those pages to hashes or a separate policy
