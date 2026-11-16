# End to end tests

Issue: [#56](https://github.com/Lavishmxgames/gimnasio-rutina-alimentacion/issues/56). Decision: ADR 0027.

## Resumen

* Pruebas de extremo a extremo con Playwright y un navegador real (Chromium) contra un servidor local de Next.js (`next dev`)
* Decision (ADR 0027): corren SOLO contra el proyecto Supabase gym-QAE, SOLO en tu maquina. Nunca contra gym-dev ni produccion. Una base PostgreSQL local sola no sirve, porque la app necesita la API de Supabase (Auth y PostgREST)
* No hay flujo de GitHub Actions ni credencial de CI para QAE, a proposito: `DATABASE_URL` es una credencial de administrador y no se entrega a GitHub
* Candado doble: `apps/web/e2e/guard.ts` exige que la URL sea exactamente la de QAE y que la llave sea publica de QAE, y `packages/db/scripts/qae-only.mjs` exige que la conexion a la base sea la de QAE. Si no, aborta
* Las cuentas de prueba son sinteticas (`e2e-...@example.test`), con contrasena aleatoria generada al correr el script y escrita solo en un archivo que git ignora. Llevan la marca `e2e_synthetic` en `raw_app_meta_data`: solo se borran cuentas con la marca y con una de las cuatro direcciones fijas. Si existe una cuenta con una de esas direcciones sin la marca, la siembra se detiene (codigo 2) y la limpieza la omite y dice cuantas omitio
* Flujos: entrar y salir, puerta de consentimiento, Hoy, check-in de hoy y de un dia pasado, importar la rutina de ejemplo ficticia de `docs/examples`, ver programa y sesion, empezar un entrenamiento, serie con selector de barra en modo total y en modo discos, terminarlo, Historial y detalle, Progreso (con sueno), maximos, biblioteca de ejercicios (busqueda y filtro por musculo) y cuenta
* Cada flujo corre dos veces: a 1280 px y a 320 px, con cuentas y datos propios. En ambos se comprueba que la pagina no se desplaza de lado
* Estado: 33 pruebas (15 flujos a 1280 px, 15 a 320 px y 3 de preparacion) pasan dos corridas seguidas contra gym-QAE, con la siembra repetida antes de cada una

### Variables (solo nombres, los valores nunca van en el repositorio, un issue o un PR)

* `E2E_SUPABASE_PUBLISHABLE_KEY`: la llave publicable (`sb_publishable_...`) del proyecto gym-QAE. La pones tu en `apps/web/.env.e2e.local`
* `E2E_SUPABASE_URL`: la URL publica de QAE, la escribe el script de semilla
* `E2E_USER_EMAIL`, `E2E_USER_PASSWORD`, `E2E_MOBILE_USER_EMAIL`, `E2E_MOBILE_USER_PASSWORD`, `E2E_NOCONSENT_EMAIL`, `E2E_NOCONSENT_PASSWORD`, `E2E_MOBILE_NOCONSENT_EMAIL`, `E2E_MOBILE_NOCONSENT_PASSWORD`: las escribe el script de semilla
* `DATABASE_URL` de `packages/db/.env.qae.local` (o `QAE_ENV_FILE` con la ruta de ese archivo): solo para sembrar y limpiar

### Como correrlas

* Requisitos: Node 24, `pnpm install`, y el proyecto QAE con las migraciones aplicadas (`pnpm db:migrate:qae` en `packages/db`)
* En Supabase QAE la proteccion CAPTCHA debe estar apagada mientras corren las pruebas, y la contrasena minima debe aceptar las contrasenas de las cuentas de prueba (32 caracteres)
* 1. Descarga el navegador, es un paso aparte y explicito (no hay scripts de instalacion): `pnpm --filter @gym/web e2e:browsers`
* 2. Crea las cuentas: `pnpm --filter @gym/db e2e:seed`. Borra y vuelve a crear las cuentas marcadas, asi cada corrida empieza sin datos. Hay que repetirlo antes de cada corrida porque la cuenta sin consentimiento solo sirve una vez
* 3. Agrega `E2E_SUPABASE_PUBLISHABLE_KEY=...` a `apps/web/.env.e2e.local`
* 4. Corre: `pnpm --filter @gym/web e2e`
* 5. Limpia: `pnpm --filter @gym/db e2e:cleanup`
* Usa siempre `next dev` en el puerto 3100. No hay modo de compilacion de produccion a proposito: sus valores publicos se fijan al compilar y no se podria comprobar que son los de QAE
* El servidor nunca se reutiliza, y `apps/web/.env.local` (que puede apuntar a gym-dev) no se usa: las variables del suite tienen prioridad
* Nada se imprime: ni la URL de la base, ni llaves, ni contrasenas

### Arranque en frio y esperas

* `next dev` compila cada ruta en su primera visita y eso puede tardar mas de los 20 s de una asercion (la primera corrida real fallo asi en la puerta de consentimiento)
* Por eso hay un proyecto `warmup` (`e2e/warmup.setup.ts`) que corre antes de los flujos: solo lee, no crea datos, usa la sesion de la cuenta de escritorio y pasa por la misma pagina protegida y el mismo candado de QAE. Visita una vez cada familia de rutas que usan las pruebas, con id inexistentes para las dinamicas (una respuesta 404 o una redireccion sirve: la ruta ya quedo compilada)
* La espera larga (600 s en total, 180 s por pagina) vive solo en ese paso, que es el unico lugar donde se espera una compilacion en frio. Las aserciones de los flujos siguen en 20 s: no se subieron, para que una pagina lenta de verdad siga fallando
* El fallo de la puerta de consentimiento NO era la compilacion en frio: era un fallo real. Al iniciar sesion, la accion mandaba a `/app` y el layout redirigia a `/app/consent`. Con esa doble redireccion el navegador pedia sin parar la misma pagina y nunca la dibujaba (en `next dev`). Ahora `signInAction` manda directo a `/app/consent` cuando el perfil no tiene consentimiento, lo que evita la redireccion encadenada; si no se puede leer, sigue yendo a `/app` y la puerta de la app decide. La causa raiz del bucle en dev NO esta aislada y no se probo en una compilacion de produccion
* "Routine activated" no es un toast: es un estado dentro del formulario de activacion. Al recargarse la pagina como activa, ese formulario queda dentro de la seccion cerrada "Change start date" y el texto no se ve. La prueba ahora comprueba el resultado durable: el titulo "Start date", el texto "Started on ..." y que el boton de activar ya no existe

### Dependencias

* `@playwright/test` esta fijado a la version exacta 1.64.1 (publicada el 2026-10-14)
* `minimumReleaseAge` es de 24 horas (`pnpm-workspace.yaml`). La regla de dos semanas de antiguedad para paquetes nuevos NO la aplica pnpm: se revisa a mano al agregar o subir una dependencia

## Summary

* End to end tests with Playwright and a real browser (Chromium) against a local Next.js server (`next dev`)
* Decision (ADR 0027): they run ONLY against the gym-QAE Supabase project, ONLY on your machine. Never against gym-dev or production. A bare local PostgreSQL is not enough, because the app needs the Supabase API (Auth and PostgREST)
* There is no GitHub Actions workflow and no CI credential for QAE, on purpose: `DATABASE_URL` is an administrator credential and is not given to GitHub
* Double guard: `apps/web/e2e/guard.ts` requires the URL to be exactly the QAE one and the key to be a public key of QAE, and `packages/db/scripts/qae-only.mjs` requires the database connection to be the QAE one. Otherwise it aborts
* The test accounts are synthetic (`e2e-...@example.test`), with a random password generated when the script runs and written only to a file that git ignores. They carry the marker `e2e_synthetic` in `raw_app_meta_data`: only accounts with the marker AND one of the four fixed addresses are ever deleted. If an account with one of those addresses exists without the marker, the seed stops (exit code 2) and the cleanup skips it and says how many it skipped
* Flows: sign in and out, the consent gate, Today, check-in of today and of a past day, import of the fictitious example routine of `docs/examples`, program and session, start a workout, a set with the bar selector in total and plates modes, finish it, History and its detail, Progress (with sleep), maxes, the exercise library (search and muscle filter) and the account
* Every flow runs twice: at 1280 px and at 320 px, with its own accounts and data. Both check that the page does not scroll sideways
* Status: 33 tests (the flows at 1280 px, the same at 320 px and the setup steps) pass two runs in a row against gym-QAE, with the seed repeated before each one

### Variables (names only, values never go in the repository, an issue or a PR)

* `E2E_SUPABASE_PUBLISHABLE_KEY`: the publishable key (`sb_publishable_...`) of the gym-QAE project. You add it to `apps/web/.env.e2e.local`
* `E2E_SUPABASE_URL`: the public QAE URL, written by the seed script
* `E2E_USER_EMAIL`, `E2E_USER_PASSWORD`, `E2E_MOBILE_USER_EMAIL`, `E2E_MOBILE_USER_PASSWORD`, `E2E_NOCONSENT_EMAIL`, `E2E_NOCONSENT_PASSWORD`, `E2E_MOBILE_NOCONSENT_EMAIL`, `E2E_MOBILE_NOCONSENT_PASSWORD`: written by the seed script
* `DATABASE_URL` from `packages/db/.env.qae.local` (or `QAE_ENV_FILE` with the path of that file): only to seed and clean up

### How to run

* Requirements: Node 24, `pnpm install`, and the QAE project with the migrations applied (`pnpm db:migrate:qae` in `packages/db`)
* In Supabase QAE, CAPTCHA protection must be off while the tests run, and the minimum password must accept the test account passwords (32 characters)
* 1. Download the browser, a separate and explicit step (there are no install scripts): `pnpm --filter @gym/web e2e:browsers`
* 2. Create the accounts: `pnpm --filter @gym/db e2e:seed`. It deletes and recreates the marked accounts, so every run starts without data. Repeat it before every run because the account without consent works only once
* 3. Add `E2E_SUPABASE_PUBLISHABLE_KEY=...` to `apps/web/.env.e2e.local`
* 4. Run: `pnpm --filter @gym/web e2e`
* 5. Clean up: `pnpm --filter @gym/db e2e:cleanup`
* It always uses `next dev` on port 3100. There is no production build mode on purpose: its public values are fixed at build time and could not be proved to be the QAE ones
* The server is never reused, and `apps/web/.env.local` (which may point to gym-dev) is not used: the variables of the suite win
* Nothing is printed: no database URL, no keys, no passwords

### Cold start and waits

* `next dev` compiles each route on its first visit, and that can take longer than the 20 s of an assertion (the first real run failed this way on the consent gate)
* So a `warmup` project (`e2e/warmup.setup.ts`) runs before the flows: it only reads, creates no data, uses the session of the desktop account and goes through the same guarded page and the same QAE guard. It visits each route family the specs use once, with ids that do not exist for the dynamic ones (a 404 or a redirect is fine: the route was compiled to answer)
* The long wait (600 s in total, 180 s per page) lives only in that step, the one place where a cold compile is expected. The assertions of the flows stay at 20 s: they were not raised, so a page that is really slow still fails
* The consent gate failure was NOT the cold compile: it was a real failure. On sign in the action sent the browser to `/app` and the layout redirected to `/app/consent`. With that double redirect the browser kept requesting the same page and never drew it (in `next dev`). Now `signInAction` goes straight to `/app/consent` when the profile has no consent; which avoids the chained redirect; if it cannot be read, it still goes to `/app` and the gate of the app decides. The root cause of the dev loop is NOT isolated and was not tested on a production build
* "Routine activated" is not a toast: it is a status inside the activation form. When the page refreshes as active, that form sits inside the closed "Change start date" section and the text is not visible. The test now checks the durable result: the "Start date" heading, the "Started on ..." text and that the activate button is gone

### Dependencies

* `@playwright/test` is pinned to the exact version 1.64.1 (published 2026-10-14)
* `minimumReleaseAge` is 24 hours (`pnpm-workspace.yaml`). The two week age rule for new packages is NOT enforced by pnpm: it is checked by hand when a dependency is added or bumped
