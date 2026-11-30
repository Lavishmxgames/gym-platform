# ADR 0024: Entrenamientos terminados de solo lectura en la base, y la copia guarda el resto

English: [0024-finished-workouts-read-only-in-the-database.md](0024-finished-workouts-read-only-in-the-database.md)

* Estado: aceptado, fusionado el 2026-11-14 (PR #192). Modificado por el ADR 0035, el día de un entrenamiento terminado también queda fijo. Ver abajo la adenda de sus horas

## Resumen

* La base aún permitía borrar o mover series de un entrenamiento terminado y borrar el registro terminado

## Decisión

* Un trigger rechaza borrar o mover series de un registro terminado (55000, `set_of_finished_workout`) y la política de borrado exige `ended_at IS NULL`. La copia de prescripción guarda también `rest_seconds`
* Adenda aceptada el 2026-11-30 (PR #341, issue 337, migración 0046): `started_at` y `ended_at` de un registro terminado quedan fijos (55000, `times_of_finished_workout`). Notas y esfuerzo siguen editables
* Adenda aceptada el 2026-11-30 (PR #350, issue 342, migración 0047): el `id` de un registro terminado queda fijo (55000, `id_of_finished_workout`)
