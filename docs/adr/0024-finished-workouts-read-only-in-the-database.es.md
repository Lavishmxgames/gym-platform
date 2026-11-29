# ADR 0024: Entrenamientos terminados de solo lectura en la base, y la copia guarda el resto

English: [0024-finished-workouts-read-only-in-the-database.md](0024-finished-workouts-read-only-in-the-database.md)

* Estado: aceptado, fusionado el 2026-11-14 (PR #192). Modificado por el ADR 0035, el día de un entrenamiento terminado también queda fijo

## Resumen

* La base aún permitía borrar o mover series de un entrenamiento terminado y borrar el registro terminado

## Decisión

* Un trigger rechaza borrar o mover series de un registro terminado (55000, `set_of_finished_workout`) y la política de borrado exige `ended_at IS NULL`. La copia de prescripción guarda también `rest_seconds`
