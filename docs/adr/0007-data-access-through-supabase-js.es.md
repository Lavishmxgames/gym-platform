# ADR 0007: Acceso a datos en nombre de una persona con supabase-js

English: [0007-data-access-through-supabase-js.md](0007-data-access-through-supabase-js.md)

* Estado: aceptado, fusionado el 2026-11-04 (PR #42)

## Resumen

* Una conexión directa de Drizzle usa el rol dueño y se salta la seguridad por fila

## Decisión

* Todo lo que se hace en nombre de una persona usa `supabase-js` con su sesión. Drizzle queda para migraciones, pruebas y tareas de confianza. El proxy no autoriza, la base de datos sí. Los tipos salen de esquemas zod de cada fila
