# Security baseline

## Resumen

* Base de seguridad de la fase 0: cabeceras, secretos, dependencias y un plan para politicas por fila y limites de uso
* Los datos de salud son sensibles, la privacidad se aplica desde el piloto

## In place

* Security headers on every route: nosniff, frame deny, referrer policy, permissions policy, HSTS
* `X-Powered-By` header removed
* `.env.example` documents variables, real values are never committed and `.env*` is ignored
* Secret scanning with gitleaks on every pull request, push to main and weekly
* Dependency audit at high severity on every pull request, push to main and weekly
* Dependabot for npm and GitHub Actions
* pnpm denies dependency install scripts by default
* pnpm ignores package versions published in the last 24 hours
* GitHub Actions are pinned to full commit SHAs, workflows use least privilege tokens
* Commits and PRs are checked by the Policy workflow
* Daily security review logged in Notion, see the page "Boletin de ciberseguridad"

## Not available on the current plan

* GitHub native secret scanning and push protection need a paid plan for private repositories, gitleaks covers the gap
* Branch protection needs a paid plan for private repositories, reviews and CI are followed by convention

## Planned

* Content Security Policy with nonces, tracked as its own issue because it needs care with Next.js scripts
* Row level security on every table with personal data, written with the first migration (see ADR 0006 and the data model)
* Policy tests for owner, coach with and without consent, and admin
* Rate limiting on authentication and write endpoints when the API exists
* Account export and deletion
* Consent screen before sharing data with a coach
* First migration revokes default grants from `anon` and `authenticated`, enables RLS on every table and adds an event trigger that blocks tables without RLS
* Policy tests that try to read data of another person
* Supabase Security Advisor run before every deploy
* Incident response and breach notification plan, health apps can fall under the FTC Health Breach Notification Rule

## Rules for contributors

* Never log health data or tokens
* The service role key is server only and never has the `NEXT_PUBLIC_` prefix
* Every new table with personal data ships with row level security and a policy test in the same PR
* Validate every input with zod, schemas live in `packages/shared`
* Report a vulnerability privately to the repository owner, do not open a public issue
