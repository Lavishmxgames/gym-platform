English: [runbooks.md](runbooks.md)

# Guías operativas

* Listas cortas de pasos para tareas operativas. Entornos: [environments.es.md](environments.es.md)
* Nunca escribas una contraseña, una llave ni una cadena de conexión en un chat, un issue, un PR o un commit
* Registra cada tarea en el registro del proyecto en Notion

## Una persona perdió su segundo factor

Detalle completo y el caso del teléfono de la persona dueña: [mfa.md](mfa.md). Solo la persona dueña puede quitar un factor, en el panel de Supabase (Authentication, Users).

## Agregar una persona al piloto

Detalle completo: [pilot-invitations.md](pilot-invitations.md).

1. En el proyecto de Supabase que usa la aplicación publicada (gym-dev), abre Authentication, Users, Add user, Create new user
2. Escribe el correo de la persona y una contraseña temporal larga y al azar, de al menos 15 caracteres. Un gestor de contraseñas puede generarla
3. Marca "Auto Confirm User" y crea el usuario
4. Entrega la contraseña temporal por un canal distinto del que avisó de la cuenta. Nunca un chat de grupo. Pide a la persona que borre el mensaje
5. La persona inicia sesión y acepta el consentimiento de privacidad cuando se lo pidan
6. La persona abre Mi cuenta, Seguridad, y cambia la contraseña temporal
7. Comprueba que la contraseña temporal ya no funciona

## Rotar una contraseña de la base o una llave filtrada

Contraseña de la base:

1. En Supabase, abre el proyecto que contiene el secreto, luego Project Settings, Database, y restablece su contraseña
2. Copia la nueva cadena de conexión del Session pooler desde Connect
3. Reemplaza la única línea `DATABASE_URL` en `packages/db/.env.dev.local` o `packages/db/.env.qae.local`
4. Comprueba el valor nuevo con un comando que se conecta
   * `pnpm db:backup:qae` o `pnpm db:backup:dev` dentro de `packages/db` sirve
   * Escribe un archivo de volcado cifrado y pide una frase de paso
   * Corre `pnpm db:backup:verify -- <archivo>` sobre él. Borra el archivo si no lo necesitas
5. Si otra copia del repositorio usa el archivo con `QAE_ENV_FILE`, actualiza también ese archivo
6. Si el valor llegó a git, a un chat o a un issue, avisa al dueño. Bórralo del lugar donde se publicó
7. Registra qué se filtró, dónde y cuándo se rotó

Llaves:

* La clave publicable es pública por diseño. Viaja al navegador
* La clave secreta de Supabase no se usa. Si se creó una, bórrala en el panel de Supabase
* Para reemplazar una clave publicable, cambia `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` en Vercel y en tus archivos locales, y vuelve a desplegar. Los valores `NEXT_PUBLIC_` se leen al compilar
* Para gym-QAE, actualiza también `E2E_SUPABASE_PUBLISHABLE_KEY` en `apps/web/.env.e2e.local`

## Cerrar sesión en todos los dispositivos y el límite del token de acceso

Decisión: ADR 0032. Código: `apps/web/src/app/actions/sign-out-everywhere.ts`.

1. La persona inicia sesión en un dispositivo de confianza
2. Abre Mi cuenta, Seguridad, pulsa "Cerrar sesión en todos los dispositivos" y confirma
3. Todos los dispositivos, este incluido, deberán iniciar sesión otra vez
4. Si el dispositivo fue robado o la contraseña se filtró, también cambia la contraseña

Límites:

* El cierre de sesión del menú cierra solo el dispositivo actual
* "Cerrar sesión en todos los dispositivos" revoca todos los tokens de refresco. No revoca los tokens de acceso ya emitidos
* Un token de acceso copiado funciona hasta que vence. Por defecto es una hora. Ver [auth.md](auth.md)
* Acortar la duración del token es un ajuste del panel de Supabase que cambia el dueño

## Restaurar desde un respaldo

Detalle completo: [backups.md](backups.md).

1. Nunca restaures encima de gym-dev. Restaura en un proyecto de Supabase nuevo y vacío, en la misma región
2. Abre el archivo cifrado solo con la frase de paso, guardada aparte de él
3. Sigue el orden de restauración de [backups.md](backups.md). El paso 4 de ese orden se hace siempre, aunque el paso 3 falle a la mitad
4. Compara con el origen el número de filas por tabla, las políticas y los permisos
5. Inicia sesión con una cuenta de prueba y comprueba que una persona no ve los datos de otra
6. Apunta las variables de la aplicación al proyecto nuevo y vuelve a configurar los proveedores de Auth, el SMTP, el CAPTCHA y las URL de redirección. Un respaldo no los incluye

## Responder a una alerta de Dependabot o de auditoría

Reglas: [CONTRIBUTING.es.md](../CONTRIBUTING.es.md) y [security.md](security.md). Para una falla sin corrección: [zero-day-response.es.md](zero-day-response.es.md).

1. Lee el aviso. Averigua si nuestro código llega a la parte afectada
2. Si existe una versión corregida, actualízala en una rama `chore/` o `fix/`. Los PR de Dependabot siguen las mismas reglas
3. En GitHub Actions, conserva el SHA completo del commit y la versión en un comentario
4. Corre `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`
5. Si no hay corrección y el paquete es solo una herramienta de desarrollo, escribe el hallazgo en "Known audit findings" de [security.md](security.md). `pnpm-workspace.yaml` tiene los overrides
6. Si hacen falta cambios de código, abre un issue con la etiqueta `type: security`
7. Registra la alerta y la acción en la página de Notion "Boletin de ciberseguridad"

Notas:

* El paso de auditoría falla con severidad alta. Los hallazgos moderados se revisan a mano
* Las versiones nuevas de dependencias esperan 24 horas antes de instalarse (`minimumReleaseAge`)

## Subir el mínimo de Node

1. Lee el lanzamiento de seguridad de Node.js que quieres exigir
2. En `scripts/check-node-version.mjs`, cambia `MIN_NODE` y el comentario que nombra el lanzamiento
3. Corre `node scripts/check-node-version.mjs` y `node --test scripts/check-node-version.test.mjs`
4. Actualiza la versión escrita en [setup.es.md](setup.es.md) y [setup.md](setup.md)
5. Abre un PR. El CI y el trabajo semanal de seguridad corren la misma revisión y fallan por debajo del mínimo
6. Avisa al equipo que actualice su Node local

## Activar el CAPTCHA

Detalle completo y lista de control: [pilot-invitations.md](pilot-invitations.md), parte 3. El orden importa.

0. Fusiona y despliega el aviso de privacidad que nombra a Cloudflare, con su versión nueva, ver ADR 0012
1. Crea un widget de Cloudflare Turnstile solo para el dominio de Production
2. En Vercel, agrega `NEXT_PUBLIC_TURNSTILE_SITE_KEY` solo para Production, nunca para Preview
3. Vuelve a desplegar
4. Revisa `/es/login` y `/es/forgot-password` en Production, también a 320 px de ancho
5. Revisa en el reporte de la política de contenido que no haya violaciones nuevas
6. Solo entonces, en Supabase, abre Authentication, Attack Protection, activa CAPTCHA protection y pega la clave secreta
7. Prueba el inicio de sesión y el cambio de contraseña en Mi cuenta
8. Si el inicio de sesión falla, apaga primero la protección CAPTCHA en Supabase

La clave secreta va solo en el panel de Supabase. Nunca en el repositorio ni en Vercel.

## Encender el interruptor de lanzamiento

El interruptor es `NUTRITION_ENABLED`. Decisión: ADR 0029, adenda. Código: `apps/web/src/lib/nutrition-switch.ts`. Está encendido en Production desde el 2026-11-30, ver [release-switch.es.md](release-switch.es.md).

1. Espera la aprobación por escrito de la persona revisora de salud. Ver [nutrition-copy-review.md](nutrition-copy-review.md)
2. En Vercel, agrega `NUTRITION_ENABLED` para Production con el texto exacto `true`
3. Nunca uses un nombre con `NEXT_PUBLIC_`
4. Vuelve a desplegar
5. Inicia sesión y comprueba que Mi cuenta muestra el bloque de nutrición y que `/app/nutrition` abre
6. Para apagarlo, quita la variable y vuelve a desplegar

Cada persona decide si usa la nutrición. La preferencia viene apagada por defecto.
