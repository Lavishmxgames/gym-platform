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
* `packages/db/.env.local`, solo para migraciones:
  * `DATABASE_URL`, la cadena de conexion del Session pooler
  * Da acceso total a la base, nunca lleva el prefijo `NEXT_PUBLIC_`

Donde encontrar cada valor en el panel de Supabase:

* URL y clave publicable: Project Settings, API
* Cadena de conexion: Connect, Session pooler, se usa porque funciona en redes IPv4
* Si no recuerdas la contrasena de la base: Project Settings, Database, restablecer la contrasena

Reglas:

* La contrasena no va en el chat, en un issue ni en un commit, solo en `.env.local`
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
* `pnpm db:migrate` aplica las migraciones a `DATABASE_URL`, corre ambos comandos dentro de `packages/db`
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
* `packages/db/.env.local`, for migrations only:
  * `DATABASE_URL`, the Session pooler connection string
  * It gives full access to the database, never use the `NEXT_PUBLIC_` prefix

Where to find each value in the Supabase dashboard:

* URL and publishable key: Project Settings, API
* Connection string: Connect, Session pooler, used because it works on IPv4 networks
* If you do not remember the database password: Project Settings, Database, reset the password

Rules:

* The password never goes in the chat, in an issue or in a commit, only in `.env.local`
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
* `pnpm db:migrate` applies the migrations to `DATABASE_URL`, run these commands inside `packages/db`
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
