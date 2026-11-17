# ADR 0023: Borrado y unión atómicos de un ejercicio propio

English: [0023-atomic-delete-and-merge-of-own-exercises.md](0023-atomic-delete-and-merge-of-own-exercises.md)

* Estado: aceptado, fusionado el 2026-11-14 (PR #187)

## Resumen

* Contar el uso y borrar en dos pasos podía borrar líneas agregadas entre ambos, y no había forma de unir un ejercicio propio con uno público

## Decisión

* `delete_own_exercise` y `merge_own_exercise` son funciones `SECURITY INVOKER`. Si algo lo usa, el borrado responde `exercise_in_use`. Al unir, las series apuntan al ejercicio público y nunca se renumeran
