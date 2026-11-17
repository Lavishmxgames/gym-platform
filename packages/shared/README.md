Español: [README.es.md](README.es.md)

# @gym/shared

* Zod schemas and pure logic shared by the web app and the database tests
* The web app imports it as `@gym/shared`. `@gym/db` uses it only in tests
* Architecture overview: [docs/architecture.md](../../docs/architecture.md)

## Scripts

* Run them inside `packages/shared`, or from the root with `pnpm --filter @gym/shared <script>`
* `pnpm test`: runs the tests with Vitest
* `pnpm typecheck`: runs `tsc --noEmit`
* `pnpm lint`: runs ESLint
* `pnpm build`: compiles with `tsconfig.build.json` into `dist/`

## How it is used

* `main` and `types` point to `./src/index.ts`, so the package ships TypeScript sources
* `apps/web/next.config.mjs` lists it in `transpilePackages`
* Everything is exported from `src/index.ts`. Import from `@gym/shared`, not from a file inside it
* The only dependency is `zod`

## What it exports, by area

* Accounts and access: `auth`, `account`, `captcha`, `roles`, `profile`, `privacy`
* Units and loads: `weight`, `bar-load`, `strength`
* Programs: `program`, `program-groups`, `program-group-rounds`, `program-activation`
* Routine import: `program-import`, `program-import-parse`, `program-import-markdown`, `program-import-match`, `program-import-preview`, `program-import-example`, `program-import-prepare`
* Prescribed against performed: `planned`, `snapshot`, `workout`, `workout-history`, `history`
* Check-in and body: `check-in`, `body-weight`
* Charts: `chart`
* Exercise library: `exercise-library`, `exercise-defaults`
* Nutrition: `nutrition`, `nutrition-log`, `nutrition-menu`, `nutrition-import`, `nutrition-import-parse`, `nutrition-import-markdown`, `nutrition-import-plan`

## Rules

* Functions are pure. A search of `src` finds no file, network or environment access
* The one clock read is the default value of `now` in `dayInTimeZone`, in `workout.ts`. Callers can pass the date
* No database code lives here. Rules the database enforces are tested in `packages/db`
* Zod is used at the edges, for data that comes from a person, a file or a request. Other modules hold plain functions and types
* Types come from schemas with `z.infer`
* Prescribed data and performed data stay separate types, see [docs/data-model.md](../../docs/data-model.md)
* Limits that match a database constraint are named constants, for example `PROGRAM_NAME_MAX`

## Tests

* Test files sit next to the code, as `src/*.test.ts`
* Vitest runs `src/**/*.test.ts`, see `vitest.config.ts`
* The tests need no database and no network
* One test in `src/privacy.test.ts` reads the optional variable `PRIVACY_NOTICE_FINAL`, see [docs/environments.md](../../docs/environments.md)
