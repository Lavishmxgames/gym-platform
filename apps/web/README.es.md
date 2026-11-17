English: [README.md](README.md)

# @gym/web

* La app web Next.js de la plataforma de gimnasio y nutrición
* Páginas, server actions, route handlers y los mensajes en español e inglés
* Visión de la arquitectura: [docs/architecture.es.md](../../docs/architecture.es.md)

## Scripts

* Se corren dentro de `apps/web`, o desde la raíz con `pnpm --filter @gym/web <script>`
* `pnpm dev`: inicia `next dev`, abre `http://localhost:3000`
* `pnpm build`: corre `next build`
* `pnpm start`: corre `next start`
* `pnpm lint`: corre ESLint
* `pnpm typecheck`: corre `next typegen` y luego `tsc --noEmit`
* `pnpm test`: corre las pruebas unitarias y de componentes con Vitest
* `pnpm e2e:browsers`: descarga Chromium para Playwright
* `pnpm e2e`: corre la suite de extremo a extremo con Playwright

## Variables de entorno

* Solo nombres. Los valores nunca se escriben en el repositorio
* Los valores van en `apps/web/.env.local`. La plantilla es `.env.example` en la raíz
* `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: el proyecto de Supabase
* `NEXT_PUBLIC_TURNSTILE_SITE_KEY`: opcional, activa el widget de CAPTCHA
* `CSP_ENFORCE`: opcional, bloquea las violaciones de la Content Security Policy en lugar de solo reportarlas
* `NUTRITION_ENABLED`: solo servidor, el interruptor de lanzamiento de la función de nutrición
* La suite de extremo a extremo lee las variables `E2E_` de `apps/web/.env.e2e.local`
* Significado de cada variable y dónde se define: [docs/environments.es.md](../../docs/environments.es.md)

## Correr la app

* Primero instala y configura el proyecto: [docs/setup.es.md](../../docs/setup.es.md)
* Después corre `pnpm dev` dentro de `apps/web`

## Pruebas

* `pnpm test` corre los archivos `src/**/*.test.ts` y `e2e/**/*.test.ts` con el archivo de preparación `src/test-setup.ts`
* Las pruebas no necesitan una base de datos
* Las reglas de políticas y de la base de datos se prueban en `packages/db`

## Pruebas de extremo a extremo

* Corren solo contra el proyecto gym-QAE, y `e2e/guard.ts` rechaza cualquier otro
* El orden habitual es: `pnpm --filter @gym/web e2e:browsers`, `pnpm --filter @gym/db e2e:seed`, `pnpm --filter @gym/web e2e`, `pnpm --filter @gym/db e2e:cleanup`
* Agrega `E2E_SUPABASE_PUBLISHABLE_KEY` a mano en `apps/web/.env.e2e.local` antes de correr. El orden exacto está en el documento siguiente
* Pasos completos y reglas: [docs/e2e.md](../../docs/e2e.md)

## Compilación

* `pnpm build` corre `next build`
* `next.config.mjs` transpila `@gym/shared`, que publica fuentes TypeScript

## Estructura

* `src/app/[locale]/`: páginas. Las páginas con sesión están en `app/`
* `src/app/actions/`: server actions
* `src/app/api/` y `src/app/auth/`: route handlers
* `src/components/`: componentes React
* `src/lib/`: carga de datos, utilidades y los clientes de Supabase
* `src/i18n/`: configuración de next-intl
* `src/proxy.ts`: el proxy
* `messages/`: `es.json` y `en.json`. Los dos archivos deben tener las mismas claves
* `e2e/`: pruebas de Playwright y la guarda
* `public/`: íconos

## Reglas

* Todo texto que lee la persona pasa por next-intl, con claves en los dos archivos de mensajes
* Los datos se leen y escriben con supabase-js y la sesión de la persona. La app no importa `@gym/db`
* Los esquemas de validación vienen de `@gym/shared`
