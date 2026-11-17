# ADR 0004: Supabase as database provider

Español: [0004-supabase-as-database-provider.es.md](0004-supabase-as-database-provider.es.md)

* Status: accepted, merged on 2026-11-03 (PR #21)
* Date: 2026-11-04

## Resumen

* Supabase como proveedor de PostgreSQL, autenticacion y almacenamiento de animaciones, empezando con el plan gratuito
* Neon queda como alternativa si el modelo de datos se separa de la autenticacion

## Context

* The product needs PostgreSQL, authentication with Apple and Google login for the mobile phase, row level security and file storage for exercise animations
* Pilot has five users, free tier first, migrate to paid only when usage justifies it
* Free tier figures were checked on 2026-11-04 and must be reviewed again before relying on them

## Options

* Supabase Free: 500 MB database, 50,000 monthly active users, 1 GB file storage, 5 GB bandwidth, 2 active projects, project pauses after one week of inactivity. Includes auth, storage and row level security
* Neon Free: 0.5 GB storage and 100 compute hours per project, scales to zero, database branching. No auth or storage included
* Self hosted PostgreSQL: full control, but we would operate backups, security patches and auth ourselves

## Decision

* Use Supabase Free for development and the pilot
* Keep one project for production data and one for development, the two the free plan allows
* Mitigate the inactivity pause with a scheduled lightweight query and by moving to Pro (from 25 USD per month) before opening to the public

## Consequences

* Easier: auth, storage and row level security in one place, fast start
* Harder: coupling to Supabase auth, mitigated by keeping the schema in plain SQL migrations
* Harder: the pause on inactivity affects a pilot with sporadic use
* Reverse if: costs outgrow the value, or we need features Supabase does not offer, then migrate with plain PostgreSQL dumps

## Sources

* https://supabase.com/pricing
* https://neon.com/faqs/free-plan-limits-and-quotas
