# ADR 0034: Un programa puede empezar más atrás mientras hoy siga dentro de él

English: [0034-program-start-window-follows-weeks.md](0034-program-start-window-follows-weeks.md)

* Estado: aceptado, fusionado el 2026-11-28 (PR #317). La persona dueña confirmó el mínimo de 14 días el mismo día. Modifica el ADR 0015, solo la ventana de fechas de un programa. El ADR 0036 modifica cómo se aplica

## Resumen

* Un bloque que empezó hace más de 14 días no se podía activar con su fecha real y sus semanas quedaban desfasadas

## Decisión

* La fecha de inicio va atrás el mayor entre 14 días y 7 por N menos 1 (N semanas) y hasta 90 adelante, en la zona del perfil. Con 1 o 2 semanas el bloque puede estar ya terminado
* La app y `activate_program` (migración 0043) aplican la misma regla, también al cambiar la fecha. Los menús siguen con 14 días atrás y los entrenamientos registrados no cambian
