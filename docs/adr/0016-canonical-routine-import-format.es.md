# ADR 0016: Formato JSON canónico para importar una rutina

English: [0016-canonical-routine-import-format.md](0016-canonical-routine-import-format.md)

* Estado: aceptado, fusionado el 2026-11-08 (PR #141)

## Resumen

* Importar rutinas desde archivo es la parte A del issue 140

## Decisión

* Un archivo JSON validado con zod en `packages/shared`, con vista previa y errores por línea. Siempre entra como borrador después de confirmar. Los ejercicios se cruzan con el catálogo y nunca se inventan
