# ADR 0045: No forzar la seguridad por filas en las tablas

English: [0045-do-not-force-row-level-security.md](0045-do-not-force-row-level-security.md)

* Estado: propuesto, espera la decisión de la persona dueña

## Resumen

* Todas las tablas tienen la seguridad por filas activada y ninguna la tiene forzada, así que la dueña de la tabla no está sujeta a las políticas

## Decisión

* Propuesta: no forzar. La protección real es que los roles de la API no son dueños de nada y ninguna migración crea roles ni da `SUPERUSER` o `BYPASSRLS`, y las pruebas lo vigilan. `rls-audit.test.ts` fija que ninguna tabla está forzada
