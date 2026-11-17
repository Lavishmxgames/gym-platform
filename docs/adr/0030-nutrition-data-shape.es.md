# ADR 0030: Forma de los datos de nutrición, unidades y formato de importación

English: [0030-nutrition-data-shape.md](0030-nutrition-data-shape.md)

* Estado: aceptado, fusionado el 2026-11-14 (PR #217)

## Resumen

* Las tablas de nutrición de la migración 0000 no tenían porciones, agua ni menú, y sus valores por defecto confundían "sin dato" con cero

## Decisión

* Unidades canónicas g, ml y kcal. El registro copia los valores del alimento. Lo prescrito y lo realizado van en tablas separadas. Las preferencias viven en `nutrition_preferences`, solo del dueño, y no en `profiles`. La importación acepta JSON y markdown con vista previa y borrador
