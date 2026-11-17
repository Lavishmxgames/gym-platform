# ADR 0005: Drizzle as ORM

Español: [0005-drizzle-as-orm.es.md](0005-drizzle-as-orm.es.md)

* Status: accepted, merged on 2026-11-03 (PR #21)
* Date: 2026-11-04

## Resumen

* Drizzle ORM con migraciones SQL, porque permite definir las politicas de seguridad por fila junto al esquema y es TypeScript puro

## Context

* Data is highly relational: users, programs, weeks, workouts, prescriptions, logs
* Row level security is central to privacy for health data
* The team works on Windows, Linux and macOS, and native binaries have been blocked by an Application Control policy on the main machine (see ADR 0003)
* The database is Supabase PostgreSQL (see ADR 0004)

## Options

* Prisma: mature tooling and migrations, but row level security is not a first class concept and the schema lives in its own language
* Drizzle: schema in TypeScript, policies can be declared with the schema, SQL close queries, pure TypeScript with no native dependency
* Plain SQL with a query builder: maximum control, less type safety out of the box

## Decision

* Use Drizzle ORM with `drizzle-kit` for generated SQL migrations and the `postgres` driver
* Migrations are plain SQL files, committed, reviewed and reversible
* Schema lives in `packages/db`, validation schemas in `packages/shared`

## Consequences

* Easier: policies and schema reviewed together, no native binaries, small bundle
* Harder: fewer ready made helpers than Prisma, younger ecosystem
* Reverse if: the team grows and prefers Prisma tooling, the SQL migrations make a move possible

## Update

* ADR 0007 narrows the role of Drizzle: schema, migrations, tests and trusted server jobs. Requests made on behalf of a person go through supabase-js so row level security always applies
