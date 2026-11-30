# ADR 0021: Puerta de consentimiento para cuentas sin consentimiento

English: [0021-privacy-consent-gate-for-accounts-without-consent.md](0021-privacy-consent-gate-for-accounts-without-consent.md)

* Estado: aceptado, fusionado el 2026-11-12 (PR #180)

## Resumen

* Las cuentas creadas desde el panel no pasan por el disparador del registro y quedan sin consentimiento

## Decisión

* Quien tiene sesión y no tiene consentimiento va a `/app/consent`. La función `public.record_privacy_consent` solo actúa sobre `auth.uid()` y solo donde el consentimiento es NULL. La redirección es experiencia, la seguridad la da la base

## Adenda: la redirección del layout entraba en bucle (issue 231)

* Reproducido en una compilación de producción (`next build` y `next start`) con un Supabase ficticio en el equipo: un inicio de sesión en el que falla la primera lectura del perfil envía a `/app`, y la redirección del layout hacía que el navegador pidiera `/app/consent` unas 460 veces en 8 segundos, sin dibujar nada
* Observado: de los recorridos probados, solo ese entró en bucle. Una carga directa, una pestaña vieja que navega y una pestaña vieja que envía una acción no
* La causa probable, sin confirmar en el código de Next.js: el enrutador guarda la redirección como contenido del layout, que una navegación a la pantalla de consentimiento no vuelve a dibujar
* Ahora el layout llama a `redirect` solo en una carga completa de página (`sec-fetch-dest: document`). En cualquier otra respuesta dibuja un componente que abre `/app/consent` con un documento nuevo, con un enlace de respaldo, y nada de la app
* Un navegador que no envía la cabecera también recibe el componente (cubierto por una prueba, no ejercitado en la compilación de producción). La cabecera solo decide cómo se mueve a la persona: el layout nunca dibuja la app sin consentimiento, y las páginas y la base de datos conservan sus comprobaciones
* Tras el cambio, ese mismo recorrido pide la pantalla de consentimiento una vez
