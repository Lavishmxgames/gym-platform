# @gym/db

Database schema, migrations and access policies. PostgreSQL on Supabase, Drizzle ORM.

## Resumen

* El esquema vive en `src/schema.ts` y las migraciones SQL en `drizzle/`
* Las politicas de seguridad por fila estan en `drizzle/0001_rls_policies.sql` y se prueban con PostgreSQL real en memoria (PGlite)
* Ninguna tabla es accesible desde la API hasta que se concede de forma explicita

## Commands

* `pnpm test` runs the policy tests, no database or Docker needed
* `pnpm db:generate` creates a migration from changes in `src/schema.ts`
* `pnpm exec drizzle-kit generate --custom --name=my_change` creates an empty SQL migration for policies and functions

## Rules

* Every table with personal data ships with row level security and tests in the same pull request
* A table created without policies is closed to everyone, an event trigger enables row level security on it
* Default privileges for `anon` and `authenticated` are revoked, grant only what is needed, by column when a column must stay read only
* Roles are never taken from user editable metadata
* Policy tests must try to break access, not only check that the owner can read

## How access works

* Owner: full access to own rows
* Coach: reads a client only through an `accepted` link that includes the scope, while still having the coach role. Writes only programs they created for a client who allows training. Revoking a link or removing the coach role takes effect on the next query
* Admin: manages roles, the public exercise library and system bars, and can see coach links. Cannot read profiles, private exercises, training, nutrition or health data of other people
* Anonymous: no access
* References: a foreign key accepts any id, so restrictive policies check that every referenced exercise, bar, food, program or phase is visible to the caller

## Decisions worth knowing

* A coach reads a client profile only when the accepted link has at least one scope. The profile includes birth date and sex, so the client should know that when accepting
* Admins cannot read other profiles at all, which is stricter than the ADR matrix. Support needs a view with basic fields, to be added when needed
* The first admin is created by hand with the service role. `app.set_role` handles later changes: an admin cannot change their own role, so there is always at least one admin, and leaving the coach role removes every client link
* Public exercises have no owner. Private exercises belong to a person and are deleted with the account. Deleting a coach never deletes the programs of their clients, `created_by` becomes empty
* Nutrition targets made by a coach and programs made by a coach cannot be forged by the person, provenance is enforced by policies
* Helper functions are not callable by `anon`, lookups return nothing unless the caller may read the program, and the `app` schema must never be exposed through the API
* Account erasure is `DELETE FROM auth.users`, run by a trusted server. A trigger clears the workout logs first so the cascades never block the deletion

## Known limits

* Training scope also exposes goals, test results, run heart rate and plan revisions, review what they may contain before adding free text fields
* There are no size limits on free text and json columns yet
* Coaches can send pending requests to any known id, rate limiting belongs to the API layer
* There is no audit log for role changes yet
* Views and materialized views are not covered by the event trigger, do not create them in `public` without policies

## Test harness

* `src/testing/pglite.ts` builds an in memory PostgreSQL, adds a small stand in for Supabase (`anon`, `authenticated`, `auth.users`, `auth.uid()`) and applies every migration in order
* `asUser(db, userId, fn)` runs a query the way Supabase would for that person
