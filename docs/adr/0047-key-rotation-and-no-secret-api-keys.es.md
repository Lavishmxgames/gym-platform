# ADR 0047: Frecuencia de rotación de claves y sin claves secretas de API en Supabase

English: [0047-key-rotation-and-no-secret-api-keys.md](0047-key-rotation-and-no-secret-api-keys.md)

* Estado: aceptado por la persona dueña el 2026-12-27

## Resumen

* La app no usa las claves secretas ni las claves antiguas que Supabase crea en cada proyecto, y las frecuencias de rotación no estaban decididas

## Decisión

* Cada 6 meses: la contraseña de la base de gym-dev y gym-QAE y la revisión de accesos a Vercel. Cada 12 meses: Turnstile, SMTP de Brevo, `AUTH_THROTTLE_SECRET`, tokens y claves SSH de GitHub y la frase de respaldos, conservando las anteriores
* Cualquier clave se cambia de inmediato si se expone. Los plazos cuentan desde el 2026-12-27
* gym-dev y gym-QAE quedan sin clave secreta de API y con las claves antiguas desactivadas
