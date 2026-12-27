Español: [README.es.md](README.es.md)

# Gym Platform

Web platform for training and nutrition with adaptive routines.

## What it is

* Routines and workout logging, with prescribed data kept apart from performed data
* Exercise library, history and progress charts
* Daily check-in with sleep, effort and discomfort
* Food diary, optional and off by default, see [docs/nutrition.md](docs/nutrition.md)
* Roles from day one: user, coach and admin
* Spanish and English interface
* Mobile app with Apple Health and Health Connect in a later phase, not started

## Status

The GitHub milestones are the source of truth. They list the open and closed issues of each phase.

* [All milestones](https://github.com/Lavishmxgames/gym-platform/milestones)
* Phase 0, Definition
* Phase 1, Training core
* Phase 2, Nutrition
* Phase 3, Adaptive AI
* Phase 4, Coach role
* Phase 5, Mobile
* Phase 6, Product
* Phase 7, Cybersecurity
* Phase 8, Team and agents
* Phase 9, Menstrual cycle tracking
* Phase 10, Evidence and reference data

## Monorepo layout

* `apps/web`: the Next.js application
* `packages/db`: schema, migrations and access policies, see its README
* `packages/shared`: zod schemas and pure logic shared by the packages
* `docs`: feature notes, security notes and decisions in `docs/adr`, see [docs/README.md](docs/README.md)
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

* Needs Node 24.x and pnpm 11.29.0
* Node 24 is the supported line. The minimum patch version is `MIN_NODE` in [scripts/check-node-version.mjs](scripts/check-node-version.mjs), and CI runs that script
* The full guide is in [docs/setup.md](docs/setup.md)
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

* Workflow and writing rules: [CONTRIBUTING.md](CONTRIBUTING.md)
* Documentation index: [docs/README.md](docs/README.md)
* Decisions: [docs/adr](docs/adr)
* Every document is written in English, with a Spanish counterpart next to it as `NAME.es.md`
