[Espanol](README.es.md) | English

# Gym Platform

Web platform for training and nutrition with adaptive routines.

## What it is

* Routines and workout logging, with prescribed data kept apart from performed data
* Exercise library, history and progress charts
* Daily check-in with sleep, effort and discomfort
* Food diary and calorie counter, planned
* Roles from day one: user, coach and admin
* Spanish and English interface
* Mobile app with Apple Health and Health Connect in a later phase

## Status

Snapshot of 2026-11-05, taken from the GitHub milestones. The issues are the source of truth.

* Phase 0, definition and setup: done, 24 issues closed
* Phase 1, training core: in progress, 41 closed and 14 open
  * Done: accounts and roles, data model with row level security, exercise library, programs, workout log, exercise history, daily check-in, one rep max
  * Open: account export and erasure, CAPTCHA and invite only pilot, exercise animations, mobile layout and accessibility, end to end tests, own identity and design system
* Phase 2, nutrition: planned, 3 open
* Phase 3, adaptive AI: planned, 1 open
* Phase 4, coach role: planned, 1 open
* Phase 5, mobile: not started
* Phase 6, product: not started

## Monorepo layout

* `apps/web`: the Next.js application
* `packages/db`: schema, migrations and access policies, see its README
* `packages/shared`: zod schemas and pure logic shared by the packages
* `docs`: feature notes, security notes and decisions in `docs/adr`
* End to end tests: see [docs/e2e.md](docs/e2e.md)
* Encrypted local backups: see [docs/backups.md](docs/backups.md)

## Stack

* Next.js, React and TypeScript
* Tailwind CSS
* PostgreSQL on Supabase, with Drizzle ORM
* next-intl for Spanish and English
* zod for validation
* pnpm workspaces and Turborepo
* Vitest for tests

## Getting started

* Needs Node 24.x and pnpm 11.10.0
* The full guide is in [docs/setup.md](docs/setup.md), in Spanish and English
* Short version:

```
git config core.hooksPath .githooks
pnpm install
```

## Security

* Row level security in the database is the real access control, never only middleware or a proxy
* Health data is sensitive, no real personal data goes into the repository
* The pilot has five close people
* Details in [docs/security.md](docs/security.md)

## Contributing and docs

* Workflow and writing rules: [CONTRIBUTING.md](CONTRIBUTING.md), bilingual in one file
* Documentation: [docs](docs)
* Decisions: [docs/adr](docs/adr)
