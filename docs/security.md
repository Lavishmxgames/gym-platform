# Security baseline

## Resumen

* Base de seguridad de la fase 0: cabeceras, secretos, dependencias y un plan para politicas por fila y limites de uso
* Los datos de salud son sensibles, la privacidad se aplica desde el piloto
* Aviso de privacidad publico (Mexico y Union Europea) y consentimiento explicito al registrarse, guardado en la base de datos, ver ADR 0012

## In place

* Security headers on every route: nosniff, frame deny, referrer policy, permissions policy, HSTS
* `X-Powered-By` header removed
* Content Security Policy with a nonce per request, report only until `CSP_ENFORCE=true`, see ADR 0008
* Invite only pilot and optional Cloudflare Turnstile CAPTCHA, ADR 0020 and `docs/pilot-invitations.md`: a closed sign up gets a calm answer that is the same for any email, the widget and the token exist only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set, and the CSP names `https://challenges.cloudflare.com` only then, in `frame-src` and `connect-src`. Turning CAPTCHA on in Supabase before the site key is deployed breaks every sign in, the order is in capitals in that document
* Account export and erasure without a service key, as database functions that act for `auth.uid()`: three exports per hour, current password and a password sign in of the last 60 seconds checked by the database, no erasure of the last admin, an append only audit log of role changes, see ADR 0011 and `docs/account-export-erasure.md`
* Privacy notice and explicit consent: a public page in es and en with a Mexico section (LFPDPPP) and a European Union section (RGPD), and a required checkbox at sign up. The consent date (database clock) and the notice version are stored in `profiles` by the sign up trigger, no column grant to the API, see ADR 0012. The notice is not legal advice and waits for a human review, its unknown facts are markers from `packages/shared/src/privacy.ts`, `PRIVACY_NOTICE_FINAL=1` makes the tests fail while one is left
* Daily check-ins (sleep, effort, discomfort) are owner only in the database, no coach scope, see ADR 0010 and `docs/check-in.md`. The day of a check-in is limited in the database (today and 14 days back in the time zone of the profile, which is validated in the database), see ADR 0013 and ADR 0025
* Nutrition (schema built in migrations 0038 and 0039, no screen yet; the menu tables and `create_meal_plan` are owner only too) is off by default, single owner in the database, with no coach or admin access in phase 2. The old policies that let a coach with the `nutrition` scope read the food log and write targets were dropped and created again owner only by migration 0038, which also strips the `nutrition` scope from every coach link and refuses it with a CHECK, and the preference flags live in an owner only table and not in `profiles`, see ADR 0029, ADR 0030 and `docs/nutrition.md`
* Exercise history and progress charts read performed sets with plain selects through row level security, no view and no function, see `docs/exercise-history.md`
* Size limits on every free text and json column, and a cap on pending coach requests, enforced in the database, see ADR 0009
* Installable app with a manifest and no service worker, nothing with health data is stored on the device outside the browser session, see `docs/pwa.md`
* `.env.example` documents variables, real values are never committed and `.env*` is ignored
* Secret scanning with gitleaks on every pull request, push to main and weekly
* Dependency audit at high severity on every pull request, push to main and weekly
* Dependabot for npm and GitHub Actions
* pnpm denies dependency install scripts by default
* pnpm ignores package versions published in the last 24 hours
* GitHub Actions are pinned to full commit SHAs, workflows use least privilege tokens
* Commits and PRs are checked by the Policy workflow
* Daily security review logged in Notion, see the page "Boletin de ciberseguridad"
* No CI credential for gym-QAE exists on purpose: the database connection string is an administrator credential and is not given to GitHub. The end to end suite is local only, with the marker `e2e_synthetic` on its accounts, see ADR 0027 and `docs/e2e.md`

## Paths with a dot

Issue: [#94](https://github.com/Lavishmxgames/gimnasio-rutina-alimentacion/issues/94)

### Resumen

* El proxy ya no se salta toda ruta con un punto, solo los archivos publicos conocidos, y las rutas privadas como `/es/app/log/x.y` siempre pasan por el proxy
* `next.config.mjs` aplica `no-store` y las cabeceras de seguridad aunque el proxy no corra

### Details

* Before, the proxy skipped every path with a dot, so `/es/app/log/x.y` would have rendered without a CSP nonce, without a session refresh and without the `no-store` of the Supabase helper
* Now the matcher only skips the known public files: `/manifest.webmanifest`, `/{es|en}/manifest.webmanifest`, `/icons/*.png`, `/favicon.ico` and `/robots.txt`, plus `api`, `auth`, `trpc`, `_next` and `_vercel`. Any other path with a dot goes through the proxy
* The `/_next/data/<id>/...json` and `.rsc` forms of private paths are also proxied: Next.js extends the matcher by itself so that the data requests of the matched pages go through the proxy, despite the `_next` skip. Checked on a built server (see the PR)
* The locales in the matcher are literal because Next.js reads `config` statically. A test checks that they match `routing.locales`. A new static file in `public/` must be added to the matcher and to its test
* Defense in depth, independent of the proxy: `next.config.mjs` sends the security headers on every path and `Cache-Control: private, no-cache, no-store` on `/{es|en}/app/**`. Public files never get it. A test builds the expected rule from `routing.locales`. Confirm the behaviour of these headers on dynamic pages and 404s with `curl -I` on each preview
* Every dynamic route validates its id before reading anything: `log/[id]`, `programs/[id]` and `progress/[exerciseId]` use `z.uuid()` and `notFound()`, `[locale]` is checked with `hasLocale` in the layout. A test scans all `[param]` folders and fails when a new one does not validate, and a test checks that a dotted id gives 404 without opening the database while a valid uuid does open it
* Authorization never depends on the proxy: pages ask for the user and the database enforces row level security

### Vercel y el ultimo segmento con punto (issue #101)

* Resumen: el 6 de noviembre de 2026, justo despues de mezclar el PR 99, `/es/app/log/x.y` respondio en Vercel sin CSP ni cookie de idioma, es decir, sin pasar por el proxy. El 8 de noviembre de 2026 ya no se reproduce: en el sitio publicado esa ruta, `/es/app/foo.bar` y `/es/app/log/not-a-uuid` traen `content-security-policy-report-only` con nonce y `set-cookie: NEXT_LOCALE`, igual que una ruta normal
* Causa: no confirmada. Lo mas probable es un despliegue o una cache de la plataforma que aun no se habia propagado cuando se observo. Se descarta un error del matcher: incluye esas rutas, lo verifica `src/proxy.test.ts` y en local el proxy corre para ellas
* Decision: no cambiar el proxy ni el matcher y no agregar reglas en `vercel.json`. Si vuelve a pasar, repetir la comprobacion de abajo y reabrir el issue
* Regla que no cambia: una ruta privada nueva nunca debe depender del proxy para autorizar, refrescar la sesion ni recibir el nonce. Una ruta que sirva un path con punto, como una descarga `export.json`, debe autenticarse y autorizar dentro del handler, con la base de datos aplicando row level security
* Comprobacion manual en el sitio publicado (no en previews, que tienen proteccion de Vercel): `curl -I https://<sitio>/es/app/log/x.y` y comparar con `/es/app/log/not-a-uuid`, buscando `content-security-policy-report-only` y `set-cookie: NEXT_LOCALE`

* Summary: on November 6, 2026, right after merging PR 99, `/es/app/log/x.y` answered on Vercel without CSP and without the locale cookie, so without going through the proxy. On November 8, 2026 it no longer reproduces: on the published site that path, `/es/app/foo.bar` and `/es/app/log/not-a-uuid` carry `content-security-policy-report-only` with a nonce and `set-cookie: NEXT_LOCALE`, like any normal route
* Cause: not confirmed. Most likely a deployment or platform cache that had not propagated yet when it was observed. A matcher error is ruled out: it includes those paths, `src/proxy.test.ts` checks it and locally the proxy runs for them
* Decision: change neither the proxy nor the matcher and add no rule in `vercel.json`. If it happens again, repeat the check below and reopen the issue
* Rule that does not change: a new private route must never rely on the proxy to authorize, refresh the session or receive the nonce. A route that serves a dotted path, such as an `export.json` download, must authenticate and authorize inside the handler, with the database enforcing row level security
* Manual check on the published site (not on previews, which have Vercel protection): `curl -I https://<site>/es/app/log/x.y` compared with `/es/app/log/not-a-uuid`, looking for `content-security-policy-report-only` and `set-cookie: NEXT_LOCALE`

## Row level security

* Implemented in `packages/db/drizzle/0001_rls_policies.sql` and tested against a real PostgreSQL in memory
* Tables are closed by default, every grant is explicit and by column where needed
* Deleting and merging an own exercise are the functions `public.delete_own_exercise` and `public.merge_own_exercise` (migration 0033, ADR 0023), SECURITY INVOKER with an empty `search_path`, so the policies of the caller apply. Two helpers in `app` are SECURITY DEFINER on purpose (a count that must see rows the caller cannot read, and the only update of the prescription copies), both act on `auth.uid()` only. All four are closed to anon and PUBLIC, `function-grants.test.ts` pins the definer flags
* Privacy consent gate: an account with no consent (made from the dashboard) is sent to `/app/consent` by the layout and by every private page, fail closed when the state cannot be read. It is the experience and not the authority, row level security decides access, see ADR 0021. The server actions that write refuse without a consent too (`assertConsent`), so a stale tab or a hand made POST stores nothing. The consent is recorded by `public.record_privacy_consent`, a definer function for `auth.uid()` only, where it is NULL, closed to anon
* Tests cover owners, coaches with and without consent, revocation, demoted coaches, admins, anonymous visitors, references to rows of others, forged provenance and account deletion
* An independent review of the first migration found five important issues, all fixed with a failing test first, see `packages/db/src/review-findings.test.ts`
* Validated on the real development project on 2026-11-04, including a behaviour test rolled back at the end, see `packages/db/README.md`
* The real project showed something the simulation could not: a Supabase helper function in `public` was callable by anonymous visitors, closed by migration 0002
* Function grants swept by migration 0020 (issue 97): no function in `app` or `public` is executable by `anon` or PUBLIC, `authenticated` holds an explicit grant on each one it needs, and `packages/db/src/function-grants.test.ts` fails the build when a new function is left open. The allow list in that test is empty
* One active program per person is a partial unique index of the database, and `activate_program` and `finish_program` (migration 0026, ADR 0015) run as the caller, act only on the own program and check the start date window themselves
* See `packages/db/README.md` for how access works

## Known audit findings, reviewed 2026-11-04

* `next-intl` below 4.9.2, not exploitable with our configuration, see ADR 0003
* `esbuild` through `drizzle-kit`, affects only a development server that we never run
* `minimatch` through `eslint`, development tooling only, no untrusted glob patterns
* The audit gate fails on high severity, moderate findings must be reviewed here

## Not available on the current plan

* GitHub native secret scanning and push protection need a paid plan for private repositories, gitleaks covers the gap
* Branch protection needs a paid plan for private repositories, reviews and CI are followed by convention

## Planned

* Rate limiting on authentication and write endpoints when the API exists
* Consent screen before sharing data with a coach
* Ask again for consent when the privacy notice changes in a way that matters, and keep a history of consents (ADR 0012)
* Run the Supabase Security Advisor in the dashboard and fix what it reports
* Supabase Security Advisor run before every deploy
* Incident response and breach notification plan, health apps can fall under the FTC Health Breach Notification Rule

## Rules for contributors

* Never log health data or tokens
* The secret key (the old service role key) is server only and never has the `NEXT_PUBLIC_` prefix
* Every new table with personal data ships with row level security and a policy test in the same PR
* Validate every input with zod, schemas live in `packages/shared`
* Report a vulnerability privately to the repository owner, do not open a public issue
