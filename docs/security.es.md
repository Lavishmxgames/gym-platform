English: [security.md](security.md)

# Base de seguridad

* Los datos de salud son sensibles. La privacidad y el control de acceso se aplican desde el piloto
* El acceso lo decide la base de datos con seguridad por filas, nunca solo el proxy o la aplicación web
* Notas de amenazas: [threat-notes.es.md](threat-notes.es.md). Cómo reportar una vulnerabilidad: [SECURITY.es.md](../SECURITY.es.md)

## Estado actual

* Comprobado el 2026-11-16 con el dueño
* Vercel Production usa el proyecto gym-dev y Preview usa gym-QAE. Ambos tienen las dos variables `NEXT_PUBLIC_SUPABASE_*`
* Actualizado el 2026-12-01: `NUTRITION_ENABLED` vale `true` y la llave pública de Turnstile está definida, ambas solo en Production. `CSP_ENFORCE` no está definida en ningún entorno de Vercel
* Por eso la nutrición y el CAPTCHA están encendidos en Production y apagados en Preview, y la política de seguridad de contenido solo reporta
* La protección CAPTCHA de Supabase está encendida en gym-dev desde el 2026-12-01 y apagada en gym-QAE, que las pruebas de extremo a extremo necesitan así
* Supabase usa un SMTP propio con Brevo para el correo
* El plan de Supabase es Free, así que no hay respaldos automáticos. Ver [backups.md](backups.md) y el ADR 0031

## Lo que ya existe

### Web

* Cabeceras de seguridad en cada ruta: nosniff, frame deny, política de referrer, política de permisos, HSTS (`apps/web/next.config.mjs`)
* La cabecera `X-Powered-By` se quita
* Transporte: HSTS por dos años con subdominios (sin preload) y `upgrade-insecure-requests` en la política en producción. La comprobación de origen de los enlaces de registro, la recuperación de contraseña, el cambio de correo y la ruta de exportación acepta solo `https`, o `http` en localhost, 127.0.0.1 o [::1]. Desarrollar con una IP de la red local exige https o localhost
* Las conexiones a la base verifican el certificado y el nombre del host contra la raíz de Supabase guardada en el repositorio, en migraciones, scripts y copias. La aplicación web acepta solo una dirección `https` de Supabase, o `http` en la misma máquina. Ver el [ADR 0049](adr/0049-verified-tls-for-every-connection.md). Pruebas: `packages/db/src/tls.test.ts`, `apps/web/src/lib/supabase/env.test.ts`
* Comprobado el 2026-12-27 en el sitio publicado: `http` responde 308 hacia `https`, y `https` envía HSTS y `X-Frame-Options: DENY`. `upgrade-insecure-requests` no tiene efecto mientras la política solo reporta, así que todavía no cuenta como control. Lo que cubre hoy el contenido mixto: la aplicación no carga nada por `http` sin cifrar (una prueba lo comprueba), los navegadores bloquean o actualizan el contenido mixto por defecto y HSTS aplica
* El área privada `/{es|en}/app/**` se envía con `Cache-Control: private, no-cache, no-store`
* Política de seguridad de contenido con un nonce por petición, ver el ADR 0008
  * Solo reporta violaciones hasta que se define `CSP_ENFORCE=true`
  * Los reportes van a `/api/csp-report`, que limita el tamaño del cuerpo, las solicitudes por minuto y el número de líneas de registro
  * Comprobado el 2026-12-06 con un build de producción, `CSP_ENFORCE=true` y la clave de prueba de Turnstile: solo se abrió el inicio de sesión, sin violaciones, y el widget termina. La clave de prueba siempre pasa, así que falta probar la clave real. `eval` nunca se permite
  * Zod corre con `jitless` en el navegador (`apps/web/src/instrumentation-client.ts`), así que ya no prueba `new Function`. Con el cambio no apareció ninguna violación de `eval` en el inicio de sesión. Ver el issue 366
  * Issue 18, segundo script de Turnstile: la etiqueta se crea con el nonce y `strict-dynamic` confía en lo que añade Turnstile, así que no se planea ningún cambio de código y la causa del mensaje anterior no está probada. Una página local con la misma política aplicada y la clave de prueba no dio ningún reporte. Ver la adenda del ADR 0020
  * Prueba 1 de la persona dueña, clave de prueba, solo Preview: hoy la llave pública solo está definida en Production, así que en Vercel define `NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA` (clave de prueba de Cloudflare) y `CSP_ENFORCE=true` solo para Preview y vuelve a desplegar. Sin la llave el widget no existe y la prueba no demuestra nada
  * En ese preview, acceso, registro y contraseña olvidada deben completar el widget y enviar el formulario. Lee los logs de Vercel de ese despliegue y filtra por `csp violation`: no debe haber líneas. La protección de Vercel en los previews puede dar falsas alarmas, así que juzga las líneas por su `blocked-uri`
  * Prueba 2, clave real: la clave de prueba siempre pasa, así que la prueba 1 no basta. Antes de activar `CSP_ENFORCE` en Production, repite los tres flujos con la llave real (panel de Cloudflare, Turnstile, el widget de producción) y comprueba que no hay reportes
  * Pasar ambas pruebas no activa nada por sí solo. `CSP_ENFORCE` sigue apagada en Production y solo la persona dueña la define. Hoy no es seguro activarla
  * Plan de preparación, lista de terceros y pasos del dueño: [cookie-theft.es.md](cookie-theft.es.md)
* El CAPTCHA Cloudflare Turnstile es opcional, ver el ADR 0020 y [pilot-invitations.md](pilot-invitations.es.md)
  * El widget y el token existen solo cuando `NEXT_PUBLIC_TURNSTILE_SITE_KEY` está definida
  * La política nombra `https://challenges.cloudflare.com` solo entonces, en `frame-src` y `connect-src`
  * Activar el CAPTCHA en Supabase antes de desplegar la llave pública rompe todos los inicios de sesión
* Piloto solo por invitación, ver el ADR 0020
  * El código está listo: un registro cerrado recibe la misma respuesta tranquila para cualquier correo
  * El ajuste del panel de Supabase que cierra el registro no está en el repositorio. El dueño lo apagó el 2026-11-27
* Las acciones del servidor revisan la cabecera Origin. Toda entrada se valida con los esquemas de `packages/shared`
* App instalable con manifiesto y sin service worker. Nada con datos de salud se guarda en el dispositivo fuera de la sesión del navegador, ver [pwa.md](pwa.md)

### Cuentas y datos

* Aviso de privacidad y consentimiento explícito, ver el ADR 0012
  * Una página pública en es y en, con una sección para México (LFPDPPP) y otra para la Unión Europea (RGPD)
  * Una casilla obligatoria al registrarse. El disparador del registro guarda la fecha del consentimiento (reloj de la base de datos) y la versión del aviso en `profiles`
  * Ningún permiso de columna deja que la API cambie esas columnas
  * El aviso no es asesoría legal y espera una revisión humana. Los datos que faltan son marcadores en `packages/shared/src/privacy.ts`
  * `PRIVACY_NOTICE_FINAL=1` hace fallar las pruebas mientras quede un marcador
* Exportar y borrar la cuenta funcionan sin llave de servicio, ver el ADR 0011 y [account-export-erasure.md](account-export-erasure.es.md)
  * Son funciones de la base de datos que actúan por `auth.uid()`
  * Tres exportaciones por hora, contraseña actual y un inicio de sesión con contraseña de los últimos 60 segundos, verificados por la base de datos
  * No se puede borrar al último admin
  * Los cambios de rol van a un registro de auditoría que solo se agrega
* Los check-ins diarios son solo del dueño en la base de datos, sin alcance de entrenador, ver el ADR 0010 y [check-in.md](check-in.md)
  * El día de un check-in se limita en la base de datos a hoy y 14 días atrás, en la zona horaria del perfil, ver los ADR 0013 y 0025
* La nutrición está apagada por defecto y es solo del dueño en la base de datos, sin acceso de entrenador ni admin, ver los ADR 0029 y 0030 y [nutrition.md](nutrition.md)
  * El interruptor de lanzamiento es `NUTRITION_ENABLED`, que se lee solo en el servidor. Solo el texto exacto `true` la enciende
  * Apagada significa sin entrada en la navegación, 404 en las páginas de nutrición, y cada acción de nutrición se niega antes de tocar la base de datos
  * La migración 0038 quitó el acceso del entrenador al registro de comidas y a los objetivos, y quitó el alcance `nutrition` de los vínculos con entrenador
  * Las preferencias viven en una tabla solo del dueño y no en `profiles`
  * Crear un menú usa `create_meal_plan` (migración 0039) y cambiar su estado usa funciones (migración 0040)
  * Editar un alimento con sus porciones es una sola función atómica (migración 0041)
* El historial de ejercicios lee las series realizadas con selects simples a través de la seguridad por filas, ver [exercise-history.md](exercise-history.md)
* Los límites de tamaño de cada columna de texto libre y json, y un tope de solicitudes pendientes a entrenadores, se aplican en la base de datos, ver el ADR 0009

### Cadena de suministro y proceso

* `.env.example` documenta las variables. Los valores reales nunca se suben y los archivos `.env*` se ignoran
* Escaneo de secretos con gitleaks en cada pull request, en cada push a main y cada semana (`.github/workflows/security.yml`)
* El repositorio es público, así que el escaneo de secretos y la protección al hacer push de GitHub también están activos
* Auditoría de dependencias con severidad alta (`pnpm audit --audit-level high`) con los mismos disparadores
* Dependabot para npm y GitHub Actions, con las actualizaciones menores y de parche agrupadas en un PR por ecosistema. Las versiones fijadas del ADR 0033 quedan fuera del grupo
* La política de dependencias está en el ADR 0033
* Los controles de la cadena de suministro, cómo se prueba cada uno y la lista para el dueño: [supply-chain.es.md](supply-chain.es.md)
* La auditoría de puertas traseras, con la lista de roles, funciones y variables con privilegios altos, y la lista para el dueño: [backdoors.es.md](backdoors.es.md)
* pnpm niega por defecto los scripts de instalación de las dependencias
* pnpm ignora las versiones publicadas en las últimas 24 horas (`minimumReleaseAge`)
* Las GitHub Actions están fijadas a un SHA de commit completo y los workflows usan tokens de mínimo privilegio
* Los commits y los PR los revisa el workflow Policy
* Una revisión diaria de seguridad se registra en la página privada de Notion "Boletin de ciberseguridad"
* No existe a propósito una credencial de CI para gym-QAE, porque la cadena de conexión a la base de datos es una credencial de administrador
  * La suite de extremo a extremo es solo local y sus cuentas llevan la marca `e2e_synthetic`, ver el ADR 0027 y [e2e.md](e2e.md)

## Rutas con punto

* El proxy se salta solo archivos públicos conocidos: `/manifest.webmanifest`, `/{es|en}/manifest.webmanifest`, `/icons/*.png`, `/favicon.ico` y `/robots.txt`
* También se salta los segmentos completos `api`, `auth`, `trpc`, `_next` y `_vercel`
* Cualquier otra ruta con punto, como `/es/app/log/x.y`, pasa por el proxy
* `next.config.mjs` envía las cabeceras de seguridad y `no-store` aunque el proxy no corra
* Los idiomas del matcher son literales. Una prueba revisa que coincidan con `routing.locales`
* Un archivo estático nuevo en `public/` se agrega al matcher y a su prueba (`apps/web/src/proxy.test.ts`)
* Cada ruta dinámica valida su id antes de leer nada. Una prueba revisa todas las carpetas `[param]` y falla si alguna no lo hace
* Una ruta privada nueva nunca depende del proxy para autorizar, refrescar la sesión ni recibir el nonce
* Una ruta que sirve una ruta con punto, como una descarga `export.json`, autentica y autoriza dentro del handler
* Las formas `/_next/data/<id>/...json` y `.rsc` de las rutas privadas también pasan por el proxy, porque Next.js amplía el matcher para las peticiones de datos de las páginas incluidas
* Haz la comprobación manual en el sitio publicado y no en los previews
  * La protección de Vercel de los previews da una falsa alarma
* Comprobación manual en el sitio publicado:
  * Ejecuta `curl -I https://<sitio>/es/app/log/x.y` y compáralo con `/es/app/log/not-a-uuid`
  * Ambas deben traer `content-security-policy-report-only` (o `content-security-policy` si se aplica) y `set-cookie: NEXT_LOCALE`
  * Si difieren, abre un issue

## Seguridad por filas

* Se implementa desde `packages/db/drizzle/0001_rls_policies.sql` y se prueba contra un PostgreSQL real en memoria
* Las tablas están cerradas por defecto. Cada permiso es explícito y por columna cuando hace falta
* Borrar y fusionar un ejercicio propio son `public.delete_own_exercise` y `public.merge_own_exercise` (migración 0033, ADR 0023)
  * Son SECURITY INVOKER con `search_path` vacío, así que se aplican las políticas de quien llama
  * Dos ayudantes en `app` son SECURITY DEFINER a propósito: un conteo que debe ver filas que quien llama no puede leer, y la actualización de las copias de la prescripción
  * Ambos actúan solo por `auth.uid()`. Los cuatro están cerrados a anon y PUBLIC. `function-grants.test.ts` fija las marcas definer
* `erasure_tombstones` (migración 0048, ADR 0042) guarda solo el id opaco y la fecha de una cuenta borrada. La seguridad por filas está activada, no forzada (ninguna tabla lo está, ver [ADR 0045](adr/0045-do-not-force-row-level-security.md)), solo la leen las admins, ningún rol de la API la escribe, solo `erase_my_account()` inserta y `purge_erasure_tombstones()` (solo admin) borra. El rol `service_role` de Supabase conserva su acceso por defecto, la app no usa llave de servicio (ADR 0011). `erasure-tombstones.test.ts` lo fija
* La migración 0051 (issue 130, ADR 0041) hace que `app.coach_can`, `app.set_role`, `admin_support_profiles` y las políticas `coach_clients_select`, `profiles_select` y `role_audit_select` exijan el claim `aal2` del token (`auth.jwt()`). Un coach o admin en `aal1`, o sin claim, no lee nada de otras personas. `totp-second-factor.test.ts` lo fija. Los ayudantes de prueba `asUser` y `asSession` emiten `aal2` por defecto, una prueba del segundo factor pasa `aal1`
* Otras funciones SECURITY DEFINER son `begin_password_attempt`, `begin_export_attempt`, `erase_my_account`, `record_privacy_consent`, `activate_meal_plan` y `finish_meal_plan`, entre otras
  * Cada una fija un `search_path` vacío, usa nombres con esquema y no recibe un id de usuario que se pueda falsificar
* Los permisos de funciones se revisaron en la migración 0020
  * Ninguna función de `app` o `public` es ejecutable por `anon` ni por PUBLIC
  * `authenticated` tiene un permiso explícito sobre cada una que necesita
  * `packages/db/src/function-grants.test.ts` rompe el build cuando una función nueva queda abierta. Su lista de excepciones está vacía
* Puerta de consentimiento de privacidad, ver el ADR 0021
  * Una cuenta sin consentimiento va a `/app/consent` por el layout y por cada página privada. Si no se puede leer el estado, se cierra por defecto
  * Es la experiencia y no la autoridad. La seguridad por filas decide el acceso
  * Las acciones del servidor que escriben se niegan sin consentimiento (`assertConsent`), así que una pestaña vieja o un POST hecho a mano no guarda nada
  * El consentimiento lo registra `public.record_privacy_consent`, que actúa solo por `auth.uid()`, donde el consentimiento es NULL, y está cerrada a anon
* Un programa activo por persona es un índice único parcial. `activate_program` y `finish_program` (ADR 0015, migración 0045) son SECURITY DEFINER y filtran por `auth.uid()`
  * Son la única vía por la que un rol de la API escribe `status`, `starts_on` y `ends_on` de un programa. Un programa nuevo se inserta como borrador sin fechas (ADR 0036)
* Las pruebas cubren:
  * Dueños, entrenadores con y sin consentimiento, revocación y entrenadores degradados
  * Admins y visitantes anónimos
  * Referencias a filas ajenas, procedencia falsificada y borrado de cuenta
* `packages/db/src/review-findings.test.ts` fija los hallazgos de la revisión independiente de la primera migración
* Auditoría de cada tabla, issue 52. Tres pruebas leen el catálogo, así que una tabla o función nueva queda cubierta sin editar una lista de nombres
  * `rls-audit.test.ts`: la seguridad por filas está activa en cada tabla del esquema público, cada una tiene política (las tablas listadas no tienen y ningún rol de la API puede tocarlas), anon no tiene ninguno de los siete privilegios de tabla ni privilegios por columna. Las tablas se leen en `public` y `app`
    * También falla ante una política que coincide con toda fila (`USING (true)` o `WITH CHECK (true)`) para authenticated o public, con la lista de excepciones vacía, y fija que ninguna tabla está forzada (ADR 0045)
    * Los conteos que espera (más de 30 tablas, más de 20 funciones definer) son pisos contra una lectura vacía del catálogo, no los conteos reales. La excepción de `rls_auto_enable` falla si la función ya no existe
  * `rls-matrix.test.ts`: matriz de acceso. Tres personas ficticias reciben datos en cada tabla, luego cada actor lee cada tabla y las filas vistas se comparan con la regla de la tabla
    * Actores: la persona dueña, otro usuario, un admin, un coach sin vínculo, un coach con vínculo pendiente, un coach con vínculo revocado, un coach degradado a usuario que conserva un vínculo aceptado, un coach con vínculo aceptado y una visita sin sesión (anon, denegado en todo)
    * El vínculo aceptado se prueba sin alcances, quitando cada alcance y con cada alcance solo. También se comprueba que la persona cliente lee las filas del coach, los perfiles del personal, los vínculos y la auditoría de roles
    * Reglas: solo la persona dueña, la dueña más un coach con el alcance, vínculos, solo admin, y cerrada a todo rol de la API
    * Cada tabla, vista, vista materializada y tabla foránea fuera de los esquemas del sistema debe estar clasificada, o la prueba falla. Una tabla del esquema público se clasifica en la matriz como datos de salud, o como no datos de salud con una razón de una línea que se contrasta con los nombres de sus columnas. Una vista debe ser `security_invoker` o estar cerrada a los roles de la API. Las demás relaciones deben estar cerradas a los roles de la API. Para añadir una tabla, se añade una entrada
    * Compara lecturas. La clasificación vive en `testing/access-matrix.ts`, compartida con la matriz de escritura. Las filas que todo el mundo puede leer, como la biblioteca pública de ejercicios, no se comparan
  * `rls-writes.test.ts`: matriz de escritura de datos de salud. Cada actor intenta insertar, cambiar y borrar las filas de una persona, dentro de una transacción que se deshace
    * Solo la persona escribe sus datos. La excepción es el árbol de un programa, que también escribe el coach que lo creó, y lo pierde sin el alcance de entrenamiento, el vínculo, el rol de coach o el segundo factor
    * Un segundo coach con el mismo acceso, que no creó el programa, no escribe nada de él. Un coach con ese acceso puede agregar un programa propio para la persona
    * La persona es el control: la misma sentencia le funciona. Una tabla de salud sin regla de escritura hace fallar la prueba
    * Cada caso corre también sin las políticas restrictivas de la tabla, así una política permisiva abierta no se esconde detrás de ellas
    * Los disparadores de `set_logs` y `workout_log_prescriptions` se apagan en esa transacción, así se prueba la política
    * No intenta mover una fila propia del actor a otra persona, `policies.test.ts` cubre casos de eso
  * `definer-scope.test.ts`: cada función SECURITY DEFINER fuera de los esquemas del sistema está clasificada. O usa `auth.uid()` o un auxiliar de quien llama (`app.is_*`, `coach_can` y similares) antes de cambiar nada, o es un disparador que ningún rol de la API puede ejecutar, o es una excepción listada con su razón y el estado que la razón afirma (tipo devuelto, quién puede ejecutarla, sin escrituras). Una función sin clasificar rompe la compilación
    * La comprobación de quien llama es una heurística sobre el texto del cuerpo, con casos unitarios de las formas conocidas de esquivarla. Las pruebas que llaman a cada función como personas distintas son el issue 63
  * Resultado: cada relación y cada función definer está clasificada y las pruebas pasan. Las vistas, vistas materializadas y tablas foráneas las cubre `rls-matrix.test.ts`. Las políticas que permiten todo, los siete privilegios de anon y la decisión sobre `FORCE` (ADR 0045) los cubre `rls-audit.test.ts`. La auditoría de solo lectura del catálogo real es el #151 y las pruebas de comportamiento de dos ayudantes definer son el #152
* Ver [data-model.es.md](data-model.es.md) para saber cómo funciona el acceso

## Revisión de inyección SQL

* Issue 35, revisado el 2026-12-25. Resultado: no se encontró ningún fallo real y no cambió código de la app
* Qué se revisó
  * La app (`apps/web`) llega a PostgreSQL solo por el cliente de Supabase: `from(...)` con una tabla literal y `rpc("nombre", { p_x: valor })`. Cada valor viaja como parámetro de PostgREST, nunca dentro de una sentencia
  * En la app no existe `.or()`, cadena de `.filter()`, `.match()`, `.textSearch()` ni `unsafe`. El único `ilike` es la búsqueda de nombre repetido de los alimentos. Escapa antes `\`, `%` y `_`, y una prueba lo demuestra
  * El único SQL armado con `${}` es una lista de `select` hecha de nombres de columna fijos (`visibleMenuItemColumns`, `SECTION_TO_PROGRAM`). No entra texto de una persona
  * Los scripts de `packages/db` usan plantillas etiquetadas de postgres.js. `unsafe` aparece solo en cuatro scripts locales para bases desechables, con constantes o números del script
  * Se leyó cada función SQL. Ninguna ejecuta `EXECUTE` con un argumento. El SQL dinámico existe solo en bloques `DO` de una sola vez de tres migraciones (recorren nombres del catálogo, con `%I`, o `regprocedure` e identidades de objeto, que PostgreSQL ya entrecomilla) y en el event trigger `app.enforce_rls`, que no toma nada de una persona
  * Toda función `SECURITY DEFINER` fija `search_path = ''`. Una prueba lo verifica en el esquema real
* Pruebas
  * `packages/db/src/sql-injection.test.ts`: texto hostil (comillas, `;`, `--`, `/* */`, `$$`, Unicode, `%`, `_`, barra invertida) pasa por cada entrada que recibe texto libre, con un rol real y políticas reales. Se guarda tal cual y una tabla señuelo, los roles y los usuarios no cambian. Un byte nulo y un texto de 100000 caracteres se rechazan. También revisa el cuerpo de las funciones y el search path
  * `apps/web/src/app/actions/sql-injection.test.ts`: el mismo texto pasa por cada acción del servidor que guarda texto. Debe llegar entero como valor y nunca en la tabla, la función, la columna, el select, el order o el filtro. Un byte nulo y un texto muy largo deben detenerse antes de la base
  * `packages/db/src/sql-guard.test.ts`: falla con `unsafe`, `sql.raw`, `.or()`, un nombre de tabla o función que no sea literal, un `ilike` sin escapar y SQL unido con `${}` o `+` fuera de una plantilla etiquetada. Las excepciones se listan con su razón. También fija el SQL dinámico de las migraciones
* Puntos abiertos
  * Los esquemas zod del nombre visible del perfil y del nombre y la meta de un programa rechazan un byte nulo, otros caracteres de control y sustitutos sueltos (los unidores como ZWJ y ZWNJ siguen permitidos), y la acción responde `invalid_input`. La base de datos también los rechaza
  * La prueba guarda lee una línea a la vez y solo conoce clientes llamados `supabase` o `client`. Una llamada partida en varias líneas o un cliente con otro nombre no se ve, así que quien revisa sigue leyendo el código nuevo de acceso a datos
  * Las acciones que solo reciben identificadores, números, fechas o listas fijas (máximos, entrenamientos, metas, menús, agua) quedan cubiertas por la validación zod y por la guarda. No tienen texto libre que probar
  * Las acciones de inicio de sesión, registro, contraseña y correo envían texto a Supabase Auth (GoTrue), no a nuestro SQL
* El resultado va al boletín de ciberseguridad. Sin ADR: no cambió ninguna decisión

## Ataques directos al backend

* Ataques directos al backend (issue 38): inventario de cada acción del servidor y ruta, y las pruebas que lo guardan, ver [backend-attacks.es.md](backend-attacks.es.md)

## Inyección de prompts

* Inyección de prompts (issue 36): hoy no existe ninguna llamada a IA, el texto importado es dato y se corrigieron cuatro huecos pequeños. Las reglas obligatorias para cualquier función de IA futura están en [prompt-injection.es.md](prompt-injection.es.md) y en el [ADR 0043](adr/0043-rules-for-ai-features-and-untrusted-text.md)
* Una prueba guarda falla cuando aparece un paquete de IA, un servicio de IA o un punto de marcado como `dangerouslySetInnerHTML` sin una entrada revisada

## Límite de frecuencia de las escrituras

* Un contador por persona y grupo en la base de datos, llenado por triggers en las tablas que una persona escribe (issue 100, ADR 0046, migración 0050)
  * Ventanas fijas de 10 minutos, una escritura por transacción, las ediciones cuentan y los borrados no, falla en cerrado
  * Vale para cualquier llamada a la API, no solo para nuestra app. Una persona en su límite no afecta a nadie más
  * Un rechazo es el código `GY429` con un mensaje fijo. La app muestra una frase traducida y nada más
  * Límites y razones: [write-limits.es.md](write-limits.es.md)
* `/api/csp-report` responde 429 por encima de 120 solicitudes por minuto por instancia, en memoria, antes de leer el cuerpo

## Abuso por bots

* Abuso por bots (issue 49): límites de intentos por cuenta y por dirección antes de iniciar sesión, revisión del CAPTCHA, piloto por invitación, lista del propietario, ver [bots-abuse.es.md](bots-abuse.es.md) y el ADR 0044

## Secuestro de sesión

* Secuestro de sesión (issue 45): cookies, duración, alcances de cierre, cambio de contraseña y de correo, aviso de dispositivo nuevo, lista del propietario para el panel de Supabase, ver [session-security.es.md](session-security.es.md)
* Resultado: la duración de la cookie del navegador ahora es de 30 días en vez de 400. No se encontró fallo en el cierre de sesión ni en el cambio de contraseña y de correo

## Contraseñas

* Contraseñas fuertes (issue 44): una política común aplicada en el servidor, revisión de cada lugar donde se fija una contraseña, lista para el propietario del panel de Supabase, ver [passwords.md](passwords.md)
* Resultado: mínimo de 15 caracteres, máximo de 72 bytes, comprobación contra contraseñas comunes y ligadas a la persona y una corrección al iniciar sesión con contraseñas antiguas. El TOTP para coach y administración se construye en el issue 130, ver [mfa.md](mfa.md) y el [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md)

## Segundo factor para coach y administración

* Issue 130, [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md) (aceptado, opción B), migración 0051. Página completa: [mfa.md](mfa.md)
* Un coach o admin necesita un código TOTP verificado (`aal2`) para leer como coach, cambiar roles, ver la lista de personas y la auditoría de cambios de rol. Lo exige la base de datos, las pantallas solo guían. Quien entrena no se ve afectado
* La página de activación muestra el QR como URL de datos SVG en una etiqueta de imagen. La CSP ya permite `data:` para imágenes. `script-src` no cambia, sin `unsafe-inline` ni `unsafe-eval`
* Puntos abiertos: la recuperación es que la persona dueña quite el factor en el panel, y debe confirmarla antes de la migración. El primer factor de una cuenta solo lo protege la contraseña hasta que se activa. La disponibilidad de TOTP en el plan no está verificada. La puerta B1 no está verificada: si Supabase rechaza agregar un factor desde una sesión `aal1`, condición para aplicar la migración, ver [mfa.md](mfa.md)

## Suplantación

* Suplantación (issue 53, parte de desarrollo): alguien se hace pasar por una persona, un coach, el proyecto o quien envía una invitación. La parte de la persona dueña es el issue 142
* Resultado: solo revisión de controles. Se leyeron el cambio de correo, el permiso del coach y las reglas de los enlaces y no faltaba ninguna prueba
* La recuperación de la cuenta depende del correo, así que el cambio de correo es el paso más sensible

| Caso | Control | Definido en | Prueba |
| --- | --- | --- | --- |
| Alguien con una sesión robada cambia el correo | Pide la contraseña actual, también en una sesión de recuperación, cuenta cada intento (5 por 30 minutos, contados en la base de datos) y cierra las otras sesiones | `changeEmailAction` en `apps/web/src/app/actions/account.ts`, [auth.es.md](auth.es.md) | `apps/web/src/app/actions/account.test.ts`, grupo "change email": "asks for the current password and changes nothing without it or with a wrong one", "asks for the current password even in a recovery session, the email decides who recovers the account", "stops guessing the password after five wrong attempts", "checks the password before asking for the change, and closes the other sessions after the proof"; `packages/db/src/auth-attempts.test.ts`: "lets five attempts through and refuses the sixth" (la prueba real del límite, `account.test.ts` reemplaza el contador) |
| Alguien descubre qué correos tienen cuenta | La misma respuesta para una dirección ya usada y para el límite de correos de Supabase | la misma acción | el mismo archivo: "answers the same for an address that already has an account", "gives the limit of emails the same answer as a sent link, it only applies to real addresses" |
| Una petición falsa o un host falso en el enlace | El enlace se arma con el origen verificado y no se envía nada si no es de fiar | `trustedOrigin()` en `apps/web/src/lib/origin.ts` | `account.test.ts`: "sends nothing when the origin cannot be trusted"; `apps/web/src/lib/origin.test.ts`: "rejects a forged origin"; `apps/web/src/email-authentication.test.ts`: "builds every email link from the trusted origin, file by file" |
| Alguien se hace pasar por coach | Solo un admin cambia un rol. Un coach no puede aceptar un vínculo, ampliar sus alcances ni insertar un vínculo ya aceptado | `app.set_role` y las políticas de `coach_clients`, ver ADR 0006 | `packages/db/src/policies.test.ts`: "only an admin can change a role", "cannot ask to be the coach of someone when not a coach", "cannot accept a link or widen its scopes"; `packages/db/src/coverage.test.ts`: "does not let a coach touch the status or the scopes of their own link", "does not let a coach insert a link that is already accepted" |
| Un coach lee datos sin permiso de la persona | Seguridad por filas: solo un vínculo aceptado y solo los alcances concedidos. Un coach pendiente, revocado o degradado no lee nada. La nutrición es solo de la persona dueña, ver ADR 0029 y ADR 0030. La tabla de roles del ADR 0006 es anterior a esa decisión y aún lista el alcance de nutrición: mandan el código y la restricción | políticas de cada tabla, ver [Seguridad por filas](#seguridad-por-filas) | `packages/db/src/rls-matrix.test.ts`: "who reads each table" (cada tabla, cada actor, cada combinación de alcances); `packages/db/src/coverage.test.ts`: "lets a coach read exactly the scopes that were granted", "gives no access at all to pending or revoked links"; `packages/db/src/policies.test.ts`: "does not see scopes the client did not allow"; `packages/db/src/nutrition-schema.test.ts`: "gives a coach with an accepted link and every other scope no read and no write, also when the link had the old nutrition scope", "cannot grant the nutrition scope again: the CHECK refuses it for the person and for the owner of the database" |
| Un coach conserva el acceso tras la decisión de la persona | La persona revoca o borra el vínculo. Un coach no puede borrar un vínculo revocado para pedir otra vez | políticas de `coach_clients` | `packages/db/src/coach-requests.test.ts`: "does not let a coach erase a revoked link to ask again", "lets the person erase the link, then the coach can ask again" |
| Un extraño se registra haciéndose pasar por alguien del piloto | El registro está cerrado y no revela qué cuentas existen, la negativa viene del servicio de autenticación, ver ADR 0020 | `signUpAction` en `apps/web/src/app/actions/auth.ts`, ADR 0020, [pilot-invitations.es.md](pilot-invitations.es.md) | `apps/web/src/components/invite-only-copy.test.ts`: "says on the sign up page that it is by invitation, and points to sign in" (solo el texto de la página); `apps/web/src/app/actions/auth-captcha.test.ts`, grupo "closed sign up (invitation only pilot)": "answers a calm message for every variant of the refusal, never a generic failure", "gives the same answer for an address with an account and one without, the refusal does not depend on the email". El ajuste "Allow new users to sign up" está en el panel de Supabase y no tiene prueba |
| Un correo falso en nombre del proyecto o de una invitación | No hay correo de invitación. Se enseña a reconocer uno falso. El repositorio no tiene plantillas de correo y todo enlace sale del origen verificado | [pilot-invitations.es.md](pilot-invitations.es.md) ("Reconocer un correo falso"), [email-authentication.es.md](email-authentication.es.md) | `apps/web/src/email-authentication.test.ts`: "has no email template files or email config in the repository", "builds every email link from the trusted origin, file by file" |

### Lo que no cubre una prueba

* Secure email change en Supabase (un enlace al correo viejo y al nuevo) es un ajuste del panel. La comprobación de la persona dueña está en [auth.es.md](auth.es.md) y [session-security.es.md](session-security.es.md)
* SPF, DKIM, DMARC, el estado de Brevo y las plantillas de correo del panel son comprobaciones de la persona dueña, ver [email-authentication.es.md](email-authentication.es.md)
* Todavía no hay dominio propio de envío. El remitente es un solo remitente verificado, así que una copia falsa cuesta distinguirla por la dirección. El issue 142 sigue el dominio, las plantillas y la entrada del boletín
* El segundo factor para coach y admin solo está propuesto, ver ADR 0041 y el issue 130. El segundo factor en los paneles externos de administración es el issue 136. El aviso de dispositivo nuevo es el issue 123
* El permiso explícito de la persona para los campos del ciclo está diseñado y aún no se construye: la tabla de permisos es el issue 101, la función de lectura el issue 102 y la vista del coach el issue 113. Hoy el permiso es el vínculo y sus alcances
* La lista de Redirect URLs de Supabase es un ajuste del panel. Es una segunda defensa detrás de `trustedOrigin()` y un punto de la persona dueña en [email-authentication.es.md](email-authentication.es.md)
* Punto abierto aceptado: con secure email change, las sesiones abiertas entre la petición y el clic en el enlace siguen abiertas, ver [session-security.es.md](session-security.es.md)
* `trustedOrigin()` supone que el proxy de la plataforma pone la cabecera del host reenviado. Es un supuesto de despliegue y ninguna prueba puede comprobar la plataforma real
* La entrada del boletín del issue 53 y la decisión sobre el dominio siguen abiertas

## Revisión de fugas de datos

* Issue 41, revisado el 2026-12-25. Resultado: un refuerzo pequeño, no se encontró ninguna fuga real de datos de salud
* Qué se revisó

| Lugar | Resultado |
| --- | --- |
| `console.*` en la app web | Cinco llamadas, todas con palabras fijas, conteos o códigos de error. Una registraba `error.message` en el proxy, ahora registra solo el nombre del error |
| Librerías de registro | No se usa ninguna |
| Mensajes de error al cliente | Las acciones responden con códigos fijos. Ninguna devuelve `error.message`, `details` ni `hint`. Las pruebas lo demuestran con un error de base que lleva un texto centinela |
| Errores lanzados | Todo `throw new Error` tiene un texto fijo, ninguno arma el mensaje con datos |
| Error boundary y páginas de error | `app/[locale]/error.tsx` nunca muestra el error, solo un texto fijo y reintentar |
| Endpoint de reportes CSP | Corta el cuerpo a 8 KB, registra solo cuatro campos conocidos, quita query strings, enmascara ids y limita las líneas por minuto |
| Exportación de la cuenta | Un fallo responde solo un código. El registro escribe el código de error de la base, nunca el mensaje ni los detalles. El archivo va solo a la persona tras verificar la contraseña |
| Query strings de la URL | Solo códigos fijos (`?error=`), un día o un id. Ningún valor de salud viaja en una URL |
| Respuestas de acciones del servidor | Códigos fijos. Las pruebas comprueban que no se repite el texto escrito ni el de la base |
| Correos | Los envía Supabase Auth con Brevo. El repositorio no tiene plantillas. Llevan un enlace y ningún dato de salud. Las plantillas viven en el panel de Supabase, el dueño las revisa. Región y términos de Brevo: issue 70 |
| Analítica y scripts de terceros | Ninguno. El único script externo es el widget opcional de Turnstile. Una prueba falla con analítica, reporte de errores o `dangerouslySetInnerHTML` |
| Registros de Vercel y Next.js | El código escribe solo las líneas de arriba. Vercel guarda registros de peticiones con rutas, y las rutas llevan ids, no valores de salud. La retención de registros es un ajuste del plan de Vercel que revisa el dueño |
| Source maps | Los source maps del navegador están apagados (el valor por defecto). Una prueba falla si se activa `productionBrowserSourceMaps` |
| Respaldos | Cifrados con AES256, sin archivo legible en disco, frase y contraseña nunca en argumentos. El script ahora abre la carpeta y el archivo solo al dueño en sistemas POSIX. La prueba real de restauración en gym-QAE está pendiente para el dueño, ver [breach-response.es.md](breach-response.es.md) |
| Salida de los scripts de respaldo y restauración | Imprimen nombre de archivo, tamaño, sha256, nombres de tablas y conteos. La salida de errores va redactada |
| Procedimiento de brechas | Nuevo, ver [breach-response.es.md](breach-response.es.md). Los puntos legales esperan a la revisión legal |
| Ransomware | Copias 3 2 1, lista de cuentas y plan de recuperación, ver [ransomware.es.md](ransomware.es.md). La prueba real y las cuentas esperan al dueño |

* Pruebas
  * `apps/web/src/data-leaks.test.ts`: falla con una llamada a `console` que no esté en la lista permitida con su razón, con un mensaje de error, cuerpo o fila en un registro, con un error lanzado armado con datos, con una respuesta que lleve `error.message`, y con analítica, scripts de terceros o source maps del navegador
  * `apps/web/src/app/actions/error-echo.test.ts`: seis acciones del servidor responden un fallo de la base con un código fijo, no repiten el texto escrito ni el de la base, y no los registran
  * `packages/db/src/backup-posture.test.ts`: AES256, frase por la entrada estándar, permisos solo para el dueño, sin datos de conexión en la salida, scripts de restauración conectados
* Puntos abiertos
  * Prueba real de restauración de un respaldo en gym-QAE: pendiente para el dueño, lista en [breach-response.es.md](breach-response.es.md)
  * Las plantillas de correo del panel de Supabase y la retención de registros de Vercel están fuera del repositorio. Las revisa el dueño
  * La guarda lee texto. Un registro hecho con una función auxiliar nueva no se ve, así que quien revisa sigue leyendo el código nuevo de registro
  * El procedimiento de brechas necesita a la revisión legal para plazos y autoridades (issues 70 y 21)

## Estado de la auditoría

* El resultado de la auditoría cambia con el tiempo, así que no se anota aquí. Ver el workflow Security (`.github/workflows/security.yml`) y la política de dependencias en el ADR 0033
* La compuerta de CI falla con severidad alta. Revisa los hallazgos moderados y anótalos en el pull request que los atienda
* `pnpm-workspace.yaml` reemplaza `esbuild` y `minimatch` por dos avisos de herramientas de desarrollo, con la razón en comentarios

## No disponible en el plan actual

* `main` está protegida por un ruleset de GitHub: solo la persona dueña fusiona en ella, por pull requests y squash merge
* Los respaldos automáticos necesitan un plan de pago de Supabase. Los respaldos locales cifrados los reemplazan, ver [backups.md](backups.md)

## Pendiente

* Una pantalla de consentimiento antes de compartir datos con un entrenador
* Pedir de nuevo el consentimiento cuando el aviso de privacidad cambie de forma relevante, y un historial de consentimientos (ADR 0012)
* Ejecutar el Security Advisor de Supabase en el panel antes de cada despliegue y corregir lo que reporte
* La revisión legal de proveedores, regiones y garantías, ver [providers.md](providers.md). Nada de ahí está aprobado por una persona abogada
* La revisión legal del procedimiento de brechas: plazos y autoridades, ver [breach-response.es.md](breach-response.es.md). Las apps de salud pueden caer bajo la Health Breach Notification Rule de la FTC

## Reglas para quien contribuye

* Nunca registres datos de salud ni tokens
* La llave secreta (la antigua service role key) es solo del servidor y nunca lleva el prefijo `NEXT_PUBLIC_`
* Toda tabla nueva con datos personales llega con seguridad por filas y una prueba de políticas en el mismo PR
* Valida toda entrada con zod. Los esquemas viven en `packages/shared`
* Sin concatenar SQL, solo parámetros, ver la regla de acceso a la base de datos en [CONTRIBUTING.es.md](../CONTRIBUTING.es.md)
* Una página privada nueva llama a `requireConsent(locale)`. Una acción del servidor que escribe empieza con la revisión del consentimiento
* Una acción del servidor o ruta de API nueva se añade a `apps/web/src/security-inventory.ts` con sus protecciones. Si no, la prueba guarda falla, ver [backend-attacks.es.md](backend-attacks.es.md)
* El texto de un archivo, de una persona, de un coach o de un modelo es dato. Una función que llama a un modelo sigue [prompt-injection.es.md](prompt-injection.es.md), y el texto nunca se dibuja como marcado
* Reporta una vulnerabilidad en privado, ver [SECURITY.es.md](../SECURITY.es.md). No abras un issue público
