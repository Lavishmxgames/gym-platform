# ADR 0027: End to end tests against the shared QAE project, local runs only

Español: [0027-e2e-tests-against-shared-qae-local-only.es.md](0027-e2e-tests-against-shared-qae-local-only.es.md)

* Status: accepted, merged on 2026-11-14 (PR #204)
* Date: 2026-11-14
* Issue: 56

## Resumen

* Las pruebas de extremo a extremo corren SOLO contra el proyecto compartido gym-QAE, nunca contra gym-dev ni produccion. Una base PostgreSQL local sola no sirve porque la app necesita la API de Supabase
* Se corren SOLO en la maquina de quien las lanza. No hay credencial de CI para QAE a proposito: la cadena de conexion de la base (`DATABASE_URL`) es una credencial de administrador y no se entrega a GitHub
* Por eso no hay flujo de GitHub Actions para las pruebas. La siembra, la corrida y la limpieza son locales
* Las cuentas sinteticas llevan la marca `e2e_synthetic` en `raw_app_meta_data`. Solo se borran cuentas con la marca Y con una de las cuatro direcciones fijas, y si existe una cuenta con una de esas direcciones sin la marca, la siembra se detiene
* Opcion futura, antes de cualquier trabajo de CI: un rol limitado `e2e_seed` o una funcion `SECURITY DEFINER` que solo cree y borre cuentas con la marca, y una llave publicable propia, sin ninguna cadena de administrador

## Context

* The app signs in through Supabase Auth and reads through PostgREST, so a browser test needs a real Supabase project. gym-dev is the database of the published app and production holds health data: neither can be written by a test suite
* gym-QAE is the shared test project of the repository. Creating and deleting test accounts there needs a database connection, today only the administrator connection string exists
* A GitHub secret holding that string would give any workflow run (and any compromised action or dependency) full access to the QAE database, and the same string shape also opens the other projects if it were ever mixed up

## Decision

* Run the end to end suite only on a developer machine, against gym-QAE, with the guards of `apps/web/e2e/guard.ts` and `packages/db/scripts/qae-only.mjs`
* No CI job, no `workflow_dispatch`, no secrets named `E2E_QAE_DATABASE_URL` or `E2E_SUPABASE_PUBLISHABLE_KEY` in GitHub
* The seed and cleanup scripts delete an account only when it has the marker `e2e_synthetic` in `raw_app_meta_data` and one of the four synthetic addresses (`e2e-...@example.test`). They exit with code 2 when an unmarked account has one of the addresses
* Future option, to be decided in its own ADR before any CI job: a limited database role `e2e_seed`, or a `SECURITY DEFINER` function that only creates and deletes marked accounts, plus a dedicated QAE publishable key. A CI job needs that first
* New packages follow `minimumReleaseAge` of 24 hours in `pnpm-workspace.yaml`. The two week rule for new packages (Playwright 1.64.1 is from 2026-10-14) is checked by hand

## Consequences

* The suite does not run on pull requests and it is not a required check. The owner runs it before releases and after changes to the main flows
* QAE must have CAPTCHA protection off while the suite runs, and its migrations applied
* The suite and the other users of QAE share the project: the marker rule keeps the cleanup away from accounts that are not ours
* If the limited role is built later, this ADR is superseded by the one that adds the CI job
