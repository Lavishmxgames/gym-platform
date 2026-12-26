English: [auth.md](auth.md)

# Autenticación

* El registro y el inicio de sesión usan correo y contraseña, con Supabase Auth y la sesión en cookies
* Quien no ha iniciado sesión es enviado a login, pero la base de datos decide el acceso a los datos, no la aplicación web
* La configuración de Supabase que hace falta está en la sección Configuración de Supabase
* Cambiar el correo, y cambiar la contraseña fuera de una recuperación, piden la contraseña actual
  * Un contador por cuenta en la base de datos limita las comprobaciones, ver Contador de comprobaciones de contraseña
  * Una sesión de recuperación se reconoce por el token verificado y no por nada del navegador
* Un enlace de restablecer que falla dice por qué (otro navegador, ya usado o caducado, servicio caído) y nunca revela un correo
* El registro tiene una casilla obligatoria de consentimiento con un enlace al aviso de privacidad
  * La fecha y la versión se guardan en el perfil con un disparador de la base de datos, ver el ADR 0012

## Cómo funciona

* `src/lib/supabase/server.ts` crea un cliente a partir de las cookies de la petición. Cada consulta corre entonces bajo seguridad por filas (ADR 0007)
* `src/proxy.ts` primero refresca la sesión y después localiza
  * Un refresco rota el refresh token, así que la página que se renderiza después debe recibir las cookies nuevas en la misma petición. Una prueba lo demuestra
  * El proxy nunca autoriza. Un fallo se registra y no tumba el sitio
* `src/app/actions/auth.ts` contiene las acciones del servidor de inicio de sesión, registro, cierre de sesión y solicitud de restablecer contraseña
  * Las entradas se validan con los esquemas de `packages/shared`
* `src/app/auth/callback/route.ts` recibe el enlace del correo e intercambia el código de un solo uso por una sesión
* Las páginas privadas y las acciones que escriben confirman a la persona con `getUser()`, que le pregunta a Supabase
  * El proxy refresca la sesión con `getClaims()`, que verifica el token de forma local

## Cerrar sesión

* El botón Cerrar sesión del menú (`signOutAction` en `auth.ts`) cierra solo este dispositivo: `signOut({ scope: "local" })`
  * El valor por defecto de supabase-js es global, por eso el alcance es explícito
* El botón Cerrar sesión en todos los dispositivos de Mi cuenta (`src/app/actions/sign-out-everywhere.ts`) usa `signOut({ scope: "global" })`
  * Revisa primero el consentimiento y luego confirma la sesión con `getUser()`
  * No recibe datos y no pide contraseña
  * Si sale bien, redirige a `/login?signedout=all`. Un fallo nunca se muestra como hecho
* `global` revoca todos los refresh tokens de la persona. Los access tokens ya emitidos siguen funcionando hasta que vencen
  * El comentario del código dice una hora, la duración por defecto del JWT del proyecto. Una duración menor se cambia en el panel de Supabase
  * La pantalla dice que los dispositivos abiertos pueden seguir funcionando un tiempo corto pero no pueden renovar la sesión
* Un cambio de contraseña y un cambio de correo cierran las otras sesiones con `scope: "others"`
* La exportación cierra solo su sesión temporal. El borrado termina con la cuenta eliminada
* La decisión está en el ADR 0032

## Consentimiento de privacidad al registrarse

* El formulario de registro tiene una casilla obligatoria, sin marcar, con una etiqueta que enlaza a `/privacy`. Es un campo normal del formulario, así que funciona sin JavaScript
* `signUpAction` revisa el campo en el servidor después de las credenciales. Responde `consent_required` sin llamar a Supabase cuando falta
* La acción envía `privacy_consent: true` y `privacy_notice_version` (`PRIVACY_NOTICE_VERSION` de `packages/shared`) como metadatos del usuario
* El disparador `app.handle_new_user` los valida y escribe `profiles.privacy_consent_at` (reloj de la base de datos) y `profiles.privacy_notice_version`, migración 0023
* La persona no puede cambiar esas columnas por la API. La página de la cuenta muestra el consentimiento, o dice que la cuenta no tiene
* Quien llama a la API de registro directamente sin los metadatos obtiene una cuenta sin consentimiento registrado, ver el ADR 0012

## Consentimiento de privacidad para cuentas que no lo tienen

* Las cuentas creadas desde el panel de Supabase (Add user, Auto Confirm) se saltan el disparador de registro, así que `privacy_consent_at` es NULL
  * La app pide el consentimiento en el primer uso, ver el ADR 0021
* El layout de `/app` y cada página privada leen una vez la fila del propio perfil (`loadShellState`) y mandan un consentimiento NULL a `/app/consent`
* Eso es la experiencia y no la autoridad. La seguridad por filas protege los datos de cualquier forma
* `/app/consent` tiene una casilla obligatoria con el texto del registro y un botón
  * `recordConsentAction` revisa la casilla en el servidor y llama a `public.record_privacy_consent(p_version)` (migración 0031)
  * La función actúa solo por `auth.uid()`, donde el consentimiento es NULL, con el reloj de la base de datos, y nunca sobrescribe
* Un estado que no se puede leer se cierra por defecto: un estado de error con reintento, nunca la app
* Cerrar sesión, exportar la cuenta y borrarla siguen abiertos, y la pantalla de consentimiento los ofrece a quien no acepta
* Una página privada nueva debe llamar a `requireConsent(locale)` después de revisar la sesión. Una prueba falla si no lo hace
* Una acción del servidor nueva que escribe debe empezar con `assertConsent()` (acciones de estado) o `requireConsentForAction()` (acciones que redirigen)
  * Una prueba revisa `app/actions` y lista las abiertas (auth, consent, account), ver el ADR 0021

## Restablecer la contraseña y cambiar el correo

* `/forgot-password` pide un correo y envía un enlace
  * La respuesta es la misma tenga o no cuenta ese correo
  * Eso incluye cuando Supabase limita los correos. Su límite de un correo por minuto por dirección solo aplica a una dirección que existe, así que mostrarlo revelaría qué correos existen
  * Solo se distinguen el límite por dirección del cliente y una caída del servicio. No dicen nada del correo
* El enlace vuelve por `/auth/callback`, que intercambia el código de un solo uso por una sesión y abre `/app/account?reset=1`, donde se escribe la contraseña nueva dos veces
  * El código solo funciona en el navegador que pidió el enlace. Otro navegador ve el mensaje de enlace no válido
  * Una segunda solicitud sobrescribe el verificador de la primera, así que solo sirve el enlace más nuevo
* `/app/account` también cambia el correo y vuelve a pedir la contraseña actual
  * El correo decide quién puede recuperar la cuenta, así que una sesión robada no debe bastar. Una sesión de recuperación no está exenta aquí
  * Supabase envía un enlace de confirmación y, con el cambio seguro de correo activado, otro a la dirección anterior
  * La respuesta es la misma para una dirección que ya tiene cuenta
* `src/app/actions/account.ts` confirma a la persona con `getUser()`, cambia la contraseña con las mismas reglas que el registro y después cierra las otras sesiones
  * Si no se pueden cerrar, se le dice a la persona que las otras sesiones siguen abiertas

### Sesión de recuperación o sesión normal

* Un cambio de contraseña pide la contraseña actual en una sesión normal. No la pide en una sesión de recuperación, abierta por el enlace de un restablecimiento, porque esa persona no la sabe
* `src/lib/recovery.ts` las distingue con el claim de métodos de autenticación (`amr`) del access token
  * Corre solo después de que `getUser()` confirmó a la persona
  * Lee los claims con `getClaims()`, que verifica el token, y exige que pertenezcan al mismo usuario
  * Nada del navegador cuenta. `?reset=1`, los campos del formulario y las banderas se ignoran. La página solo usa `?reset=1` para mostrar un aviso y dibujar primero el formulario de contraseña nueva, sobre el perfil. El formulario sigue pidiendo la contraseña actual salvo que la sesión verificada sea de recuperación
* Una sesión cuenta como recuperación solo con una entrada `amr` cuyo método es `recovery`
  * Su marca de tiempo debe tener como máximo una hora (`RECOVERY_WINDOW_SECONDS`, `packages/shared/src/auth.ts`)
* Cualquier otro caso se cierra por defecto como sesión normal: sin entrada, una vieja, otro usuario, un `amr` que es solo un texto, un error al leer los claims
* La página decide si muestra el campo de la contraseña actual y la acción decide otra vez por sí sola. Quitar el campo de la página no se salta nada
* Comprueba una vez contra el proyecto real: abre un enlace de restablecer real y mira el `amr` de la sesión
  * Si el método no se llama `recovery`, a quien restablece se le pedirá una contraseña actual que no tiene, y `isRecoveryAmr` debe aprender el nombre real

### Contador de comprobaciones de contraseña

* El cambio de correo, el cambio de contraseña en una sesión normal, la exportación y el borrado comprueban la contraseña actual con un inicio de sesión
* Antes, `src/lib/current-password.ts` llama a `begin_password_attempt` en la base de datos (migración 0019, tabla `auth_attempts`)
* La base de datos cuenta la comprobación antes de probar la contraseña, así que diez peticiones enviadas a la vez no pueden pasar todas: la fila se bloquea mientras se cuenta
* Cinco comprobaciones por ventana de 30 minutos, por cuenta, compartidas por los cuatro formularios
  * Las contraseñas correctas también cuentan. Nada reinicia la cuenta salvo el fin de la ventana
  * No hay función para limpiarla ni acceso a la tabla para ninguna persona con sesión
  * La sexta comprobación se rechaza hasta que termina la ventana. Una llamada rechazada no cambia nada y no alarga la ventana
* La tabla tiene seguridad por filas, sin políticas y sin permisos para anon, authenticated ni PUBLIC
  * Solo `begin_password_attempt` la toca, y siempre usa `auth.uid()`, así que no hay un parámetro de id que falsificar
  * Es SECURITY DEFINER porque la tabla no tiene permisos. Tiene `search_path` vacío, nombres con esquema y ejecución solo para authenticated
* Si el contador falla (función ausente, error, una respuesta con forma inesperada) la comprobación no se hace y la persona recibe "no disponible". Sin contador, no hay comprobación
* La persona ve cuántos minutos faltan. No dice nada de otras cuentas
* Límite: quien conozca un correo puede adivinar contraseñas directamente contra Supabase (`POST /auth/v1/token`), sin pasar por la app
  * El contador solo frena los formularios de la app y los protege donde otra persona tiene acceso, por ejemplo una laptop sin bloquear
  * La protección contra adivinar es el límite por dirección de Supabase y el CAPTCHA
* Costo aceptado: quien tenga una sesión robada puede gastar las cinco comprobaciones y bloquear al dueño de esos formularios por 30 minutos
* Las consultas de auditoría y el reverso están en el encabezado de `packages/db/drizzle/0019_auth_attempts.sql`

### Límites antes de iniciar sesión

* El inicio de sesión y la recuperación tienen un contador por cuenta y por dirección en la base de datos (migración 0049, ADR 0044). Tabla, umbrales y puntos abiertos: [bots-abuse.es.md](bots-abuse.es.md)
* Cierra en falso: sin `AUTH_THROTTLE_SECRET`, o con un contador que falla, ambos responden "no disponible"

### Si se activa el cambio seguro de contraseña

* En el panel, Secure password change y Require current password deben seguir apagados. La app pide la contraseña actual por sí misma
* Si se activa Secure password change, Supabase responde a un cambio de contraseña que no es reciente con `reauthentication_needed`, `reauthentication_not_valid` o `reauth_nonce_missing`
  * La app muestra "cierra sesión, entra otra vez y repite el cambio" y no informa el cambio como guardado
  * La app comprueba la contraseña con un inicio de sesión justo antes del cambio, así que esto no debería pasar
  * No existe una pantalla para el código enviado por correo

### Fallos y confianza en la petición

* Un fallo de red llega con estado 0 o sin estado. Ambos se informan como caída del servicio, nunca como enlace enviado
* Si el origen de la petición no es confiable, no se envía nada, porque el enlace caería en la Site URL y nunca se intercambiaría
* La revisión del origen usa `x-forwarded-host`. Revísala si la app se muda de Vercel (`src/lib/origin.ts`)

### Mensajes para un enlace que falló

* Cuando el enlace falla, el callback dice por qué, solo con lo que responde Supabase (`src/lib/callback-failure.ts`)
  * `pkce_code_verifier_not_found` o `bad_code_verifier`: un enlace abierto en otro navegador
  * `otp_expired`, `flow_state_expired` o `flow_state_not_found`: un enlace ya usado o caducado
  * Estado 0 o 500 en adelante: servicio no disponible
  * Cualquier otro caso: no válido
* La página de login solo cree esos cuatro valores de `?error=`. Ningún mensaje menciona un correo o una cuenta
* Un escáner de correo puede abrir el enlace antes que la persona, y entonces la persona ve "ya usado". El texto le dice que pida un enlace nuevo

### Código de respaldo

* No está construido. Una persona podría escribir el código de 8 dígitos del correo cuando el enlace falla en otro navegador
* La plantilla de correo por defecto de Supabase no lleva el token. Una plantilla propia podría llevar `{{ .Token }}` y haría falta una pantalla con `verifyOtp`
* El issue 45 sigue el remitente propio de correo. Mientras no exista una pantalla no hay entrada de código, a propósito

### Tiempo mínimo de respuesta

* El restablecimiento y el cambio de correo esperan un mínimo de `MIN_RESPONSE_MS` (2 segundos, `src/lib/min-latency.ts`) antes de responder
  * Una dirección con cuenta (Supabase envía un correo) y una sin cuenta tardan entonces lo mismo
  * Solo se completa la llamada a Supabase. Una entrada no válida, un origen no confiable y una contraseña incorrecta responden de inmediato
  * La espera nunca pasa del mínimo y no suma nada a una respuesta más lenta
* Mide el tiempo real de envío del proyecto y sube el mínimo si el correo tarda más
* Costo: cada llamada a `/forgot-password` retiene una función serverless por al menos 2 segundos. Un límite de la plataforma o el CAPTCHA deberían cubrirlo

## Segundo factor (TOTP)

* Opcional para quien entrena, obligatorio para coach y administración (issue 130, ADR 0041, migración 0050). Página completa: [mfa.md](mfa.md)
* Inicio de sesión: `signInAction` manda a quien tiene un factor verificado a `/second-factor` (`src/app/[locale]/second-factor/page.tsx`). `verifySecondFactorAction` llama a `mfa.challengeAndVerify` y la sesión pasa a `aal2`
* El layout de `/app` manda a esa misma página, en una carga completa, a una sesión en `aal1` que tiene un factor verificado. Así la sesión que abre un enlace de restablecer (`recovery`, `aal1`) también escribe el código antes de la app. Es la experiencia y no la autoridad
* Mi cuenta, Seguridad, abre `/app/account/two-factor`: lista, agregar (imagen QR y secreto en texto, luego un código) y quitar con una pregunta antes. Las acciones están en `src/app/actions/two-factor.ts`
  * El id de factor que llega de una pantalla debe ser un UUID y un factor de la persona con sesión, tomado del usuario que devolvió `getUser()`
  * Agregar o quitar un factor verificado exige `aal2`. Un coach o admin conserva al menos uno
* La base de datos rechaza lecturas del coach y cambios de rol sin `aal2`. Detalles y límites: [mfa.md](mfa.md)
* Configuración en Supabase: Authentication, Multi-Factor debe tener TOTP activado. No está verificado que esté en el plan, es una comprobación de la persona dueña
* Factor perdido: solo la persona dueña puede quitarlo en el panel, ver la guía en [mfa.md](mfa.md)

## Ajustes del perfil

* `src/app/[locale]/app/settings/page.tsx` muestra el idioma, las unidades de peso y distancia, la zona horaria y el nombre. La fila llega por seguridad por filas, así que solo la propia
* `src/app/actions/profile.ts` los guarda. La persona se confirma con `getUser()`, porque es una escritura
* La actualización se filtra por el propio id y envía solo las columnas de `PROFILE_SETTINGS_COLUMNS`. El rol y la identidad nunca se envían, aunque el formulario los traiga
* La base de datos deja que una persona actualice solo algunas columnas. `packages/db/src/app-contract.test.ts` falla si la app escribe alguna columna que las políticas no permiten
* La seguridad por filas oculta las filas ajenas en lugar de fallar, así que una actualización que no devuelve fila se informa como no guardada
* Un cambio de idioma pasa a la misma pantalla en el idioma nuevo, porque el idioma es parte de la dirección

## Reglas que sigue este código

* El inicio de sesión responde con el mismo mensaje para un correo incorrecto y para una contraseña incorrecta
* El registro responde "revisa tu correo" tenga o no cuenta ese correo
* El destino de redirección del callback viene de una cadena de consulta
  * `safeRedirectPath` solo deja pasar rutas de este sitio y rechaza URL absolutas, `//host`, barras invertidas y caracteres de control
* Las contraseñas nuevas tienen al menos 15 caracteres y como máximo 72 bytes, con una comprobación contra contraseñas comunes y ligadas a la persona, ver [passwords.md](passwords.md). El inicio de sesión no la aplica
  * 72 bytes es el límite de bcrypt y cuenta bytes, así que una contraseña con acentos o emoji puede tener menos caracteres
* Las cookies de sesión son httpOnly, lax y secure en producción, de 30 días como máximo (`src/lib/supabase/cookies.ts`), ver [session-security.es.md](session-security.es.md)
  * El navegador no tiene un cliente de Supabase, así que un script inyectado en una página no puede leer el refresh token
* El matcher del proxy deja fuera los segmentos completos `/api`, `/auth`, `/trpc`, `/_next` y `/_vercel`. Las rutas que solo empiezan con las mismas letras, como `/authors`, sí se procesan
* El callback no se localiza y pone sus propias cookies
* El enlace de confirmación se arma con la cabecera Origin solo cuando coincide con el host que atendió la petición
* El callback responde con `Cache-Control: no-store` y manda los fallos a login en el idioma del destino
* Los errores se distinguen: datos incorrectos, demasiadas peticiones y un servicio no disponible son mensajes distintos, y ninguno revela si un correo existe
* Las acciones del servidor revisan la cabecera Origin, que protege contra peticiones desde otros sitios
* La llave secreta y la URL de la base de datos nunca se usan aquí

## Configuración de Supabase

* Authentication, URL Configuration
  * La Site URL es la dirección de producción
  * Las Redirect URLs son las direcciones exactas `http://localhost:3000/**` y la dirección de producción con `/**`
  * Nunca uses un comodín como `*.vercel.app`, porque cualquier sitio de ese dominio podría recibir códigos de autenticación
  * Un proyecto de producción no debe listar `localhost` en sus Redirect URLs
* Authentication, Sign In / Providers, Email: deja Confirm email activado y fija la longitud mínima de contraseña en 15, la misma regla de la app. Los demás ajustes de contraseña están en [passwords.md](passwords.md)
* Activa Secure email change en los ajustes del proveedor de correo. Deja Secure password change y Require current password apagados
* El correo usa un SMTP propio con Brevo. El remitente por defecto de Supabase tiene un límite bajo por hora
* [ ] Comprobación de la persona dueña, issue 53: Secure email change está activado, así que un cambio de correo envía un enlace al correo viejo y al nuevo. Comprobado el: ________

## Límites conocidos

* Cualquiera puede enviar correos de confirmación o de restablecer a cualquier dirección por el registro y por `/forgot-password`
  * Esto puede agotar la cuota de correos por hora del proyecto, y después las personas reales reciben "demasiadas peticiones"
  * Las soluciones son cerrar el registro abierto (la app ya lo maneja, ver [pilot-invitations.es.md](pilot-invitations.es.md)), el CAPTCHA (ADR 0020, encendido en Production desde el 2026-12-01) y un remitente propio
  * Los pasos del panel le tocan al dueño
* El registro abierto está apagado desde el 2026-11-27 ("Allow new users to sign up" en Supabase)
  * Las personas del piloto se crean desde el panel y el formulario de registro responde "El registro es solo por invitación", igual para cualquier correo
* Un access token copiado sigue funcionando hasta que vence, incluso después de cerrar sesión, porque no hay forma de revocar un access token
  * Las páginas y las acciones que escriben usan `getUser()`, así que una sesión revocada se rechaza ahí. La base de datos todavía acepta el token hasta que vence
  * Para cambios sensibles la app pide la contraseña actual. Una duración menor del token se cambia en el panel
* Un segundo registro con la misma dirección en un minuto puede responder "demasiadas peticiones" para una cuenta sin confirmar y tener éxito para una confirmada
  * Solo revela si la cuenta está confirmada. Falta comprobarlo contra el proyecto real
* La política de seguridad de contenido solo reporta hasta que se define `CSP_ENFORCE=true`, así que un script inyectado no se bloquea, solo se le impide leer las cookies. Ver el ADR 0008
  * No está definida en ningún entorno de Vercel al 2026-11-16
* Una sesión de recuperación cambia la contraseña sin la actual, hasta una hora después del enlace
  * Quien tiene una sesión de recuperación ya controló el buzón de la cuenta, y aun así necesita la contraseña actual para cambiar el correo
* Si una dirección tiene cuenta se oculta en el tiempo de respuesta con un mínimo de 2 segundos, en la solicitud de restablecer y en el cambio de correo
  * Solo se sostiene mientras el correo se envíe más rápido que el mínimo
  * El registro tiene la misma diferencia y todavía no está cubierto
* Responder al límite de un correo por minuto como si fuera un enlace enviado también oculta una cuota del proyecto agotada. Una persona puede ver "enviamos un enlace" cuando no se envió nada
* La contraseña actual todavía se puede adivinar llamando directamente a la API de Supabase. El contador de la base de datos solo cubre los formularios de la app
* El enlace de restablecer abierto en otro navegador falla y lo dice, pero no hay entrada de código como respaldo

## Pendiente

* Passkeys (WebAuthn). Existen en Supabase, un ADR posterior después de TOTP (ADR 0041, opción D)
* Un segundo factor para quien entrena que la base de datos exija. Hoy es opcional y solo lo comprueban las pantallas
* Límite de uso propio además del que aplica Supabase, salvo el contador de comprobaciones de contraseña de arriba y los límites de inicio de sesión y recuperación de [bots-abuse.es.md](bots-abuse.es.md). Endpoints de escritura: [write-limits.es.md](write-limits.es.md) 100
* Una prueba de extremo a extremo de todo el flujo con un buzón real. Hoy la cubren pruebas unitarias con la librería de sesión reemplazada
