English: [e2e.md](e2e.md)

# Pruebas de extremo a extremo

Decisión: ADR 0027.

## Resumen

* Las pruebas usan Playwright y un navegador real (Chromium) contra un servidor local de Next.js (`next dev`)
* Corren solo contra el proyecto Supabase gym-QAE y solo en tu máquina
* Nunca corren contra gym-dev ni contra producción
* Una base PostgreSQL local sola no basta, porque la app necesita la API de Supabase (Auth y PostgREST)
* El CI nunca las corre. No hay flujo de GitHub Actions ni credencial de CI para QAE
* Es a propósito: `DATABASE_URL` es una credencial de administrador y no se entrega a GitHub
* La persona responsable corre la suite antes de cada lanzamiento y después de cambios en los flujos principales

## Candados

* `apps/web/e2e/guard.ts` exige que la URL sea exactamente la de QAE y que la llave sea una llave pública (una llave secreta o de rol de servicio se rechaza). El fijado de la URL ata la llave a QAE
* `packages/db/scripts/qae-only.mjs` exige que la conexión a la base sea la de QAE
* Si un candado falla, la corrida se detiene
* El servidor nunca se reutiliza, y `apps/web/.env.local` (que puede apuntar a gym-dev) no se usa
* Las variables de la suite tienen prioridad sobre ese archivo
* No se imprime nada: ni la URL de la base, ni llaves, ni contraseñas
* Las trazas están apagadas, porque pueden contener lo que se escribió y la sesión

## Cuentas de prueba

* Las cuentas son sintéticas: `e2e-...@example.test`
* La contraseña es aleatoria, se genera cuando corre el script de semilla y se escribe solo en `apps/web/.env.e2e.local`, que git ignora
* Cada cuenta lleva la marca `e2e_synthetic` en `raw_app_meta_data`
* Solo se borran cuentas con la marca y con una de las cuatro direcciones fijas
* Si existe una cuenta con una de esas direcciones sin la marca, la semilla se detiene con el código de salida 2
* En ese caso la limpieza omite la cuenta e informa cuántas omitió

## Variables

Solo los nombres. Los valores nunca van en el repositorio, un issue o un PR.

* `E2E_SUPABASE_PUBLISHABLE_KEY`: la llave publicable (`sb_publishable_...`) del proyecto gym-QAE. La agregas tú en `apps/web/.env.e2e.local`
* `E2E_SUPABASE_URL`: la URL pública de QAE, la escribe el script de semilla
* `E2E_USER_EMAIL`, `E2E_USER_PASSWORD`, `E2E_MOBILE_USER_EMAIL`, `E2E_MOBILE_USER_PASSWORD`: las escribe el script de semilla
* `E2E_NOCONSENT_EMAIL`, `E2E_NOCONSENT_PASSWORD`, `E2E_MOBILE_NOCONSENT_EMAIL`, `E2E_MOBILE_NOCONSENT_PASSWORD`: las escribe el script de semilla
* `DATABASE_URL` de `packages/db/.env.qae.local`, o `QAE_ENV_FILE` con la ruta de ese archivo: solo para sembrar y limpiar

## Cómo correrlas

Requisitos:

* Node 24 y `pnpm install`
* El proyecto QAE con las migraciones aplicadas (`pnpm db:migrate:qae` en `packages/db`)
* La protección CAPTCHA apagada en Supabase QAE mientras corren las pruebas
* Una longitud mínima de contraseña en QAE que acepte las contraseñas de las cuentas de prueba (32 caracteres)

Pasos:

1. Descarga el navegador. Es un paso aparte y explícito, porque no hay scripts de instalación: `pnpm --filter @gym/web e2e:browsers`
2. Crea las cuentas: `pnpm --filter @gym/db e2e:seed`
3. Agrega `E2E_SUPABASE_PUBLISHABLE_KEY=...` a `apps/web/.env.e2e.local`
4. Corre la suite: `pnpm --filter @gym/web e2e`
5. Limpia: `pnpm --filter @gym/db e2e:cleanup`

Notas:

* La semilla borra y vuelve a crear las cuentas marcadas, así cada corrida empieza sin datos
* Repite la semilla antes de cada corrida, porque la cuenta sin consentimiento solo sirve una vez
* La suite siempre usa `next dev`, en el puerto 3100 salvo que `E2E_PORT` indique otro
* No hay modo de compilación de producción a propósito: sus valores públicos se fijan al compilar y no se podría comprobar que son los de QAE

## Qué cubren

* Entrar y salir, y una contraseña incorrecta
* La puerta de consentimiento
* Hoy, y el check-in de hoy y de un día pasado
* Importar la rutina de ejemplo ficticia de `docs/examples`, y luego ver el programa y la sesión
* Empezar un entrenamiento, agregar una serie con el selector de barra en modo total y en modo discos, y terminarlo
* Historial y su detalle, Progreso (con sueño), máximos, la biblioteca de ejercicios (búsqueda y filtro por músculo) y la cuenta
* Cada flujo corre dos veces: a 1280 px y a 320 px, con cuentas y datos propios
* En ambos tamaños se comprueba que la página no se desplaza de lado
* Estado: 33 pruebas (15 flujos a 1280 px, 15 a 320 px y 3 pasos de preparación) pasaron dos corridas seguidas contra gym-QAE, con la semilla repetida antes de cada una

## Qué no cubren

* Los flujos de nutrición. El calentamiento solo compila las rutas de nutrición, ninguna prueba las usa
* El registro de cuenta. La suite entra con cuentas sembradas y nunca crea una cuenta por el formulario
* El segundo factor (issue 130). No existe ninguna prueba. Una prueba leería el secreto en texto que muestra la página de activación y calcularía el código con RFC 6238, así que no hace falta una semilla fija, ver [mfa.md](mfa.md). No verificado, nunca ejecutado
* Nada en el CI, porque el CI nunca corre esta suite

## Arranque en frío y esperas

* `next dev` compila cada ruta en su primera visita, y eso puede tardar más que los 20 s de una aserción
* Un proyecto `warmup` (`apps/web/e2e/warmup.setup.ts`) corre antes de los flujos
* Solo lee y no crea datos. Usa la sesión de la cuenta de escritorio y pasa por la misma página protegida y el mismo candado de QAE
* Visita una vez cada familia de rutas. En las rutas dinámicas usa ids que no existen. Un 404 o una redirección sirve, porque la ruta ya quedó compilada
* La espera larga (600 s en total, 180 s por página) vive solo en ese paso, el único lugar donde se espera una compilación en frío
* Las aserciones de los flujos siguen en 20 s, así una página que de verdad es lenta sigue fallando

## Reglas aprendidas

* Redirige a quien no tiene consentimiento directo a `/app/consent` después de iniciar sesión
* Una cadena de dos redirecciones (`/app`, y luego el layout a `/app/consent`) hacía que `next dev` pidiera la misma página una y otra vez sin dibujarla
* `signInAction` sigue esta regla. Si no se puede leer el perfil, va a `/app` y la puerta de la app decide
* Un bucle con el mismo síntoma se reprodujo en una compilación de producción y se corrigió en el layout, ver la adenda del ADR 0021 (issue 231). El servidor de desarrollo no se volvió a comprobar
* "Routine activated" no es un toast. Es un estado dentro del formulario de activación, que queda en la sección cerrada "Change start date" cuando la página se recarga como activa
* Las pruebas comprueban en cambio el resultado durable: el título "Start date", el texto "Started on ..." y que el botón de activar ya no existe

## Dependencias

* `@playwright/test` está fijado a la versión exacta 1.65.1, publicada el 2026-11-13
* `minimumReleaseAge` es de 24 horas (`pnpm-workspace.yaml`)
* `@supabase/*`, `postgres` y `drizzle-orm` esperan 7 días desde su publicación, salvo que la subida arregle un aviso de seguridad, ver el ADR 0033
* pnpm no aplica la regla de dos semanas de antigüedad para paquetes nuevos. Revísala a mano al agregar o subir una dependencia
