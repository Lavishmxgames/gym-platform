# Security baseline

## Resumen

* Base de seguridad de la fase 0: cabeceras, secretos, dependencias y un plan para politicas por fila y limites de uso
* Los datos de salud son sensibles, la privacidad se aplica desde el piloto

## In place

* Security headers on every route: nosniff, frame deny, referrer policy, permissions policy, HSTS
* `X-Powered-By` header removed
* Content Security Policy with a nonce per request, report only until `CSP_ENFORCE=true`, see ADR 0008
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

## Row level security

* Implemented in `packages/db/drizzle/0001_rls_policies.sql` and tested against a real PostgreSQL in memory
* Tables are closed by default, every grant is explicit and by column where needed
* Tests cover owners, coaches with and without consent, revocation, demoted coaches, admins, anonymous visitors, references to rows of others, forged provenance and account deletion
* An independent review of the first migration found five important issues, all fixed with a failing test first, see `packages/db/src/review-findings.test.ts`
* Validated on the real development project on 2026-11-04, including a behaviour test rolled back at the end, see `packages/db/README.md`
* The real project showed something the simulation could not: a Supabase helper function in `public` was callable by anonymous visitors, closed by migration 0002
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
* Account export and deletion
* Consent screen before sharing data with a coach
* Run the Supabase Security Advisor in the dashboard and fix what it reports
* Supabase Security Advisor run before every deploy
* Incident response and breach notification plan, health apps can fall under the FTC Health Breach Notification Rule

## Rules for contributors

* Never log health data or tokens
* The secret key (the old service role key) is server only and never has the `NEXT_PUBLIC_` prefix
* Every new table with personal data ships with row level security and a policy test in the same PR
* Validate every input with zod, schemas live in `packages/shared`
* Report a vulnerability privately to the repository owner, do not open a public issue
