# ADR 0014: Dirección de diseño Piedra y azul rey

English: [0014-design-direction-stone-and-royal-blue.md](0014-design-direction-stone-and-royal-blue.md)

* Estado: aceptado el 2026-11-15, el dueño revisó las pantallas en un teléfono real y las aprobó. La revisión con lector de pantalla y en más dispositivos sigue como trabajo continuo
* Enmendado por: sus propias adendas del 2026-11-29 (un solo botón relleno en el entrenamiento abierto, y terminar desde arriba y desde Hoy)

## Resumen

* El dueño eligió la dirección C. Los colores viven una vez en el bloque `@theme` de `apps/web/src/app/globals.css` y un test revisa el contraste

## Decisión

* Neutros cálidos, azul rey para acciones y azul marino para la portada. Playfair Display solo en los titulares de la página de inicio, Space Grotesk e Inter en el resto. El movimiento existe solo en la página de inicio y respeta `prefers-reduced-motion`

## Adenda 2026-11-29: un solo botón relleno en el entrenamiento abierto (issue 326)

* Los formularios de los ejercicios planificados están abiertos y muestran su botón Guardar. El formulario fuera de la rutina está plegado. Una línea de texto libre fuera de un grupo mantiene su formulario tras un enlace
* El botón relleno es el de la siguiente serie en orden de lectura: la línea actual de un grupo, o una línea suelta con series previstas pendientes. Antes, una línea suelta nunca iba rellena
* Sin series previstas pendientes, y en un entrenamiento libre, el relleno es el del formulario de ejercicio libre. Los demás Guardar, Terminar y Descartar siguen de contorno
* Esto sustituye la regla anterior del entrenamiento abierto sobre el botón relleno. El dueño aprobó el diseño de esta pantalla

## Adenda 2026-11-29: terminar desde arriba y desde Hoy (issue 327)

* El entrenamiento abierto ofrece Terminar en su cabecera, bajo una línea con "En curso" y las series registradas, y otra vez abajo. Hoy lo ofrece bajo Continuar, solo para la sesión abierta de la tarjeta
* Todo botón Terminar es de contorno, así la página y Hoy conservan su único botón relleno. Terminar pregunta antes en un diálogo modal, donde "Sí, terminar" va relleno. El diálogo es su propia superficie
* La etiqueta de estado de Hoy cuenta ahora las series del entrenamiento abierto. Es el único dato realizado que se añade a la tarjeta, aparte de la lista prescrita, que no cambia
* La frase con los ejercicios que tienen series sigue igual. El dueño aprobó el diseño de estas pantallas

## Adenda 2026-12-26: fotos del gimnasio en la página de inicio (issue 168)

* Ya no falta la fotografía real: la página de inicio muestra seis fotos propias del gimnasio en una banda entre la cinta de palabras y la sección Entrena
* Son WebP en tres anchos, sin metadatos (sin EXIF ni GPS), con carga diferida, ancho y alto, `srcSet`, `sizes` y un texto alternativo corto en es y en, sin texto sobre ellas
* Se usa `img` simple y no `next/image`, porque `next/image` escribe un atributo `style` y el ADR 0008 no permite ninguno
* Origen y licencia en `docs/image-credits.es.md`
