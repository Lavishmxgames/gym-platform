English: [mfa.md](mfa.md)

# Segundo factor (TOTP) para coach y administración

* Issue 130, decisión en el [ADR 0041](adr/0041-totp-second-factor-for-coach-and-admin.md), opción B
* Relacionado: [auth.md](auth.md), [security.md](security.md), [admin-access.md](admin-access.md), [migrations.md](migrations.md)

## Decisión pendiente de la persona dueña: la vía de recuperación

* La construcción sigue el valor por defecto del ADR: no hay códigos de recuperación ni clave de servicio en la app
* Quien perdió todos sus factores se lo pide a la persona dueña, que quita el factor en el panel de Supabase (Authentication, Users)
* La persona dueña todavía no eligió. **La persona dueña confirma esta vía antes de aplicar la migración 0051.** Si elige otra, primero cambian esta página y el ADR
* El `supabase-js` instalado (2.121) tiene una API experimental de códigos de recuperación (`auth.mfa.recoveryCodes`). Sus propios tipos dicen que no está disponible para proyectos y que necesita un ajuste del servidor. No se usa aquí y su disponibilidad no está verificada

## Puerta B1: agregar un factor en aal1 (no verificado, condición para aplicar la migración)

* Nuestra acción del servidor rechaza agregar un factor a una cuenta que ya tiene uno verificado, salvo que la sesión sea `aal2`. Esa comprobación vive solo en la app
* La API de Auth se puede llamar sin nuestra app, con la clave pública y una contraseña. Verificar un factor sube la sesión a `aal2`. Si Supabase acepta un factor nuevo desde una sesión `aal1` de una cuenta que ya tiene uno verificado, el segundo factor no protegería esa cuenta
* **NO está verificado si Supabase lo rechaza en el servidor.** No lo des por hecho. Hasta comprobarlo en gym-QAE, nada en este repositorio dice que el segundo factor sea seguro
* Comprobación, antes de aplicar la migración 0051, solo en gym-QAE:
  1. Crea una cuenta sintética (`e2e-...@example.test`), inicia sesión en la app y activa un factor con la página de Mi cuenta
  2. Define en tu terminal las variables `MFA_CHECK_URL` (la URL de gym-QAE), `MFA_CHECK_ANON_KEY` (la clave publicable), `MFA_CHECK_EMAIL` y `MFA_CHECK_PASSWORD`. No las escribas en un archivo del repositorio
  3. Ejecuta `node packages/db/scripts/mfa-aal1-check.mjs`
  4. Inicia sesión solo con la contraseña (`aal1`), intenta agregar y verificar un factor nuevo llamando a la API de Auth directamente, quita lo que creó e imprime una línea de resultado con el estado y el código de error que vio, para que los confirmes. Nunca imprime un secreto, un token ni una clave. Rechaza cualquier URL que no sea gym-QAE, una clave que empiece con `sb_secret_` y una clave antigua con rol `service_role`. Si falla una llamada de red imprime un código fijo, no una traza
  5. También imprime el resultado de su propia limpieza (`cleanup: ok` o `cleanup: FAILED`). Después de cada ejecución abre Authentication, Users, busca la cuenta sintética y quita cualquier factor sobrante llamado `gate-b1-*`
* Los cuatro resultados (código de salida entre paréntesis)
  * `PASS` (0): Supabase respondió 401 o 403 con el código `insufficient_aal`, el rechazo por nivel de aseguramiento, en el alta, el desafío o la verificación. B1 queda cerrada para este proyecto y plan. Anota en el registro de Notion la fecha y el estado y código que se imprimieron
  * `FAIL` (1): Supabase dejó verificar un factor nuevo desde una sesión `aal1`. **No apliques la migración.** Primero hay que cambiar el diseño, por ejemplo un hook de Auth u otro control que rechace el alta en `aal1`. Abre un issue y avisa a la persona dueña
  * `PRECONDITION` (2): la cuenta o las variables no eran correctas. No se probó nada. Corrígelo y vuelve a ejecutar
  * `INCONCLUSIVE` (3): cualquier otra cosa, por ejemplo un límite de uso, una caída, un nombre repetido, el máximo de factores, un alta sin secreto utilizable o un código incorrecto. No prueba nada. Vuelve a ejecutar o investiga. **Nunca lo leas como PASS**
* Solo el rechazo por nivel de aseguramiento cuenta como PASS. Un rechazo por código inválido es INCONCLUSIVE. El generador de códigos del script se prueba con los vectores de RFC 6238 (`packages/db/src/mfa-gate.test.ts`) y el script comprueba que el alta devolvió un secreto utilizable, así que un rechazo no puede deberse a un código incorrecto nuestro
* Repite la comprobación si Supabase cambia sus ajustes de MFA o el plan

## Qué ve la persona

* Mi cuenta, Seguridad, "Verificación en dos pasos" abre `/app/account/two-factor`
  * Lista las apps autenticadoras, agrega una (imagen QR y el secreto en texto, luego un código de seis dígitos) y quita una con una pregunta antes
  * Hasta tres factores verificados por persona. Se recomiendan dos, para que un segundo teléfono sea respaldo. Con un solo factor sale un aviso
  * Agregar un factor cuando ya hay uno verificado exige una sesión que pasó el código (`aal2`). Quitar un factor verificado también
  * Un coach o admin conserva al menos un factor. Para cambiar de teléfono, primero se agrega el nuevo y luego se quita el viejo
* Inicio de sesión: después de la contraseña, quien tiene un factor verificado va a `/second-factor` y escribe el código. La sesión pasa a `aal2`
* El layout de `/app` pide el código en una carga completa de página cuando la sesión tiene un factor verificado y sigue en `aal1`. Esto cubre la sesión que abre el enlace de restablecer contraseña (método `recovery`, `aal1`): la persona escribe el código, vuelve a la página y luego pone la contraseña nueva
* Quien entrena: opcional, nunca obligatorio. Coach y admin sin factor ven en la página que su rol lo necesita
* Una pantalla que solo usan coach o admin debe llamar a `requireSecondFactor` (`apps/web/src/lib/require-second-factor.ts`) después de `requireConsent`. Manda a enrolar a un coach o admin sin factor, y a quien está en `aal1` al código. Hoy no existe ninguna pantalla así

## Qué exige la base de datos

* Migración 0051. La app es la experiencia, la base de datos es la autoridad (CLAUDE.md)
* Un token lleva el claim `aal`: `aal1` tras la contraseña, `aal2` tras un código verificado. La base lo lee con `auth.jwt()`
* Esto exige `aal2`, y un token sin `aal` falla cerrado:
  * `app.coach_can(client, scope)`: toda lectura y escritura del coach sobre un cliente, por programas, filas de nutrición de origen coach y los ayudantes de programa
  * `app.set_role(target, role)`: cambios de rol, después de la comprobación de admin. Todo lo demás de 0022 se mantiene
  * `public.admin_support_profiles(limit, offset)`: la lista de personas de la pantalla de roles
  * política `coach_clients_select`: el lado del coach y el del admin. El cliente siempre ve sus propias filas
  * política `profiles_select`: un coach lee el perfil de un cliente (nombre, estatura, sexo, fecha de nacimiento) solo en `aal2`. La fila propia siempre se puede leer. Este término es defensa en profundidad: ninguna prueba de comportamiento lo distingue, porque `coach_clients_select` ya oculta las filas de enlace a la subconsulta en `aal1`. La prueba de forma de la migración lo fija
  * política `role_audit_select`: la auditoría de cambios de rol
* Las comprobaciones solo afectan a quien es coach o admin, porque cada regla ya pide primero el rol. Quien entrena no se ve afectado, con o sin factor
* Un coach o admin en `aal1` sigue leyendo y escribiendo sus propias filas, y llega a la activación (una llamada a la API de Auth, no una tabla). Nadie queda fuera de activar el factor
* No cubierto, a propósito: ediciones del catálogo por un admin, las lápidas de borrado, el alta de una solicitud de enlace por el coach y los datos propios de quien entrena y activó un factor. Ninguno es dato de salud de otra persona
* Pruebas: `packages/db/src/totp-second-factor.test.ts` (coach en `aal1`, sin claim y `aal2`, atleta, cambio de rol y lista del admin, forma de la migración), `apps/web/src/app/actions/two-factor.test.ts`, `second-factor.test.ts`, `apps/web/src/lib/require-second-factor.test.ts` y la prueba del layout

## Límites conocidos

* No cubierto por la base de datos, a propósito o todavía:
  * La puerta B1 de arriba, hasta comprobarla en gym-QAE
  * El primer alta: hasta que un coach o admin activa el primer factor, la contraseña es la única protección de esa cuenta, y quien la tenga podría activar su propio autenticador. La persona dueña activa el de admin y el de los coaches justo después de desplegar la app
  * El factor de quien entrena lo comprueban las pantallas, no la base de datos. Un token solo con contraseña sigue leyendo las filas propias de esa persona
  * Las ediciones del catálogo por un admin, las lápidas de borrado de un admin y el alta de una solicitud de enlace por un coach siguen pidiendo solo el rol. Ninguno es dato de salud de otra persona
* La regla de "conservar un factor" de un coach o admin es una comprobación de la app. Dos solicitudes enviadas a la vez pueden pasarla las dos y dejar la cuenta sin factor. La persona puede activar uno de nuevo en `aal1`, así que nadie queda bloqueado, pero la cuenta vuelve a depender solo de la contraseña hasta que lo haga
* El paso del código no tiene un contador propio: no usa `auth_throttle` (ADR 0044). Supabase limita los intentos de un código. Es una decisión consciente por ahora y una pregunta abierta para la persona dueña. La app responde un mensaje fijo y nunca dice qué parte falló
* El QR es una URL de datos SVG dentro de una etiqueta de imagen. La CSP ya permite `data:` para imágenes (`img-src 'self' blob: data:`). `script-src` no cambia, sin `unsafe-inline` ni `unsafe-eval`. El secreto y el QR solo existen en la respuesta de la acción que los crea, nunca se registran y no se guardan en el navegador
* Supabase guarda el secreto del factor y el nombre opcional del teléfono junto a la cuenta. El aviso de privacidad nombra al proveedor de inicio de sesión pero no lista esos dos datos. La persona dueña decide si el aviso cambia, lo que mueve su versión (ADR 0012)

## Pasos de la persona dueña antes de la migración

* [ ] Panel de Supabase, Authentication, Multi-Factor: activar la inscripción y la verificación TOTP, en gym-QAE, gym-dev y producción. No está verificado que TOTP esté incluido en el plan, revisa la página de precios de Supabase. Revisa también el límite de factores por persona (la app pide como máximo tres)
* [ ] Confirmar la vía de recuperación de esta página
* [ ] Ejecutar la comprobación de la puerta B1 en gym-QAE y ver `PASS`. `FAIL` o `INCONCLUSIVE`: detente. Luego abre Authentication, Users, busca la cuenta sintética y quita cualquier factor llamado `gate-b1-*`
* [ ] Desplegar la app, luego activar dos factores en la cuenta de admin e iniciar sesión una vez con el código
* [ ] Activar el factor de cada coach del piloto. Un coach sin factor no lee nada de otras personas cuando se aplica la migración
* [ ] Ensayar la migración 0051 en gym-QAE con el encabezado del archivo y luego aplicarla en gym-dev, [migrations.md](migrations.md)
* [ ] Comprobar que puedes abrir Authentication, Users en el panel y quitar un factor de una cuenta sintética en gym-QAE. Esa es toda la vía de recuperación

## Guía operativa: una persona perdió todos sus factores

* Quién: un coach, un admin o alguien que entrena que no puede dar un código y no tiene otro teléfono con la app
* La app no puede ayudar: no hay códigos de recuperación ni clave de servicio. Solo la persona dueña puede
* Pasos para la persona dueña
  1. Comprueba quién pide el cambio por otro canal que ya conoces (una llamada o un mensaje que tú inicias). Nunca confíes en un correo que lo pida
  2. Abre el panel de Supabase del proyecto, Authentication, Users, y abre a la persona. Borra el factor en su lista de multi factor, o usa la opción que quita los factores
  3. Pídele que inicie sesión con la contraseña. Ahora no tiene factor: un coach o admin va a activarlo de nuevo y no obtiene nada de otras personas hasta entonces
  4. Pídele que esta vez agregue dos factores
  5. Quitar un factor en el panel no termina una sesión que ya es `aal2`: ese token sirve hasta que expire. Por eso cierra también las sesiones de la persona en todas partes (el panel puede cerrar la sesión de un usuario, o ella usa Cerrar sesión en todos los dispositivos al entrar). Hazlo siempre si robaron el teléfono. Que cambie la contraseña desde Mi cuenta, [session-security.md](session-security.md)
  6. Anótalo en el registro del proyecto en Notion: la fecha y el rol, nunca el nombre
* Un teléfono perdido que fue robado también es riesgo para la contraseña: pide cambiarla enseguida

### La persona dueña perdió el teléfono

* La persona dueña es la única admin. Sin código no puede cambiar roles, pero sí entrar al panel de Supabase (con su propio acceso y segundo factor, [admin-access.md](admin-access.md)) y quitar allí su propio factor. Luego inicia sesión, activa de nuevo y agrega un segundo teléfono
* Si también perdió el acceso al panel, sigue primero la recuperación de cuenta de Supabase y la de la cuenta de correo. Nada de esta app puede reemplazar eso
* Recomendado: dos factores en la cuenta de admin, y una segunda cuenta de admin cuyo factor viva en otro teléfono. Se crea con la vía normal para asignar un rol, [admin-access.md](admin-access.md). Dos admins solo pueden quitarse el factor mutuamente desde el panel, nunca desde la app
* Recuerda que `app.set_role` deja al menos un admin y nunca deja que un admin cambie su propio rol

## Comprobar que funciona en gym-QAE (nota de extremo a extremo)

* La suite de [e2e.md](e2e.md) corre solo en gym-QAE y nunca en CI. Aún no tiene una prueba de este flujo
* No hace falta una semilla fija: Supabase crea el secreto y la página lo muestra como texto. Una prueba leería el texto del secreto, calcularía el código de seis dígitos con la regla estándar de TOTP (RFC 6238, SHA-1, 30 segundos, 6 dígitos) y lo escribiría
* Usa solo un coach sintético. Nunca la corras contra gym-dev ni producción
* No verificado: no se hizo ninguna ejecución de extremo a extremo para este cambio
