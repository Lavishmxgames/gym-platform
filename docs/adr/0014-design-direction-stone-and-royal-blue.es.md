# ADR 0014: Dirección de diseño Piedra y azul rey

English: [0014-design-direction-stone-and-royal-blue.md](0014-design-direction-stone-and-royal-blue.md)

* Estado: aceptado el 2026-11-15, el dueño revisó las pantallas en un teléfono real y las aprobó. La revisión con lector de pantalla y en más dispositivos sigue como trabajo continuo
* Enmendado por: su propia adenda del 2026-11-29 (un solo botón relleno en el entrenamiento abierto)

## Resumen

* El dueño eligió la dirección C. Los colores viven una vez en el bloque `@theme` de `apps/web/src/app/globals.css` y un test revisa el contraste

## Decisión

* Neutros cálidos, azul rey para acciones y azul marino para la portada. Playfair Display solo en los titulares de la página de inicio, Space Grotesk e Inter en el resto. El movimiento existe solo en la página de inicio y respeta `prefers-reduced-motion`

## Adenda 2026-11-29: un solo botón relleno en el entrenamiento abierto (issue 326)

* Los formularios de los ejercicios planificados están abiertos y muestran su botón Guardar. El formulario fuera de la rutina está plegado. Una línea de texto libre fuera de un grupo mantiene su formulario tras un enlace
* El botón relleno es el de la siguiente serie en orden de lectura: la línea actual de un grupo, o una línea suelta con series previstas pendientes. Antes, una línea suelta nunca iba rellena
* Sin series previstas pendientes, y en un entrenamiento libre, el relleno es el del formulario de ejercicio libre. Los demás Guardar, Terminar y Descartar siguen de contorno
* Esto sustituye la regla anterior del entrenamiento abierto sobre el botón relleno. El dueño aprobó el diseño de esta pantalla
