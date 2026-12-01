English: [threat-notes.md](threat-notes.md)

# Notas de amenazas

* Notas breves sobre qué protegemos, de quién, y qué control responde a cada riesgo
* Los detalles están en [security.es.md](security.es.md), [auth.es.md](auth.es.md) y los ADR. Reporta una vulnerabilidad como indica [SECURITY.es.md](../SECURITY.es.md)

## Activos

* Datos de salud: entrenamientos, máximos, medidas corporales, check-ins diarios, nutrición
* Cuentas: correo, contraseña y sesiones
* El registro del consentimiento y el rol de cada persona (user, coach, admin)
* La base de datos de la app publicada (gym-dev) y sus respaldos

## Quién

* El piloto son cinco personas cercanas, invitadas por el dueño
* Visitantes anónimos de internet
* Una persona con sesión que intenta leer o escribir los datos de otra
* Un entrenador con o sin vínculo aceptado, y un entrenador degradado
* Alguien que roba una sesión, un dispositivo o un token
* Una dependencia mala o un secreto filtrado en la cadena de suministro

## Riesgos y controles

* Leer o escribir datos de otra persona
  * Seguridad por filas en cada tabla, cerrada por defecto, con pruebas por rol. El acceso nunca depende solo del proxy
  * Las funciones SECURITY DEFINER son pocas, fijan un `search_path` vacío y actúan por `auth.uid()`
  * Una prueba falla cuando una función queda abierta a `anon` o PUBLIC
* Datos recogidos sin consentimiento
  * Consentimiento obligatorio al registrarse y una puerta de consentimiento para las cuentas que no lo tienen
  * Las acciones del servidor que escriben se niegan sin consentimiento
* Datos de nutrición antes de su revisión
  * Un interruptor de lanzamiento en el servidor, `NUTRITION_ENABLED`. Está apagado salvo que el valor sea exactamente `true`
  * Solo del dueño en la base de datos, sin acceso de entrenador ni admin
* Scripts inyectados
  * Política de seguridad de contenido con nonce, y cabeceras de seguridad en cada ruta
  * La política solo reporta por defecto. Bloquear necesita `CSP_ENFORCE=true`
  * Las cookies de sesión son httpOnly, así que un script no puede leer el refresh token
* Desconocidos que crean cuentas, y abuso del correo
  * Piloto solo por invitación: el código está listo, pero el ajuste del panel de Supabase no queda registrado en el repositorio
  * CAPTCHA Turnstile opcional, apagado por defecto en el código y encendido en Production desde el 2026-12-01
* Adivinar contraseñas, o usar una sesión robada para cambiar credenciales
  * Un contador en la base de datos permite 5 comprobaciones de contraseña por 30 minutos por cuenta
  * Cambiar el correo, cambiar la contraseña, exportar y borrar piden la contraseña actual
* Sacar los datos o destruirlos con una sesión robada
  * Exportar y borrar piden la contraseña actual y un inicio de sesión con contraseña de los últimos 60 segundos, verificado por la base de datos
  * Las exportaciones se limitan a 3 por hora y tienen tope de tamaño
* Cambios de privilegios sin que nadie lo note
  * Cada cambio de rol se escribe en un registro de auditoría que solo se agrega, y no se puede quitar al último admin
* Saber qué correos tienen cuenta
  * El inicio de sesión, el registro y el restablecimiento responden igual para cualquier correo, y el restablecimiento espera un tiempo mínimo. Esto oculta la mayoría de las diferencias
* Perder los datos
  * Existe un procedimiento de respaldo local cifrado, porque el plan Free no tiene respaldos, ver [backups.md](backups.md)
  * Si ya se hizo un respaldo no queda registrado en el repositorio
* Secretos filtrados y dependencias malas
  * gitleaks y una auditoría de dependencias en CI, espera de 24 horas para versiones nuevas, sin scripts de instalación y Actions fijadas a un SHA
  * Una revisión diaria de seguridad en una página privada de Notion

## Lo que no cubrimos

* El registro abierto puede seguir activo hasta que el dueño confirme el ajuste de Supabase
* Las diferencias de tiempo y de límite de uso aún pueden revelar si una dirección existe, ver los límites conocidos en [auth.es.md](auth.es.md)
* Una persona que entrega su propia contraseña o dispositivo a otra
* Autenticación de varios factores y passkeys
* Límite de uso propio, más allá de Supabase y del contador de comprobaciones de contraseña
* Adivinar una contraseña llamando directamente a la API de Supabase, fuera de la app
* Los access tokens ya emitidos, que funcionan hasta que vencen incluso después de cerrar sesión
* Política de seguridad de contenido aplicada, hasta que se defina `CSP_ENFORCE=true`
* Respaldos y registros del proveedor de alojamiento, del CDN y del proveedor de correo
* Respaldos automáticos y recuperación a un punto en el tiempo, porque el plan es Free
* Protección de ramas de GitHub y escaneo de secretos nativo, que no están disponibles en este plan
* Un plan de respuesta a incidentes y de notificación de brechas
* Una revisión legal del aviso de privacidad
