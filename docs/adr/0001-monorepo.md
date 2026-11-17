# ADR 0001: Monorepo instead of two repositories

Español: [0001-monorepo.es.md](0001-monorepo.es.md)

* Status: accepted, merged on 2026-11-03 (PR #12)
* Date: 2026-11-03

## Resumen

* Un solo repositorio con pnpm workspaces y Turborepo para web, movil y paquetes compartidos

## Context

* One developer today, a small team later
* Web, a future mobile app and the backend share types, validation schemas and the data model
* Pilot phase needs fast iteration

## Options

* Two repositories, frontend and backend: clear separation, but types and schemas must be synced by hand and every change needs two PRs
* Monorepo with pnpm workspaces and Turborepo: one PR per change, shared packages, cached builds

## Decision

* Monorepo with `apps/web`, `apps/mobile` (later), `packages/db` and `packages/shared`

## Consequences

* Easier: shared zod schemas, atomic changes, one CI
* Harder: CI must stay fast as the repo grows, which Turborepo caching addresses
* Reverse if: a separate team needs independent release cycles or access control per package
