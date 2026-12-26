English: [bots-abuse.md](bots-abuse.md)

# Abuso por bots

* Revisión del issue 49, punto 18 de la lista de amenazas: programas que crean cuentas, adivinan contraseñas o saturan los formularios de registro, inicio de sesión y recuperación
* Decisión: [ADR 0044](adr/0044-attempt-limits-before-sign-in.es.md). Relacionados: ADR 0020, issue 4 (CAPTCHA y remitente), issue 100 (límites en endpoints de escritura, hecho en [write-limits.es.md](write-limits.es.md))
* Se reutiliza y no se repite: [auth.es.md](auth.es.md), [passwords.es.md](passwords.es.md), [session-security.es.md](session-security.es.md), [backend-attacks.es.md](backend-attacks.es.md)
* También: [security.es.md](security.es.md), [pilot-invitations.es.md](pilot-invitations.es.md), [traffic-floods.es.md](traffic-floods.es.md), [secrets-inventory.es.md](secrets-inventory.es.md)
* Lo que el repositorio no puede mostrar está marcado como "sin verificar". Esos puntos están en la lista del propietario

## Qué se revisó

### CAPTCHA (Turnstile)

* Supabase Auth comprueba el token con el secreto de Cloudflare que vive en el panel de Supabase. La app nunca ve el secreto y no llama a Cloudflare
  * La app solo comprueba la forma del token (`readCaptcha`, `captchaTokenSchema`) y lo pasa en `options.captchaToken`
  * Con la clave del sitio puesta, un token ausente o mal formado detiene la petición antes de llamar a Supabase
* Flujos cubiertos, todos probados en `auth-captcha.test.ts`: inicio de sesión, registro, recuperación de contraseña. Las pruebas de contraseña de Mi cuenta y la exportación también envían token (ADR 0020)
* Un solo uso: Cloudflare publica que un token sirve una vez y caduca. El widget pide un token nuevo tras cada respuesta. Sin verificar con el proyecto real: ver la lista
* Hostname y acción: según su documentación pública, Supabase envía a Cloudflare solo el secreto y el token. El widget no tiene `action` y la app no comprueba el hostname. La protección es que el widget de producción lista solo el hostname de producción. Sin verificar
* Si Cloudflare está caído: Supabase no puede comprobar el token y rechaza la llamada, así que nadie inicia sesión. La app muestra "no disponible" o "falló la comprobación". Cierra en falso. Sin verificar con el proyecto real
* Si falta el secreto o la protección está apagada en Supabase: el token se ignora y no se comprueba nada. La app no puede ver este ajuste. Es lo principal que hay que probar con la clave real
  * Con la clave del sitio sin definir en la app y la protección activa en Supabase, la respuesta es "servicio no disponible" (ADR 0020)
  * Con Supabase activo y un secreto equivocado, las llamadas fallan cerradas
* Las claves de prueba de Cloudflare (`1x`, `2x`, `3x`) siempre pasan. Nunca deben estar en el proyecto del piloto

### Límites de intentos

* Antes de esta revisión nada propio limitaba el inicio de sesión ni la recuperación. Supabase limita por dirección IP de quien llama, y cada llamada de la app sale del alojamiento, así que esos límites se comparten entre todas las personas. No existía un límite por cuenta para el inicio de sesión
* Ahora la migración 0049 guarda un contador en la base de datos (ADR 0044), ver la tabla de abajo
* Las respuestas no dicen si una cuenta existe
  * Una cuenta bloqueada y un correo desconocido reciben `rate_limited`. El contador usa el texto del correo y nunca lee la tabla de usuarios
  * Una contraseña incorrecta y un correo desconocido cuentan un fallo y esperan el mismo mínimo de 2 segundos (`min-latency.ts`)
  * La recuperación mantiene la misma respuesta para un enlace enviado, un correo desconocido y el límite de un correo por minuto de Supabase (ver [auth.es.md](auth.es.md))
* La dirección de la persona
  * Se lee de `x-real-ip` o `x-vercel-forwarded-for`, que Vercel pone y sobrescribe si un cliente las envía (comportamiento publicado, sin verificar en el proyecto)
  * `x-forwarded-for` nunca se lee, un cliente puede añadirle valores. Sin una cabecera de dirección válida no hay límite por dirección y el límite por cuenta sigue
  * Si la app sale de Vercel, revisar `clientAddress` en `apps/web/src/lib/auth-throttle.ts`: detrás de otro proxy esas cabeceras podrían falsificarse
  * IPv6: una dirección es una clave. Quien tiene un prefijo entero puede cambiar de dirección. Punto abierto
* Privacidad del contador
  * Las claves son HMAC SHA-256 con `AUTH_THROTTLE_SECRET`. La tabla no guarda correos ni direcciones, y no se escribe nada en los registros
  * Sin el secreto nadie puede fabricar la clave de otra persona, así que las funciones públicas no sirven para bloquear a alguien
  * Las filas están acotadas y las viejas se borran en cada conteo, ver ADR 0044 y el encabezado de la migración 0049
* Cierra en falso: un secreto ausente en cualquier entorno (no hay valor por defecto), un contador que falla o una respuesta incorrecta hacen que inicio de sesión y recuperación respondan "no disponible"

### Piloto por invitación

* El registro está cerrado en el panel de Supabase desde 2026-11-27 ([pilot-invitations.es.md](pilot-invitations.es.md), issue 83)
* El camino en el código: `signUpAction` lee `signup_disabled`, `otp_disabled` o el mensaje "Signups not allowed" y responde `signup_closed`, igual para cualquier correo
* El ajuste del panel es el único control. El repositorio hoy no puede mostrarlo, lo comprueba el propietario. Los inicios de sesión anónimos y los proveedores OAuth deben seguir apagados, o se pueden crear cuentas igualmente
* Si el registro se vuelve a abrir, lo que queda es el CAPTCHA y los límites de correo del panel, y falta un límite propio para el registro

## Tabla de límites

| Flujo | Límite | Dónde se aplica |
| --- | --- | --- |
| Registro | Cerrado para el piloto. Token CAPTCHA obligatorio con la clave del sitio | Panel de Supabase (ajuste), `signUpAction`, Supabase para el token |
| Inicio de sesión, por cuenta | 10 contraseñas incorrectas en 15 minutos | Base de datos, `check_auth_throttle` y `record_auth_failure` (0049) |
| Inicio de sesión, por dirección | 30 contraseñas incorrectas en 15 minutos, si se conoce la dirección | Base de datos (0049) |
| Inicio de sesión, CAPTCHA | Token obligatorio con la clave del sitio, un uso | Acción del servidor, luego Supabase |
| Inicio de sesión, Supabase | Valor publicado 150 por 5 minutos por IP, revisar en el panel | Panel de Supabase, sin verificar |
| Recuperación, por cuenta | 5 solicitudes en 60 minutos | Base de datos (0049) |
| Recuperación, por dirección | 15 solicitudes en 60 minutos, si se conoce la dirección | Base de datos (0049) |
| Recuperación, Supabase | Un correo por minuto por dirección, 30 solicitudes por 5 minutos por IP, cuota de correo del remitente | Panel de Supabase y Brevo, sin verificar |
| Prueba de contraseña actual en Mi cuenta | 5 por 30 minutos por cuenta, con sesión | Base de datos, `begin_password_attempt` (0019) |
| Endpoints de escritura | Por persona y grupo, ventanas de 10 minutos, ver [write-limits.es.md](write-limits.es.md) | Base de datos, triggers (0050) |

* Las ventanas son fijas y empiezan con el primer conteo. Una llamada rechazada no cambia nada
* En el inicio de sesión solo cuenta una contraseña incorrecta, y solo después de que Supabase comprobó el CAPTCHA. Una petición con token falso no cuenta nada
* Una solicitud de recuperación cuenta salvo que Supabase rechace el CAPTCHA
* Un inicio de sesión correcto no reinicia el contador de la cuenta. La ventana es fija y solo su final lo borra. Reiniciar al acertar exigiría una función que cualquiera con la clave pública podría llamar para borrar el contador de cualquier clave que conozca, y quien acierta la contraseña tras nueve fallos no debería recibir intentos nuevos

## Limpieza

* `record_auth_failure` borra hasta 200 filas vencidas (más de 1 hora) en cada llamada, así que no hace falta una tarea
* La tabla tiene un tope de 10000 filas. En el tope se borran las filas más antiguas con 1 conteo o menos para hacer sitio (200 por llamada), así que una avalancha de claves aleatorias de un solo uso se expulsa a sí misma
* Riesgo residual: quien tenga la clave pública y envíe cada clave aleatoria dos veces (unas 20000 llamadas en una hora) llena la tabla con filas de 2 conteos. Entonces no se guardan claves nuevas hasta que venzan filas, y las claves existentes siguen contando. Los límites de Supabase y el CAPTCHA siguen aplicando
* Las filas no tienen relación con una persona, así que borrar una cuenta no deja nada que quitar aquí

## Pruebas

* `packages/db/src/auth-throttle.test.ts`: límites, independencia de otras personas, mismo comportamiento con claves desconocidas, listas cerradas, sin acceso directo a la tabla, tope de filas, texto hostil
* `apps/web/src/lib/auth-throttle.test.ts`: reglas del secreto, dirección de confianza, claves hash sin correo ni dirección, cierre en falso
* `apps/web/src/app/actions/auth-throttle.test.ts`: rechazo antes de Supabase, misma respuesta para cualquier correo, qué cuenta, sin correo ni dirección en llamadas ni registros
* `apps/web/src/app/actions/auth-captcha.test.ts`: el token es obligatorio y se pasa en cada flujo
* La auditoría de permisos de funciones lista las dos funciones como las únicas abiertas a anon, con la razón

## Lista del propietario

* Antes de fusionar el PR
  * Aplicar la migración 0049 con el flujo del propietario de [migrations.es.md](migrations.es.md): ensayo en gym-QAE y luego gym-dev
  * Definir `AUTH_THROTTLE_SECRET` en Vercel para Producción y Preview, al menos 32 caracteres aleatorios. Sin él, inicio de sesión y recuperación responden "no disponible"
  * Definirlo también en `apps/web/.env.local`, o el inicio de sesión local responde "no disponible". La suite de extremo a extremo usa su propio valor de prueba
  * La suite de extremo a extremo en gym-QAE también necesita la migración
* Turnstile con la clave real
  * Con la protección activa, probar un inicio de sesión sin token contra `/auth/v1/token` y esperar `captcha_failed`
  * Probar el mismo token dos veces y esperar que el segundo falle
  * En Preview y Producción, confirmar que `x-real-ip` y `x-vercel-forwarded-for` llevan la dirección real de quien llama y que un valor enviado por el cliente se reemplaza (enviar una petición con la cabecera falsificada y mirar qué ve la app). Hasta entonces el límite por dirección está sin verificar
  * Comprobar que el widget de producción lista solo el hostname de producción y que no hay un secreto de prueba en el proyecto del piloto
  * Anotar qué pasa con un secreto equivocado en una copia del ajuste, si el panel lo permite
* Panel de Supabase, Authentication
  * Attack Protection: CAPTCHA activo con el secreto de Turnstile
  * Rate Limits: leer y anotar los valores reales de inicio de sesión, registro, recuperación, correo y verificación de token
  * Si los límites de Auth ven la dirección de la persona o la del alojamiento
  * Sign In / Providers: Allow new users to sign up apagado, inicios de sesión anónimos apagados, sin proveedor OAuth
  * SMTP: remitente propio con su cuota y una alerta antes de la cuota diaria de Brevo
* Anotar el resultado en la página de Notion "Boletin de ciberseguridad"

## Puntos abiertos

* Los ajustes del panel de arriba siguen sin verificar hasta que el propietario los lea
* El registro no tiene un límite propio. Está cerrado, y hace falta uno antes de abrirlo
* Los prefijos IPv6 y las direcciones compartidas (wifi de un gimnasio) no se tratan
* Una persona con desafíos resueltos puede bloquear una cuenta 15 minutos, aceptado en el ADR 0044
* La comprobación y el conteo son dos llamadas, así que peticiones en el mismo instante pueden pasar juntas. Cada una necesita su propio desafío resuelto
* Límites para endpoints de escritura: [write-limits.es.md](write-limits.es.md)
* Remitente de correo propio y dominio propio: issue 4 y [email-authentication.es.md](email-authentication.es.md)
