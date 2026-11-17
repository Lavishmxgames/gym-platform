# ADR 0017: Preferencia para ocultar el peso y texto libre en la copia del entrenamiento terminado

English: [0017-hide-weight-preference-and-finished-workout-text.md](0017-hide-weight-preference-and-finished-workout-text.md)

* Estado: aceptado, fusionado el 2026-11-09 (PR #150)

## Resumen

* Algunas personas no quieren ver su peso, y las líneas de texto libre perdían su prescripción al terminar el entrenamiento

## Decisión

* `profiles.hide_weight` cambia solo lo que se muestra. La copia de la prescripción conserva también `prescription_text`, `unit_text`, `equipment` y `bar_kg`
