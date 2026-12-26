English: [README.md](README.md)

# @gym/db

* Esquema de la base de datos, migraciones, políticas de acceso y pruebas de la base de datos
* PostgreSQL en Supabase, Drizzle ORM para el esquema
* El modelo de datos y las reglas de acceso están en [docs/data-model.es.md](../../docs/data-model.es.md)

## Estructura

* `src/schema.ts`: las 35 tablas y 29 enumeraciones
* `drizzle/`: 42 migraciones SQL (0000 a 0041) y el diario en `drizzle/meta/_journal.json`
* `src/*.test.ts`: pruebas que corren en un PostgreSQL en memoria
* `src/testing/`: el arnés de pruebas (`pglite.ts`, `session.ts`, `person-data.ts`)
* `src/catalog/`: los datos del catálogo de ejercicios y sus pruebas
* `scripts/`: scripts de respaldo, de semilla para pruebas de extremo a extremo y de revisión local

## Scripts

* La raíz no tiene scripts `db:`. Corre todos los comandos de esta página dentro de `packages/db`
* `pnpm test`: corre las pruebas con Vitest. No necesita base de datos ni Docker
* `pnpm typecheck`: corre `tsc --noEmit`
* `pnpm lint`: corre ESLint
* `pnpm build`: compila con `tsconfig.build.json`
* `pnpm db:generate`: crea una migración a partir de los cambios en `src/schema.ts`
* `pnpm exec drizzle-kit generate --custom --name=my_change`: crea una migración SQL vacía para políticas y funciones
* `pnpm db:migrate`: aplica las migraciones a la base de datos de `DATABASE_URL` del entorno. A propósito no lee ningún archivo
* `pnpm db:migrate:qae`: aplica las migraciones a gym-QAE con la conexión de `packages/db/.env.qae.local`
* `pnpm db:migrate:dev`: aplica las migraciones a gym-dev con la conexión de `packages/db/.env.dev.local`
* `pnpm db:backup:dev` y `pnpm db:backup:qae`: hacen un respaldo local cifrado
* `pnpm db:backup:verify -- <archivo>`: comprueba que un archivo de respaldo se puede abrir
* `pnpm db:erasures:export:dev` y `pnpm db:erasures:export:qae`: escriben el registro de borrados junto a los respaldos, solo lectura, `--dry-run` no escribe nada, ver [docs/backups.es.md](../../docs/backups.es.md)
* `pnpm db:audit:dev` y `pnpm db:audit:qae`: auditoría de solo lectura de la base real. Comprueba que cada migración del repositorio esté aplicada y ejecuta las comprobaciones de catálogo de `scripts/audit-catalog.sql`. Imprime `check_id|status` por línea, `--detail` añade conteos y nombres, nunca filas de datos. La ejecuta la persona dueña, ver [docs/catalog-audit.es.md](../../docs/catalog-audit.es.md)
* `pnpm db:restore:check -- <archivo>`: restaura un respaldo en una base local desechable, cuenta filas y la borra, ver [docs/backups.es.md](../../docs/backups.es.md)
* `pnpm e2e:seed` y `pnpm e2e:cleanup`: crean y quitan las cuentas sintéticas de las pruebas de extremo a extremo

## Pruebas

* Las pruebas aplican todas las migraciones a un PostgreSQL en memoria (PGlite) con un reemplazo mínimo de Supabase. PGlite 0.5.16 incrusta PostgreSQL 18.6 y producción es PostgreSQL 17, así que una prueba en verde es una evidencia fuerte pero no es el mismo motor. Las subidas menores y mayores de PGlite se revisan a mano (ADR 0033)
* Cubren políticas, permisos, límites, funciones, exportación y borrado, y las propias migraciones
* Las pruebas de políticas deben intentar romper el acceso, no solo comprobar que el dueño puede leer
* `src/function-grants.test.ts` falla cuando una función queda abierta a `anon` o `PUBLIC`
* `src/performance.test.ts` falla con políticas permisivas que se traslapan, con una llave foránea sin índice y con una tabla sin RLS
* La lista de pruebas que fijan las reglas está en [docs/data-model.es.md](../../docs/data-model.es.md)

## Migraciones

* El procedimiento completo está en [docs/migrations.es.md](../../docs/migrations.es.md)
* Ensaya primero en gym-QAE y luego aplica en gym-dev. Corre las pruebas antes de migrar
* Usa la cadena de conexión del Session pooler de Supabase. Funciona en redes IPv4
* La contraseña de la base de datos va solo en `.env.dev.local` y `.env.qae.local`, nunca en un chat, un issue o un commit
* Los archivos `.env.*` los ignora git
* Una migración que ya se aplicó nunca se edita. Se corrige hacia adelante con una nueva
* Cómo agregar una tabla o una función de forma segura: ver [docs/data-model.es.md](../../docs/data-model.es.md)

## Reglas

* Toda tabla con datos personales se entrega con seguridad por fila y pruebas en el mismo pull request
* Una tabla creada sin políticas queda cerrada para todos. Los privilegios por defecto de `anon` y `authenticated` están revocados
* Los roles nunca se toman de metadatos que la persona pueda editar
* Toda función nueva en `app` o `public` revoca `EXECUTE` a `PUBLIC` y `anon`, y lo concede a `authenticated` solo cuando la app lo necesita

## Respaldos

* Respaldos locales cifrados con `pg_dump` y `gpg`. Ver [docs/backups.es.md](../../docs/backups.es.md)
* Los scripts son `scripts/backup.mjs` y `scripts/verify.mjs`

## Semilla de extremo a extremo

* `scripts/e2e-seed.mjs` y `scripts/e2e-cleanup.mjs` solo funcionan en gym-QAE y rechazan cualquier otra base de datos
* Solo se borran las cuentas marcadas como sintéticas
* Ver [docs/e2e.es.md](../../docs/e2e.es.md)

## Revisiones en un PostgreSQL real

* Estos scripts necesitan un PostgreSQL desechable en localhost. Rechazan cualquier host que no sea `localhost` o `127.0.0.1`
* `admin-concurrency.mjs` y `exercise-concurrency.mjs` borran todas las filas de `auth.users` entre escenarios
* Los tres scripts aplican un reemplazo mínimo de Supabase y todas las migraciones cuando la base de datos no tiene `public.profiles`
* Los dos scripts de concurrencia también rechazan una URL con query string y una base de datos que ya tenga cuentas, salvo con `CONFIRM_THROWAWAY_DB=yes`
* Nunca los apuntes a un proyecto de Supabase
* Crea un cluster desechable con `initdb -U postgres --auth=trust -E UTF8` y arráncalo en localhost, por ejemplo en el puerto 54329

### Dos admins a la vez

* `CONCURRENCY_DATABASE_URL=postgres://postgres@localhost:54329/postgres node packages/db/scripts/admin-concurrency.mjs`
* `CONCURRENCY_REPETITIONS` cambia las corridas por escenario. El valor por defecto es 5
* `--without-lock` es el control negativo. Debe llegar a cero admins e imprimir `CONTROL OK`
* Contexto: ADR 0011

### Funciones de ejercicios

* `CONCURRENCY_DATABASE_URL=postgres://postgres@localhost:54329/postgres node packages/db/scripts/exercise-concurrency.mjs`
* Revisa `public.delete_own_exercise`, `public.merge_own_exercise` y `app.fill_log_prescription` con dos conexiones reales
* `--without-lock` es el control negativo e imprime `CONTROL OK`
* Contexto: ADR 0023

### Tiempo de exportación

* `EXPORT_TIMING_DATABASE_URL=postgres://postgres@localhost:54330/postgres node packages/db/scripts/export-timing.mjs`
* Mide `public.export_my_data()` con cuentas sintéticas grandes
* `EXPORT_TIMING_TIMEOUT` cambia el tiempo límite de la sentencia. El valor por defecto es 8s
* `EXPORT_TIMING_REPEATS` cambia las corridas por tamaño. El valor por defecto es 3
* Contexto: ADR 0011
