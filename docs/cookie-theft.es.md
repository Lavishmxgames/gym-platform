English: [cookie-theft.md](cookie-theft.md)

# Revisión del robo de cookies

* Issue 42, punto 11 de 23 de la lista de amenazas. Quien roba una cookie de sesión entra como esa persona
* La prueba de guardia es `apps/web/src/cookie-theft.test.ts`. La duración de la sesión y el secuestro están en [session-security.es.md](session-security.es.md)
* Relacionado: [security.es.md](security.es.md), ADR 0007 (sesión solo en servidor), ADR 0008 (CSP), ADR 0020 (Turnstile)

## Cookies que pone la app

| Cookie | La pone | HttpOnly | Secure | SameSite | Guarda |
| --- | --- | --- | --- | --- | --- |
| Sesión de Supabase (`sb-*-auth-token`, fragmentos y verificador de código) | `@supabase/ssr` con `lib/supabase/server.ts` y `lib/supabase/proxy.ts` | sí | producción | lax | los tokens de sesión |
| `NEXT_LOCALE` | next-intl en el proxy | no, next-intl no lo permite | producción | lax | solo `es` o `en` |

* Ambas son de todo el sitio (`Path=/`) y no llevan `Domain`, así que se quedan en el host que las puso
* Las opciones de sesión están en un solo lugar, `sessionCookieOptions` en `apps/web/src/lib/supabase/cookies.ts`. La prueba falla si se crea un cliente de Supabase sin ellas
* El código de la app nunca lee ni escribe `document.cookie`, `localStorage`, `sessionStorage` ni IndexedDB, y no hay cliente de Supabase en el navegador. Los tokens de sesión nunca se leen desde JavaScript
* Esto no cubre la cookie de idioma: next-intl escribe `NEXT_LOCALE` con `document.cookie` en la navegación del lado del cliente. Solo guarda `es` o `en`
* La cookie de idioma no es un secreto. Su valor solo puede ser un idioma conocido. Es Secure en producción desde esta revisión
* Un lugar nuevo que ponga una cookie debe agregarse a la prueba con su motivo

## Orígenes y scripts de terceros

| Origen | Directivas | Por qué |
| --- | --- | --- |
| `https://challenges.cloudflare.com` | `frame-src`, `connect-src` y el script `api.js` cargado con el nonce | CAPTCHA Cloudflare Turnstile, opcional, solo con `NEXT_PUBLIC_TURNSTILE_SITE_KEY` definida (ADR 0020) |

* Nada más: sin analítica, gestor de etiquetas, chat, imágenes o fuentes remotas. `next/font` aloja las fuentes en la compilación
* El navegador solo habla con este sitio. Las llamadas a Supabase pasan por el servidor, así que `connect-src` no tiene host de Supabase
* `img-src` permite `blob:` y `data:` solo para imágenes locales. Sin comodines ni el esquema `https:`
* La prueba falla si aparece un origen nuevo en la política o en el código, si se agrega una etiqueta script o `next/script`, o si se instala un paquete de analítica

## Preparación de la Content Security Policy

* Hoy la política solo reporta. El cambio es una variable: `CSP_ENFORCE=true`. Quitarla lo revierte
* Hecho en esta revisión: `script-src-attr 'none'`, porque la app no tiene atributos de eventos en línea. No cubre las URL `javascript:`, y las acciones de formulario de React contienen una cadena así, por eso la revisión de registro y olvidé mi contraseña de abajo debe cubrirlo
* Ya existe: nonce por petición, `strict-dynamic`, sin `unsafe-inline`, sin `unsafe-eval` en producción, `object-src 'none'`, `base-uri`, `form-action` y `frame-ancestors` cerrados
* La app no usa atributos `style={}`, por eso `style-src` puede quedarse solo con nonce
* Zod corre con `jitless` en el navegador, así que la prueba de `eval` del issue 18 ya no aparece. Se confirmó con una compilación de producción el 2026-12-06
* No se cambió a propósito: el modo de bloqueo. La evidencia no está completa

### Qué falta antes de aplicarla

* No se revisaron en modo de bloqueo las pantallas de registro y de olvidé mi contraseña, incluido el envío del formulario y `script-src-attr`
* No se probó la clave real de Turnstile, la clave de prueba siempre pasa
* No se juntaron reportes de producción. El endpoint registra líneas `csp violation` en Vercel

### Pasos para el dueño

* En Vercel, abre los logs de Production y filtra por `csp violation`. Navega acceso, registro, olvidé mi contraseña, inicio, el área privada y la exportación durante unos días
* Cada persona del piloto debe usar la app una vez, en teléfono y en computadora
* Se esperan cero líneas. Una línea con `blocked-uri` de `eval`, `inline` o un host es un bloqueo: se corrige o se escribe el motivo
* Comprueba que el widget de Turnstile termina con la clave real en un despliegue Preview con `CSP_ENFORCE=true`
* Luego pon `CSP_ENFORCE=true` en Production y vigila los logs. Para volver, quita la variable y vuelve a desplegar
* Si una página falla, el riesgo es una página en blanco o sin estilos para quien la usa. Por eso el periodo de solo reporte va primero

## Pendiente para el dueño

* Hacer la revisión de logs de arriba y decidir el cambio. El issue 42 deja abierto su criterio de modo de bloqueo hasta entonces
* Anotar el resultado en la página de Notion "Boletin de ciberseguridad"
