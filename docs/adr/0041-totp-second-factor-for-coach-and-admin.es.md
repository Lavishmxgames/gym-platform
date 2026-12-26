# ADR 0041: Segundo factor TOTP para coach y administración, propuesta y por qué aún no se construye

English: [0041-totp-second-factor-for-coach-and-admin.md](0041-totp-second-factor-for-coach-and-admin.md)

* Estado: aceptado por la persona dueña el 2026-12-26. Se aprueba la opción B. La persona dueña aún decide la ruta de recuperación antes de empezar la construcción

## Resumen

* Un coach lee datos de salud de otras personas y un administrador cambia roles, y hoy solo los protege una contraseña

## Decisión

* Propuesta: TOTP de Supabase, obligatorio solo para coach y administración y opcional para el resto. La base de datos lo exige con `aal2` en las políticas de acceso del coach. Se construye en un issue aparte y la forma de recuperar un factor perdido la decide el propietario antes de empezar
