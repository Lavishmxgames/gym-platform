# ADR 0014: Dirección de diseño Piedra y azul rey

English: [0014-design-direction-stone-and-royal-blue.md](0014-design-direction-stone-and-royal-blue.md)

* Estado: aceptado el 2026-11-15, el dueño revisó las pantallas en un teléfono real y las aprobó. La revisión con lector de pantalla y en más dispositivos sigue como trabajo continuo
* Enmendado por: sus propias adendas del 2026-11-29 (un solo botón relleno en el entrenamiento abierto, y terminar desde arriba y desde Hoy) del 2026-12-26 (Hoy en la propuesta B y movimiento en Hoy, aceptada) y del 2026-12-27 (Hoy en escritorio, propuesta)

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

## Adenda 2026-12-26: Hoy en la propuesta B, Foco, y movimiento en Hoy (issue 160)

* Estado: propuesta. El dueño la aprueba al fusionar este PR, y no se construye ninguna pantalla antes. Eligió la propuesta B tras comparar tres maquetas (A pulido, B foco, C datos) en el teléfono
* Orden de trabajo: este ADR, luego un PR para el diseño de Hoy y otro para el movimiento. Cada uno repite la medición de saltos de diseño del issue 160 en móvil y escritorio y la prueba de datos de peor caso en es y en
* Esta adenda enmienda "Motion policy", la línea "ninguna tiene transición" y la lectura de las frases que dicen que la app se queda quieta (el Resumen, "Calm, no motion" en los siguientes pasos y "No motion on these screens" en las pantallas de acceso): se leen con las dos excepciones de abajo. La regla de qué puede moverse no cambia: solo `translate`, `scale` y `opacity`
* Hoy en B: mismos bloques, textos, datos, estados y orden del DOM que en "Today grid", y los mismos puntos de quiebre. Solo cambia la jerarquía dentro de los bloques
* La tarjeta del entrenamiento (nivel `primary`) conserva su radio de 28 px, sus líneas y sus reglas. El título de esta tarjeta, no el `h1` de la página, mide 40 px desde 400 px de ancho y 32 px por debajo. Esos tamaños y el punto de 400 px pasan a tokens con nombre en el PR de diseño, donde se actualiza `design-tokens.test.ts`. Se ajusta y nunca se corta. Solo se muestra lo prescrito. El único botón relleno de la pantalla sigue en esta tarjeta, tal como lo decide `todayAction`
* Falta por hacer conserva su nombre y sus textos, y pasa a filas compactas: superficie `secondary`, borde de 1 px, radio de 16 px (el único radio nuevo), título, una línea de ayuda gris y la acción como `TextLink` de 44 px a la derecha. La etiqueta de estado se queda en cada fila, con icono, palabra y forma, porque un estado nunca depende solo del color. La maqueta la omitió solo por espacio, y el dueño puede pedir que se quite
* La semana es una barra de progreso más siete marcas de día. La barra lleva `role="progressbar"` y un nombre accesible con `aria-labelledby` que apunta a la frase de hoy ("N de M días de entrenamiento hechos"), para que el lector de pantalla no anuncie la cifra dos veces. Hecho es un punto royal relleno, hoy un aro navy y el resto vacío, así el color nunca es la única señal. El ancho sale de un conjunto fijo de clases, nunca de un atributo `style` (ADR 0008)
* Los datos clave siguen debajo de la semana, sin cambios. 24 px entre bloques en el teléfono. El peso conserva su preferencia de ocultarlo (ADR 0017). Lo prescrito y lo realizado siguen separados y rotulados. Sin migración, sin dependencias nuevas, sin estilos en línea y sin fuentes externas
* Movimiento, enmienda de "Motion policy" y de "ninguna tiene transición". En la app solo se permiten dos: el pulsado de `Button` (la propiedad `scale: 0.97` mientras se pulsa, 100 ms, ease out, en todas las pantallas porque `Button` es compartido, incluidos los botones de envío de formularios y del entrenamiento abierto, y no en un botón desactivado; mientras se mantiene, un botón de 44 px baja a unos 42,7 px, algo momentáneo que no cuenta para el objetivo de 44 px) y el llenado de la barra de la semana en Hoy (una vez por carga, la propiedad `scale` de `0 1` a su valor, desde la izquierda, 400 ms; el carril, la frase y las marcas se ven desde el primer cuadro, el relleno solo refuerza la frase, y con movimiento reducido la barra simplemente está llena)
* Todo lo demás sigue quieto: sin entradas animadas en secciones o tarjetas, sin elevación al pasar el cursor, nada en bucle, nada en gráficos ni en formularios, salvo el pulsado del botón de envío, y ninguna biblioteca de animación
* Reglas: solo `translate`, `scale` y `opacity`, la regla que ya existe y que esta adenda no cambia, siempre dentro de `prefers-reduced-motion: no-preference` (la regla global de `globals.css` para `reduce` queda como segunda red), ningún movimiento oculta ni retrasa un aviso ni mezcla lo prescrito con lo realizado, y el salto de diseño de Hoy debe seguir en 0. Un test de escaneo de clases comprueba que el movimiento solo aparece donde se permite
* Se deja fuera a propósito que la fila del check-in se recoja al guardar: el formulario guarda en su propia página y Hoy la dibuja de nuevo el servidor al llegar, así que no hay fila que recoger. Requeriría transiciones de vista, una decisión posterior
* Adenda 2026-12-27, Hoy en escritorio (issue 200). Estado: propuesta, el dueño la aprueba al fusionar este PR y no se construye nada antes. La propuesta B se dibujó y se construyó para el teléfono, y el escritorio conservó la cuadrícula de "Today grid". Hay una maqueta lado a lado, con datos inventados, en el artefacto privado "Hoy en escritorio: ahora y propuesta"
* No cambia: los bloques, textos, datos, orden del DOM, los puntos de quiebre (768 y 1180 px), las columnas 7 y 5 desde 1180 px, el único botón relleno, las reglas de movimiento y todo lo que hay bajo 768 px
* Semana, desde 768 px: la barra, las siete marcas y la frase van dentro de una tarjeta `secondary` (borde de 1 px, radio de 24 px), para que la columna derecha pese igual que las filas de "Falta por hacer". El título y la frase de la semana quedan sobre el fondo y la barra conserva su `aria-labelledby`. Bajo 768 px sigue sin tarjeta
* Datos clave, desde 768 px: una sola tarjeta `secondary` con los tres datos en tres columnas separadas por líneas verticales de 1 px, en vez de tres tarjetas que se estiran y dejan espacio vacío. Cada dato conserva su etiqueta, valor, contexto y enlaces, y sigue fallando por separado. Quien oculta su peso (ADR 0017) ve dos columnas. Bajo 768 px siguen siendo tres tarjetas
* Se deja fuera a propósito dar 8 columnas a la tarjeta del entrenamiento: la columna derecha quedaría en unos 290 px a 1280 px y las filas de "Falta por hacer" se apretarían
* Sin radio, color, token, texto, migración ni dependencia nuevos. El salto de diseño de Hoy debe seguir en 0, medido a 768, 1024 y 1280 px, y se revisa el peor caso de datos en es y en
* Adenda 2026-12-27, página de inicio pública, fotos y bandas (issue 203). Estado: propuesta, el dueño la aprueba al fusionar este PR y no se construye nada antes. Es la propuesta D del artefacto privado "Página de inicio: tres propuestas", con el teléfono de la propuesta A y la comparación de la B. El dueño la eligió tras mirar dos referencias externas (una página de pedidos de una cafetería y un sitio de agente inmobiliario) por la sensación de fotos grandes y frases cortas y grandes. No se copia código, imagen ni texto de terceros
* Objetivo: que la página diga en tres segundos qué es la plataforma, muestre la app y no solo la describa, y se vea más moderna. Hoy es sobre todo texto en tarjetas
* Estructura, de arriba abajo: cabecera (nombre, selector de idioma, entrar), portada con una foto de gimnasio a todo el ancho y el titular encima, una banda con una frase corta, foto a todo el ancho, banda, la comparación de prescrito y realizado, foto a todo el ancho, banda, tres elementos sencillos (check-in, máximo y gráficas, tus datos), banda, llamada final y los avisos del pie que ya existen. Se quitan los tres botones ancla y la cinta azul cielo del issue 168, las bandas los reemplazan
* Portada: el titular "Entrena con un plan. Anota lo que haces." sobre la foto, una frase de apoyo y el único botón relleno (crear cuenta). Entrar queda como enlace discreto en la cabecera. Esto enmienda "ningún texto sobre ellas" de la adenda del issue 168 solo para la portada: el texto va sobre un degradado de navy, 95 % opaco abajo y transparente arriba, y el contraste del titular y la frase se mide en el peor píxel de la foto con el archivo real, a 320, 768 y 1440 px. Si no llega a 4,5:1 en la frase o 3:1 en el titular, crece el degradado y la foto no se mueve
* Fotos: solo las seis propias del issue 168, mismos archivos, anchos y créditos (`docs/image-credits.md`), `img` simple con ancho, alto, `srcSet`, `sizes`, carga diferida salvo la portada y texto alternativo en es y en. Las fotos a todo el ancho tienen alto fijo (entre 260 y 520 px) con `object-fit: cover`, así el salto de diseño sigue en 0. Ningún texto sobre otras fotos. Solo la foto de portada carga con prioridad
* Bandas: una frase corta en Space Grotesk 700, `text-balance`, tamaño entre 32 y 72 px, interletraje -0,03em, minúsculas con mayúscula inicial, sobre navy o royal, texto blanco. Son estáticas. Cada frase es un `h2` real y dice algo que existe hoy
* Teléfono: un dibujo en HTML y CSS de la pantalla Hoy con datos inventados (un entrenamiento de tres ejercicios, la barra de la semana, la fila del check-in), dentro de un marco redondeado, con `role="img"` y una etiqueta que dice que es un ejemplo. No es el componente real ni lee datos de nadie. Usa los mismos tokens que la app, sin color nuevo
* Comparación: dos tarjetas lado a lado desde 768 px y apiladas debajo. Prescrito sobre navy, realizado sobre surface. Un ejercicio con números inventados, con la etiqueta "Ejemplo" junto al título. Muestra la regla "lo prescrito y lo realizado siempre van separados" y no promete nada que no exista. Lo prescrito y lo realizado nunca comparten tarjeta
* Tipografía: la página de inicio deja de usar Playfair Display. Los títulos usan Space Grotesk como el resto, así que la página ya no descarga una serif y desaparece la palabra en cursiva del titular. La regla "serif solo en la página de inicio" y su test se quitan en el PR de construcción, y la declaración de la fuente sale de `page.tsx`
* Movimiento: ninguno nuevo. Se quita la cinta, así que la página de inicio no tiene bucles. Las clases `rise` y `reveal` se quitan si ya no se usan. Siguen las reglas: solo `translate`, `scale` y `opacity`, solo dentro de `prefers-reduced-motion: no-preference`. Se consideró una banda horizontal en bucle y se dejó fuera
* Qué existe y qué es pronto: la página solo afirma lo construido. La revisión semanal con IA y la nutrición mantienen la etiqueta Pronto en una fila pequeña bajo los tres elementos, o se quitan si no caben
* Video: se sugirió un video tutorial corto. Queda para el issue 204 y no forma parte de este cambio. Necesita decidir alojamiento, peso, subtítulos, sin reproducción automática y la regla `media-src` de la CSP
* Textos en es y en con next-intl, en `Home`. Las claves viejas sin uso se borran. Se actualizan los tests de la página: orden de títulos, un solo botón relleno, objetivos de 44 px, texto alternativo en cada foto, sin atributo `style`, pares de contraste de `design-tokens.test.ts`
* Medición antes y después, con el mismo arnés que Hoy: salto de diseño 0 a 320, 390, 768, 1280 y 1440 px, sin desplazamiento horizontal, peso de la página (las seis fotos cargan diferido, solo la portada carga al instante), accesibilidad y rendimiento de Lighthouse, es y en
* Sin migración, dependencia, fuente ni token nuevos. Se quita una familia tipográfica
