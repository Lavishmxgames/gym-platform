English: [environments.md](environments.md)

# Entornos

* Pasos de arranque: [setup.es.md](setup.es.md)
* Aquí nunca se escriben valores. Solo nombres y lugares

## Entornos y proyectos de Supabase

* Local: el proyecto indicado en `apps/web/.env.local`. Ver [setup.es.md](setup.es.md)
* gym-dev: la base de la aplicación publicada. Vercel Production la usa. Las migraciones llegan con `packages/db/.env.dev.local`
* gym-QAE: la base de pruebas. Vercel Preview la usa. Los ensayos de migraciones y las pruebas de extremo a extremo la usan
* Región, confirmada en los paneles el 2026-12-24: Supabase `eu-central-1` (Fráncfort) y las funciones de Vercel `fra1` (Fráncfort). El aviso de privacidad indica ambas, así que si una cambia, cambia también el aviso y su versión
* La región está fijada en `apps/web/vercel.json` con `"regions": ["fra1"]`, así que un cambio en el panel no puede mover las funciones. El archivo está en CODEOWNERS y una prueba lo comprueba
* Vercel lee `vercel.json` desde el Root Directory del proyecto, que debe ser `apps/web`. Compruébalo al enlazar un proyecto nuevo de Vercel y mantén también `fra1` en los ajustes del proyecto
* Vercel Production: gym-dev. El proyecto de Vercel está enlazado al repositorio `Lavishmxgames/gym-platform` desde el 2026-12-24 y Production sigue la rama `main`
* Vercel Preview: gym-QAE. la protección de despliegues está activa en Preview
* Vercel omite el build cuando todo lo cambiado desde el último despliegue correcto de la rama es documentación: `*.md`, `docs/` y `.claude/` (`scripts/vercel-ignore-build.mjs`). Solo se omiten builds de Preview, Production siempre construye. Ante la duda construye, también al redesplegar el mismo commit y si el último despliegue quedó a más de unos 10 commits. Tras cambiar una variable de Preview, redespliega el último despliegue construido y no uno omitido
* El primer despliegue de una rama construye, porque no hay con qué comparar. Las ramas `docs/**` nunca se despliegan, así que no pongas código en ellas
* Un build omitido sigue contando en la cuota de despliegues de Vercel. Solo la regla `docs/**` evita el despliegue
* Necesita "Enable access to System Environment Variables" activo en el proyecto de Vercel. Sin eso todos los builds corren
* La versión de Node en Vercel es 24.x
* Supabase envía los correos de autenticación con un SMTP propio, Brevo
* El plan de Supabase es Free y no tiene respaldos automáticos. Se usan respaldos locales cifrados, ver [backups.md](backups.md) y el ADR 0031

Estado configurado a mano en el panel de Vercel:

* Revisado el 2026-11-16: Production y Preview tenían cada uno `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, y ninguna otra variable
* `NUTRITION_ENABLED` vale `true` solo en Production, desde el 2026-11-30. `CSP_ENFORCE` no está definida en ningún entorno de Vercel
* `NEXT_PUBLIC_TURNSTILE_SITE_KEY` está definida solo en Production, desde el 2026-12-01

## Variables

### apps/web/.env.local

* `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  * Obligatorias. `apps/web/src/lib/supabase/env.ts` lanza un error si falta alguna
  * Las dos son públicas y seguras para el navegador. La seguridad por fila protege los datos
  * Una compilación sin ellas no falla. Solo falla una petición que las necesita
* `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
  * Opcional. Sin ella no hay CAPTCHA y nada cambia
  * Pública por diseño. Se define en Vercel solo para Production, nunca para Preview
  * Los valores `NEXT_PUBLIC_` se leen al compilar la aplicación, así que hay que volver a desplegar después de cambiarlos
  * Pasos: [runbooks.es.md](runbooks.es.md) y [pilot-invitations.md](pilot-invitations.md)
* `CSP_ENFORCE`
  * Opcional. Con el texto exacto `true` la política de contenido bloquea las violaciones. Si no, solo las reporta
  * Código: `apps/web/src/lib/csp.ts`. Decisión: ADR 0008
* `AUTH_THROTTLE_SECRET`
  * Obligatoria, solo de servidor, nunca `NEXT_PUBLIC_`. Al menos 32 caracteres aleatorios. Da clave a los hashes de los límites de intentos de inicio de sesión y recuperación
  * Sin ella, inicio de sesión y recuperación responden "no disponible". No hay valor por defecto. Defínela en Vercel para Production y Preview y en `apps/web/.env.local`
  * Código: `apps/web/src/lib/auth-throttle.ts`. Decisión: ADR 0044. No es una contraseña de base de datos, rotarla solo reinicia los contadores
* `NUTRITION_ENABLED`
  * Opcional, solo del servidor, nunca `NEXT_PUBLIC_`. Toda la función de nutrición se enciende solo cuando el valor es exactamente `true`
  * Código: `apps/web/src/lib/nutrition-switch.ts`. Decisión: ADR 0029, adenda
  * Para probarla en local, defínela en `apps/web/.env.local`. Ver [nutrition.md](nutrition.md)
  * Se enciende en Production solo después de la revisión de salud. Ver [runbooks.es.md](runbooks.es.md)

### packages/db/.env.dev.local y packages/db/.env.qae.local

* `DATABASE_URL`
  * La cadena de conexión del Session pooler, una línea en cada archivo. Da acceso total a la base
  * `.env.dev.local` apunta a gym-dev. `.env.qae.local` apunta a gym-QAE
  * Las migraciones y los respaldos la usan desde los dos archivos. Los scripts de siembra y limpieza de extremo a extremo usan solo el archivo de QAE. Nunca `NEXT_PUBLIC_`
  * `pnpm db:migrate` lee `DATABASE_URL` del entorno y no lee ningún archivo. `packages/db/drizzle.config.ts` explica por qué
  * No se entrega a GitHub Actions. Ver [e2e.md](e2e.md)

### apps/web/.env.e2e.local

* Solo para gym-QAE, nunca gym-dev ni Production. Ver [e2e.md](e2e.md)
* `E2E_SUPABASE_URL` y las variables `E2E_` de las cuentas las escribe el script de siembra
* `E2E_SUPABASE_PUBLISHABLE_KEY` se agrega a mano
* `apps/web/e2e/guard.ts` rechaza cualquier proyecto que no sea gym-QAE

### Otras

* `SUPABASE_SECRET_KEY`: no se usa. No la crees
* `PRIVACY_NOTICE_FINAL`: se define como `1` en las pruebas el día que el aviso de privacidad llega a las personas reales. El CI normal la deja sin definir
* `QAE_ENV_FILE`: ruta de un `.env.qae.local` de otra copia del repositorio, la lee `packages/db/scripts/e2e-common.mjs`
* `BACKUP_TEST_PASSPHRASE_FILE`: solo para ensayos de respaldo en gym-QAE. Ver [backups.md](backups.md)
* `CONCURRENCY_DATABASE_URL`, `CONCURRENCY_REPETITIONS` y `CONFIRM_THROWAWAY_DB`: para los scripts de concurrencia, solo contra un PostgreSQL local desechable. Ver `packages/db/README.md`

## Quién cambia qué

* Las variables de Vercel, los ajustes del panel de Supabase y los de Cloudflare los cambia a mano el dueño. Ver [pilot-invitations.md](pilot-invitations.md)
* Las migraciones se ensayan en gym-QAE y después se aplican a gym-dev. Un agente nunca aplica un archivo de migración. Ver [migrations.es.md](migrations.es.md)
* El código y los documentos cambian con pull requests que se unen con squash. Ver [CONTRIBUTING.es.md](../CONTRIBUTING.es.md)
* `main` está protegida por un ruleset de GitHub: solo la persona dueña fusiona en ella. Los cambios van por pull requests y se fusionan con squash
