# ADR 0012: Consentimiento de privacidad guardado con el perfil al registrarse

English: [0012-privacy-consent-at-sign-up.md](0012-privacy-consent-at-sign-up.md)

* Estado: aceptado, fusionado el 2026-11-07 (PR #108). La revisión del aviso por una persona con conocimiento legal sigue abierta, ver `docs/security.md`

## Resumen

* Los datos de salud son una categoría especial y hace falta un aviso publicado y un consentimiento explícito, con marcos de México (LFPDPPP) y la Unión Europea (RGPD)

## Decisión

* El consentimiento se guarda en `profiles.privacy_consent_at` y `profiles.privacy_notice_version`, que solo llena el disparador del registro. La API no puede escribirlas
* Adenda del 2026-11-30: el aviso nombra a Brevo como proveedor de correo, dice que registra los clics de sus enlaces y puede registrar las aperturas, y sube a la versión `2026-11-30`. No se vuelve a preguntar: quien ya aceptó conserva su fecha y su versión
* Adenda, antes de encender el CAPTCHA: el aviso nombra a Cloudflare como proveedor de la verificación contra programas automáticos (Turnstile), qué recibe y que también lo usa por su cuenta. Se fusiona justo antes de encenderlo. Antes, la versión y su fecha suben a una posterior a la de `main` y no posterior al día de la fusión, así que con `2026-11-30` en `main` se fusiona el 2026-12-01 o después. La base no registra como consentimiento una versión posterior a mañana. Si el CAPTCHA no se enciende o se quita, el aviso vuelve atrás con una versión nueva. Quedan abiertas para la revisión legal la base de ese uso propio y las cookies del widget. No se vuelve a preguntar. La versión subió a `2026-12-01`, el día de la fusión
* Adenda del 2026-12-06: la cuenta gratuita de Brevo no puede desactivar el seguimiento de enlaces, así que se usa el seguimiento anónimo y el aviso dice que esos registros no se ligan a tu dirección. La sección de cookies dice que la verificación de Cloudflare puede guardar cookies y una entrada de almacenamiento local, y que nuestro sitio no las lee. La versión sube a `2026-12-06`. No se vuelve a preguntar. Sigue abierta para la revisión legal la base del uso propio de Cloudflare
* Adenda del 2026-12-24 (issue 22): el aviso dice que existen copias manuales de la base de datos cifradas con `gpg` (qué contienen, dónde están, quién las guarda, cada cuánto se hacen y que un borrado no alcanza las copias existentes), sin plazo fijo. Indica la región real: Supabase y las funciones de Vercel en Fráncfort. La versión sube a `2026-12-24`. Decisión de la persona dueña el 2026-12-24: no se vuelve a pedir marcar la casilla, y se avisa directamente a las cinco personas del cambio. Quedan abiertas para la revisión legal la reconfirmación del consentimiento, las garantías de cada proveedor y la regla de restaurar y volver a borrar
* Adenda del 2026-12-26 (issue 84, ADR 0042): el aviso dice qué se conserva tras un borrado, un identificador opaco y la fecha, que sigue siendo dato personal mientras una copia tenga la cuenta, solo para volver a borrar la cuenta tras una restauración, y lo elimina a mano a los 180 días más o menos. También da unos 150 días para los respaldos en lugar de "sin plazo fijo". La versión sube a `2026-12-26` y no se vuelve a pedir la casilla. La redacción, la base legal y el plazo quedan abiertos para la revisión legal
