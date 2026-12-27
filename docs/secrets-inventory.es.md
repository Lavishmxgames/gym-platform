English: [secrets-inventory.md](secrets-inventory.md)

# Inventario de secretos

* Cada clave y variable de entorno, dónde vive, quién la usa y cómo se rota
* Solo nombres. Aquí nunca se escriben valores reales
* Lugares y configuración: [environments.es.md](environments.es.md). Pasos cortos de rotación: [runbooks.es.md](runbooks.es.md)
* Triaje y avisos: [vulnerability-triage.es.md](vulnerability-triage.es.md). Política: [SECURITY.es.md](../SECURITY.es.md)
* La persona dueña decidió las frecuencias de rotación el 2026-12-27 y cuentan desde esa fecha, ver [ADR 0047](adr/0047-key-rotation-and-no-secret-api-keys.es.md)

## Inventario

| Nombre | Tipo | Dónde vive | Quién la usa | Rotación |
| --- | --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Pública | Vercel, `apps/web/.env.local` | Navegador y servidor, `apps/web/src/lib/supabase/env.ts` | Solo si cambia el proyecto |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Pública | Vercel, `apps/web/.env.local` | Navegador y servidor. La seguridad a nivel de fila protege los datos | Si se expone un secreto relacionado, o cada año |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Pública | Vercel Production, `apps/web/.env.local` | Navegador, `apps/web/src/lib/captcha.ts` | Junto con el secreto de Turnstile |
| Clave secreta de Turnstile | Secreta | Solo el panel de Supabase. Nunca en el repositorio ni en Vercel | Supabase Auth, para validar el CAPTCHA | Cada 12 meses, o si se expone |
| `DATABASE_URL` | Secreta | `packages/db/.env.dev.local`, `packages/db/.env.qae.local` | Migraciones, respaldos, scripts de datos de prueba. Nunca la app web | Cada 6 meses, o si se expone |
| `CONCURRENCY_DATABASE_URL`, `EXPORT_TIMING_DATABASE_URL` | Secretas, cadenas de conexión con contraseña | Terminal del dueño, solo bases desechables o de prueba | `packages/db/scripts` | Bases desechables, rota o borra junto con ellas |
| Service role o clave secreta de Supabase | Secreta | No se usa. No hay ninguna en gym-dev ni en gym-QAE desde el 2026-12-27, y las claves antiguas están desactivadas | Nadie | No aplica. Bórrala si aparece |
| Credenciales SMTP de Brevo | Secreta | Panel de Supabase, SMTP propio | Supabase Auth, para enviar correos | Cada 12 meses, o si se expone |
| `AUTH_THROTTLE_SECRET` | Secreto, servidor | Vercel Producción y Preview, archivo de entorno local (opcional) | `apps/web/src/lib/auth-throttle.ts`, claves de los límites de intentos, ADR 0044 | Cada 12 meses, o si se expone. Rotarlo solo reinicia los contadores |
| `CSP_ENFORCE` | Bandera, servidor | Vercel, archivo de entorno local | `apps/web/src/lib/csp.ts` | No es secreta, sin rotación |
| `NUTRITION_ENABLED` | Bandera, servidor | Vercel Production, archivo de entorno local | `apps/web/src/lib/nutrition-switch.ts` | No es secreta, sin rotación |
| `E2E_SUPABASE_URL`, `E2E_SUPABASE_PUBLISHABLE_KEY` | Valores públicos de gym-QAE | `apps/web/.env.e2e.local` | Pruebas de extremo a extremo | Con la clave de gym-QAE |
| `E2E_*_EMAIL`, `E2E_*_PASSWORD` | Secretas, cuentas de prueba de gym-QAE | `apps/web/.env.e2e.local` | Pruebas de extremo a extremo | Las reescribe el script de datos de prueba |
| `QAE_ENV_FILE`, `BACKUP_TEST_PASSPHRASE_FILE` | Rutas a archivos secretos | Terminal del dueño | `packages/db/scripts` | No aplica |
| Frase de los respaldos | Secreta | Gestor de contraseñas del dueño | `packages/db/scripts/backup.mjs`, ver [backups.es.md](backups.es.md) | Cada año, conserva las anteriores para respaldos viejos |
| Acceso a la cuenta y al proyecto de Vercel | Secreta | Cuenta de Vercel del dueño | Despliegues | Revisar accesos cada 6 meses |
| Acceso a GitHub, tokens y llaves SSH | Secreta | Cuenta del dueño, equipos locales | Pushes y la CLI `gh` | Cada 12 meses, tokens con caducidad |
| `GITHUB_TOKEN` de los workflows | Secreta, automática | GitHub Actions | `.github/workflows/security.yml` | Se emite en cada ejecución, no se rota |
| `PRIVACY_NOTICE_FINAL`, `CONCURRENCY_REPETITIONS`, `EXPORT_TIMING_REPEATS`, `EXPORT_TIMING_TIMEOUT`, `CONFIRM_THROWAWAY_DB`, `E2E_PORT`, `CI`, `NODE_ENV` | Banderas y ajustes | Terminal o CI | Pruebas y scripts | No son secretos |
| `PATH`, `HOME`, `USERPROFILE`, `GNUPGHOME` y otras variables del sistema | Ajustes del sistema | El sistema operativo | Los scripts de respaldo pasan una lista corta a `pg_dump` y `gpg` | No son secretos |

* El código no lee ninguna variable que no esté en esta tabla. La prueba `apps/web/src/secrets-exposure.test.ts` vigila el lado del navegador
* GitHub Actions no tiene secretos de repositorio hoy, salvo el `GITHUB_TOKEN` automático
* Añade una fila en el mismo pull request que añada una variable

## Qué comprueba la prueba

* Ningún nombre `NEXT_PUBLIC_` parece secreto: no puede contener service role, secret, private, password, token ni database url
* Ningún módulo que cargue un archivo de cliente, directa o indirectamente, lee una variable que no sea pública. Las acciones de servidor y los tipos no se siguen, no envían código
* `packages/shared` no lee ninguna variable de entorno
* Ningún archivo de `apps/web/src` nombra el service role, la clave secreta ni `DATABASE_URL`
* Un archivo marcado `"use client"`, esté donde esté la directiva antes del código, usa `process.env` solo con un literal `NEXT_PUBLIC_` o `NODE_ENV`. Las claves dinámicas y la desestructuración fallan. No importa el cliente de Supabase del servidor
* Una llamada de registro nunca imprime valores de `process.env`
* Límites:
  * Las importaciones de los archivos de cliente y de `instrumentation-client.ts` se siguen por la app. No se ve un paquete que lea un secreto
  * La revisión de registros es una heurística, solo ve llamadas `console.*` en una sola sentencia
  * No revisa los paneles reales de Vercel ni de Supabase, ni el historial de git
* `CSP_ENFORCE` y `NUTRITION_ENABLED` son solo de servidor, pero son banderas y no secretos

## Rotación y respuesta ante exposición

* Primero, en este orden: cortar el acceso, reemplazar el valor, revisar los registros y avisar si hace falta
* Anota qué se filtró, dónde, cuándo se encontró y cuándo se rotó. Regístralo en el boletín, solo el dueño
* No pegues el valor en un issue, un PR, un chat ni un registro mientras trabajas en ello
* Si se encuentra un valor real en el repositorio o en su historial, avisa al dueño en privado. No lo describas en un lugar público

### Contraseña y cadena de conexión de la base de datos de Supabase

* Pasos: [runbooks.es.md](runbooks.es.md), sección "Rotar una contraseña de la base o una llave filtrada"
* Revocar: restablece la contraseña en Project Settings, Database. La cadena anterior deja de funcionar al instante
* Registros: Logs de Supabase, Postgres y API, en la ventana de tiempo de la exposición. Busca conexiones y sentencias que no reconozcas
* Hazlo por separado en gym-dev y en gym-QAE

### Clave publishable (anon) de Supabase

* Es pública por diseño, así que verla no es una filtración. La protección es la seguridad a nivel de fila
* Si quieres reemplazarla, cámbiala en Supabase, luego en Vercel y en los archivos locales, y vuelve a desplegar. Los valores `NEXT_PUBLIC_` se leen al compilar
* Comprueba que las pruebas de seguridad a nivel de fila siguen pasando, ver [security.es.md](security.es.md)

### Service role o clave secreta de Supabase

* No se usa. Si existe o se mostró en algún lugar, trátala como crítica, porque salta la seguridad a nivel de fila
* Primero revócala en el panel de Supabase, API keys. Luego revisa los registros de la API para ver si se usó
* Supón que se pudieron leer datos. Sigue [vulnerability-triage.es.md](vulnerability-triage.es.md) con severidad crítica

### Secreto de Turnstile

* Rótalo en el panel de Cloudflare y pega el valor nuevo en el panel de Supabase, Auth, CAPTCHA
* Hazlo en un momento tranquilo. Un valor equivocado hace fallar todos los inicios de sesión
* La clave del sitio es pública. Cámbiala solo junto con el secreto y vuelve a desplegar

### Proveedor de correo (SMTP de Brevo)

* Crea una clave SMTP nueva en Brevo, ponla en el SMTP propio del panel de Supabase, envía un correo de prueba y borra la clave anterior
* Revisa los registros de envío de Brevo por correos que nadie pidió. Un mal uso puede ser phishing en nuestro nombre
* Comprueba que siguen llegando los correos de restablecer contraseña y de invitación

### Vercel

* Revoca los tokens en los ajustes de la cuenta y quita el acceso a quien no deba tenerlo
* Cambia las variables de Vercel a mano y vuelve a desplegar para que la compilación las lea
* Revisa los registros de despliegues y de auditoría por cambios que no hiciste
* Mantén activa la protección de Preview, ver [environments.es.md](environments.es.md)

### Tokens de GitHub y llaves SSH

* Revoca el token o la llave en los ajustes de la cuenta de GitHub. Vuelve a entrar con `gh auth login`
* Revisa el registro de seguridad de la cuenta y la auditoría del repositorio por pushes, cambios de ajustes y llaves nuevas
* Comprueba que los workflows y los commits fijados de las Actions no cambiaron, ver [CONTRIBUTING.es.md](../CONTRIBUTING.es.md)

### Avisar a las personas del piloto

* Usa la plantilla y los tiempos objetivo de [vulnerability-triage.es.md](vulnerability-triage.es.md)
* Avisa solo cuando sus datos o su uso puedan verse afectados. Escribe "cambia tu contraseña" solo cuando sea cierto
* Una contraseña de base de datos o un service role filtrados cuentan como críticos hasta que los registros no muestren mal uso
* Una clave publishable, una bandera o la clave del sitio filtradas no necesitan aviso

## Comprobaciones del dueño

* El repositorio no las verifica y ningún agente puede verificarlas. Repítelas con cada rotación
* Última vez: 2026-12-27, por la persona dueña. Todas pasaron
* Vercel: solo las variables del inventario, y ningún secreto usa un nombre `NEXT_PUBLIC_`
* Supabase, gym-dev y gym-QAE: sin clave secreta de API y claves antiguas desactivadas. El secreto de Turnstile y la clave SMTP viven solo en el panel de Supabase
* Los despliegues de Preview de Vercel piden iniciar sesión (Standard Protection)
