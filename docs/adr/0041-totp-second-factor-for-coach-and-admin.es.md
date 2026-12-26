# ADR 0041: Segundo factor TOTP para coach y administración, obligatorio para los dos roles y opcional para quien entrena

English: [0041-totp-second-factor-for-coach-and-admin.md](0041-totp-second-factor-for-coach-and-admin.md)

* Estado: aceptado por la persona dueña el 2026-12-26. Se aprueba la opción B. La ruta de recuperación es la del valor por defecto de la opción y la persona dueña la confirma antes de aplicar la migración 0050

## Resumen

* Un coach lee datos de salud de otras personas y un administrador cambia roles, y hoy solo los protege una contraseña

## Decisión

* Aceptado: TOTP de Supabase, obligatorio solo para coach y administración y opcional para el resto. La base de datos lo exige con `aal2` en el acceso del coach y en el cambio de rol (migración 0050, issue 130). La recuperación es que la persona dueña quite el factor en el panel. La persona dueña debe confirmarla antes de aplicar la migración. Guía: [mfa.md](../mfa.es.md)
