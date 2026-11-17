# ADR 0022: Grupos de ejercicios hechos seguidos (biseries)

English: [0022-exercise-groups-supersets.md](0022-exercise-groups-supersets.md)

* Estado: aceptado, fusionado el 2026-11-13 (PR #175)

## Resumen

* Una biserie, triserie o circuito es un grupo de líneas que se hacen seguidas, con un solo descanso por ronda

## Decisión

* Cuatro columnas opcionales en `workout_exercises` y en `workout_log_prescriptions`, sin tabla nueva. Las reglas entre líneas las revisa un trigger diferido en la base
