Español: [architecture.es.md](architecture.es.md)

# Architecture

* A short map of the monorepo and of how a request reaches the data
* Decisions: [ADR 0001](adr/0001-monorepo.md), [ADR 0005](adr/0005-drizzle-as-orm.md), [ADR 0007](adr/0007-data-access-through-supabase-js.md)
* Index of all documents: [README.md](README.md)

## Monorepo

* pnpm workspaces and Turborepo, see `pnpm-workspace.yaml` and `turbo.json`
* Workspaces: `apps/*` and `packages/*`
* `apps/mobile` is planned in ADR 0001 and does not exist yet

| Folder | Package | What it is |
| --- | --- | --- |
| `apps/web` | `@gym/web` | Next.js app: pages, server actions, route handlers, messages in es and en |
| `packages/db` | `@gym/db` | Drizzle schema, SQL migrations, policies and database tests |
| `packages/shared` | `@gym/shared` | zod schemas and pure logic used by the web app and by the database tests |

* Root scripts run through Turborepo: `build`, `lint`, `typecheck` and `test`
* Details of each package: [apps/web/README.md](../apps/web/README.md), [packages/shared/README.md](../packages/shared/README.md), [packages/db/README.md](../packages/db/README.md)

### Dependencies between workspace packages

```mermaid
flowchart LR
  web["@gym/web"]
  shared["@gym/shared"]
  db["@gym/db"]
  zod["zod"]
  web -->|dependency| shared
  db -.->|dev dependency, tests| shared
  shared -->|dependency| zod
```

* Taken from the `package.json` files
* `@gym/web` also has `zod` as a direct dependency, not drawn
* `@gym/web` does not depend on `@gym/db`. A search for `@gym/db` in `apps/web` finds only text in two files of `apps/web/e2e`, about the seed command
* `@gym/db` uses `@gym/shared` only in tests, to check that the database accepts what the schemas accept

### Why the packages ship TypeScript sources

* `main` and `types` of `@gym/shared` and `@gym/db` point to `./src/index.ts`
* There is no build step before the app runs
* `apps/web/next.config.mjs` lists `@gym/shared` in `transpilePackages`, so Next.js compiles it with the app
* The `build` script of each package compiles with `tsconfig.build.json`. Turborepo caches that output in `dist/`

## Request path

```mermaid
flowchart LR
  browser["Browser"]
  proxy["Proxy: src/proxy.ts"]
  code["Page, server action or route handler"]
  client["supabase-js with the session of the person"]
  rls["PostgreSQL with row level security"]
  browser --> proxy --> code --> client --> rls
```

* The proxy sets the Content Security Policy with a nonce, refreshes the session cookie and handles the locale (next-intl)
* The proxy authorizes nothing. It has had bypass advisories, so access is decided by the database
* Pages, server actions and route handlers create a client with `createClient()` from `apps/web/src/lib/supabase/server.ts`
* That client is built from the cookies of the request, so every query runs as the person and row level security applies
* The matcher of the proxy skips `api`, `auth`, `trpc`, `_next`, `_vercel`, the manifests, the icons, `favicon.ico` and `robots.txt`
* A page identifies the person with its own session check. The layout of `/app` does not authorize
* Row level security is the authority. See [data-model.md](data-model.md) and [ADR 0007](adr/0007-data-access-through-supabase-js.md)

### What Drizzle is for

* `packages/db` holds the schema (`src/schema.ts`), the SQL migrations (`drizzle/`) and the database tests
* Drizzle creates and applies migrations. The web app does not import `@gym/db` and has no Drizzle query
* Types for rows read by the web app come from zod schemas with `z.infer`
* Migration procedure: [migrations.md](migrations.md)

### Where zod schemas and pure logic live

* In `packages/shared/src`, exported from its `index.ts`
* The web app and the tests import them from `@gym/shared`
* Inputs are validated with zod before they reach the database. Details: [packages/shared/README.md](../packages/shared/README.md)

## Server actions and route handlers

* Each server action file in `apps/web/src/app/actions` starts with `"use server"`
* Route handlers are used for the four cases listed below

### The 17 server action files

* `account.ts`
* `auth.ts`
* `check-in.ts`
* `consent.ts`
* `exercises.ts`
* `maxes.ts`
* `nutrition.ts`
* `nutrition-foods.ts`
* `nutrition-import.ts`
* `nutrition-log.ts`
* `nutrition-menus.ts`
* `nutrition-targets.ts`
* `profile.ts`
* `program-import.ts`
* `programs.ts`
* `sign-out-everywhere.ts`
* `workouts.ts`

### The 4 route handlers

* `src/app/api/csp-report/route.ts`: `POST`, receives Content Security Policy reports
* `src/app/auth/callback/route.ts`: `GET`, exchanges the code from the confirmation email for a session
* `src/app/[locale]/app/account/export/route.ts`: `POST`, downloads the export of the account
* `src/app/[locale]/manifest.webmanifest/route.ts`: `GET`, the web manifest for each locale

## Layout of apps/web/src

| Path | Content |
| --- | --- |
| `app/[locale]/` | Public pages (home, login, signup, forgot-password, privacy, account-deleted) and `app/` for signed in pages |
| `app/[locale]/app/` | Today, log, programs (with the exercises), progress, maxes, check-in, nutrition, account, settings and consent |
| `app/actions/` | Server actions and their tests |
| `app/api/`, `app/auth/` | Route handlers outside the locale folder |
| `app/globals.css` | Tailwind import and the design tokens |
| `components/` | React components, `ui/` has the base pieces |
| `lib/` | Data loading, formatting, Supabase clients (`lib/supabase`), CSP, consent gate and release switch |
| `i18n/` | next-intl routing, request config and navigation |
| `proxy.ts` | The proxy |

* Messages are in `apps/web/messages/es.json` and `apps/web/messages/en.json`
* End to end tests are in `apps/web/e2e`, see [e2e.md](e2e.md)
* Spanish is the default locale, English is the second one

## Rules that cut across the app

### Release switch

* The nutrition feature is off unless the server variable `NUTRITION_ENABLED` is exactly `true`
* It is read in `apps/web/src/lib/nutrition-switch.ts`, on the server only
* When it is off, the navigation entry is hidden, `/app/nutrition` and `/app/nutrition/targets` return 404 and every nutrition action refuses before it touches the database
* Details: [nutrition.md](nutrition.md#release-switch--interruptor-de-lanzamiento)

### Consent gate

* A signed in person without a privacy consent is sent to `/app/consent`
* The gate is in `apps/web/src/lib/consent-gate.ts` and runs in the layout of `/app` and in every private page
* It is the experience, not the authority. The data is protected by row level security either way
* Decision: [ADR 0021](adr/0021-privacy-consent-gate-for-accounts-without-consent.md)

## Related documents

* Environments and variables: [environments.md](environments.md)
* Data model and row level security: [data-model.md](data-model.md)
* Security baseline: [security.md](security.md)
* Setup: [setup.md](setup.md)

## Where do I change X

| I want to change | Go to |
| --- | --- |
| A route or a page | `apps/web/src/app/[locale]/` |
| A string the person reads | `apps/web/messages/es.json` and `apps/web/messages/en.json`, both files |
| A table, a column or a migration | `packages/db/src/schema.ts` and `packages/db/drizzle/`, see [migrations.md](migrations.md) |
| An access policy | A new SQL migration in `packages/db/drizzle/`, see [data-model.md](data-model.md) |
| A design token (color, type scale) | `@theme` block of `apps/web/src/app/globals.css`, see [ADR 0014](adr/0014-design-direction-stone-and-royal-blue.md) |
| An exercise of the catalog | `packages/db/src/catalog/` and a migration, see [exercise-catalog.md](exercise-catalog.md) |
| A validation schema or a pure rule | `packages/shared/src` |
| A server action | `apps/web/src/app/actions/` |
