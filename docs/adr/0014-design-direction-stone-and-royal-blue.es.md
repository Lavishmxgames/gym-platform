# ADR 0014: Dirección de diseño Piedra y azul rey

English: [0014-design-direction-stone-and-royal-blue.md](0014-design-direction-stone-and-royal-blue.md)

* Estado: aceptado el 2026-11-15, el dueño revisó las pantallas en un teléfono real y las aprobó. La revisión con lector de pantalla y en más dispositivos sigue como trabajo continuo

## Resumen

* El dueño eligió la dirección C. Los colores viven una vez en el bloque `@theme` de `apps/web/src/app/globals.css` y un test revisa el contraste

## Decisión

* Neutros cálidos, azul rey para acciones y azul marino para la portada. Playfair Display solo en los titulares de la página de inicio, Space Grotesk e Inter en el resto. El movimiento existe solo en la página de inicio y respeta `prefers-reduced-motion`
