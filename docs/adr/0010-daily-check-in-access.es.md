# ADR 0010: Los check-ins diarios solo los lee su dueño

English: [0010-daily-check-in-access.md](0010-daily-check-in-access.md)

* Estado: aceptado, fusionado el 2026-11-05 (PR #80). La pregunta de ámbito para entrenadores sigue abierta en el issue 81. Enmendado por ADR 0013

## Resumen

* Sueño, esfuerzo y molestias son datos de salud subjetivos, y ningún ámbito de entrenador actual encaja

## Decisión

* Solo el dueño lee y escribe, ni entrenadores ni admins tienen acceso. El guardado es la función `public.save_check_in`. La regla del día la cambió el ADR 0013
