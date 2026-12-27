English: [setup.md](setup.md)

# Guía de arranque

* Entornos y variables: [environments.es.md](environments.es.md)
* Migraciones: [migrations.es.md](migrations.es.md)
* Tareas operativas: [runbooks.es.md](runbooks.es.md)

## Requisitos

* Node 24.x, el campo `engines` de `package.json`
* El mínimo en CI es la versión exacta de `MIN_NODE` en `scripts/check-node-version.mjs`, hoy 24.24.0. El CI falla con un Node más antiguo
* Revisa tu versión con `node scripts/check-node-version.mjs`
* Vercel elige él mismo el parche de Node 24 y su panel solo muestra `24.x`. Cada build ejecuta antes `node scripts/check-node-version.mjs --report`, como la tarea de Turbo `//#node-version:report`, así que el registro de cada despliegue muestra la versión exacta y un aviso si es menor que `MIN_NODE`. El informe nunca detiene un despliegue
* pnpm 11.29.0, la versión exacta está en `packageManager` de `package.json`
* Git
* Un proyecto de Supabase de desarrollo, pide acceso al equipo

## Primer arranque

* Clona el repositorio y entra a la carpeta
* Activa los hooks del repositorio. Rechazan commits con firmas o menciones de IA:

```
git config core.hooksPath .githooks
```

* Instala las dependencias en la raíz:

```
pnpm install
```

## Variables de entorno

* La plantilla es `.env.example`. Nunca se sube un valor real
* Todo archivo `.env.*` está ignorado por git, salvo la plantilla
* Qué archivo tiene cada variable y qué usa cada entorno: [environments.es.md](environments.es.md)

Dónde encontrar cada valor en el panel de Supabase:

* URL y clave publicable: Project Settings, API
* Cadena de conexión: Connect, Session pooler. Se usa porque funciona en redes IPv4
* Si no recuerdas la contraseña de la base: Project Settings, Database, restablecer la contraseña

Reglas:

* La contraseña de la base nunca va en el chat, en un issue ni en un commit. Vive solo en los archivos `.env.dev.local` y `.env.qae.local` de `packages/db`
* El nombre del archivo no puede llevar espacios. Git no ignora un nombre con espacio
* La clave secreta de Supabase todavía no se usa, no la crees

## Correr la aplicación

```
cd apps/web
pnpm dev
```

* Abre `http://localhost:3000`

## Probar los correos de autenticación

* En Supabase, Authentication, URL Configuration, agrega `http://localhost:3000/**` a Redirect URLs
* Abre el enlace del correo en el mismo navegador donde pediste el correo
* Si un correo no llega, revisa la carpeta de spam
* Más detalle en [auth.md](auth.md)

## Comandos

Desde la raíz:

* `pnpm lint`
* `pnpm typecheck`
* `pnpm build`
* `pnpm test`
* `node scripts/check-docs-pairs.mjs` revisa que cada documento tenga su versión en español

Todos deben pasar antes de abrir un PR. Los primeros cuatro también corren en el CI.

Para correr de una vez todo lo que cubre el CI, usa `scripts/check-local.sh`:

* Ejecuta lint, typecheck, test, build, la revisión de pares de documentos, `pnpm audit --audit-level high` y `gitleaks git`
* Corre un paquete a la vez con 2 procesos de pruebas, para cuidar la memoria. Cambia los procesos con `CHECK_TEST_WORKERS`, por ejemplo `CHECK_TEST_WORKERS=4 scripts/check-local.sh`
* Cada paso corre aunque otro falle, y al final imprime un resumen corto
* El código de salida es 1 si algún paso falla
* Sin gitleaks el paso falla, porque el escaneo de secretos no debe omitirse por error. Define `ALLOW_SKIP_GITLEAKS=1` para omitirlo a propósito, y el paso queda como SKIPPED
* Instala gitleaks desde los releases oficiales en https://github.com/gitleaks/gitleaks/releases
* `pnpm audit` necesita red, así que sin conexión informa FAILED
* Revisa los archivos de tu copia de trabajo, así que córrelo sobre el commit exacto del PR tras fusionar la última `main`
* Úsalo mientras GitHub Actions esté bloqueado por facturación, ver la sección de facturación de [../CONTRIBUTING.es.md](../CONTRIBUTING.es.md)

Las pruebas de extremo a extremo corren solo en tu máquina, contra gym-QAE. Ver [e2e.md](e2e.md):

* `pnpm --filter @gym/web e2e:browsers`
* `pnpm --filter @gym/db e2e:seed`
* `pnpm --filter @gym/web e2e`
* `pnpm --filter @gym/db e2e:cleanup`

## Base de datos

* La raíz no tiene scripts `db:`. Córrelos dentro de `packages/db`, o usa `pnpm --filter @gym/db <script>`
* `pnpm db:generate` crea una migración a partir de `src/schema.ts`
* `pnpm db:migrate:qae` aplica las migraciones a gym-QAE
* `pnpm db:migrate:dev` las aplica a gym-dev
* `pnpm db:migrate` usa el `DATABASE_URL` del entorno y no lee ningún archivo
* `pnpm db:backup:dev`, `pnpm db:backup:qae` y `pnpm db:backup:verify` se describen en [backups.md](backups.md)
* El procedimiento completo está en [migrations.es.md](migrations.es.md)
* Toda tabla con datos personales lleva seguridad por fila y pruebas en el mismo PR

## Agentes

* Están en `.claude/agents`:
  * `dev` implementa issues con pruebas y commits limpios
  * `tech-lead` planifica, divide el trabajo en issues y decide la arquitectura
  * `reviewer-qa-security` revisa calidad, pruebas y seguridad antes de unir un PR
  * `reviewer-legal-privacy` hace una primera revisión legal y de privacidad de funciones con datos de salud, no sustituye a un abogado
  * `reviewer-health` hace una primera revisión del contenido de salud y su evidencia, no sustituye a un profesional de la salud
  * `security-watch` reúne los avisos públicos de seguridad para la revisión diaria, es de solo lectura, quien lo llama publica

## Reglas del equipo

* Lee [CONTRIBUTING.es.md](../CONTRIBUTING.es.md). Es obligatorio
* Nunca se suben datos personales reales. Los datos de salud son sensibles
* Las carpetas `Ejemplo referencia/` y `Ejemplo Emotes/` están en `.gitignore` a propósito. No las agregues
