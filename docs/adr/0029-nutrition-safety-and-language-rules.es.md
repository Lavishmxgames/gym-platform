# ADR 0029: Reglas de seguridad y de lenguaje de la nutrición

English: [0029-nutrition-safety-and-language-rules.md](0029-nutrition-safety-and-language-rules.md)

* Estado: aceptado, fusionado el 2026-11-14 (PR #217). El interruptor se encendió el 2026-11-30, ver la última adenda. Siguen abiertas la fecha de la aprobación por escrito de la persona revisora de salud (la persona dueña informó que se guarda en privado) y la revisión manual de accesibilidad. La decisión 2 la enmienda su propia adenda
* Amended by: la adenda del 2026-11-30, el interruptor está encendido en Production

## Resumen

* La nutrición es el área más sensible del producto y puede dañar a una persona vulnerable a trastornos de la conducta alimentaria

## Decisión

* Es opcional y está apagada por defecto. Toda la función está detrás de `NUTRITION_ENABLED`, apagada hasta que la persona revisora de salud firme. Calorías y macros se pueden ocultar. No hay calculadora ni sugerencias, y hay una lista de patrones prohibidos. Solo la persona ve sus datos. Una persona con conocimiento de salud debe revisar los textos antes del piloto

* Adenda 2026-11-27: la persona dueña informó que la persona revisora aprobó la primera opción de las 8 preguntas abiertas (no es una firma en papel). La revisión de la lista completa de textos sigue pendiente, issue 221. Sin nota de kcal bajo. El agua tiene su bandera `hide_water`, visible por defecto. Los macros quedan ocultos al activar. Una fila de importación con todo oculto debe verse antes de usarse. Un menú con fecha futura muestra que el anterior termina de inmediato. El menú del día se oculta por completo con calorías y macros ocultos. `savedHelp` y la página de datos guardados quedan igual. `NUTRITION_ENABLED` no se toca

* Adenda 2026-11-30: la persona dueña informó que la persona revisora de salud aprobó todos los textos de nutrición. Después, la persona dueña puso `NUTRITION_ENABLED` en `true` en Production, antes de archivar una aprobación por escrito. Esto cambia la condición de la adenda del interruptor. Es su informe: aquí no constan la fecha de la revisión, el perfil de la persona revisora ni la aprobación por escrito. La revisión manual de accesibilidad no se ha hecho. El interruptor sigue en el código hasta cumplir la lista de la issue 221
