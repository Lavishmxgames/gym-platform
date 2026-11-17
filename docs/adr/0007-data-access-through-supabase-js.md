# ADR 0007: Data access on behalf of a person goes through supabase-js

Español: [0007-data-access-through-supabase-js.es.md](0007-data-access-through-supabase-js.es.md)

* Status: accepted, merged on 2026-11-04 (PR #42)
* Date: 2026-11-04

## Resumen

* Toda consulta hecha en nombre de una persona usa `supabase-js` con la sesion de esa persona, asi las politicas RLS se aplican siempre
* Drizzle queda para migraciones, pruebas y tareas de servidor de confianza, nunca para atender a una persona

## Context

* The policies we wrote and tested only apply to requests that run as the role `authenticated` with the token of the person
* A direct database connection, which is what Drizzle uses with `DATABASE_URL`, connects as the owner role and bypasses row level security entirely
* An access rule that only lives in application code is the pattern behind the thousands of exposed Supabase databases reported in 2026
* The Next.js proxy, formerly middleware, has had bypass advisories this year, so it must never be the only line of defense

## Options

* A. supabase-js with the session of the person: row level security applies on every request with no extra work, the simplest path that is hard to get wrong
* B. Drizzle with a role switch per request: inside each transaction run `SET LOCAL ROLE authenticated` and set the JWT claims. It works, but every query path must remember to do it, and one miss opens everything
* C. Drizzle as the owner role with checks in application code: rejected, it bypasses the policies we tested

## Decision

* Choose A for everything done on behalf of a person: pages, server actions and route handlers use a supabase-js client created from the cookies of the request
* Use Drizzle only in `packages/db` for migrations and tests, and in trusted server jobs that act without a person, and only with the secret key or the database URL on the server. Account export and erasure are not such a job: ADR 0011 does them as database functions that act for `auth.uid()`
* The service or secret key never reaches the browser and is not used in request handlers that act for a person
* On the server, identify the person with `getClaims()` or `getUser()` and never trust data read from `getSession()` alone
* `getClaims()` checks the token locally, so a copied access token stays valid until it expires even after sign out. Use `getUser()` for sensitive changes and keep the token lifetime short
* Session cookies are httpOnly because the browser never talks to Supabase directly. A browser client would need a new decision
* The proxy only refreshes the session cookie, it does not authorize anything. Authorization is the database
* Validate every input with zod schemas from `packages/shared` before it reaches the client library
* Types come from zod schemas of the rows each page reads, with `z.infer`, for example `historyRowSchema` in `apps/web/src/lib/history-data.ts`. The web app does not import Drizzle and uses no `$inferSelect`. Revisit generated types if the Supabase CLI becomes usable on the main machine

## Consequences

* Easier: every query is checked by the policies, the tests in `packages/db` protect the whole app
* Easier: no per request role switching to maintain
* Harder: no joins written with the Drizzle query builder for user facing reads, use PostgREST embedding or a database function where a join is needed
* Harder: supabase-js types are not generated, so a thin typed layer is needed
* Reverse if: a feature needs queries that PostgREST cannot express, then add a security invoker database function or move that feature to option B with tests that prove the role switch
