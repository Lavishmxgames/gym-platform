# ADR 0015: Un programa activo por persona

English: [0015-one-active-program-per-person.md](0015-one-active-program-per-person.md)

* Estado: aceptado, fusionado el 2026-11-08 (PR #138). El ADR 0034 modifica la ventana de fechas de un programa y el ADR 0036 la forma de aplicar sus reglas

## Resumen

* La regla de un solo programa activo debe hacerla cumplir la base de datos, no solo la app

## Decisión

* Un índice único parcial garantiza un programa activo. Activar uno termina al anterior en la misma transacción. La fecha de inicio va de 14 días atrás a 90 días adelante, en la zona del perfil
