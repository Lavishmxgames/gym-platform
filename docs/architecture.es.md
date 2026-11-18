English: [architecture.md](architecture.md)

# Arquitectura

* Un mapa breve del monorepo y de cómo una petición llega a los datos
* Decisiones: [ADR 0001](adr/0001-monorepo.md), [ADR 0005](adr/0005-drizzle-as-orm.md), [ADR 0007](adr/0007-data-access-through-supabase-js.md)
* Índice de todos los documentos: [README.es.md](README.es.md)

## Monorepo

* Workspaces de pnpm y Turborepo, ver `pnpm-workspace.yaml` y `turbo.json`
* Workspaces: `apps/*` y `packages/*`
* `apps/mobile` está planeada en el ADR 0001 y todavía no existe

| Carpeta | Paquete | Qué es |
| --- | --- | --- |
| `apps/web` | `@gym/web` | App Next.js: páginas, server actions, route handlers y mensajes en español e inglés |
| `packages/db` | `@gym/db` | Esquema de Drizzle, migraciones SQL, políticas y pruebas de la base de datos |
| `packages/shared` | `@gym/shared` | Esquemas zod y lógica pura que usan la app web y las pruebas de la base de datos |

* Los scripts de la raíz corren con Turborepo: `build`, `lint`, `typecheck` y `test`
* Detalle de cada paquete: [apps/web/README.es.md](../apps/web/README.es.md), [packages/shared/README.es.md](../packages/shared/README.es.md), [packages/db/README.es.md](../packages/db/README.es.md)

### Dependencias entre paquetes del workspace

```mermaid
flowchart LR
  web["@gym/web"]
  shared["@gym/shared"]
  db["@gym/db"]
  zod["zod"]
  web -->|dependencia| shared
  db -.->|dependencia de desarrollo, pruebas| shared
  shared -->|dependencia| zod
```

* Tomado de los archivos `package.json`
* `@gym/web` también tiene `zod` como dependencia directa, no dibujada
* `@gym/web` no depende de `@gym/db`. Una búsqueda de `@gym/db` en `apps/web` solo encuentra texto en dos archivos de `apps/web/e2e`, sobre el comando de la semilla
* `@gym/db` usa `@gym/shared` solo en las pruebas, para comprobar que la base de datos acepta lo que aceptan los esquemas

### Por qué los paquetes publican fuentes TypeScript

* `main` y `types` de `@gym/shared` y `@gym/db` apuntan a `./src/index.ts`
* No hay un paso de compilación antes de correr la app
* `apps/web/next.config.mjs` lista `@gym/shared` en `transpilePackages`, así que Next.js lo compila junto con la app
* El script `build` de cada paquete compila con `tsconfig.build.json`. Turborepo guarda esa salida en caché en `dist/`

## Camino de una petición

```mermaid
flowchart LR
  browser["Navegador"]
  proxy["Proxy: src/proxy.ts"]
  code["Página, server action o route handler"]
  client["supabase-js con la sesión de la persona"]
  rls["PostgreSQL con seguridad a nivel de fila"]
  browser --> proxy --> code --> client --> rls
```

* El proxy pone la Content Security Policy con un nonce, renueva la cookie de sesión y maneja el idioma (next-intl)
* El proxy no autoriza nada. Ha tenido avisos de evasión, así que el acceso lo decide la base de datos
* Las páginas, las server actions y los route handlers crean un cliente con `createClient()` de `apps/web/src/lib/supabase/server.ts`
* Ese cliente se construye con las cookies de la petición, así que cada consulta corre como la persona y se aplica la seguridad a nivel de fila
* El matcher del proxy omite `api`, `auth`, `trpc`, `_next`, `_vercel`, los manifiestos, los íconos, `favicon.ico` y `robots.txt`
* Una página identifica a la persona con su propia revisión de sesión. El layout de `/app` no autoriza
* La seguridad a nivel de fila es la autoridad. Ver [data-model.es.md](data-model.es.md) y el [ADR 0007](adr/0007-data-access-through-supabase-js.md)

### Para qué sirve Drizzle

* `packages/db` tiene el esquema (`src/schema.ts`), las migraciones SQL (`drizzle/`) y las pruebas de la base de datos
* Drizzle crea y aplica migraciones. La app web no importa `@gym/db` y no tiene consultas de Drizzle
* Los tipos de las filas que lee la app web salen de esquemas zod con `z.infer`
* Procedimiento de migraciones: [migrations.es.md](migrations.es.md)

### Dónde viven los esquemas zod y la lógica pura

* En `packages/shared/src`, exportados desde su `index.ts`
* La app web y las pruebas los importan desde `@gym/shared`
* Las entradas se validan con zod antes de llegar a la base de datos. Detalle: [packages/shared/README.es.md](../packages/shared/README.es.md)

## Server actions y route handlers

* Cada archivo de server actions en `apps/web/src/app/actions` empieza con `"use server"`
* Los route handlers se usan para los cuatro casos de la lista de abajo

### Los 17 archivos de server actions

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

### Los 4 route handlers

* `src/app/api/csp-report/route.ts`: `POST`, recibe los reportes de Content Security Policy
* `src/app/auth/callback/route.ts`: `GET`, cambia el código del correo de confirmación por una sesión
* `src/app/[locale]/app/account/export/route.ts`: `POST`, descarga la exportación de la cuenta
* `src/app/[locale]/manifest.webmanifest/route.ts`: `GET`, el manifiesto web de cada idioma

## Estructura de apps/web/src

| Ruta | Contenido |
| --- | --- |
| `app/[locale]/` | Páginas públicas (inicio, login, signup, forgot-password, privacy, account-deleted) y `app/` para las páginas con sesión |
| `app/[locale]/app/` | Hoy, registro, programas (con los ejercicios), progreso, máximos, check-in, nutrición, cuenta, ajustes y consentimiento |
| `app/actions/` | Server actions y sus pruebas |
| `app/api/`, `app/auth/` | Route handlers fuera de la carpeta del idioma |
| `app/globals.css` | Importación de Tailwind y los tokens de diseño |
| `components/` | Componentes React, `ui/` tiene las piezas base |
| `lib/` | Carga de datos, formato, clientes de Supabase (`lib/supabase`), CSP, puerta de consentimiento e interruptor de lanzamiento |
| `i18n/` | Rutas de next-intl, configuración de la petición y navegación |
| `proxy.ts` | El proxy |

* Los mensajes están en `apps/web/messages/es.json` y `apps/web/messages/en.json`
* Las pruebas de extremo a extremo están en `apps/web/e2e`, ver [e2e.md](e2e.md)
* El español es el idioma por defecto, el inglés es el segundo

## Reglas que cruzan toda la app

### Interruptor de lanzamiento

* La función de nutrición está apagada, salvo que la variable de servidor `NUTRITION_ENABLED` sea exactamente `true`
* Se lee en `apps/web/src/lib/nutrition-switch.ts`, solo en el servidor
* Si está apagada, la entrada de navegación se oculta, toda página de nutrición responde 404 para una persona con sesión y consentimiento
* Si está apagada, cada acción de nutrición se niega antes de tocar la base de datos
* Detalle: [release-switch.es.md](release-switch.es.md)

### Puerta de consentimiento

* Una persona con sesión y sin consentimiento de privacidad va a `/app/consent`
* La puerta está en `apps/web/src/lib/consent-gate.ts` y corre en el layout de `/app` y en cada página privada
* Es la experiencia, no la autoridad. Los datos quedan protegidos por la seguridad a nivel de fila de todas formas
* Decisión: [ADR 0021](adr/0021-privacy-consent-gate-for-accounts-without-consent.md)

## Documentos relacionados

* Entornos y variables: [environments.es.md](environments.es.md)
* Modelo de datos y seguridad a nivel de fila: [data-model.es.md](data-model.es.md)
* Base de seguridad: [security.es.md](security.es.md)
* Puesta en marcha: [setup.es.md](setup.es.md)

## Dónde cambio X

| Quiero cambiar | Voy a |
| --- | --- |
| Una ruta o una página | `apps/web/src/app/[locale]/` |
| Un texto que lee la persona | `apps/web/messages/es.json` y `apps/web/messages/en.json`, los dos archivos |
| Una tabla, una columna o una migración | `packages/db/src/schema.ts` y `packages/db/drizzle/`, ver [migrations.es.md](migrations.es.md) |
| Una política de acceso | Una migración SQL nueva en `packages/db/drizzle/`, ver [data-model.es.md](data-model.es.md) |
| Un token de diseño (color, escala de texto) | Bloque `@theme` de `apps/web/src/app/globals.css`, ver el [ADR 0014](adr/0014-design-direction-stone-and-royal-blue.md) |
| Un ejercicio del catálogo | `packages/db/src/catalog/` y una migración, ver [exercise-catalog.es.md](exercise-catalog.es.md) |
| Un esquema de validación o una regla pura | `packages/shared/src` |
| Una server action | `apps/web/src/app/actions/` |
