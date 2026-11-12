# Setup guide / Guia de arranque

* [Espanol](#espanol)
* [English](#english)

## Espanol

### Requisitos

* Node 24.x
* pnpm 11.10.0, la version exacta esta en `packageManager` de `package.json`
* Git
* Un proyecto de Supabase de desarrollo, pide acceso al equipo

### Primer arranque

* Clona el repositorio y entra a la carpeta
* Activa los hooks del repositorio, rechazan commits con firmas o menciones de IA:

```
git config core.hooksPath .githooks
```

* Instala las dependencias en la raiz:

```
pnpm install
```

### Variables de entorno

* La plantilla es `.env.example`, nunca se sube un valor real
* Todo archivo `.env.*` esta ignorado por git, salvo la plantilla
* `apps/web/.env.local`, valores publicos que lee Next.js:
  * `NEXT_PUBLIC_SUPABASE_URL`
  * `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  * `CSP_ENFORCE` es opcional, con `true` la politica de contenido bloquea en vez de solo avisar, ver ADR 0008
  * `NEXT_PUBLIC_TURNSTILE_SITE_KEY` es opcional y publica por diseno: sin ella no hay CAPTCHA y nada cambia. Se despliega ANTES de activar el CAPTCHA en Supabase, ver `docs/pilot-invitations.md` y ADR 0020
* `packages/db/.env.dev.local` y `packages/db/.env.qae.local`, solo para migraciones, uno por base de datos:
  * `.env.dev.local` apunta a gym-dev, la base de la app publicada, asi que cualquier cosa que se aplique ahi llega a la gente del piloto
  * `.env.qae.local` apunta a gym-QAE, la base de pruebas, para ensayar migraciones y pruebas de extremo a extremo
  * `DATABASE_URL`, la cadena de conexion del Session pooler, una sola linea en cada archivo
  * Da acceso total a la base, nunca lleva el prefijo `NEXT_PUBLIC_`
  * `pnpm db:migrate:qae` y `pnpm db:migrate:dev` cargan cada archivo, `pnpm db:migrate` a secas solo lee `DATABASE_URL` del entorno (CI y servidores). Se ensaya siempre primero en QAE

Donde encontrar cada valor en el panel de Supabase:

* URL y clave publicable: Project Settings, API
* Cadena de conexion: Connect, Session pooler, se usa porque funciona en redes IPv4
* Si no recuerdas la contrasena de la base: Project Settings, Database, restablecer la contrasena

Reglas:

* La contrasena no va en el chat, en un issue ni en un commit, solo en los archivos `.env.dev.local` y `.env.qae.local` de `packages/db`
* El nombre del archivo no puede llevar espacios: uno con espacio no lo ignora git
* La clave secreta de Supabase no se usa todavia, no la crees

### Correr la aplicacion

```
cd apps/web
pnpm dev
```

* Abre `http://localhost:3000`

### Probar los correos de autenticacion

* En Supabase, Authentication, URL Configuration, agrega `http://localhost:3000/**` a Redirect URLs
* Abre el enlace del correo en el mismo navegador donde pediste el correo
* El servicio de correo por defecto de Supabase tiene un limite bajo de envios por hora, espera un rato si dejan de llegar
* Mas detalle en [auth.md](auth.md)

### Comandos

Desde la raiz:

* `pnpm lint`
* `pnpm typecheck`
* `pnpm build`
* `pnpm test`

Las cuatro deben pasar antes de abrir un PR.

### Base de datos

* Todo el flujo esta en `packages/db`, ver su README
* Cambia `src/schema.ts` y corre `pnpm db:generate` para crear la migracion
* Para politicas y funciones: `pnpm exec drizzle-kit generate --custom --name=nombre`
* `pnpm db:migrate:qae` aplica las migraciones a gym-QAE y `pnpm db:migrate:dev` a gym-dev (la base de la app publicada), `pnpm db:migrate` a secas usa el `DATABASE_URL` del entorno. Corre estos comandos dentro de `packages/db`
* Una migracion ya aplicada nunca se edita, se corrige hacia adelante con una nueva
* Aplica migraciones solo desde un `main` limpio
* Revisa antes los datos existentes que la migracion pueda afectar
* Despues de aplicar, verifica la seguridad por fila contra el proyecto real
* Toda tabla con datos personales lleva seguridad por fila y pruebas en el mismo PR

### Agentes

* Estan en `.claude/agents`:
  * `dev`: implementa issues con pruebas y commits limpios
  * `tech-lead`: planifica, divide en issues y decide arquitectura
  * `reviewer-qa-security`: revisa calidad, pruebas y seguridad antes de unir un PR

### Reglas del equipo

* Lee [CONTRIBUTING.md](../CONTRIBUTING.md), es obligatorio
* Ramas `feat/`, `fix/`, `chore/` o `docs/`, `main` solo recibe PRs
* Commits en ingles con Conventional Commits
* PR y reviews en espanol primero y luego ingles
* Nunca coautor, firma ni mencion a una herramienta de IA
* Los datos de salud son sensibles, nunca se suben datos personales reales
* Las carpetas `Ejemplo referencia/` y `Ejemplo Emotes/` no estan en git a proposito, no las subas

## English

### Requirements

* Node 24.x
* pnpm 11.10.0, the exact version is in `packageManager` of `package.json`
* Git
* A development Supabase project, ask the team for access

### First run

* Clone the repository and enter the folder
* Enable the repository hooks, they reject commits with signatures or AI mentions:

```
git config core.hooksPath .githooks
```

* Install the dependencies at the root:

```
pnpm install
```

### Environment variables

* The template is `.env.example`, a real value is never committed
* Every `.env.*` file is ignored by git, except the template
* `apps/web/.env.local`, public values read by Next.js:
  * `NEXT_PUBLIC_SUPABASE_URL`
  * `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  * `CSP_ENFORCE` is optional, with `true` the content policy blocks instead of only reporting, see ADR 0008
  * `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is optional and public by design: without it there is no CAPTCHA and nothing changes. Deploy it BEFORE turning CAPTCHA on in Supabase, see `docs/pilot-invitations.md` and ADR 0020
* `packages/db/.env.dev.local` and `packages/db/.env.qae.local`, for migrations only, one per database:
  * `.env.dev.local` points to gym-dev, the database of the published app, so anything applied there reaches the pilot people
  * `.env.qae.local` points to gym-QAE, the test database, to rehearse migrations and end to end tests
  * `DATABASE_URL`, the Session pooler connection string, a single line in each file
  * It gives full access to the database, never use the `NEXT_PUBLIC_` prefix
  * `pnpm db:migrate:qae` and `pnpm db:migrate:dev` load each file, plain `pnpm db:migrate` only reads `DATABASE_URL` from the environment (CI and servers). Always rehearse on QAE first

Where to find each value in the Supabase dashboard:

* URL and publishable key: Project Settings, API
* Connection string: Connect, Session pooler, used because it works on IPv4 networks
* If you do not remember the database password: Project Settings, Database, reset the password

Rules:

* The password never goes in the chat, in an issue or in a commit, only in the `.env.dev.local` and `.env.qae.local` files of `packages/db`
* The file name must not contain spaces: git does not ignore a name with a space
* The Supabase secret key is not used yet, do not create it

### Run the app

```
cd apps/web
pnpm dev
```

* Open `http://localhost:3000`

### Test the authentication emails

* In Supabase, Authentication, URL Configuration, add `http://localhost:3000/**` to Redirect URLs
* Open the email link in the same browser where you requested the email
* The default Supabase email service has a low hourly send limit, wait a while if emails stop arriving
* More detail in [auth.md](auth.md)

### Commands

From the root:

* `pnpm lint`
* `pnpm typecheck`
* `pnpm build`
* `pnpm test`

All four must pass before opening a PR.

### Database

* The whole flow lives in `packages/db`, see its README
* Change `src/schema.ts` and run `pnpm db:generate` to create the migration
* For policies and functions: `pnpm exec drizzle-kit generate --custom --name=my_change`
* `pnpm db:migrate:qae` applies the migrations to gym-QAE and `pnpm db:migrate:dev` to gym-dev (the database of the published app), plain `pnpm db:migrate` uses the `DATABASE_URL` of the environment. Run these commands inside `packages/db`
* A migration that already ran is never edited, fix forward with a new one
* Apply migrations only from a clean `main`
* Check first the existing data the migration may affect
* After applying, verify row level security against the real project
* Every table with personal data ships with row level security and tests in the same PR

### Agents

* They live in `.claude/agents`:
  * `dev`: implements issues with tests and clean commits
  * `tech-lead`: plans, splits work into issues and decides architecture
  * `reviewer-qa-security`: reviews quality, tests and security before a PR is merged

### Team rules

* Read [CONTRIBUTING.md](../CONTRIBUTING.md), it is binding
* Branches `feat/`, `fix/`, `chore/` or `docs/`, `main` only takes PRs
* Commits in English with Conventional Commits
* PRs and reviews in Spanish first, then English
* Never a co-author line, signature or mention of an AI tool
* Health data is sensitive, real personal data is never committed
* The folders `Ejemplo referencia/` and `Ejemplo Emotes/` are intentionally not in git, do not add them
