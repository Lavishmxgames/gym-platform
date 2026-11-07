# Security baseline

## Resumen

* Base de seguridad de la fase 0: cabeceras, secretos, dependencias y un plan para politicas por fila y limites de uso
* Los datos de salud son sensibles, la privacidad se aplica desde el piloto
* Aviso de privacidad publico (Mexico y Union Europea) y consentimiento explicito al registrarse, guardado en la base de datos, ver ADR 0012

## In place

* Security headers on every route: nosniff, frame deny, referrer policy, permissions policy, HSTS
* `X-Powered-By` header removed
* Content Security Policy with a nonce per request, report only until `CSP_ENFORCE=true`, see ADR 0008
* Account export and erasure without a service key, as database functions that act for `auth.uid()`: three exports per hour, current password and a password sign in of the last 60 seconds checked by the database, no erasure of the last admin, an append only audit log of role changes, see ADR 0011 and `docs/account-export-erasure.md`
* Privacy notice and explicit consent: a public page in es and en with a Mexico section (LFPDPPP) and a European Union section (RGPD), and a required checkbox at sign up. The consent date (database clock) and the notice version are stored in `profiles` by the sign up trigger, no column grant to the API, see ADR 0012. The notice is not legal advice and waits for a human review, its unknown facts are markers from `packages/shared/src/privacy.ts`, `PRIVACY_NOTICE_FINAL=1` makes the tests fail while one is left
* Daily check-ins (sleep, effort, discomfort) are owner only in the database, no coach scope, see ADR 0010 and `docs/check-in.md`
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

## Row level security

* Implemented in `packages/db/drizzle/0001_rls_policies.sql` and tested against a real PostgreSQL in memory
* Tables are closed by default, every grant is explicit and by column where needed
* Tests cover owners, coaches with and without consent, revocation, demoted coaches, admins, anonymous visitors, references to rows of others, forged provenance and account deletion
* An independent review of the first migration found five important issues, all fixed with a failing test first, see `packages/db/src/review-findings.test.ts`
* Validated on the real development project on 2026-11-04, including a behaviour test rolled back at the end, see `packages/db/README.md`
* The real project showed something the simulation could not: a Supabase helper function in `public` was callable by anonymous visitors, closed by migration 0002
* Function grants swept by migration 0020 (issue 97): no function in `app` or `public` is executable by `anon` or PUBLIC, `authenticated` holds an explicit grant on each one it needs, and `packages/db/src/function-grants.test.ts` fails the build when a new function is left open. The allow list in that test is empty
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
