# ADR 0035: Una sesión pasada se registra con su fecha, con límites en la base de datos

English: [0035-log-a-past-session-with-its-date.md](0035-log-a-past-session-with-its-date.md)

* Estado: aceptado el 2026-11-29 (PR #335). La persona dueña confirmó el mismo día que hoy y ayer se aceptan siempre y que las rutinas terminadas aceptan días pasados. Modifica el ADR 0024, solo para fijar el día de un entrenamiento terminado

## Resumen

* Una sesión pasada quedaba con la fecha de hoy, y la base de datos no limitaba el día de un registro ni su cambio una vez terminado

## Decisión

* La migración 0044 acepta días desde el inicio de la rutina hasta hoy en la zona del perfil, nunca futuros. Hoy y ayer se aceptan siempre. Un registro terminado conserva su día
* El límite obliga a quien está sujeto a la seguridad por fila, no a la persona dueña de la base, al rol de servicio ni a una función `SECURITY DEFINER`. "Nunca en el futuro" depende de la zona del perfil, y el inicio de la rutina se puede mover por la API
* La app ofrece el día planeado, hoy u otro día. El último peso, el progreso y el 1RM del registro abierto siguen el día del registro. Las filas ya guardadas no se revisan
