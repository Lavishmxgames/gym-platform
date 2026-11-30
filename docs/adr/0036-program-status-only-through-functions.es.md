# ADR 0036: El estado y las fechas de un programa solo cambian por funciones

English: [0036-program-status-only-through-functions.md](0036-program-status-only-through-functions.md)

* Estado: aceptado el 2026-11-30 (PR #340), aprobado por la persona dueña. Modifica los ADR 0015 y 0034, solo en cómo se aplican las reglas

## Resumen

* Una llamada directa a la API podía escribir el estado y las fechas de un programa sin pasar por sus reglas

## Decisión

* `status`, `starts_on` y `ends_on` pierden el permiso de actualización, y solo `activate_program` y `finish_program` (ahora `SECURITY DEFINER`, migración 0045) los cambian
* Un programa nuevo solo se inserta como borrador sin fechas. Las reglas y los errores no cambian, y las filas guardadas no se revisan
