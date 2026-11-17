# ADR 0026: Selector de barra: total en la barra o solo discos

English: [0026-bar-selector-total-or-plates-only.md](0026-bar-selector-total-or-plates-only.md)

* Estado: aceptado, fusionado el 2026-11-14 (PR #198)

## Resumen

* El menú de barras de series y máximos mezclaba dos formas de escribir la carga

## Decisión

* Dos grupos de botones: "Total en la barra" o "Solo discos", y la barra. El resumen en vivo lo calcula `resolveBarLoad`, el mismo ayudante del servidor. No hay migración
