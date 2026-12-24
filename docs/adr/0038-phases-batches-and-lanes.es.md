# ADR 0038: Fases, tandas y carriles

English: [0038-phases-batches-and-lanes.md](0038-phases-batches-and-lanes.md)

* Estado: aceptado el 2026-12-24

## Resumen

* Los hitos no tenían dos puntos, la fase 0 seguía abierta sin issues y la fase 7 tenía 26 issues en `tanda: backlog`, que significa "espera aprobación", contra la regla de que la seguridad de prioridad alta va primero

## Decisión

* Hitos con el formato `Phase N: Name`, fase 0 cerrada, fase 7 dividida en tres tandas de seguridad y una fase 8, `Team and agents`, para los agentes y el proceso del proyecto. El orden, los criterios de salida y los carriles viven en `docs/work-batches.md`
