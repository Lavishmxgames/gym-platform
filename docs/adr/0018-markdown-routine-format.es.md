# ADR 0018: Formato markdown para importar una rutina

English: [0018-markdown-routine-format.md](0018-markdown-routine-format.md)

* Estado: aceptado, fusionado el 2026-11-09 (PR #151)

## Resumen

* Es la parte B del issue 140, y debe llegar al mismo modelo que el JSON

## Decisión

* `parseRoutineText` lee JSON si el texto empieza con `{` o `[`, y markdown en otro caso. La prosa nunca se interpreta y una línea inválida es un error con su número de línea
