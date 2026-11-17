# ADR 0028: Medida y regla de carga por defecto de cada ejercicio

English: [0028-exercise-default-measure-and-load-rule.md](0028-exercise-default-measure-and-load-rule.md)

* Estado: aceptado, fusionado el 2026-11-14 (PR #216)

## Resumen

* Faltaba en la base la medida y la regla de carga de cada ejercicio

## Decisión

* Dos columnas nulas en `exercises`: `default_measure` y `default_load_rule`. Son valores de partida, lo que escribe la persona siempre gana y lo ya guardado no se reescribe
