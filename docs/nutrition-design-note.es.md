English: [nutrition-design-note.md](nutrition-design-note.md)

# Nota de diseño de nutrición

* Esta nota deja por escrito el diseño de la nutrición tal como está construido, para las issues 209 y 210
* La persona dueña aprobó el diseño por escrito el 2026-11-27. La aprobación cubre solo el diseño
* No cubre la firma de la lista completa de textos por la persona revisora de salud. El 2026-11-30 la persona dueña informó que la persona revisora aprobó todos los textos, y la nutrición se encendió en Production. La persona dueña informó que tiene la aprobación por escrito, guardada en privado y no en el repositorio, y falta anotar su fecha. La revisión manual de accesibilidad no se ha hecho, issue 221, ver [release-switch.es.md](release-switch.es.md)
* Las 8 preguntas abiertas están DECIDIDAS, con base en la aprobación de la persona revisora de salud que informó la persona dueña el 2026-11-27. No es una firma en papel
* Los detalles están en [nutrition.es.md](nutrition.es.md), el ADR 0029 (seguridad y lenguaje) y el ADR 0030 (forma de los datos)

## El diseño tal como está construido

### Pantallas

* Bienvenida: una pantalla corta y neutra con el aviso de ayuda profesional y un botón para activar la nutrición
  * La pregunta "¿quieres ver las calorías?" empieza en No. Las calorías siguen la respuesta. Los macros siempre quedan ocultos al activar, también tras un Sí
* Mi cuenta: el bloque de nutrición es la única puerta mientras la nutrición está apagada. Al activarla tiene cuatro interruptores: nutrición, ocultar calorías, ocultar macros y ocultar agua
* Registro: un día, por toma, con el menú del día y el agua. Se puede cambiar hoy y hasta 14 días atrás
* Mis alimentos: alimentos propios con valores por 100 g y porciones
* Objetivos: números manuales de referencia, con un grupo por día de inicio
* Menús e importación: existen y se describen en [nutrition.es.md](nutrition.es.md). No forman parte de las issues 209 y 210
* La navegación tiene una quinta entrada solo cuando el interruptor está encendido y la persona activó la nutrición

### Datos

* Preferencias: `nutrition_preferences`, solo de la persona dueña, con `nutrition_enabled`, `hide_calories`, `hide_macros` y `hide_water` (migración 0042)
* Datos prescritos: `nutrition_targets`, con `valid_from` y un día de la semana opcional. Los objetivos son historia y no se editan en el pasado
* Datos realizados: `food_logs` y `water_logs`. Son tablas separadas de los datos prescritos
* Alimentos propios: `foods` y `food_portions`
* El registro copia el nombre, los gramos y los valores al registrar, así que editar un alimento nunca cambia el historial

### Seguridad por filas y ocultar

* Toda tabla de nutrición es solo de la persona dueña. No hay política para coach, ni para admin, ni para anon
* La migración 0038 quita el alcance `nutrition` de todo vínculo con un coach
* La persona dueña sale de la sesión, nunca de un campo del formulario
* Sin fila, o con un error de lectura, la nutrición está apagada y todo está oculto, el agua incluida. En una bandera para ocultar, no saber debe ocultar
* Un valor oculto no se nombra en la consulta, no tiene campo en el formulario y no se dibuja. Vale también para el agua: con `hide_water` el registro no consulta `water_logs`
* Un formulario nunca lee un campo oculto, aunque alguien lo envíe

### Reglas de lenguaje, en breve (ADR 0029)

* Sin rachas, puntos, "meta cumplida", colores de bueno o malo, "lo que queda", porcentajes ni recordatorios
* Sin palabras de juicio, sin signos de exclamación, sin emojis y sin rayas como puntuación
* Un total y un objetivo son dos datos separados y nunca se comparan
* Un aviso neutro apunta a la ayuda profesional. La persona dueña informó el 2026-11-30 que la persona revisora de salud aprobó el texto

## Criterios de aceptación

* La auditoría lee el código y las pruebas del repositorio en el commit de esta nota
* BUILT significa que una prueba lo demuestra. MISSING significa que todavía nada lo demuestra

### Issue 209

| Criterio | Estado | Prueba |
| --- | --- | --- |
| Diseño aprobado en el canvas | Aprobado por la persona dueña el 2026-11-27. Falta marcar la casilla en la issue | Esta nota |
| Nutrición apagada por defecto, sin enlaces ni consultas | BUILT | `components/app-shell.test.ts` ("is drawn nowhere when nutrition is off"), `app/[locale]/app/layout.test.ts`, `nutrition-pages.test.ts` ("reads no nutrition table"), `lib/nutrition-preferences.test.ts` |
| Ocultar calorías y macros en toda pantalla | BUILT | `nutrition-pages.test.ts` (objetivos), `nutrition-log-pages.test.ts`, `nutrition-log-components.test.ts`, `nutrition-menu-components.test.ts`, `nutrition-import-components.test.ts`, `actions/nutrition.test.ts` |
| Sin palabras ni colores de juicio, probado con un escaneo de textos | BUILT | `i18n/nutrition-copy.test.ts` y `i18n/nutrition-copy-scan.ts`, es y en, más el escaneo de colores y dibujos en los componentes |
| Accesible: etiquetas, foco, 44 px, contraste | BUILT en código, sin revisión manual | `a11y-scan.test.ts`, `design-tokens.test.ts`, `nutrition-components.test.ts`, `nutrition-menu-components.test.ts` |
| Pruebas, es y en | BUILT | Los mismos archivos dibujan los dos idiomas y comparan las claves |
| Línea neutra: un grupo nuevo reemplaza al grupo anterior completo | BUILT | `nutrition-pages.test.ts`, frase completa en es y en (agregada con esta nota) |

### Issue 210

| Criterio | Estado | Prueba |
| --- | --- | --- |
| Diseño aprobado en el canvas | Aprobado por la persona dueña el 2026-11-27. Falta marcar la casilla en la issue | Esta nota |
| Registro rápido sin números | BUILT | `actions/nutrition-log.test.ts` ("a quick entry that is only a name"), `nutrition-log-components.test.ts` |
| Valores copiados, probado al editar un alimento | BUILT | `packages/db/src/nutrition-log-statements.test.ts` ("keeps the copied values of a log entry when the food is edited") |
| Con calorías ocultas no se consultan ni se dibujan | BUILT | `actions/nutrition-log.test.ts` ("names only the visible value columns"), `nutrition-log-pages.test.ts`, `nutrition-log-components.test.ts` |
| Sin lenguaje ni color de juicio | BUILT | `i18n/nutrition-copy.test.ts` (sección del registro, alimentos y agua), `nutrition-log-components.test.ts` |
| Acciones con zod, solo POST, persona dueña desde la sesión | BUILT | `actions/nutrition-write-path.test.ts` (agregada con esta nota), `actions/nutrition-log.test.ts`, `actions/nutrition.test.ts` |
| Pruebas, es y en, accesibilidad | BUILT en código, sin revisión manual | `nutrition-log-components.test.ts` (nombres de acciones, campos de 16 px con etiqueta), `a11y-scan.test.ts` |

### Lo que la auditoría no pudo comprobar

* No se hizo una revisión manual con lector de pantalla, teclado y una herramienta de contraste en cada pantalla de nutrición
* Los textos tienen el escaneo del código. La persona dueña informó el 2026-11-30 que la persona con conocimiento de salud los aprobó. Después informó que tiene la aprobación por escrito, guardada en privado, y falta anotar su fecha

## Decisiones (issue 221)

* Estas 8 preguntas están DECIDIDAS. La base es la aprobación de la persona revisora de salud, que informó la persona dueña el 2026-11-27, de la primera opción de cada fila del resumen
* No es una firma en papel. La persona dueña informó el 2026-11-30 la aprobación de la lista completa de textos en [nutrition-copy-review.es.md](nutrition-copy-review.es.md). Después informó que la tiene por escrito, guardada en privado, y falta anotar su fecha

| Decisión | Estado | En el código |
| --- | --- | --- |
| 1. Nota para un objetivo de kcal muy bajo, también para la vista previa de la importación | DECIDIDA: dejarla apagada. El aviso de ayuda profesional es el único mensaje | `LOW_TARGET_NOTE_ENABLED` en false y `LOW_TARGET_KCAL_THRESHOLD` en null. Sin cambio |
| 2. Una bandera para ocultar el agua | DECIDIDA: agregarla, visible por defecto | `hide_water` (migración 0042), un interruptor en Mi cuenta, un agua oculta no se consulta, no se envía y no se dibuja, y agregar agua se rechaza |
| 3. Ocultar los macros por defecto | DECIDIDA: calorías y macros ocultos hasta que la persona elija ver cada uno | `activationFlags` en `packages/shared/src/nutrition.ts`: los macros siempre ocultos al activar |
| 4. Filas ocultas en la importación | DECIDIDA: la fila debe verse antes de poder usarse | `targetRowsHidden`: la casilla queda desactivada y el servidor rechaza con `targets_hidden` |
| 5. Menú con fecha futura | DECIDIDA: una frase de que el menú anterior termina de inmediato | `Nutrition.menus.activation.replacesFuture` |
| 6. Menú del día con calorías y macros ocultos | DECIDIDA: ocultarlo por completo | `menuOfTheDayVisible`: no se consulta ni se dibuja en el registro ni en Hoy, y copiar una línea se rechaza |
| 7. `Nutrition.account.savedHelp` | DECIDIDA: aprobada tal como está | Sin cambio |
| 8. Página de datos guardados con la nutrición apagada | DECIDIDA: dejar la lista de nombres y fechas | Sin cambio |

## Sigue abierto

| Punto | Estado | Hoy en el código |
| --- | --- | --- |
| Revisión de la lista completa de textos en [nutrition-copy-review.es.md](nutrition-copy-review.es.md) | OPEN | La persona dueña informó la aprobación el 2026-11-30, consta por escrito en privado y falta anotar su fecha |
| Quitar el interruptor `NUTRITION_ENABLED` | OPEN | No antes de cumplir la lista de la issue 221 |
| Ensayar y aplicar la migración 0042 | DONE | Aplicada en gym-QAE y gym-dev, ver la issue 221 |

## Fuera de alcance

* Encender, cambiar el valor por defecto o quitar `NUTRITION_ENABLED`
* Cualquier cambio a una migración ya integrada
* Crear un alimento con sus porciones en un solo paso atómico. Editar es atómico, crear envía dos sentencias. Necesita una función nueva en la base de datos
* Editar objetivos pasados. Solo se puede agregar un grupo nuevo desde un día nuevo
* Editar las líneas de un menú en la app
* Acceso del coach a la nutrición. Necesita su propio ADR
