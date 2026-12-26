English: [session-security.md](session-security.md)

# Seguridad de la sesión

* Issue 45, revisado el 2026-12-25. Resultado: un refuerzo pequeño en el código (duración de la cookie), ningún fallo real en el cierre de sesión ni en el cambio de contraseña y de correo, el resto son ajustes del propietario en el panel de Supabase
* Quien se apodera de una sesión activa actúa como la persona. Esta página cubre la duración de la sesión, el cierre de sesión y los dispositivos
* Relacionado: [auth.es.md](auth.es.md), [security.es.md](security.es.md), [ADR 0032](adr/0032-sign-out-on-all-devices.es.md), [ADR 0040](adr/0040-new-device-notice.es.md)

## Cookies de sesión

* Una familia de cookies, `sb-<proyecto>-auth-token`, partida en trozos cuando es larga. Los nombres vienen de `@supabase/ssr`
* Se definen en `apps/web/src/lib/supabase/cookies.ts`, y se aplican en `server.ts` y en el proxy (`proxy.ts`)

| Ajuste | Valor | Por qué |
| --- | --- | --- |
| HttpOnly | sí | La app no tiene cliente de Supabase en el navegador, así que un script inyectado en una página no puede leer el token de renovación. Una prueba falla si aparece `createBrowserClient` |
| Secure | en producción | Solo se apaga en un servidor http local, donde no se guardaría |
| SameSite | Lax | La cookie no se envía en envíos de otros sitios. Las acciones del servidor también revisan la cabecera Origin |
| Path | `/` | Todo el sitio |
| Domain | ninguno | Solo el host, nunca compartida con un subdominio hermano |
| Duración | 30 días, se reescribe en cada renovación | Ver abajo |

* `@supabase/ssr` 0.12.7 fuerza `maxAge` a 400 días en cada escritura e ignora `maxAge` en `cookieOptions`. Sin tocarlo, un navegador guardaría la cookie más de un año
* La app lo baja donde se escriben las cookies (`capCookieLifetime`, en `server.ts` y en el proxy) a 30 días. Un borrado (`maxAge: 0`) se deja igual
* La cookie se reescribe cada vez que se renueva el token, cerca de una vez por hora de uso, así que es una ventana de inactividad del navegador: 30 días sin abrir la app y el navegador olvida la sesión
* Esto no revoca nada en Supabase. Solo acorta el tiempo en que sirve una copia de la cookie en un dispositivo perdido, junto con los límites del servidor de abajo

## Ajustes de sesión de Supabase

* No hay `supabase/config.toml` en el repositorio. Cada valor de abajo vive en el panel de Supabase de cada proyecto (gym-dev, gym-QAE y el futuro proyecto de producción)
* Los valores son los predeterminados de la documentación. No se leyeron de los proyectos reales en esta revisión, así que cada uno es una comprobación del propietario

| Ajuste | Dónde | Predeterminado o nota | Comprobación del propietario |
| --- | --- | --- | --- |
| Caducidad del token de acceso (JWT) | Authentication, ajustes JWT | 3600 segundos. Un token de acceso copiado sirve hasta que termina, incluso tras cerrar sesión | Poner de 900 a 3600. Más corto implica más renovaciones, que el proxy ya maneja |
| Rotación del token de renovación | Authentication, sesiones | Activa. Cada renovación da un token nuevo | Confirmar que está activa |
| Detectar y revocar tokens comprometidos | Authentication, sesiones | Activa. Usar un token viejo fuera del intervalo de reutilización revoca la familia de sesión | Confirmar que está activa |
| Intervalo de reutilización del token | Authentication, sesiones | 10 segundos. Cubre dos pestañas que renuevan a la vez | Dejar 10 segundos o menos |
| Límite de tiempo e inactividad | Authentication, sesiones | Función de plan, no está en el plan gratuito (por confirmar) | No disponible (por confirmar). El tope de la cookie es el único límite de inactividad |
| Una sola sesión por persona | Authentication, sesiones | Función de plan, apagada (por confirmar) | No disponible (por confirmar), y no se quiere: un móvil y un portátil son normales |
| Cambio seguro de contraseña | Authentication, proveedor de correo | Pide un inicio de sesión reciente antes de una contraseña nueva. La app ya prueba la contraseña actual justo antes | Confirmar que está activo. La app responde `reauthentication_needed` si alguna vez lo pide |
| Cambio seguro de correo | Authentication, proveedor de correo | Envía un enlace a la dirección vieja y a la nueva | Confirmar que está activo |

* El proxy renueva con `getClaims()`, que verifica el token en local. Las páginas y las acciones de escritura usan `getUser()`, que pregunta a Supabase, así que una sesión revocada se rechaza ahí. La base de datos sigue aceptando un token de acceso válido hasta que caduca, ver [auth.es.md](auth.es.md)

## Alcances del cierre de sesión

* `signOut` de supabase-js usa `global` por defecto, así que cada llamada de la app nombra su alcance. Una prueba lista cada llamada y falla ante una nueva

| Dónde | Alcance | Por qué |
| --- | --- | --- |
| `signOutAction` (botón del menú) | `local` | Cierra solo este dispositivo |
| `signOutEverywhereAction` (Mi cuenta, issue 196) | `global` | Revoca todos los tokens de renovación. Revisa consentimiento y sesión antes, ADR 0032 |
| `updatePasswordAction` | `others` | Tras guardar la contraseña nueva. Mantiene este dispositivo |
| `changeEmailAction` | `others` | Tras probar la contraseña actual, antes de pedir el cambio |
| Ruta de exportación | `local` | Cierra solo su sesión temporal |
| `eraseAccountAction` | por defecto (`global`) | La cuenta ya no existe, la llamada solo limpia las cookies |

* La librería borra las cookies locales aunque falle la llamada a Supabase, salvo con el alcance `others`
* Si falla `others` tras cambiar la contraseña, se le dice a la persona: las otras sesiones pueden seguir abiertas
* Las cookies se borran con `maxAge: 0` y la misma ruta, así que el navegador las elimina

## Cambio de contraseña y de correo

* Hasta donde sabemos por la documentación de Supabase, no cierra las otras sesiones cuando cambia una contraseña o un correo. La app lo hace ella misma, como arriba. No quites esas llamadas. La prueba en gym-QAE de la lista del propietario es la confirmación
* Cambio de contraseña: en una sesión normal se pide la contraseña actual. Una sesión abierta por un enlace de restablecimiento queda exenta, y el cambio cierra todas las demás
* Cambio de correo: siempre se pide la contraseña actual. Las otras sesiones se cierran tras la prueba, y esa prueba abre una sesión nueva
* Punto abierto: con el cambio seguro de correo, la dirección cambia al pulsar el enlace, más tarde. Las sesiones abiertas entre la solicitud y el clic siguen abiertas. Quien abre una necesita la contraseña, que ya da acceso total, así que la app no añade un segundo cierre en el callback. El callback no distingue un cambio de correo de un enlace de registro
* Punto abierto: un flujo de enlace de restablecimiento termina con el cambio de contraseña, que cierra las otras sesiones. El correo de restablecimiento solo no las cierra

## Qué cubren las pruebas

* `apps/web/src/session-hijacking.test.ts`: cada llamada a `signOut` y su alcance, el orden del cierre tras el cambio de contraseña y de correo, ninguna palabra de sesión en un log, ningún cliente en el navegador, ningún token en el almacenamiento del navegador
* `apps/web/src/lib/supabase/session-cookies.test.ts`: opciones de la cookie y el tope de 30 días, también en lo que escribe el cliente del servidor
* `apps/web/src/proxy.test.ts`: la cookie renovada llega a la página y al navegador en la misma petición, con la duración limitada
* `apps/web/src/app/actions/account.test.ts`: el cambio de contraseña y de correo cierran las otras sesiones, en orden, y avisan si falla
* `apps/web/src/app/actions/sign-out-everywhere.test.ts` y `auth.test.ts`: cierre global y local
* `apps/web/src/data-leaks.test.ts`: la única llamada a console sobre la sesión registra solo el tipo de error

## Aviso de dispositivo nuevo

* No construido. Evaluado en [ADR 0040](adr/0040-new-device-notice.es.md): la app no tiene un envío de correo propio ni una clave que lea la tabla de sesiones de Auth. Issue de seguimiento abierto

## Lista del propietario

* En el panel de Supabase de cada proyecto, confirmar: caducidad del JWT (900 a 3600 segundos), rotación de tokens activa, detección de tokens comprometidos activa, intervalo de reutilización de 10 segundos o menos, cambio seguro de contraseña activo, cambio seguro de correo activo
* Anotar los valores encontrados en el boletín de Notion
* La plantilla del correo de restablecimiento lleva solo un enlace, como en la revisión de fugas de datos
* Confirmar en el panel que el límite de tiempo, el de inactividad y la sesión única no se ofrecen en el plan actual (por confirmar)
* Prueba real en gym-QAE, que también confirma que Supabase no cierra las otras sesiones por sí sola: iniciar sesión en dos navegadores, cambiar la contraseña en uno, comprobar que el otro pide iniciar sesión de nuevo dentro de la vida del token de acceso

## Puntos abiertos

* Un token de acceso copiado sirve hasta que caduca. Solo una caducidad JWT más corta lo reduce
* Sin límite de tiempo ni de inactividad en el servidor en el plan actual
* Aviso de dispositivo nuevo: ADR 0040 y su issue de seguimiento
* Sin prueba de extremo a extremo del comportamiento real de Supabase. Las pruebas unitarias reemplazan la librería de sesión
