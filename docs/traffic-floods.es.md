English: [traffic-floods.md](traffic-floods.md)

# Inundación de tráfico

* Plan ante una avalancha de peticiones que tumba o encarece el servicio. Issue 37, punto 6 de la lista de amenazas
* Cubre la web en Vercel, la API y la autenticación de Supabase, el envío de correo y el CAPTCHA
* Es una revisión y un plan. No cambia infraestructura y no afirma nada sobre el estado real de ningún panel
* Relacionado: [security.es.md](security.es.md), [threat-notes.es.md](threat-notes.es.md), [auth.es.md](auth.es.md), [environments.es.md](environments.es.md)
* Relacionado: [pilot-invitations.es.md](pilot-invitations.es.md), [vulnerability-triage.es.md](vulnerability-triage.es.md), [runbooks.es.md](runbooks.es.md)

## Reglas para leer este documento

* Las fuentes son los documentos públicos de cada proveedor, leídos el 2026-12-26
* Todo número que depende del plan va marcado como "comprobar en el panel" o se da solo como valor publicado por defecto
* El plan del equipo de Vercel y de la cuenta de Brevo no está registrado en el repositorio. Solo el dueño puede leerlo
* Supabase está en el plan Free, ver [environments.es.md](environments.es.md)
* Las páginas de los proveedores cambian. Vuelve a leer la página antes de fiarte de un número

## 1. Qué ofrecen los proveedores

### Vercel

* Mitigación automática de DDoS en las capas 3, 4 y 7, en todos los planes. El tráfico que bloquea no se factura
  * Fuente: https://vercel.com/docs/vercel-firewall/ddos-mitigation, consultada el 2026-12-26
  * Las peticiones atendidas antes de que empiece la mitigación, y el tráfico que no reconoce como ataque, se facturan como uso
* Modo ataque (Attack Mode): cada visitante debe pasar un desafío. Los bots verificados y nuestras propias funciones pasan. Gratis en todos los planes
  * Puede estar activo 1, 6 o 24 horas y luego se apaga solo. Las peticiones bloqueadas no cuentan como uso
  * Fuente: https://vercel.com/docs/vercel-firewall/attack-challenge-mode, consultada el 2026-12-26
* Reglas personalizadas del WAF, incluido el límite de tasa, en todos los planes
  * Límites publicados (comprobar en la página): Hobby tiene 1 regla de límite de tasa, Pro tiene 40. Claves de conteo: IP y huella JA4, más en planes superiores
  * Ventana de 10 segundos a 10 minutos. Los contadores se llevan por región
  * Acciones: registrar, denegar, desafiar o 429. Una regla puede empezar en modo registro para observar antes de bloquear
  * El límite de tasa tiene su propio precio, léelo en el cuadro al crear la primera regla. Precio: comprobar en el panel
  * Fuente: https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting, consultada el 2026-12-26
* Los conjuntos gestionados Bot Protection y AI Bots, en todos los planes, para reducir tráfico de bots que no es un ataque
  * Fuente: la página de DDoS de arriba
* Spend Management: presupuestos con avisos, un webhook o pausa de los despliegues de producción
  * Publicado como disponible en Pro y Enterprise. Hobby no figura, publicado, comprobar en la página. No cuentes con ella en Hobby
  * Los avisos salen al 50, 75 y 100 por ciento de un presupuesto. Se comprueba cada pocos minutos, así que la pausa no es inmediata
  * Una pausa hace que producción responda 503 hasta reanudar cada proyecto a mano
  * Fuente: https://vercel.com/docs/spend-management, consultada el 2026-12-26
* Alertas de uso y de errores: anomalías de uso, anomalías de errores, uso aumentado y límite de uso alcanzado
  * Los avisos de uso bajo demanda se pueden personalizar en Pro
  * Fuente: https://vercel.com/docs/notifications, consultada el 2026-12-26
* Límites de funciones: la duración máxima es 300 segundos en Hobby y el valor por defecto es 300 segundos en Pro (publicado, comprobar en la página). La concurrencia escala con la demanda
  * Nuestra ruta de exportación fija `maxDuration = 30`. Las demás rutas usan el valor del proyecto, comprobar en el panel
  * La región está fijada a `fra1` en `apps/web/vercel.json`
  * Fuente: https://vercel.com/docs/functions/limitations, consultada el 2026-12-26
* Uso incluido en Hobby, como referencia: 1.000.000 de peticiones de CDN y 1.000.000 de invocaciones de funciones al mes
  * Pasado el límite, Hobby espera al siguiente periodo (publicado, comprobar en la página)
  * Fuente: https://vercel.com/docs/plans/hobby, consultada el 2026-12-26

### Supabase

* Límites de tasa de Auth, valores publicados por defecto. Comprueba cada valor en el panel, en Authentication, Rate limits
  * Correos enviados por Auth: 2 por hora con el remitente integrado. Con SMTP propio el valor se puede cambiar
  * Por dirección IP: registro, código de un solo uso, recuperación, reenvío y cambio de usuario, 30 peticiones cada 5 minutos por endpoint, ráfaga de hasta 30
  * Por dirección IP: inicio de sesión con contraseña y renovación de token, 150 peticiones cada 5 minutos, ráfaga de hasta 30. Los inicios fallidos cuentan
  * Por dirección IP: verificación de token, 30 peticiones cada 5 minutos
  * Por usuario: un correo cada 60 segundos para confirmación de registro, recuperación y enlace mágico
  * Fuente: https://supabase.com/docs/guides/auth/rate-limits, consultada el 2026-12-26
* Los límites por dirección usan la dirección que llama a Auth. Cuando llama un servidor, existe una opción para reenviar la dirección de la persona usuaria
  * Necesita una clave de API secreta y hay que activarla. No sabemos si lo está, ver las comprobaciones del dueño
  * Fuente: la página de límites de arriba
* Protección CAPTCHA en inicio de sesión, registro y recuperación, con Cloudflare Turnstile o hCaptcha
  * Fuente: https://supabase.com/docs/guides/auth/auth-captcha, consultada el 2026-12-26
* El SMTP propio es la forma recomendada de controlar los límites de correo
  * La guía de paso a producción menciona 30 usuarios nuevos por hora como valor por defecto con SMTP propio. Comprueba el valor real en el panel
  * Fuente: https://supabase.com/docs/guides/platform/going-into-prod, consultada el 2026-12-26
* El Spend Cap existe solo en el plan Pro. El plan Free tiene cuotas y una política de uso justo, con restricciones del servicio si se excede la cuota una y otra vez
  * Cuotas que importan en una inundación: salida de datos (egress), usuarios activos al mes, almacenamiento e invocaciones de Edge Functions
  * El plan Free avisa al exceder una cuota. No tiene ajustes propios de presupuesto ni de alertas
  * Fuentes: https://supabase.com/docs/guides/platform/spend-cap y https://supabase.com/docs/guides/platform/billing-faq, consultadas el 2026-12-26
* Un proyecto Free puede pausarse tras un periodo sin actividad, ver [migrations.es.md](migrations.es.md)
* Las guías de Supabase no publican una página sobre protección DDoS a nivel de red. No des por hecho nada más allá de los límites de arriba

### Cloudflare Turnstile

* Plan Free: desafíos ilimitados, hasta 20 widgets por cuenta, 10 hostnames por widget, analíticas de 7 días
  * Fuente: https://developers.cloudflare.com/turnstile/plans/, consultada el 2026-12-26
* El token se valida en el servidor con la API Siteverify. Supabase lo hace por nosotros cuando la clave secreta está en su panel
  * Fuente: https://developers.cloudflare.com/turnstile/get-started/, consultada el 2026-12-26
* El widget protege formularios, no todo el sitio. Un token es de un solo uso y caduca, ver [pilot-invitations.es.md](pilot-invitations.es.md)

### Brevo

* Plan Free: hasta 300 correos al día, una vez que la cuenta está aprobada para enviar
  * Fuente: https://www.brevo.com/pricing/, consultada el 2026-12-26. El plan de nuestra cuenta: comprobar en el panel
* Límites de la API: el endpoint que envía correo transaccional admite 3.600.000 peticiones por hora. Supabase envía por SMTP, así que ese no es nuestro límite
  * Fuente: https://developers.brevo.com/docs/api-limits, consultada el 2026-12-26
* En la práctica, la cuota diaria de correos es el límite que alcanzaría primero una avalancha de peticiones de recuperación o registro

## 2. Límites de tasa hoy

### Lo que existe

* Límites de Supabase Auth por dirección y por usuario, listados arriba. La app convierte un 429 en un mensaje tranquilo de "límite alcanzado"
* Turnstile en Production desde 2026-12-01, exigido por Supabase en inicio de sesión con contraseña, registro y recuperación. Ver [pilot-invitations.es.md](pilot-invitations.es.md)
  * Con la clave sin definir, la app no envía token y nada cambia. Con la clave definida, un token ausente se rechaza antes de llamar a Supabase
* Registros cerrados desde 2026-11-27. Supabase rechaza un registro nuevo, así que no envía correo
* Un contador en la base de datos, 5 comprobaciones de contraseña cada 30 minutos por cuenta, delante de cada acción que pide la contraseña actual. Ver [auth.es.md](auth.es.md)
* Exportación de la cuenta: 3 por hora por cuenta, el cuerpo se lee hasta un límite, el tamaño de la exportación tiene tope y la ruta fija `maxDuration = 30`
* La solicitud de recuperación y el cambio de correo esperan un mínimo de 2 segundos, lo que mantiene una función abierta. El CAPTCHA y los límites de Supabase cubren ese coste
* Topes de tamaño y de cantidad en las importaciones, definidos en los esquemas compartidos y comprobados antes de que crezca el trabajo
* La ruta de informes CSP lee como máximo 8 KiB y registra como máximo 30 líneas por minuto por instancia

### Rutas costosas y su control

| Ruta o acción | Por qué cuesta | Control hoy |
| --- | --- | --- |
| Inicio de sesión, registro, olvidé mi contraseña (server actions) | Llama a Supabase Auth, la recuperación mantiene una función al menos 2 segundos, registro y recuperación pueden enviar correo | Límites de Supabase, Turnstile, registros cerrados, tiempo mínimo de respuesta |
| Callback de autenticación `/auth/callback` | Intercambia un código con Supabase | Límites de tokens de Supabase. Refuerzo planeado, ver comprobaciones del dueño |
| Acciones de cuenta (contraseña, correo, borrado, cerrar sesión en todo) | Llamadas a Auth y trabajo en la base de datos | Sesión, contador de 5 cada 30 minutos, Turnstile |
| Exportación de cuenta `/app/account/export` | Lectura grande de la base de datos, hasta 30 segundos | Sesión, prueba de contraseña, 3 por hora, tope de tamaño, `maxDuration` |
| Importar nutrición y programa (server actions) | Análisis del archivo y varias escrituras | Sesión, topes de bytes y de entradas, comprobación contra importación repetida. Refuerzo planeado, ver comprobaciones del dueño |
| Otras escrituras con sesión (registro de entrenos, check in, programas, nutrición) | Una escritura en la base de datos por llamada | Sesión, seguridad por filas, esquemas de entrada. Refuerzo planeado, ver comprobaciones del dueño |
| Páginas con sesión (`/app/...`) | Render en servidor con lecturas de la base de datos | Sesión, mitigación DDoS de la plataforma. Refuerzo planeado, ver comprobaciones del dueño |
| Informe CSP `/api/csp-report` | POST público | Tope del cuerpo, tope de registros por minuto, solo campos conocidos. Refuerzo planeado, ver comprobaciones del dueño |
| Páginas públicas (`/`, login, signup, privacidad) | Render en servidor | Mitigación DDoS de la plataforma, caché donde el framework lo permite. Refuerzo planeado, ver comprobaciones del dueño |

### Issues de seguimiento propuestas

* Son tareas de refuerzo, listadas para que el dueño decida. No se crea ninguna
* Seguimiento 1: confirmar que los límites por visitante se comportan como se espera cuando las llamadas salen de nuestro servidor
* Seguimiento 2: estudiar un límite de peticiones para escrituras e importaciones con sesión, aplicado en la base de datos como el contador de contraseñas. Puede necesitar un ADR
* Seguimiento 3: añadir una regla de límite de tasa del WAF de Vercel en modo registro para rutas públicas y de inicio de sesión, y luego decidir la acción
* Seguimiento 4: una revisión de los paneles por el dueño, ver las comprobaciones del dueño, con el resultado en este documento y en el boletín de seguridad
* En este cambio no se añade ningún limitador de tasa. Los controles de arriba cubren las rutas de inicio de sesión, recuperación y exportación

## 3. Plan de alertas

* Todos los pasos son del dueño en los paneles. Anota la fecha y el resultado en este documento al terminar

### Vercel

* Activa los avisos web y por correo de las alertas de uso y de errores, en Settings, My Notifications
* En un equipo Pro: crea un presupuesto de equipo con aviso y decide si además pausa producción
  * Una pausa es una caída controlada. Con cinco personas piloto, decide a propósito qué es peor, una factura inesperada o una caída
  * Pon la cantidad por debajo del máximo que el dueño acepta pagar, porque la comprobación no es inmediata
* En un equipo Hobby: Spend Management no está confirmado ahí (publicado, comprobar en la página)
* El Modo ataque es la palanca disponible en todos los planes, así que en Hobby apóyate en él, en los avisos de uso y en la página Usage. Mira la página Usage cada semana
* Revisa la página Firewall una vez tras la primera semana, para aprender cómo es el tráfico normal

### Supabase

* Activa los correos de uso y facturación de la organización, si el panel los ofrece
* Mira la página Usage cada semana, para la salida de datos y los usuarios activos al mes
* Vigila los registros de Auth por respuestas 429 repetidas y por `over_email_send_rate_limit`
  * Una persona que ve "te enviamos un enlace" puede haber sido limitada, ver los límites conocidos en [auth.es.md](auth.es.md)
* Comprueba que el límite de correo de Auth coincide con la configuración de SMTP propio, ver las comprobaciones del dueño

### Brevo

* Mira el conteo diario de correos enviados. Una subida repentina indica que alguien usa los formularios de registro o recuperación
* Si el panel ofrece una alerta para la cuota diaria, actívala

### Qué es lo inusual

* No hay una línea base registrada. Tras dos semanas, anota aquí los números normales de peticiones, invocaciones de funciones, salida de datos y correos
* Hasta entonces, cualquier alerta de un proveedor es motivo para mirar, no una prueba de ataque

## 4. Guía de respuesta

* Mantén la calma. Cinco personas piloto, un dueño. El objetivo es proteger los datos de salud y que el servicio siga disponible
* Una inundación no es una filtración de datos. Dilo así en cualquier aviso y no mezcles las dos cosas

### Paso 1. Confirmar

* Abre las páginas Usage y Firewall de Vercel y los registros de Auth de Supabase. Anota la hora y qué subió
* Anota qué ruta o acción recibe el tráfico, sin copiar direcciones ni correos en ningún lugar público

### Paso 2. Reducir el coste, lo más barato primero

* Vercel: activa el Modo ataque 1 hora. Se apaga solo, alárgalo solo si la inundación sigue
* Vercel: añade una regla personalizada para la ruta afectada, primero en modo registro y luego denegar o desafiar. Bloquea una sola dirección solo cuando esté claro
* Turnstile: documentado como activo en Production desde 2026-12-01
  * Comprueba en el panel de Supabase que la protección CAPTCHA sigue activa
  * Si falla el propio Turnstile, mira [runbooks.es.md](runbooks.es.md) antes de cambiar nada
* Registros: mantén "Allow new users to sign up" desactivado. Si se había activado, vuelve a desactivarlo
* Correo: si la cuota diaria o el límite por hora de correos está cerca, avisa a las personas piloto de que los correos pueden tardar

### Paso 3. Proteger el dinero

* Un equipo Pro puede pausar producción por presupuesto. En Hobby, lo publicado es esperar al siguiente periodo cuando se agota el uso incluido (comprobar en la página)
* No apagues la base de datos ni borres nada para ahorrar coste

### Paso 4. Avisa a las personas piloto solo si su uso se ve afectado

* Usa la plantilla de aviso de [vulnerability-triage.es.md](vulnerability-triage.es.md). Palabras sencillas, sin detalle técnico, primero español y luego inglés
* Cuenta qué pasó en una frase, que los datos no están afectados y qué deben hacer. Normalmente nada
* No escribas "cambia tu contraseña" salvo que sea verdad

### Paso 5. Después

* Apaga el Modo ataque si sigue activo y revisa las reglas personalizadas que añadiste
* Anota la fecha, la ruta, el control que ayudó y el coste en el boletín de seguridad
* Abre un issue por cada hueco. Si se toma una decisión real, escribe un ADR
* Si la inundación esconde un reporte real de vulnerabilidad, sigue [vulnerability-triage.es.md](vulnerability-triage.es.md)

## Comprobaciones del dueño

* Son datos que solo el dueño puede leer en los paneles. Nada aquí afirma su estado
* [ ] Vercel: en qué plan está el equipo y cuáles de las funciones de arriba incluye. Comprobar en el panel
* [ ] Vercel: Spend Management disponible y un presupuesto fijado, o una nota de que no está disponible
* [ ] Vercel: alertas de uso y de errores activas, web y correo
* [ ] Vercel: duración máxima y memoria de las funciones del proyecto. Comprobar en el panel
* [ ] Vercel: página Firewall, cualquier regla personalizada, estado de Bot Protection y precio del límite de tasa
* [ ] Supabase: Authentication, Rate limits. Anota cada valor junto al valor por defecto de este documento
* [ ] Supabase: SMTP propio activo, y el límite de correos y el intervalo mínimo que le aplican
* [ ] Supabase: protección CAPTCHA activa, con el secreto de Turnstile. Ver [pilot-invitations.es.md](pilot-invitations.es.md)
* [ ] Supabase: si el reenvío de la dirección de la persona usuaria está activado
* [ ] Supabase: correos de uso y de cuota recibidos, y el uso actual frente a las cuotas Free
* [ ] Brevo: plan y límite diario de envío de la cuenta
* [ ] Cloudflare: hostnames del widget de Turnstile limitados al dominio de producción
