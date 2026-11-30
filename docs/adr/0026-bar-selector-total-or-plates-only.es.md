# ADR 0026: Selector de barra: total en la barra o solo discos

English: [0026-bar-selector-total-or-plates-only.md](0026-bar-selector-total-or-plates-only.md)

* Estado: aceptado, fusionado el 2026-11-14 (PR #198)
* Modificado por: la adenda de abajo sobre la unidad y un peso sugerido (issue 338)

## Resumen

* El menú de barras de series y máximos mezclaba dos formas de escribir la carga

## Decisión

* Dos grupos de botones: "Total en la barra" o "Solo discos", y la barra. El resumen en vivo lo calcula `resolveBarLoad`, el mismo ayudante del servidor. No hay migración

## Adenda: la unidad y un peso sugerido (issue 338)

* Estado: aceptada el 2026-11-30 (PR #343), aprobada por la persona dueña
* Antes: un cambio de unidad conservaba todos los números, así que una sugerencia sin tocar de 100 kg pasaba a 100 lb
* Cambio: mientras la persona no haya escrito en el campo, un cambio de unidad convierte el total sugerido, a un decimal, y resta la barra en solo discos. Al volver a la primera unidad es otra vez el mismo número
* Una sugerencia que cubría la barra nunca se convierte en menos que la barra en la unidad nueva
* Un número escrito por la persona nunca cambia, ni por el modo, ni por la barra, ni por la unidad
* No cambia nada guardado. Se sigue guardando el número a la vista, en la unidad a la vista
