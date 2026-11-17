# ADR 0006: Supabase Auth and role model

Español: [0006-supabase-auth-and-role-model.es.md](0006-supabase-auth-and-role-model.es.md)

* Status: accepted, merged on 2026-11-03 (PR #22)
* Date: 2026-11-04

## Resumen

* Autenticacion con Supabase Auth, roles user, coach y admin guardados en la base de datos y permisos aplicados con row level security
* Un entrenador solo ve los datos que cada cliente le concede, por ambito y de forma revocable
* El rol admin no puede leer datos de salud personales

## Context

* Health data is sensitive and must be private by default
* Apple and Google sign in will be needed for the mobile phase
* Free tier first (see ADR 0004)
* A coach role is planned, with clients who consent to share data

## Options

* Supabase Auth: included in the plan, integrates with row level security through `auth.uid()`, supports email, magic link and OAuth including Apple and Google
* Auth.js: provider agnostic, but more code to maintain and no native link with row level security
* Own authentication: full control, highest security risk and effort

## Decision

* Use Supabase Auth with `@supabase/ssr` and cookie based sessions
* Store the role in `profiles.role`, never in user editable metadata. Default is `user`. Only an admin grants `coach`
* Enforce access in PostgreSQL with row level security, the application layer is a second check
* Model coach access as a `coach_clients` link with status `pending`, `accepted` or `revoked`, and with scopes: `training`, `nutrition`, `body_metrics`, `health_samples`
* The client accepts, chooses scopes and can revoke at any time. Revoking takes effect immediately

## Permission matrix

* R is read, W is write, X is no access

| Resource | user (owner) | coach with accepted link and scope | coach (other) | admin |
|---|---|---|---|---|
| Own profile | RW | RW own | X | R basic fields |
| Training programs and logs | RW | R, and W on programs they create | X | X |
| Nutrition diary and targets | RW | R with nutrition scope | X | X |
| Body metrics | RW | R with body_metrics scope | X | X |
| Health samples | RW | R with health_samples scope | X | X |
| Exercise library | R | R, propose changes | R | RW |
| Coach client link | RW as client | create request, read own | X | R |
| Roles | X | X | X | W |

## Consequences

* Easier: one place for identity and data access rules, privacy enforced in the database
* Harder: coupling to Supabase auth, limited by keeping policies in plain SQL migrations
* Harder: admin support cannot see user data, support flows need user consent or an audited break glass procedure, to be designed when needed
* Reverse if: Supabase stops fitting, then move identity to another provider and keep `auth.uid()` equivalent through a function
