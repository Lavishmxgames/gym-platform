# ADR 0005: Drizzle como ORM

English: [0005-drizzle-as-orm.md](0005-drizzle-as-orm.md)

* Estado: aceptado, fusionado el 2026-11-03 (PR #21)

## Resumen

* Los datos son muy relacionales y la seguridad por fila es central para la privacidad

## Decisión

* Drizzle ORM con `drizzle-kit` y migraciones SQL revisables en `packages/db`. El ADR 0007 limita su uso a migraciones, pruebas y tareas de servidor de confianza
