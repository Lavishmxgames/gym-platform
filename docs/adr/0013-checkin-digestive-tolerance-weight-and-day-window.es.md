# ADR 0013: Tolerancia digestiva, peso semanal y ventana de días del check-in

English: [0013-checkin-digestive-tolerance-weight-and-day-window.md](0013-checkin-digestive-tolerance-weight-and-day-window.md)

* Estado: aceptado, fusionado el 2026-11-08 (PR #122). La revisión de los textos de salud por una persona con conocimiento de salud sigue abierta, ver `docs/check-in.md`. Enmienda el ADR 0010 y lo enmienda el ADR 0025

## Resumen

* El issue 82 pedía peso semanal, tolerancia digestiva y completar días olvidados

## Decisión

* La tolerancia digestiva es una columna opcional del check-in (1 a 5). El peso semanal va en `body_metrics`, en kg, de 20 a 500. Se puede escribir hoy y hasta 14 días atrás en la zona del perfil, y la política de inserción de la base lo exige
