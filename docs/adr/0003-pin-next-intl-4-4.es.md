# ADR 0003: Fijar next-intl en 4.4.x

English: [0003-pin-next-intl-4-4.md](0003-pin-next-intl-4-4.md)

* Estado: sustituido por ADR 0033, el PR #112 levantó la fijación el 2026-11-07

## Resumen

* Las versiones 4.5 y posteriores cargaban `@swc/core`, un binario que la política de control de aplicaciones de Windows bloqueaba

## Decisión

* Se fijó `next-intl` en `4.4.0` y los scripts de instalación quedaron denegados. El PR #112 lo subió a 4.14.9 y el issue 375 a 4.16.3, la política actual está en el ADR 0033
