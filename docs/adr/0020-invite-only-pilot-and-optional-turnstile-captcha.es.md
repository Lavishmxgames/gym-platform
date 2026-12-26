# ADR 0020: Piloto por invitación y CAPTCHA Turnstile opcional

English: [0020-invite-only-pilot-and-optional-turnstile-captcha.md](0020-invite-only-pilot-and-optional-turnstile-captcha.md)

* Estado: aceptado, fusionado el 2026-11-12 (PR #174). Enmienda el ADR 0008. Los pasos manuales están en `docs/pilot-invitations.md` y el repositorio no muestra si ya se hicieron

## Resumen

* El piloto es de cinco personas y no debe permitir registros abiertos

## Decisión

* El registro se cierra en Supabase y el dueño crea las cuentas desde el panel. Turnstile solo aparece con `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, y primero se despliega la llave pública y después se activa el CAPTCHA en Supabase

## Adenda 2026-12-06 (issue 366 del repositorio anterior, hoy issue 18)

* Se abrió en un navegador normal un build de producción con `CSP_ENFORCE=true` y la clave de prueba de Turnstile. Solo se probó la pantalla de inicio de sesión: no mostró violaciones y el widget terminó bien. Los scripts de Turnstile no los bloquea `script-src` con el nonce y `strict-dynamic`
* El reporte visto el 2026-12-06 venía del modo solo reporte en Producción. No indica bloqueo y no se añade ningún host a `script-src`
* El reporte de `eval` viene de Zod, que prueba `new Function` dentro de un `try` (`util.js` de Zod 4.6.7). Se lee del código de Zod, no se confirmó apagando `jitless` en un navegador
* Zod corre ahora con `jitless` en el navegador. Con ese cambio en el build no apareció ninguna violación de `eval` en el inicio de sesión. `jitless` se lee al crear un esquema, por eso el archivo corre antes de cualquier esquema del cliente. `'unsafe-eval'` sigue fuera de producción
* La clave de prueba `1x00000000000000000000AA` siempre pasa. No demuestra el comportamiento con la clave real, así que `CSP_ENFORCE` sigue apagada hasta probar con la clave real
* No comprobado todavía: registro y contraseña olvidada con la política aplicada. `CSP_ENFORCE` sigue apagada en Producción

## Adenda 2026-12-26 (issue 18)

* El segundo script de Turnstile es el mismo `api.js` tras una redirección. Ya se carga con el nonce y `strict-dynamic` confía en los scripts que añade Turnstile. En una página local con la misma política aplicada no hubo reportes
* El mensaje del 2026-12-06 no se pudo reproducir y la causa no está probada. Posibles causas: un bloqueador de contenido, una extensión o una página servida antes de que existiera el nonce
* Decisión: no se planea ningún cambio de código, ni hosts en `script-src`, ni `'unsafe-eval'`, ni `'unsafe-inline'`
* Falta, solo la persona dueña: probar en un despliegue de prueba y luego con la clave real. `CSP_ENFORCE` sigue apagada en Producción
