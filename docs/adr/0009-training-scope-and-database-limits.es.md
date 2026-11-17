# ADR 0009: Alcance de training y límites en la base de datos

English: [0009-training-scope-and-database-limits.md](0009-training-scope-and-database-limits.md)

* Estado: aceptado, fusionado el 2026-11-04 (PR #68)

## Resumen

* Alguien con su propio token podía llenar texto y json sin pasar por la app, y nada limitaba las solicitudes de entrenador

## Decisión

* El ámbito `training` cubre metas, pruebas, carreras, entrenamientos, 1RM y revisiones del plan. Los límites de tamaño son CHECK en la base. Hay un máximo de 5 solicitudes pendientes por persona y 50 por entrenador
