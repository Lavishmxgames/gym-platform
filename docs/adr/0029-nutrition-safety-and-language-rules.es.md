# ADR 0029: Reglas de seguridad y de lenguaje de la nutrición

English: [0029-nutrition-safety-and-language-rules.md](0029-nutrition-safety-and-language-rules.md)

* Estado: aceptado, fusionado el 2026-11-14 (PR #217). La firma de la persona revisora de salud sigue abierta, ver `docs/nutrition.md`. La decisión 2 la enmienda su propia adenda

## Resumen

* La nutrición es el área más sensible del producto y puede dañar a una persona vulnerable a trastornos de la conducta alimentaria

## Decisión

* Es opcional y está apagada por defecto. Toda la función está detrás de `NUTRITION_ENABLED`, apagada hasta que la persona revisora de salud firme. Calorías y macros se pueden ocultar. No hay calculadora ni sugerencias, y hay una lista de patrones prohibidos. Solo la persona ve sus datos. Una persona con conocimiento de salud debe revisar los textos antes del piloto
