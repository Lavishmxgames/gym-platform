# ADR 0045: No forzar la seguridad por filas en las tablas

English: [0045-do-not-force-row-level-security.md](0045-do-not-force-row-level-security.md)

* Estado: aceptado por la persona dueña el 2026-12-27

## Resumen

* Todas las tablas tienen la seguridad por filas activada y ninguna la tiene forzada, así que la dueña de la tabla no está sujeta a las políticas

## Decisión

* No forzar. La protección real es que ninguna migración crea roles ni cambia dueños ni da `SUPERUSER` o `BYPASSRLS`, y todas las tablas y funciones definer tienen la misma dueña, que no es un rol de la API. La dueña real se revisa en el #151. `rls-audit.test.ts` fija que ninguna tabla está forzada
