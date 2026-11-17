Español: [README.es.md](README.es.md)

# @gym/web

* The Next.js web app of the gym and nutrition platform
* Pages, server actions, route handlers and the messages in Spanish and English
* Architecture overview: [docs/architecture.md](../../docs/architecture.md)

## Scripts

* Run them inside `apps/web`, or from the root with `pnpm --filter @gym/web <script>`
* `pnpm dev`: starts `next dev`, open `http://localhost:3000`
* `pnpm build`: runs `next build`
* `pnpm start`: runs `next start`
* `pnpm lint`: runs ESLint
* `pnpm typecheck`: runs `next typegen` and then `tsc --noEmit`
* `pnpm test`: runs the unit and component tests with Vitest
* `pnpm e2e:browsers`: downloads Chromium for Playwright
* `pnpm e2e`: runs the end to end suite with Playwright

## Environment variables

* Names only. Values are never written in the repository
* Values go in `apps/web/.env.local`. The template is `.env.example` at the root
* `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: the Supabase project
* `NEXT_PUBLIC_TURNSTILE_SITE_KEY`: optional, turns on the CAPTCHA widget
* `CSP_ENFORCE`: optional, blocks Content Security Policy violations instead of only reporting them
* `NUTRITION_ENABLED`: server only, the release switch of the nutrition feature
* The end to end suite reads the `E2E_` variables from `apps/web/.env.e2e.local`
* Meaning of each variable and where it is set: [docs/environments.md](../../docs/environments.md)

## Run the app

* Install and set up the project first: [docs/setup.md](../../docs/setup.md)
* Then run `pnpm dev` inside `apps/web`

## Tests

* `pnpm test` runs the files `src/**/*.test.ts` and `e2e/**/*.test.ts` with the setup file `src/test-setup.ts`
* Tests do not need a database
* Policy and database rules are tested in `packages/db`

## End to end tests

* They run only against the gym-QAE project, and `e2e/guard.ts` refuses any other
* The usual order is: `pnpm --filter @gym/web e2e:browsers`, `pnpm --filter @gym/db e2e:seed`, `pnpm --filter @gym/web e2e`, `pnpm --filter @gym/db e2e:cleanup`
* Add `E2E_SUPABASE_PUBLISHABLE_KEY` by hand to `apps/web/.env.e2e.local` before running. The exact order is in the document below
* Full steps and rules: [docs/e2e.md](../../docs/e2e.md)

## Build

* `pnpm build` runs `next build`
* `next.config.mjs` transpiles `@gym/shared`, which ships TypeScript sources

## Structure

* `src/app/[locale]/`: pages. Signed in pages are under `app/`
* `src/app/actions/`: server actions
* `src/app/api/` and `src/app/auth/`: route handlers
* `src/components/`: React components
* `src/lib/`: data loading, helpers and the Supabase clients
* `src/i18n/`: next-intl setup
* `src/proxy.ts`: the proxy
* `messages/`: `es.json` and `en.json`. Both files must have the same keys
* `e2e/`: Playwright specs and the guard
* `public/`: icons

## Rules

* Every text the person reads goes through next-intl, with keys in both message files
* Data is read and written with supabase-js and the session of the person. The app does not import `@gym/db`
* Validation schemas come from `@gym/shared`
